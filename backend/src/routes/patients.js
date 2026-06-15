import { Router } from 'express';
import { z } from 'zod';
import { db, iso } from '../db.js';
import { audit, auditPatientAccess } from '../lib/audit.js';
import { decryptText } from '../lib/crypto.js';
import { assertCanViewPatient, isSelf, requireAuth } from '../lib/guards.js';
import { date, forbidden, imageUrl, notFound, optText, optional, parse, phone, text } from '../lib/http.js';

const toDto = (p) => ({
  patientId: p.patient_id, userId: p.user_id, email: p.email,
  firstName: p.first_name, lastName: p.last_name, dateOfBirth: p.date_of_birth, gender: p.gender, bloodGroup: p.blood_group,
  phone: p.phone, emergencyContactName: p.emergency_contact_name, emergencyContactPhone: p.emergency_contact_phone,
  address: p.address, city: p.city, state: p.state, country: p.country, postalCode: p.postal_code,
  profilePictureUrl: p.profile_picture_url, createdAt: iso(p.created_at), updatedAt: iso(p.updated_at),
});
const find = (id) => db.one('SELECT p.*, u.email FROM patients p LEFT JOIN users u ON u.user_id = p.user_id WHERE p.patient_id = ?', [id]);

const COLUMNS = {
  firstName: 'first_name', lastName: 'last_name', dateOfBirth: 'date_of_birth', gender: 'gender', bloodGroup: 'blood_group',
  phone: 'phone', emergencyContactName: 'emergency_contact_name', emergencyContactPhone: 'emergency_contact_phone',
  address: 'address', city: 'city', state: 'state', country: 'country', postalCode: 'postal_code', profilePictureUrl: 'profile_picture_url',
};
const updateSchema = z.object({
  firstName: text(100), lastName: text(100), dateOfBirth: optional(date), gender: optText(30), bloodGroup: optText(10), phone: optional(phone),
  emergencyContactName: optText(200), emergencyContactPhone: optional(phone),
  address: optText(255), city: optText(100), state: optText(100), country: optText(100), postalCode: optText(20),
  profilePictureUrl: optional(imageUrl(255)),
}).partial();

export default function patientRoutes() {
  const r = Router();
  r.use(requireAuth);

  r.get('/:id', async (req, res) => {
    await assertCanViewPatient(req.user, req.params.id);
    const patient = await find(req.params.id);
    if (!patient) throw notFound('Patient not found.');
    await auditPatientAccess(req, 'VIEW_PROFILE', req.params.id);
    res.json(toDto(patient));
  });

  r.put('/:id', async (req, res) => {
    if (!isSelf.patient(req.user, req.params.id)) throw forbidden();
    const input = parse(updateSchema, req.body);
    const fields = Object.keys(COLUMNS).filter((f) => input[f] !== undefined);
    if (fields.length) {
      await db.query(`UPDATE patients SET ${fields.map((f) => `${COLUMNS[f]} = ?`).join(', ')}, updated_at = NOW() WHERE patient_id = ?`,
        [...fields.map((f) => input[f]), req.params.id]);
    }
    res.json(toDto(await find(req.params.id)));
  });

  // Everything the patient has stored, in one file they can keep or take elsewhere.
  r.get('/:id/export', async (req, res) => {
    if (!isSelf.patient(req.user, req.params.id)) throw forbidden();
    const all = (sql) => db.query(sql, [req.params.id]);
    const [conditions, records, prescriptions, appointments, urgentRequests] = await Promise.all([
      all('SELECT condition_name, diagnosed_date, status, notes FROM medical_conditions WHERE patient_id = ?'),
      all('SELECT * FROM medical_records WHERE patient_id = ?'),
      all('SELECT medication_name, dosage, frequency, start_date, end_date, prescribed_by, notes FROM medications WHERE patient_id = ?'),
      all('SELECT a.appointment_date_time, a.reason, a.status, d.first_name doctor_first_name, d.last_name doctor_last_name FROM appointments a JOIN healthcare_professionals d ON d.professional_id = a.doctor_id WHERE a.patient_id = ?'),
      all('SELECT request_date_time, condition_description, urgency_level, status FROM emergency_requests WHERE patient_id = ?'),
    ]);
    await audit(req, 'EXPORT_DATA', 'patient', req.params.id);
    res.set('Content-Disposition', 'attachment; filename="ashlar-my-data.json"').json({
      exportedAt: new Date().toISOString(), note: 'Uploaded documents are not inside this file. Download them from Records.',
      profile: toDto(await find(req.params.id)), conditions, prescriptions, appointments, urgentRequests,
      records: records.map(({ file_url, created_by, patient_id, aadhaar_number, ...rest }) => ({ ...rest, aadhaar_number: decryptText(aadhaar_number, 'aadhaar') })),
    });
  });

  return r;
}
