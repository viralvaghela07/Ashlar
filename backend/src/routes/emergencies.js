import { Router } from 'express';
import { z } from 'zod';
import { db, iso, placeholders } from '../db.js';
import { isSelf, requireAuth, requireRole } from '../lib/guards.js';
import { badRequest, dateTime, forbidden, notFound, optText, parse, text, uuid } from '../lib/http.js';
import { notify, notifyAdmins } from '../lib/notifications.js';
import { lockBookableDoctor } from '../lib/scheduling.js';

const SELECT = `
  SELECT e.*, p.first_name p_first, p.last_name p_last, p.user_id p_user,
         d.first_name d_first, d.last_name d_last, d.consultation_fee, d.user_id d_user
    FROM emergency_requests e
    JOIN patients p ON p.patient_id = e.patient_id
    JOIN healthcare_professionals d ON d.professional_id = e.doctor_id`;

export async function listEmergencies(where = '1 = 1', params = []) {
  const rows = await db.query(`${SELECT} WHERE ${where} ORDER BY e.request_date_time DESC`, params);
  if (!rows.length) return [];
  const ids = rows.map((e) => e.request_id);
  const reviews = await db.query(`SELECT * FROM reviews WHERE emergency_request_id IN (${placeholders(ids)})`, ids);
  const byId = new Map(reviews.map((v) => [v.emergency_request_id, v]));
  return rows.map((e) => {
    const review = byId.get(e.request_id);
    return {
      requestId: e.request_id, patientId: e.patient_id, patientName: `${e.p_first} ${e.p_last}`,
      patient: { patientId: e.patient_id, firstName: e.p_first, lastName: e.p_last },
      doctorId: e.doctor_id, doctorName: `Dr. ${e.d_first} ${e.d_last}`,
      conditionDescription: e.condition_description, urgencyLevel: e.urgency_level, currentLocation: e.current_location,
      requestDateTime: iso(e.request_date_time), status: e.status, consultationFee: e.consultation_fee ?? 500,
      review: review ? { reviewId: review.review_id, rating: review.rating, feedback: review.feedback, createdAt: iso(review.created_at) } : null,
    };
  });
}

const createSchema = z.object({
  doctorId: uuid,
  conditionDescription: text(2000),
  // The form sends labels such as "HIGH - Immediate attention needed"
  urgencyLevel: z.string().transform((v) => v.trim().toUpperCase().match(/^(HIGH|MEDIUM|LOW)\b/)?.[1]).pipe(z.enum(['HIGH', 'MEDIUM', 'LOW'])),
  currentLocation: optText(255),
  requestDateTime: dateTime,
});

export default function emergencyRoutes() {
  const r = Router();
  r.use(requireAuth);

  r.post('/create', requireRole('patient'), async (req, res) => {
    const input = parse(createSchema, req.body);
    const { past } = await db.one('SELECT ? < NOW() - INTERVAL 1 HOUR AS past', [input.requestDateTime.sql]);
    if (past) throw badRequest('Please choose a current or future time.');
    const { doctor, id } = await db.tx(async (t) => {
      const found = await lockBookableDoctor(t, input.doctorId);
      const result = await t.query(
        `INSERT INTO emergency_requests (patient_id, doctor_id, condition_description, urgency_level, current_location, request_date_time, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,'PENDING',NOW(),NOW())`,
        [req.user.patientId, input.doctorId, input.conditionDescription, input.urgencyLevel, input.currentLocation ?? null, input.requestDateTime.sql]);
      return { doctor: found, id: result.insertId };
    });
    await notifyAdmins(`New Emergency Request (${input.urgencyLevel}) from ${req.user.name} for Dr. ${doctor.first_name} ${doctor.last_name}`, 'NEW_EMERGENCY_REQUEST');
    await notify(doctor.user_id, `New emergency request from ${req.user.name}`, 'EMERGENCY_REQUEST');
    res.status(201).json((await listEmergencies('e.request_id = ?', [id]))[0]);
  });

  r.get('/patient/:patientId', async (req, res) => {
    if (!isSelf.patient(req.user, req.params.patientId)) throw forbidden();
    res.json(await listEmergencies('e.patient_id = ?', [req.params.patientId]));
  });

  r.get('/doctor/:doctorId', async (req, res) => {
    if (!isSelf.doctor(req.user, req.params.doctorId)) throw forbidden();
    res.json(await listEmergencies('e.doctor_id = ?', [req.params.doctorId]));
  });

  r.put('/:id/status', requireRole('doctor'), async (req, res) => {
    const { status } = parse(z.object({ status: z.enum(['APPROVED', 'REJECTED']) }), req.body);
    const { affectedRows } = await db.query(
      "UPDATE emergency_requests SET status = ?, updated_at = NOW() WHERE request_id = ? AND doctor_id = ? AND status = 'PENDING'",
      [status, req.params.id, req.user.doctorId]);
    if (!affectedRows) throw notFound('No pending request found.');
    const e = await db.one(`${SELECT} WHERE e.request_id = ?`, [req.params.id]);
    await notify(e.p_user, `Your emergency request has been ${status.toLowerCase()} by ${req.user.name}`, `EMERGENCY_${status}`);
    res.json((await listEmergencies('e.request_id = ?', [req.params.id]))[0]);
  });

  return r;
}
