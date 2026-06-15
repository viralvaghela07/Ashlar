import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db, iso } from '../db.js';
import { isSelf, requireAuth, requireRole } from '../lib/guards.js';
import { badRequest, conflict, forbidden, intId, notFound, optText, optional, parse, uuid } from '../lib/http.js';

const SELECT = 'SELECT r.*, p.first_name, p.last_name FROM reviews r JOIN patients p ON p.patient_id = r.patient_id';
const toDto = (named) => (v) => ({
  reviewId: v.review_id, doctorId: v.doctor_id, rating: v.rating, feedback: v.feedback, createdAt: iso(v.created_at),
  ...(named
    ? { patientName: `${v.first_name} ${v.last_name}`, patient: { patientId: v.patient_id, firstName: v.first_name, lastName: v.last_name } }
    : { patientName: 'Verified patient' }),
});
const schema = z.object({
  appointmentId: optional(uuid), requestId: optional(intId), rating: z.coerce.number().int().min(1).max(5), feedbackText: optText(2000),
});

export default function reviewRoutes() {
  const r = Router();
  r.post('/', requireRole('patient'), async (req, res) => {
    const input = parse(schema, req.body);
    if (!input.appointmentId === !input.requestId) throw badRequest('Either appointmentId or requestId must be provided.');
    // Who is being reviewed comes from the visit itself, and it must be this patient's own finished visit.
    const visit = input.appointmentId
      ? await db.one("SELECT doctor_id, status = 'COMPLETED' OR (status = 'APPROVED' AND appointment_date_time < NOW()) AS done FROM appointments WHERE appointment_id = ? AND patient_id = ?", [input.appointmentId, req.user.patientId])
      : await db.one("SELECT doctor_id, status = 'COMPLETED' OR (status = 'APPROVED' AND request_date_time < NOW()) AS done FROM emergency_requests WHERE request_id = ? AND patient_id = ?", [input.requestId, req.user.patientId]);
    if (!visit) throw notFound('Appointment not found.');
    if (!visit.done) throw badRequest('You can leave feedback once the appointment is completed.');
    const id = crypto.randomUUID();
    try {
      await db.query('INSERT INTO reviews (review_id, appointment_id, emergency_request_id, patient_id, doctor_id, rating, feedback, created_at) VALUES (?,?,?,?,?,?,?,NOW())',
        [id, input.appointmentId ?? null, input.requestId ?? null, req.user.patientId, visit.doctor_id, input.rating, input.feedbackText ?? null]);
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw conflict('You have already reviewed this appointment.');
      throw err;
    }
    res.status(201).json(toDto(true)(await db.one(`${SELECT} WHERE r.review_id = ?`, [id])));
  });

  r.get('/doctor/:doctorId', async (req, res) => {
    const named = Boolean(req.user) && isSelf.doctor(req.user, req.params.doctorId);
    res.json((await db.query(`${SELECT} WHERE r.doctor_id = ? ORDER BY r.created_at DESC`, [req.params.doctorId])).map(toDto(named)));
  });

  r.get('/patient/:patientId', requireAuth, async (req, res) => {
    if (req.user.role !== 'admin' && !isSelf.patient(req.user, req.params.patientId)) throw forbidden();
    res.json((await db.query(`${SELECT} WHERE r.patient_id = ? ORDER BY r.created_at DESC`, [req.params.patientId])).map(toDto(true)));
  });

  return r;
}
