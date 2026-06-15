import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { db, bool, iso, placeholders } from '../db.js';
import { closeAccount } from '../lib/accounts.js';
import { audit } from '../lib/audit.js';
import { fileUrl } from '../lib/files.js';
import { requireRole } from '../lib/guards.js';
import { HttpError, badRequest, email, notFound, optText, parse, text } from '../lib/http.js';
import { mailEnabled, sendMail } from '../lib/mail.js';
import { notify, notifyAdmins } from '../lib/notifications.js';
import { listEmergencies } from './emergencies.js';
import { issueDto } from './issues.js';

async function setDoctorVerified(t, doctorId, verified) {
  await t.query('UPDATE healthcare_professionals SET is_verified = ?, verification_date = IF(?, NOW(), NULL), updated_at = NOW() WHERE professional_id = ?', [verified, verified, doctorId]);
  await t.query('UPDATE users SET is_verified = ? WHERE user_id = (SELECT user_id FROM healthcare_professionals WHERE professional_id = ?)', [verified, doctorId]);
}

async function tellVerified(doctorId) {
  const { user_id: userId } = await db.one('SELECT user_id FROM healthcare_professionals WHERE professional_id = ?', [doctorId]);
  await notify(userId, 'Your credentials are verified. Patients can now find and book you.', 'DOCTOR_VERIFIED');
}

async function deactivate(table, idColumn, id) {
  const row = await db.one(`SELECT user_id FROM ${table} WHERE ${idColumn} = ?`, [id]);
  if (!row) throw notFound();
  await closeAccount({ userId: row.user_id, [idColumn === 'patient_id' ? 'patientId' : 'doctorId']: id });
}

