import crypto from 'node:crypto';
import { db } from '../db.js';
import { sha256 } from './crypto.js';
import { notify } from './notifications.js';
import { releaseSlot } from './scheduling.js';
import { endAllSessions } from './sessions.js';

const RESET_MS = 30 * 60_000;

export async function issueResetToken(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await db.query('DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?', [userId, Date.now()]);
  await db.query('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?,?,?)', [sha256(token), userId, Date.now() + RESET_MS]);
  return token;
}

/**
 * Sign-in stops at once, doctors lose access to the records, and whoever was expecting a visit is told.
 * Past visits and prescriptions stay: they are part of the other side's medical history too.
 */
export async function closeAccount({ userId, patientId, doctorId }) {
  const [column, id] = patientId ? ['patient_id', patientId] : ['doctor_id', doctorId];
  const open = await db.tx(async (t) => {
    const visits = await t.query(
      `SELECT a.appointment_id, a.slot_id, a.appointment_date_time, p.user_id p_user, d.user_id d_user
         FROM appointments a JOIN patients p ON p.patient_id = a.patient_id JOIN healthcare_professionals d ON d.professional_id = a.doctor_id
        WHERE a.${column} = ? AND a.status IN ('PENDING','APPROVED') AND a.appointment_date_time > NOW() FOR UPDATE`, [id]);
    for (const v of visits) {
      await t.query("UPDATE appointments SET status = 'CANCELLED', slot_id = NULL, updated_at = NOW() WHERE appointment_id = ?", [v.appointment_id]);
      await releaseSlot(t, v.slot_id);
    }
    await t.query(`UPDATE emergency_requests SET status = 'REJECTED', updated_at = NOW() WHERE ${column} = ? AND status = 'PENDING'`, [id]);
    await t.query(`UPDATE consent_request SET status = 'REJECTED', updated_at = NOW() WHERE ${column} = ? AND status <> 'REJECTED'`, [id]);
    await t.query('UPDATE users SET is_active = 0, updated_at = NOW() WHERE user_id = ?', [userId]);
    await endAllSessions(userId, t);
    return visits;
  });
  for (const v of open) {
    await notify(patientId ? v.d_user : v.p_user, `The visit on ${v.appointment_date_time.slice(0, 16)} was cancelled because the account was closed.`, 'APPOINTMENT_CANCELLED');
  }
}
