import { Router } from 'express';
import { z } from 'zod';
import { db, iso } from '../db.js';
import { audit } from '../lib/audit.js';
import { isSelf, requireAuth, requireRole } from '../lib/guards.js';
import { conflict, forbidden, intId, notFound, optional, parse, uuid } from '../lib/http.js';
import { notify } from '../lib/notifications.js';

const SELECT = `
  SELECT c.*, d.first_name d_first, d.last_name d_last, d.user_id d_user, p.first_name p_first, p.last_name p_last, p.user_id p_user
    FROM consent_request c
    JOIN healthcare_professionals d ON d.professional_id = c.doctor_id
    JOIN patients p ON p.patient_id = c.patient_id`;
const toDto = (c) => ({
  id: c.id, doctorId: c.doctor_id, doctorName: `${c.d_first} ${c.d_last}`, patientId: c.patient_id, patientName: `${c.p_first} ${c.p_last}`,
  appointmentId: c.appointment_id, emergencyRequestId: c.emergency_request_id, status: c.status, createdAt: iso(c.created_at), updatedAt: iso(c.updated_at),
});

const target = z.object({ patientId: uuid, appointmentId: optional(uuid), emergencyRequestId: optional(intId) });

/** Consent is asked per appointment or per emergency. */
function scope(input) {
  if (input.emergencyRequestId) return { sql: 'AND emergency_request_id = ?', params: [input.emergencyRequestId] };
  if (input.appointmentId) return { sql: 'AND appointment_id = ?', params: [input.appointmentId] };
  return { sql: '', params: [] };
}
const findWithStatus = (doctorId, input, status) => {
  const s = scope(input);
  return db.one(`SELECT id FROM consent_request WHERE doctor_id = ? AND patient_id = ? AND status = ? ${s.sql} LIMIT 1`,
    [doctorId, input.patientId, status, ...s.params]);
};

export default function consentRoutes() {
  const r = Router();
  r.use(requireAuth);

  r.post('/', requireRole('doctor'), async (req, res) => {
    const input = parse(target, req.body);
    const { doctorId } = req.user;
    if (!req.user.isVerified) throw forbidden('Your account must be verified before you can request patient records.');

    // A doctor can only ask patients who came to them, and only for that visit.
    const visit = input.emergencyRequestId
      ? await db.one("SELECT 1 FROM emergency_requests WHERE request_id = ? AND doctor_id = ? AND patient_id = ? AND status <> 'REJECTED'", [input.emergencyRequestId, doctorId, input.patientId])
      : input.appointmentId
        ? await db.one("SELECT 1 FROM appointments WHERE appointment_id = ? AND doctor_id = ? AND patient_id = ? AND status NOT IN ('REJECTED','CANCELLED')", [input.appointmentId, doctorId, input.patientId])
        : null;
    if (!visit) throw forbidden('You can only request records for your own appointments.');

    const approved = await findWithStatus(doctorId, input, 'APPROVED');
    if (approved) return res.json(toDto(await db.one(`${SELECT} WHERE c.id = ?`, [approved.id])));
    if (await findWithStatus(doctorId, input, 'PENDING')) throw conflict('Request is already pending approval.');

    const { insertId } = await db.query(
      `INSERT INTO consent_request (doctor_id, patient_id, appointment_id, emergency_request_id, status, created_at, updated_at)
       VALUES (?,?,?,?,'PENDING',NOW(),NOW())`,
      [doctorId, input.patientId, input.emergencyRequestId ? null : input.appointmentId, input.emergencyRequestId ?? null]);
    const created = await db.one(`${SELECT} WHERE c.id = ?`, [insertId]);
    await notify(created.p_user, `${req.user.name} has requested access to your medical records for your ${input.emergencyRequestId ? 'emergency request' : 'appointment'}.`, 'CONSENT_REQUEST');
    res.status(201).json(toDto(created));
  });

  // Only the patient decides. An approval can be withdrawn by sending REJECTED later.
  r.put('/:id', requireRole('patient'), async (req, res) => {
    const { status } = parse(z.object({ status: z.string().toUpperCase().pipe(z.enum(['APPROVED', 'REJECTED'])) }), req.body);
    const from = status === 'APPROVED' ? ['PENDING'] : ['PENDING', 'APPROVED'];
    const { affectedRows } = await db.query(
      `UPDATE consent_request SET status = ?, updated_at = NOW() WHERE id = ? AND patient_id = ? AND status IN (${from.map(() => '?')})`,
      [status, req.params.id, req.user.patientId, ...from]);
    if (!affectedRows) throw notFound('No open request found.');
    const c = await db.one(`${SELECT} WHERE c.id = ?`, [req.params.id]);
    await audit(req, `CONSENT_${status}`, 'doctor', c.doctor_id);
    await db.query("UPDATE notifications SET is_read = 1 WHERE user_id = ? AND notification_type = 'CONSENT_REQUEST' AND message LIKE ?", [req.user.userId, `Dr. ${c.d_first} ${c.d_last} %`]);
    await notify(c.d_user, `Patient ${c.p_first} ${c.p_last} has ${status.toLowerCase()} your request to access their records.`, 'CONSENT_RESPONSE');
    res.json(toDto(c));
  });

  r.get('/status', requireRole('doctor'), async (req, res) => {
    const input = parse(target, req.query);
    res.json({
      hasPermission: Boolean(await findWithStatus(req.user.doctorId, input, 'APPROVED')),
      hasPendingRequest: Boolean(await findWithStatus(req.user.doctorId, input, 'PENDING')),
    });
  });

  r.get('/pending', requireRole('patient'), async (req, res) => {
    if (req.query.patientId && !isSelf.patient(req.user, req.query.patientId)) throw forbidden();
    const rows = await db.query(`${SELECT} WHERE c.patient_id = ? AND c.status = 'PENDING' ORDER BY c.id DESC`, [req.user.patientId]);
    res.json(rows.map(toDto));
  });

  r.get('/mine', requireRole('doctor'), async (req, res) => {
    const rows = await db.query(`${SELECT} WHERE c.doctor_id = ? ORDER BY c.id DESC`, [req.user.doctorId]);
    res.json(rows.map(toDto));
  });

  // Doctors who can currently open the patient's records.
  r.get('/approved', requireRole('patient'), async (req, res) => {
    const rows = await db.query(`${SELECT} WHERE c.patient_id = ? AND c.status = 'APPROVED' ORDER BY c.id DESC`, [req.user.patientId]);
    res.json(rows.map(toDto));
  });

  return r;
}
