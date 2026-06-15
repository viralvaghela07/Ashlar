import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { db, bool, iso } from '../db.js';
import { audit, auditPatientAccess } from '../lib/audit.js';
import { decryptText, encryptText } from '../lib/crypto.js';
import { discardUpload, fileUrl, storeUpload, uploadSingle } from '../lib/files.js';
import { assertCanViewPatient, isSelf, isTreating, requireAuth, requireRole } from '../lib/guards.js';
import { badRequest, date, forbidden, notFound, optNumber, optText, optional, parse, text, uuid } from '../lib/http.js';
import { notify } from '../lib/notifications.js';

const conditionDto = (c) => ({
  conditionId: c.condition_id, patientId: c.patient_id, conditionName: c.condition_name, diagnosedDate: c.diagnosed_date, status: c.status, notes: c.notes,
});
const maskAadhaar = (stored, v = decryptText(stored, 'aadhaar')) => (v ? `XXXX XXXX ${v.replace(/\D/g, '').slice(-4)}` : null);
const recordDto = (m) => ({
  recordId: m.record_id, recordType: m.record_type, title: m.title, description: m.description, recordDate: m.record_date,
  address: m.address, maritalStatus: m.marital_status,
  aadhaarNumber: maskAadhaar(m.aadhaar_number), // encrypted at rest; only the last digits are ever sent
  insuranceDetails: m.insurance_details, birthMark: m.birth_mark, smokingStatus: m.smoking_status, alcoholConsumption: m.alcohol_consumption,
  dietPreference: m.diet_preference, physicalActivityLevel: m.physical_activity_level, sleepHours: m.sleep_hours, stressLevel: m.stress_level,
  weightKg: m.weight_kg, heightCm: m.height_cm, bmi: m.bmi, pulseRate: m.pulse_rate, bodyTemperature: m.body_temperature,
  fileUrl: fileUrl('records', m.record_id, m.file_url), verificationStatus: m.verification_status, createdAt: m.created_at,
});
const medicationDto = (m) => ({
  medicationId: m.medication_id, patientId: m.patient_id, medicationName: m.medication_name, dosage: m.dosage, frequency: m.frequency,
  startDate: m.start_date, endDate: m.end_date, prescribedBy: m.prescribed_by, notes: m.notes, isActive: bool(m.is_active),
  documentPath: fileUrl('prescriptions', m.medication_id, m.document_path), createdAt: iso(m.created_at),
});
const qualificationDto = (q) => ({
  qualificationId: q.qualification_id, doctorId: q.doctor_id, documentName: q.document_name, documentType: q.document_type,
  documentPath: fileUrl('qualifications', q.qualification_id, q.document_path), uploadedAt: iso(q.uploaded_at), verificationStatus: q.verification_status,
});

const conditionSchema = z.object({ conditionName: text(255), diagnosedDate: optional(date), status: optText(50), notes: optText(1000) });
const recordSchema = z.object({
  recordType: text(100), title: text(255), description: optText(5000), recordDate: date, address: optText(1000), maritalStatus: optText(50),
  aadhaarNumber: optional(z.string().transform((v) => v.replace(/[\s-]/g, '')).pipe(z.string().regex(/^\d{12}$/, 'must be 12 digits'))),
  insuranceDetails: optText(255), birthMark: optText(255), smokingStatus: optText(100), alcoholConsumption: optText(100), dietPreference: optText(100),
  physicalActivityLevel: optText(100), sleepHours: optNumber(0, 24), stressLevel: optText(100), weightKg: optNumber(0, 700), heightCm: optNumber(0, 300),
  pulseRate: optNumber(0, 400), bodyTemperature: optNumber(0, 150),
});
const medicationSchema = z.object({
  patientId: uuid, medicationName: text(255), dosage: text(255), frequency: text(255), startDate: date, endDate: date, notes: optText(255),
});

/** Keeps disk and database in step: a file whose row could not be written is removed again. */
async function storeWithRow(file, kind, allowed, insert) {
  const stored = await storeUpload(file, kind, allowed);
  try {
    return (await insert(stored)).insertId;
  } catch (err) {
    await discardUpload(stored);
    throw err;
  }
}

