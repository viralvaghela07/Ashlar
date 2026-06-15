import { db } from '../db.js';

/** Who touched which sensitive record, when. Stores ids only, never medical content. */
export async function audit(req, action, targetType = null, targetId = null, userId = req.user?.userId ?? null) {
  await db.query(
    'INSERT INTO audit_logs (user_id, role, action, target_type, target_id, ip, created_at) VALUES (?,?,?,?,?,?,NOW())',
    [userId, req.user?.role ?? null, action, targetType, targetId === null ? null : String(targetId), req.clientIp ?? null]);
}

/** Someone other than the patient opened the patient's data. */
export async function auditPatientAccess(req, action, patientId) {
  if (req.user.role !== 'patient') await audit(req, action, 'patient', patientId);
}
