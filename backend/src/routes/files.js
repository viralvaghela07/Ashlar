import { Router } from 'express';
import { db } from '../db.js';
import { auditPatientAccess } from '../lib/audit.js';
import { sendStored } from '../lib/files.js';
import { assertCanViewPatient, isSelf, requireAuth } from '../lib/guards.js';
import { intId, notFound, parse } from '../lib/http.js';

const patientFile = (table, idColumn, pathColumn) => async (req, id) => {
  const row = await db.one(`SELECT patient_id, ${pathColumn} AS path${table === 'medications' ? ', prescribed_by_doctor_id AS author' : ''} FROM ${table} WHERE ${idColumn} = ?`, [id]);
  if (!row) return null;
  // Doctors can always reopen a prescription they wrote themselves.
  if (!isSelf.doctor(req.user, row.author)) await assertCanViewPatient(req.user, row.patient_id);
  await auditPatientAccess(req, 'OPEN_DOCUMENT', row.patient_id);
  return row.path;
};
const KINDS = {
  records: patientFile('medical_records', 'record_id', 'file_url'),
  prescriptions: patientFile('medications', 'medication_id', 'document_path'),
  qualifications: async (req, id) => {
    const row = await db.one('SELECT doctor_id, document_path FROM doctor_qualifications WHERE qualification_id = ?', [id]);
    return row && (req.user.role === 'admin' || isSelf.doctor(req.user, row.doctor_id)) ? row.document_path : null;
  },
};

export default function fileRoutes() {
  const r = Router();
  // The last segment only gives the browser a friendly name.
  r.get('/:kind/:id/:name', requireAuth, async (req, res) => {
    const resolve = Object.hasOwn(KINDS, req.params.kind) && KINDS[req.params.kind];
    if (!resolve) throw notFound();
    let stored;
    try {
      stored = await resolve(req, parse(intId, req.params.id));
    } catch (err) {
      // Ids are sequential: "exists but not yours" must look like "does not exist".
      if (err.status === 403) throw notFound('Document not found.');
      throw err;
    }
    if (!stored) throw notFound('Document not found.');
    await sendStored(res, stored, req.params.kind);
  });
  return r;
}
