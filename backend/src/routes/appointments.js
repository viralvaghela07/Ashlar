import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db, iso, placeholders } from '../db.js';
import { audit } from '../lib/audit.js';
import { isSelf, requireAuth, requireRole } from '../lib/guards.js';
import { badRequest, dateTime, forbidden, notFound, optText, parse, uuid } from '../lib/http.js';
import { sendMailInBackground } from '../lib/mail.js';
import { notify, notifyAdmins } from '../lib/notifications.js';
import { lockBookableDoctor, releaseSlot, reserveTime } from '../lib/scheduling.js';

const SELECT = `
  SELECT a.*, p.first_name p_first, p.last_name p_last, p.profile_picture_url p_pic, p.user_id p_user,
         d.first_name d_first, d.last_name d_last, d.specialization, d.consultation_fee, d.profile_picture_url d_pic, d.user_id d_user
    FROM appointments a
    JOIN patients p ON p.patient_id = a.patient_id
    JOIN healthcare_professionals d ON d.professional_id = a.doctor_id`;

// Only what each side needs to recognise the other; medical details stay behind the consent check.
const toDto = (a, review) => ({
  appointmentId: a.appointment_id, patientId: a.patient_id, doctorId: a.doctor_id,
  patient: { patientId: a.patient_id, firstName: a.p_first, lastName: a.p_last, profilePictureUrl: a.p_pic },
  doctor: {
    professionalId: a.doctor_id, firstName: a.d_first, lastName: a.d_last, specialization: a.specialization,
    consultationFee: a.consultation_fee, profilePictureUrl: a.d_pic,
  },
  slot: a.slot_id ? { slotId: a.slot_id } : null,
  appointmentDateTime: iso(a.appointment_date_time), reason: a.reason, status: a.status,
  review: review ? { reviewId: review.review_id, rating: review.rating, feedback: review.feedback, createdAt: iso(review.created_at) } : null,
  createdAt: iso(a.created_at), updatedAt: iso(a.updated_at),
});

async function list(where, params) {
  const rows = await db.query(`${SELECT} WHERE ${where} ORDER BY a.appointment_date_time DESC`, params);
  if (!rows.length) return [];
  const ids = rows.map((a) => a.appointment_id);
  const reviews = await db.query(`SELECT * FROM reviews WHERE appointment_id IN (${placeholders(ids)})`, ids);
  const byId = new Map(reviews.map((v) => [v.appointment_id, v]));
  return rows.map((a) => toDto(a, byId.get(a.appointment_id)));
}
const one = async (id) => (await list('a.appointment_id = ?', [id]))[0];
const isParticipant = (user, a) => isSelf.patient(user, a.patient_id) || isSelf.doctor(user, a.doctor_id);
const spoken = (when) => when.sql.slice(0, 16);

