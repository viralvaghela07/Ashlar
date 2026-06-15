import crypto from 'node:crypto';
import { config } from '../config.js';
import { db, bool } from '../db.js';
import { sha256 } from './crypto.js';

const IDLE_MS = config.SESSION_IDLE_MINUTES * 60_000;
const MAX_MS = config.SESSION_MAX_HOURS * 3_600_000;
const TOUCH_MS = Math.min(60_000, IDLE_MS / 4);

// __Host- makes browsers insist on Secure, Path=/ and no Domain. It needs https, so dev uses a plain name.
export const COOKIE = config.isProduction ? '__Host-ashlar' : 'ashlar';
const cookieOptions = { httpOnly: true, secure: config.isProduction, sameSite: 'strict', path: '/' };

// Only the hash is stored: a leaked sessions table cannot be replayed.
const hashToken = sha256;

export async function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  await db.query('DELETE FROM sessions WHERE created_at < ? OR last_seen_at < ?', [now - MAX_MS, now - IDLE_MS]);
  await db.query('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at) VALUES (?,?,?,?)', [hashToken(token), userId, now, now]);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: MAX_MS });
}

export async function endSession(req, res) {
  const token = req.cookies[COOKIE];
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
  res.clearCookie(COOKIE, cookieOptions);
}

export const endAllSessions = (userId, executor = db) => executor.query('DELETE FROM sessions WHERE user_id = ?', [userId]);

export async function loadUser(userId) {
  const u = await db.one(
    `SELECT u.user_id, u.email, u.role, u.is_active, u.totp_secret IS NOT NULL AS two_factor,
            p.patient_id, p.first_name p_first, p.last_name p_last, p.profile_picture_url p_pic,
            d.professional_id, d.first_name d_first, d.last_name d_last, d.profile_picture_url d_pic, d.is_verified d_verified,
            a.admin_id, a.first_name a_first, a.last_name a_last, a.profile_picture_url a_pic
       FROM users u
       LEFT JOIN patients p ON p.user_id = u.user_id
       LEFT JOIN healthcare_professionals d ON d.user_id = u.user_id
       LEFT JOIN admins a ON a.user_id = u.user_id
      WHERE u.user_id = ?`, [userId]);
  if (!u || !bool(u.is_active)) return null;
  const role = u.role.toLowerCase();
  const prefix = { patient: 'p', doctor: 'd', admin: 'a' }[role];
  if (!prefix) return null;
  const firstName = u[`${prefix}_first`] ?? '';
  const lastName = u[`${prefix}_last`] ?? '';
  const fullName = `${firstName} ${lastName}`.trim();
  return {
    userId: u.user_id,
    email: u.email,
    role,
    firstName,
    lastName,
    name: role === 'doctor' ? `Dr. ${fullName}` : fullName,
    profilePictureUrl: u[`${prefix}_pic`] ?? null,
    patientId: role === 'patient' ? u.patient_id : null,
    doctorId: role === 'doctor' ? u.professional_id : null,
    adminId: role === 'admin' ? u.admin_id : null,
    twoFactorEnabled: Boolean(u.two_factor),
    mustSetupTwoFactor: role === 'admin' && config.requireAdmin2fa && !u.two_factor,
    isVerified: role === 'doctor' ? bool(u.d_verified) : undefined,
  };
}

/** Resolves the session cookie to req.user (or null). Never trusts ids sent by the client. */
export async function sessionMiddleware(req, res, next) {
  req.user = null;
  const token = req.cookies[COOKIE];
  if (typeof token !== 'string' || token.length !== 43) return next();
  const tokenHash = hashToken(token);
  const session = await db.one('SELECT user_id, created_at, last_seen_at FROM sessions WHERE token_hash = ?', [tokenHash]);
  const now = Date.now();
  if (!session) return next();
  if (now - session.created_at > MAX_MS || now - session.last_seen_at > IDLE_MS) {
    await endSession(req, res);
    return next();
  }
  req.user = await loadUser(session.user_id);
  // Background polling must not keep an unattended screen signed in forever.
  if (req.user && !req.get('x-background') && now - session.last_seen_at > TOUCH_MS) {
    await db.query('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', [now, tokenHash]);
  }
  next();
}