export default function medicalRoutes(limits) {
  const r = Router();
  // This router is mounted without a prefix, so the guard is attached per section.
  for (const section of ['/medical-conditions', '/records', '/medications', '/prescriptions', '/qualifications']) r.use(section, requireAuth);

  // --- Medical conditions (kept by the patient) ---
  r.get('/medical-conditions/patient/:patientId', async (req, res) => {
    await assertCanViewPatient(req.user, req.params.patientId);
    await auditPatientAccess(req, 'VIEW_CONDITIONS', req.params.patientId);
    res.json((await db.query('SELECT * FROM medical_conditions WHERE patient_id = ?', [req.params.patientId])).map(conditionDto));
  });

  r.post('/medical-conditions', requireRole('patient'), async (req, res) => {
    const c = parse(conditionSchema, req.body);
    const id = crypto.randomUUID();
    await db.query('INSERT INTO medical_conditions (condition_id, patient_id, condition_name, diagnosed_date, status, notes) VALUES (?,?,?,?,?,?)',
      [id, req.user.patientId, c.conditionName, c.diagnosedDate ?? null, c.status ?? 'Unknown', c.notes ?? null]);
    res.status(201).json(conditionDto(await db.one('SELECT * FROM medical_conditions WHERE condition_id = ?', [id])));
  });

  r.put('/medical-conditions/:id', requireRole('patient'), async (req, res) => {
    const c = parse(conditionSchema, req.body);
    const own = [req.params.id, req.user.patientId];
    await db.query('UPDATE medical_conditions SET condition_name = ?, diagnosed_date = ?, status = ?, notes = ? WHERE condition_id = ? AND patient_id = ?',
      [c.conditionName, c.diagnosedDate ?? null, c.status ?? 'Unknown', c.notes ?? null, ...own]);
    const updated = await db.one('SELECT * FROM medical_conditions WHERE condition_id = ? AND patient_id = ?', own);
    if (!updated) throw notFound('Medical condition not found.');
    res.json(conditionDto(updated));
  });

  r.delete('/medical-conditions/:id', requireRole('patient'), async (req, res) => {
    const { affectedRows } = await db.query('DELETE FROM medical_conditions WHERE condition_id = ? AND patient_id = ?', [req.params.id, req.user.patientId]);
    if (!affectedRows) throw notFound('Medical condition not found.');
    res.status(204).end();
  });

  // --- Health records (uploaded by the patient) ---
  r.get('/records/patient/:patientId', async (req, res) => {
    await assertCanViewPatient(req.user, req.params.patientId);
    await auditPatientAccess(req, 'VIEW_RECORDS', req.params.patientId);
    res.json((await db.query('SELECT * FROM medical_records WHERE patient_id = ? ORDER BY record_date DESC', [req.params.patientId])).map(recordDto));
  });

  r.post('/records/uploads/:patientId', requireRole('patient'), limits.uploads, uploadSingle, async (req, res) => {
    if (!isSelf.patient(req.user, req.params.patientId)) throw forbidden();
    const m = parse(recordSchema, req.body);
    const bmi = m.weightKg && m.heightCm ? Math.round((m.weightKg / (m.heightCm / 100) ** 2) * 100) / 100 : null;
    const row = {
      patient_id: req.user.patientId, created_by: req.user.userId, record_type: m.recordType, title: m.title, description: m.description, record_date: m.recordDate,
      address: m.address, marital_status: m.maritalStatus, aadhaar_number: encryptText(m.aadhaarNumber, 'aadhaar'), insurance_details: m.insuranceDetails, birth_mark: m.birthMark,
      smoking_status: m.smokingStatus, alcohol_consumption: m.alcoholConsumption, diet_preference: m.dietPreference,
      physical_activity_level: m.physicalActivityLevel, sleep_hours: m.sleepHours, stress_level: m.stressLevel, weight_kg: m.weightKg, height_cm: m.heightCm, bmi,
      pulse_rate: m.pulseRate, body_temperature: m.bodyTemperature, is_archived: 0, verification_status: 'PENDING',
    };
    const columns = Object.keys(row);
    const id = await storeWithRow(req.file, 'records', ['pdf', 'jpg'], (stored) => db.query(
      `INSERT INTO medical_records (${columns.join(', ')}, file_url, created_at, updated_at) VALUES (${columns.map(() => '?').join(',')}, ?, CURDATE(), CURDATE())`,
      [...columns.map((c) => row[c] ?? null), stored]));
    res.status(201).json(recordDto(await db.one('SELECT * FROM medical_records WHERE record_id = ?', [id])));
  });

  r.delete('/records/:id', requireRole('patient'), async (req, res) => {
    const row = await db.one('SELECT file_url FROM medical_records WHERE record_id = ? AND patient_id = ?', [req.params.id, req.user.patientId]);
    if (!row) throw notFound('Record not found.');
    await db.query('DELETE FROM medical_records WHERE record_id = ? AND patient_id = ?', [req.params.id, req.user.patientId]);
    if (row.file_url?.startsWith('records/')) await discardUpload(row.file_url);
    await audit(req, 'DELETE_RECORD', 'record', req.params.id);
    res.status(204).end();
  });

  // --- Prescriptions (written by the treating doctor) ---
  r.post('/medications/uploads', requireRole('doctor'), limits.uploads, uploadSingle, async (req, res) => {
    const m = parse(medicationSchema, req.body);
    if (m.endDate < m.startDate) throw badRequest('End date cannot be before start date.');
    if (!req.user.isVerified || !await isTreating(req.user.doctorId, m.patientId)) {
      throw forbidden('You can only prescribe for patients whose appointment you accepted.');
    }
    const insert = (stored) => db.query(
      `INSERT INTO medications (patient_id, medication_name, dosage, frequency, start_date, end_date, prescribed_by, prescribed_by_doctor_id, notes, document_path, is_active, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,1,NOW())`, // the prescriber is always the signed-in doctor
      [m.patientId, m.medicationName, m.dosage, m.frequency, m.startDate, m.endDate, req.user.name, req.user.doctorId, m.notes ?? null, stored]);
    const id = req.file ? await storeWithRow(req.file, 'prescriptions', ['pdf', 'jpg'], insert) : (await insert(null)).insertId;
    const { user_id: patientUser } = await db.one('SELECT user_id FROM patients WHERE patient_id = ?', [m.patientId]);
    await notify(patientUser, `${req.user.name} added a prescription for you.`, 'PRESCRIPTION_ADDED');
    await audit(req, 'PRESCRIBE', 'patient', m.patientId);
    res.status(201).json(medicationDto(await db.one('SELECT * FROM medications WHERE medication_id = ?', [id])));
  });

  r.get('/medications/patient/:patientId', async (req, res) => {
    await assertCanViewPatient(req.user, req.params.patientId);
    await auditPatientAccess(req, 'VIEW_PRESCRIPTIONS', req.params.patientId);
    res.json((await db.query('SELECT * FROM medications WHERE patient_id = ? ORDER BY start_date DESC', [req.params.patientId])).map(medicationDto));
  });

  r.get('/prescriptions/doctor/:doctorId', async (req, res) => {
    if (!isSelf.doctor(req.user, req.params.doctorId)) throw forbidden();
    res.json((await db.query('SELECT * FROM medications WHERE prescribed_by_doctor_id = ? ORDER BY medication_id DESC', [req.params.doctorId])).map(medicationDto));
  });

  // --- Doctor qualifications ---
  r.post('/qualifications/uploads', requireRole('doctor'), limits.uploads, uploadSingle, async (req, res) => {
    const q = parse(z.object({ documentType: text(50), documentName: text(255) }), req.body);
    const id = await storeWithRow(req.file, 'qualifications', ['pdf'], (stored) => db.query(
      "INSERT INTO doctor_qualifications (doctor_id, document_name, document_path, document_type, uploaded_at, verification_status) VALUES (?,?,?,?,NOW(),'PENDING')",
      [req.user.doctorId, q.documentName, stored, q.documentType]));
    res.status(201).json(qualificationDto(await db.one('SELECT * FROM doctor_qualifications WHERE qualification_id = ?', [id])));
  });

  r.get('/qualifications/doctor/:doctorId', async (req, res) => {
    if (req.user.role !== 'admin' && !isSelf.doctor(req.user, req.params.doctorId)) throw forbidden();
    res.json((await db.query('SELECT * FROM doctor_qualifications WHERE doctor_id = ? ORDER BY qualification_id DESC', [req.params.doctorId])).map(qualificationDto));
  });

  return r;
}
