import { config } from '../config.js';
import { db } from '../db.js';
import { HttpError, forbidden } from './http.js';

export function requireAuth(req, res, next) {
  if (!req.user) throw new HttpError(401, 'Please sign in to continue.');
  next();
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) throw new HttpError(401, 'Please sign in to continue.');
  if (!roles.includes(req.user.role)) throw forbidden();
  next();
};

/**
 * CSRF: on top of the SameSite=Strict cookie, state-changing requests must come from our origin and
 * carry a custom header, which a cross-site form cannot send and a cross-site fetch cannot send
 * without a CORS preflight (this API never approves one).
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if ((origin && origin !== config.APP_ORIGIN) || req.get('x-requested-with') !== 'ashlar') {
    throw forbidden('Request blocked: it did not come from the Ashlar app.');
  }
  next();
}

export const isSelf = {
  patient: (user, id) => user.role === 'patient' && Boolean(id) && user.patientId === id,
  doctor: (user, id) => user.role === 'doctor' && Boolean(id) && user.doctorId === id,
};

/** The doctor is treating this patient: an accepted appointment or emergency exists. */
export async function isTreating(doctorId, patientId) {
  const row = await db.one(
    `SELECT EXISTS(SELECT 1 FROM appointments WHERE doctor_id = ? AND patient_id = ? AND status IN ('APPROVED','COMPLETED'))
         OR EXISTS(SELECT 1 FROM emergency_requests WHERE doctor_id = ? AND patient_id = ? AND status IN ('APPROVED','COMPLETED')) AS ok`,
    [doctorId, patientId, doctorId, patientId]);
  return Boolean(row.ok);
}

export async function hasConsent(doctorId, patientId) {
  return Boolean(await db.one(
    "SELECT id FROM consent_request WHERE doctor_id = ? AND patient_id = ? AND status = 'APPROVED' LIMIT 1", [doctorId, patientId]));
}

/** Medical data is visible to the patient and to a verified doctor the patient approved. Administrators run accounts, they do not read records. */
export async function assertCanViewPatient(user, patientId) {
  if (isSelf.patient(user, patientId)) return;
  if (user.role === 'doctor' && user.isVerified && await hasConsent(user.doctorId, patientId)) return;
  throw forbidden(user.role === 'doctor' ? 'Access denied. You need patient consent to view their records.' : undefined);
}

/** Admin accounts control who is trusted, so in production they can do nothing until a second factor is set up. */
export function adminTwoFactorGuard(req, res, next) {
  if (req.user?.mustSetupTwoFactor && !req.path.startsWith('/auth/')) {
    throw forbidden('Set up two-factor authentication to continue.');
  }
  next();
}
