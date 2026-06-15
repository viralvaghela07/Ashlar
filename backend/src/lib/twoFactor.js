import crypto from 'node:crypto';
import { db } from '../db.js';
import { decryptText, encryptText, safeEqual, sha256 } from './crypto.js';
import { HttpError } from './http.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30_000;
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60_000;

export const newSecret = () => [...crypto.randomBytes(32)].map((b) => ALPHABET[b & 31]).join(''); // 160 bits
const seal = (secret, userId) => encryptText(secret, `totp:${userId}`);
const open = (stored, userId) => decryptText(stored, `totp:${userId}`);

function fromBase32(text) {
  const bits = [...text].map((c) => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}

/** RFC 6238 code (SHA-1, 6 digits, 30 seconds: what authenticator apps use). */
export function totp(secret, step = Math.floor(Date.now() / STEP_MS)) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = mac[19] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The matching time step, allowing one step of clock drift either way. */
function matchingStep(secret, code) {
  const now = Math.floor(Date.now() / STEP_MS);
  return [now, now - 1, now + 1].find((step) => safeEqual(totp(secret, step), code)) ?? null;
}

export const otpauthUrl = (secret, email) =>
  `otpauth://totp/${encodeURIComponent(`Ashlar:${email}`)}?secret=${secret}&issuer=Ashlar`;

export async function beginSetup(userId) {
  const secret = newSecret();
  await db.query('UPDATE users SET totp_pending = ? WHERE user_id = ?', [seal(secret, userId), userId]);
  return secret;
}

/** Switches 2FA on once the user proves their app works. Returns one-time recovery codes. */
export async function finishSetup(userId, code) {
  const u = await db.one('SELECT totp_pending FROM users WHERE user_id = ?', [userId]);
  const step = u.totp_pending ? matchingStep(open(u.totp_pending, userId), code) : null;
  if (step === null) throw new HttpError(400, 'That code is not correct. Check the time on your phone and try again.');
  const recovery = Array.from({ length: 8 }, () => crypto.randomBytes(8).toString('hex').match(/.{4}/g).join('-'));
  await db.query(
    'UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_last_step = ?, totp_recovery = ?, totp_failures = 0, totp_locked_until = 0 WHERE user_id = ?',
    [step, JSON.stringify(recovery.map(sha256)), userId]);
  return recovery;
}

export const disable = (userId) => db.query(
  'UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_recovery = NULL, totp_last_step = NULL WHERE user_id = ?', [userId]);

/** Accepts a current code or an unused recovery code; each works once. Five misses lock codes for 15 minutes. */
export async function verifySecondFactor(userId, input) {
  const code = input.trim().toLowerCase();
  const result = await db.tx(async (t) => {
    const u = await t.one('SELECT totp_secret, totp_last_step, totp_recovery, totp_failures, totp_locked_until FROM users WHERE user_id = ? FOR UPDATE', [userId]);
    if (!u.totp_secret) return 'ok';
    if (u.totp_locked_until > Date.now()) return 'locked';
    const step = /^\d{6}$/.test(code) ? matchingStep(open(u.totp_secret, userId), code) : null;
    if (step !== null && step > (u.totp_last_step ?? 0)) {
      await t.query('UPDATE users SET totp_last_step = ?, totp_failures = 0 WHERE user_id = ?', [step, userId]);
      return 'ok';
    }
    const recovery = JSON.parse(u.totp_recovery ?? '[]');
    const left = recovery.filter((hash) => hash !== sha256(code));
    if (left.length < recovery.length) {
      await t.query('UPDATE users SET totp_recovery = ?, totp_failures = 0 WHERE user_id = ?', [JSON.stringify(left), userId]);
      return 'ok';
    }
    const failures = u.totp_failures + 1;
    const lock = failures >= MAX_FAILURES;
    await t.query('UPDATE users SET totp_failures = ?, totp_locked_until = ? WHERE user_id = ?', [lock ? 0 : failures, lock ? Date.now() + LOCK_MS : 0, userId]);
    return 'wrong';
  });
  if (result === 'locked') throw new HttpError(429, 'Too many incorrect codes. Please wait 15 minutes.');
  if (result === 'wrong') throw new HttpError(401, 'That authentication code is not correct.');
}