export default function adminRoutes() {
  const r = Router();
  r.use(requireRole('admin'));

  r.get('/profile', async (req, res) => {
    const a = await db.one('SELECT * FROM admins WHERE user_id = ?', [req.user.userId]);
    res.json({
      adminId: a.admin_id, userId: a.user_id, firstName: a.first_name, lastName: a.last_name, name: `${a.first_name} ${a.last_name}`,
      email: req.user.email, phone: a.phone, department: a.department, role: 'ADMIN', createdAt: iso(a.created_at), profilePictureUrl: a.profile_picture_url,
    });
  });

  r.get('/stats', async (req, res) => {
    const s = await db.one(`
      SELECT (SELECT COUNT(*) FROM patients) totalPatients,
             (SELECT COUNT(*) FROM healthcare_professionals) totalDoctors,
             (SELECT COUNT(*) FROM appointments) totalAppointments,
             (SELECT COUNT(*) FROM appointments WHERE status = 'PENDING') pendingAppointments,
             (SELECT COUNT(*) FROM appointments WHERE DATE(appointment_date_time) = CURDATE()) appointmentsToday,
             (SELECT COUNT(*) FROM emergency_requests) emergencyRequests`);
    res.json(s);
  });

  r.get('/patients', async (req, res) => {
    const rows = await db.query(`
      SELECT p.*, u.email, u.is_active,
             (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.patient_id) total_appointments,
             (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.patient_id AND a.status = 'COMPLETED') completed_appointments,
             (SELECT COUNT(*) FROM appointments a WHERE a.patient_id = p.patient_id AND a.status = 'APPROVED') upcoming_appointments
        FROM patients p JOIN users u ON u.user_id = p.user_id ORDER BY u.is_active DESC, p.created_at DESC`);
    res.json(rows.map((p) => ({
      patientId: p.patient_id, firstName: p.first_name, lastName: p.last_name, name: `${p.first_name} ${p.last_name}`, email: p.email, phone: p.phone,
      city: p.city, dateJoined: iso(p.created_at), isActive: bool(p.is_active),
      totalAppointments: p.total_appointments, completedAppointments: p.completed_appointments, upcomingAppointments: p.upcoming_appointments,
    })));
  });

  r.get('/doctors', async (req, res) => {
    const rows = await db.query(`
      SELECT d.*, u.email, u.is_active, (SELECT AVG(rating) FROM reviews v WHERE v.doctor_id = d.professional_id) rating,
             (SELECT COUNT(*) FROM reviews v WHERE v.doctor_id = d.professional_id) review_count
        FROM healthcare_professionals d JOIN users u ON u.user_id = d.user_id ORDER BY u.is_active DESC, d.created_at DESC`);
    res.json(rows.map((d) => ({
      professionalId: d.professional_id, firstName: d.first_name, lastName: d.last_name, name: `${d.first_name} ${d.last_name}`, email: d.email, phone: d.phone,
      specialization: d.specialization, qualification: d.qualification, experienceYears: d.experience_years, consultationFee: d.consultation_fee,
      licenseNumber: d.license_number, address: d.address, city: d.city, state: d.state, hospitalAffiliation: d.hospital_affiliation,
      dateJoined: iso(d.created_at), isVerified: bool(d.is_verified), isActive: bool(d.is_active),
      averageRating: d.rating === null ? 0 : Number(d.rating).toFixed(1), reviewCount: d.review_count,
    })));
  });

  r.delete('/patients/:id', async (req, res) => {
    await deactivate('patients', 'patient_id', req.params.id);
    await audit(req, 'DEACTIVATE_ACCOUNT', 'patient', req.params.id);
    res.status(204).end();
  });
  r.delete('/doctors/:id', async (req, res) => {
    await deactivate('healthcare_professionals', 'professional_id', req.params.id);
    await audit(req, 'DEACTIVATE_ACCOUNT', 'doctor', req.params.id);
    res.status(204).end();
  });

  // Closing an account can be undone; whoever asks has to prove who they are outside the app.
  r.put('/users/:kind/:id/reopen', async (req, res) => {
    const target = { patients: ['patients', 'patient_id'], doctors: ['healthcare_professionals', 'professional_id'] }[req.params.kind];
    if (!target) throw notFound();
    const { affectedRows } = await db.query(`UPDATE users SET is_active = 1 WHERE user_id = (SELECT user_id FROM ${target[0]} WHERE ${target[1]} = ?)`, [req.params.id]);
    if (!affectedRows) throw notFound();
    await audit(req, 'REOPEN_ACCOUNT', req.params.kind.slice(0, -1), req.params.id);
    res.json({ message: 'Account reopened.' });
  });

  r.get('/qualifications/all', async (req, res) => {
    const rows = await db.query(`
      SELECT q.*, d.first_name, d.last_name, d.specialization, u.email FROM doctor_qualifications q
        JOIN healthcare_professionals d ON d.professional_id = q.doctor_id JOIN users u ON u.user_id = d.user_id ORDER BY q.qualification_id DESC`);
    res.json(rows.map((q) => {
      const verified = q.verification_status === 'APPROVED';
      return {
        qualificationId: q.qualification_id, documentName: q.document_name, documentType: q.document_type,
        documentPath: fileUrl('qualifications', q.qualification_id, q.document_path), uploadedAt: iso(q.uploaded_at), verificationStatus: q.verification_status,
        doctorId: q.doctor_id, doctorName: `Dr. ${q.first_name} ${q.last_name}`, doctorEmail: q.email, specialization: q.specialization, isVerified: verified, verified,
      };
    }));
  });

  // Approving the last outstanding document verifies the doctor.
  r.put('/doctors/qualifications/:id/verify', async (req, res) => {
    const verifiedDoctor = await db.tx(async (t) => {
      const q = await t.one('SELECT doctor_id FROM doctor_qualifications WHERE qualification_id = ? FOR UPDATE', [req.params.id]);
      if (!q) throw notFound('Document not found.');
      await t.query("UPDATE doctor_qualifications SET verification_status = 'APPROVED' WHERE qualification_id = ?", [req.params.id]);
      const { pending } = await t.one("SELECT COUNT(*) pending FROM doctor_qualifications WHERE doctor_id = ? AND verification_status = 'PENDING'", [q.doctor_id]);
      if (pending === 0) await setDoctorVerified(t, q.doctor_id, 1);
      return pending === 0 ? q.doctor_id : null;
    });
    await audit(req, 'VERIFY_QUALIFICATION', 'qualification', req.params.id);
    if (verifiedDoctor) await tellVerified(verifiedDoctor);
    res.json({ doctorVerified: Boolean(verifiedDoctor), message: verifiedDoctor ? 'All qualifications approved. Doctor verified!' : 'Qualification approved. Waiting for other qualifications.' });
  });

  r.put('/doctors/qualifications/:id/reject', async (req, res) => {
    const { reason } = parse(z.object({ reason: text(150) }), req.body);
    const q = await db.one('SELECT q.document_name, d.user_id FROM doctor_qualifications q JOIN healthcare_professionals d ON d.professional_id = q.doctor_id WHERE q.qualification_id = ?', [req.params.id]);
    if (!q) throw notFound('Document not found.');
    await db.query("UPDATE doctor_qualifications SET verification_status = 'REJECTED' WHERE qualification_id = ?", [req.params.id]);
    await audit(req, 'REJECT_QUALIFICATION', 'qualification', req.params.id);
    await notify(q.user_id, `"${q.document_name.slice(0, 60)}" was not accepted: ${reason}`, 'DOCUMENT_REJECTED');
    res.json({ message: 'The doctor has been told.' });
  });

  r.put('/doctors/:id/verify', async (req, res) => {
    if (!await db.one('SELECT 1 FROM healthcare_professionals WHERE professional_id = ?', [req.params.id])) throw notFound('Doctor not found.');
    await db.tx(async (t) => {
      await t.query("UPDATE doctor_qualifications SET verification_status = 'APPROVED' WHERE doctor_id = ?", [req.params.id]);
      await setDoctorVerified(t, req.params.id, 1);
    });
    await audit(req, 'VERIFY_DOCTOR', 'doctor', req.params.id);
    await tellVerified(req.params.id);
    res.json({ message: 'Doctor verified successfully', isVerified: true });
  });

  r.get('/appointments', async (req, res) => {
    const rows = await db.query(`
      SELECT a.*, p.first_name p_first, p.last_name p_last, d.first_name d_first, d.last_name d_last, d.consultation_fee FROM appointments a
        JOIN patients p ON p.patient_id = a.patient_id JOIN healthcare_professionals d ON d.professional_id = a.doctor_id ORDER BY a.appointment_date_time DESC`);
    const ids = rows.map((a) => a.appointment_id);
    const reviews = ids.length ? await db.query(`SELECT appointment_id, rating, feedback FROM reviews WHERE appointment_id IN (${placeholders(ids)})`, ids) : [];
    const byId = new Map(reviews.map((v) => [v.appointment_id, v]));
    const regular = rows.map((a) => ({
      appointmentId: a.appointment_id, patientId: a.patient_id, patientName: `${a.p_first} ${a.p_last}`, doctorId: a.doctor_id, doctorName: `Dr. ${a.d_first} ${a.d_last}`,
      appointmentDateTime: iso(a.appointment_date_time), status: a.status, consultationFee: a.consultation_fee, type: 'REGULAR',
      feedback: byId.get(a.appointment_id)?.feedback ?? null, rating: byId.get(a.appointment_id)?.rating ?? null,
    }));
    const finished = await listEmergencies("e.status = 'COMPLETED' OR (e.status = 'APPROVED' AND e.request_date_time < NOW())");
    const emergencies = finished.map((e) => ({
      appointmentId: String(e.requestId), patientId: e.patientId, patientName: e.patientName, doctorId: e.doctorId, doctorName: e.doctorName,
      appointmentDateTime: e.requestDateTime, status: 'COMPLETED', consultationFee: e.consultationFee, type: 'EMERGENCY',
      urgencyLevel: e.urgencyLevel, feedback: e.review?.feedback ?? null, rating: e.review?.rating ?? null,
    }));
    res.json([...regular, ...emergencies]);
  });

  r.get('/emergency-requests', async (req, res) => {
    // The description of the problem is medical information and stays between patient and doctor.
    res.json((await listEmergencies()).map(({ conditionDescription, currentLocation, review, ...rest }) => rest));
  });

  r.post('/emergency-requests/:id/remind', async (req, res) => {
    const e = await db.one(`SELECT d.user_id, p.first_name, p.last_name FROM emergency_requests e
      JOIN healthcare_professionals d ON d.professional_id = e.doctor_id JOIN patients p ON p.patient_id = e.patient_id WHERE e.request_id = ?`, [req.params.id]);
    if (!e) throw notFound('Emergency request not found.');
    await notify(e.user_id, `Admin has sent a reminder for the emergency request from ${e.first_name} ${e.last_name}. Please respond urgently.`, 'EMERGENCY_REMINDER');
    res.json({ message: 'Emergency reminder sent to doctor successfully.' });
  });

  r.post('/invite-doctor', async (req, res) => {
    const input = parse(z.object({ email, name: optText(100) }), req.body);
    if (!mailEnabled) throw new HttpError(503, 'Email is not configured on this server.');
    try {
      await sendMail(input.email, "You're invited to join Ashlar", {
        heading: `Hello ${input.name ?? 'Doctor'},`,
        paragraphs: ['You have been invited to join Ashlar, where you can manage appointments and availability, issue prescriptions and view patient records with their consent.'],
        button: { label: 'Register now', url: `${config.APP_ORIGIN}/join/doctor` },
      });
    } catch (err) {
      console.error('Invitation email failed:', err.code ?? err.name);
      throw new HttpError(502, 'The invitation email could not be sent.');
    }
    await audit(req, 'INVITE_DOCTOR');
    await notifyAdmins(`Doctor Invitation Sent to: ${input.email}`, 'DOCTOR_INVITATION_SENT');
    res.json({ message: `Invitation sent successfully to ${input.email}` });
  });

  r.get('/issues', async (req, res) => res.json((await db.query('SELECT * FROM issue_reports ORDER BY created_at DESC')).map(issueDto)));

  r.put('/issues/:id/status', async (req, res) => {
    const input = parse(z.object({ status: z.enum(['pending', 'in-progress', 'resolved']).optional(), adminMessage: optText(5000) }), req.body);
    if (!input.status && !input.adminMessage) throw badRequest('Status or admin message is required.');
    await db.query('UPDATE issue_reports SET status = COALESCE(?, status), admin_message = COALESCE(?, admin_message), updated_at = NOW() WHERE issue_id = ?',
      [input.status ?? null, input.adminMessage ?? null, req.params.id]);
    const issue = await db.one('SELECT * FROM issue_reports WHERE issue_id = ?', [req.params.id]);
    if (!issue) throw notFound('Issue not found.');
    res.json(issueDto(issue));
  });

  r.get('/audit-logs', async (req, res) => {
    const logs = await db.query('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 200');
    const ids = [...new Set(logs.map((l) => l.user_id).filter(Boolean))];
    const users = ids.length ? await db.query(`SELECT user_id, email FROM users WHERE user_id IN (${placeholders(ids)})`, ids) : [];
    const emails = new Map(users.map((u) => [u.user_id, u.email]));
    res.json(logs.map((l) => ({
      id: l.id, user: emails.get(l.user_id) ?? null, role: l.role, action: l.action, targetType: l.target_type, targetId: l.target_id, ip: l.ip, createdAt: iso(l.created_at),
    })));
  });

  return r;
}