export default function appointmentRoutes() {
  const r = Router();
  r.use(requireAuth);

  r.post('/book', requireRole('patient'), async (req, res) => {
    const input = parse(z.object({ doctorId: uuid, appointmentDateTime: dateTime, reason: optText(2000) }), req.body);
    const id = crypto.randomUUID();
    const doctor = await db.tx(async (t) => {
      const found = await lockBookableDoctor(t, input.doctorId);
      const slotId = await reserveTime(t, input.doctorId, input.appointmentDateTime);
      await t.query(
        `INSERT INTO appointments (appointment_id, patient_id, doctor_id, slot_id, appointment_date_time, reason, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,'PENDING',NOW(),NOW())`,
        [id, req.user.patientId, input.doctorId, slotId, input.appointmentDateTime.sql, input.reason ?? 'General']);
      return found;
    });
    await notifyAdmins(`New Appointment Booked: ${req.user.name} with Dr. ${doctor.first_name} ${doctor.last_name}`, 'APPOINTMENT_BOOKED');
    await notify(doctor.user_id, `New appointment request from ${req.user.name}`, 'APPOINTMENT_REQUEST');
    sendMailInBackground(doctor.email, 'New Appointment Request', {
      heading: 'You have a new appointment request',
      paragraphs: [`Requested time: ${spoken(input.appointmentDateTime)}. Sign in to Ashlar to see the details and respond.`],
    });
    res.status(201).json(await one(id));
  });

  r.get('/patient/:patientId', async (req, res) => {
    if (!isSelf.patient(req.user, req.params.patientId)) throw forbidden();
    res.json(await list('a.patient_id = ?', [req.params.patientId]));
  });

  r.get('/doctor/:doctorId', async (req, res) => {
    if (!isSelf.doctor(req.user, req.params.doctorId)) throw forbidden();
    res.json(await list('a.doctor_id = ?', [req.params.doctorId]));
  });

  r.get('/:id', async (req, res) => {
    const a = await db.one('SELECT patient_id, doctor_id FROM appointments WHERE appointment_id = ?', [req.params.id]);
    if (!a || !isParticipant(req.user, a)) throw notFound('Appointment not found.');
    res.json(await one(req.params.id));
  });

  // Reschedule: the patient, or an administrator on their behalf. The doctor has to approve again.
  r.put('/:id', requireRole('patient', 'admin'), async (req, res) => {
    const input = parse(z.object({ appointmentDateTime: dateTime, reason: optText(2000) }), req.body);
    const found = await db.one('SELECT doctor_id, patient_id FROM appointments WHERE appointment_id = ?', [req.params.id]);
    if (!found || (req.user.role === 'patient' && !isSelf.patient(req.user, found.patient_id))) throw notFound('Appointment not found.');
    await db.tx(async (t) => {
      await lockBookableDoctor(t, found.doctor_id);
      const a = await t.one('SELECT status, slot_id, reason FROM appointments WHERE appointment_id = ? FOR UPDATE', [req.params.id]);
      if (!['PENDING', 'APPROVED'].includes(a.status)) throw badRequest(`A ${a.status.toLowerCase()} appointment cannot be rescheduled.`);
      await releaseSlot(t, a.slot_id);
      const slotId = await reserveTime(t, found.doctor_id, input.appointmentDateTime, req.params.id);
      await t.query("UPDATE appointments SET appointment_date_time = ?, reason = ?, slot_id = ?, status = 'PENDING', updated_at = NOW() WHERE appointment_id = ?",
        [input.appointmentDateTime.sql, input.reason ?? a.reason, slotId, req.params.id]);
    });
    const { p_user, d_user, p_first, p_last } = await db.one(`${SELECT} WHERE a.appointment_id = ?`, [req.params.id]);
    const when = spoken(input.appointmentDateTime);
    await notify(d_user, `Patient ${p_first} ${p_last} has requested to reschedule an appointment for ${when}`, 'APPOINTMENT_RESCHEDULE_REQUEST');
    if (req.user.role === 'admin') {
      await notify(p_user, `Your appointment was moved to ${when} by an administrator and awaits confirmation.`, 'APPOINTMENT_RESCHEDULE_REQUEST');
      await audit(req, 'RESCHEDULE_APPOINTMENT', 'appointment', req.params.id);
      return res.json({ message: 'Moved. The doctor has been asked to confirm.' });
    }
    res.json(await one(req.params.id));
  });

  // Doctors accept or reject pending requests; patients cancel their own.
  r.put('/:id/status', requireRole('patient', 'doctor'), async (req, res) => {
    const { status } = parse(z.object({ status: z.string().toUpperCase().pipe(z.enum(['APPROVED', 'REJECTED', 'CANCELLED'])) }), req.body);
    const allowed = req.user.role === 'doctor'
      ? { PENDING: ['APPROVED', 'REJECTED'] }
      : { PENDING: ['CANCELLED'], APPROVED: ['CANCELLED'] };
    await db.tx(async (t) => {
      const a = await t.one('SELECT status, slot_id, patient_id, doctor_id FROM appointments WHERE appointment_id = ? FOR UPDATE', [req.params.id]);
      if (!a || !isParticipant(req.user, a)) throw notFound('Appointment not found.');
      if (!allowed[a.status]?.includes(status)) throw badRequest(`This appointment is ${a.status.toLowerCase()} and cannot be ${status.toLowerCase()}.`);
      await t.query('UPDATE appointments SET status = ?, updated_at = NOW() WHERE appointment_id = ?', [status, req.params.id]);
      if (status !== 'APPROVED') {
        await releaseSlot(t, a.slot_id);
        // Detach the slot: someone else may book it now, and a later change here must not free theirs.
        await t.query('UPDATE appointments SET slot_id = NULL WHERE appointment_id = ?', [req.params.id]);
      }
    });
    const a = await db.one(`${SELECT} WHERE a.appointment_id = ?`, [req.params.id]);
    const doctorName = `Dr. ${a.d_first} ${a.d_last}`;
    const patientName = `${a.p_first} ${a.p_last}`;
    await notifyAdmins(`Appointment ${status}: ${patientName} with ${doctorName}`, `APPOINTMENT_${status}`);
    if (status === 'CANCELLED') {
      await notify(a.d_user, `${patientName} cancelled the appointment on ${a.appointment_date_time.slice(0, 16)}.`, 'APPOINTMENT_CANCELLED');
    } else {
      await notify(a.p_user, status === 'APPROVED'
        ? `Your appointment with ${doctorName} has been CONFIRMED.` : `Your appointment with ${doctorName} was REJECTED.`, `APPOINTMENT_${status}`);
    }
    if (status === 'APPROVED') {
      const { email } = await db.one('SELECT email FROM users WHERE user_id = ?', [a.p_user]);
      sendMailInBackground(email, 'Your Appointment has been Confirmed', {
        heading: 'Your appointment has been confirmed',
        paragraphs: [`${doctorName} will see you on ${a.appointment_date_time.slice(0, 16)}.`],
      });
    }
    res.json(await one(req.params.id));
  });

  return r;
}
