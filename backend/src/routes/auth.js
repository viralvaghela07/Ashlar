import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { db, bool } from '../db.js';
import { closeAccount, issueResetToken } from '../lib/accounts.js';
import { audit } from '../lib/audit.js';
import { sha256 } from '../lib/crypto.js';
import { requireAuth } from '../lib/guards.js';
import { HttpError, conflict, date, email, forbidden, imageUrl, optNumber, optText, optional, parse, phone, text } from '../lib/http.js';
import { mailEnabled, sendMailInBackground } from '../lib/mail.js';
import { notifyAdmins } from '../lib/notifications.js';
import { hashPassword, needsRehash, newPassword, verifyPassword } from '../lib/passwords.js';
import { beginSetup, disable, finishSetup, otpauthUrl, verifySecondFactor } from '../lib/twoFactor.js';
import { endAllSessions, endSession, loadUser, startSession } from '../lib/sessions.js';

const loginSchema = z.object({
  email,
  password: z.string().min(1).max(1000),
  role: z.enum(['patient', 'doctor', 'admin']).optional(),
  code: optText(30),
});
const address = { address: optText(255), city: optText(100), state: optText(100), country: optText(100), postalCode: optText(20) };
const patientSchema = z.object({
  email, password: newPassword, firstName: text(100), lastName: text(100), dateOfBirth: date, phone,
  gender: optText(30), bloodGroup: optText(10), emergencyContactName: optText(200), emergencyContactPhone: optional(phone),
  ...address, profilePictureUrl: optional(imageUrl(255)),
});
const doctorSchema = z.object({
  email, password: newPassword, firstName: text(100), lastName: text(100), phone,
  specialization: text(100), licenseNumber: text(100), licenseExpiry: optional(date), qualification: optText(1000),
  consultationFee: optNumber(0, 1_000_000), experienceYears: optNumber(0, 80), hospitalAffiliation: optText(200),
  ...address, profilePictureUrl: optional(imageUrl(1000)),
});

async function createAccount(input, role, insertProfile) {
  const userId = crypto.randomUUID();
  const hash = await hashPassword(input.password);
  try {
    await db.tx(async (t) => {
      await t.query(`INSERT INTO users (user_id, email, password_hash, role, is_active, is_verified, created_at, updated_at)
                     VALUES (?,?,?,?,1,0,NOW(),NOW())`, [userId, input.email, hash, role]);
      await insertProfile(t, userId);
    });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('An account with this email or license number already exists.');
    throw err;
  }
  return userId;
}

export default function authRoutes(limits) {
  const r = Router();

  r.post('/login', ...limits.login, async (req, res) => {
    const input = parse(loginSchema, req.body);
    const account = await db.one('SELECT user_id, password_hash, is_active, role, totp_secret IS NOT NULL AS two_factor FROM users WHERE email = ?', [input.email]);
    const ok = await verifyPassword(input.password, account?.password_hash);
    if (!ok || !bool(account.is_active)) {
      await audit(req, 'LOGIN_FAILED', 'user', account?.user_id ?? null, null);
      throw new HttpError(401, 'Invalid email or password.');
    }
    if (input.role && account.role.toLowerCase() !== input.role) {
      throw forbidden('Login failed. Please use the correct portal for your role.');
    }
    if (account.two_factor) {
      if (!input.code) return res.json({ twoFactorRequired: true });
      try {
        await verifySecondFactor(account.user_id, input.code);
      } catch (err) {
        await audit(req, 'LOGIN_2FA_FAILED', 'user', account.user_id, null);
        throw err;
      }
    }
    const user = await loadUser(account.user_id);
    if (!user) throw new HttpError(401, 'Invalid email or password.');
    if (needsRehash(account.password_hash)) {
      await db.query('UPDATE users SET password_hash = ? WHERE user_id = ?', [await hashPassword(input.password), user.userId]);
    }
    await endSession(req, res); // never carry an old session over a login
    await startSession(res, user.userId);
    await db.query('UPDATE users SET last_login = NOW() WHERE user_id = ?', [user.userId]);
    await audit(req, 'LOGIN', 'user', user.userId, user.userId);
    res.json(user);
  });

  r.post('/logout', async (req, res) => {
    await endSession(req, res);
    res.status(204).end();
  });

  r.get('/me', requireAuth, (req, res) => res.json(req.user));

  r.post('/register/patient', limits.register, async (req, res) => {
    const p = parse(patientSchema, req.body);
    await createAccount(p, 'patient', (t, userId) => t.query(
      `INSERT INTO patients (patient_id, user_id, first_name, last_name, date_of_birth, gender, blood_group, phone,
         emergency_contact_name, emergency_contact_phone, address, city, state, country, postal_code, profile_picture_url, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW(),NOW())`,
      [crypto.randomUUID(), userId, p.firstName, p.lastName, p.dateOfBirth, p.gender ?? null, p.bloodGroup ?? null, p.phone,
        p.emergencyContactName ?? null, p.emergencyContactPhone ?? null, p.address ?? null, p.city ?? null, p.state ?? null,
        p.country ?? null, p.postalCode ?? null, p.profilePictureUrl ?? null]));
    await notifyAdmins(`New patient registered: ${p.firstName} ${p.lastName}`, 'PATIENT_REGISTERED');
    sendMailInBackground(p.email, 'Welcome to Ashlar', {
      heading: `Welcome, ${p.firstName}!`,
      paragraphs: ['Your account has been created. You can now book appointments, store your health records securely and view your prescriptions.'],
      button: { label: 'Open the patient portal', url: `${config.APP_ORIGIN}/login` },
    });
    res.status(201).json({ message: 'Patient registered successfully!' });
  });

  r.post('/register/doctor', limits.register, async (req, res) => {
    const d = parse(doctorSchema, req.body);
    await createAccount(d, 'doctor', (t, userId) => t.query(
      `INSERT INTO healthcare_professionals (professional_id, user_id, first_name, last_name, specialization, license_number, license_expiry,
         qualification, consultation_fee, experience_years, phone, hospital_affiliation, address, city, state, country, postal_code,
         profile_picture_url, is_verified, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,NOW(),NOW())`,
      [crypto.randomUUID(), userId, d.firstName, d.lastName, d.specialization, d.licenseNumber, d.licenseExpiry ?? null,
        d.qualification ?? null, d.consultationFee ?? null, d.experienceYears ?? null, d.phone, d.hospitalAffiliation ?? null,
        d.address ?? null, d.city ?? null, d.state ?? null, d.country ?? null, d.postalCode ?? null, d.profilePictureUrl ?? null]));
    await notifyAdmins(`New doctor registered: Dr. ${d.firstName} ${d.lastName}`, 'DOCTOR_REGISTERED');
    sendMailInBackground(d.email, 'Welcome to Ashlar', {
      heading: `Welcome aboard, Dr. ${d.firstName}!`,
      paragraphs: [
        'Your account has been created and is awaiting verification.',
        'Next step: sign in and upload your qualifications and medical license. Patients can book you once an administrator has verified them.',
      ],
      button: { label: 'Open the doctor portal', url: `${config.APP_ORIGIN}/login` },
    });
    res.status(201).json({ message: 'Doctor registered successfully!' });
  });

  const confirmPassword = async (req, password) => {
    const { password_hash: hash } = await db.one('SELECT password_hash FROM users WHERE user_id = ?', [req.user.userId]);
    if (!await verifyPassword(password, hash)) throw forbidden('Current password is incorrect.');
  };
  const currentPassword = z.string().min(1).max(1000);

  // --- Two-factor authentication. The password is asked again, so an unlocked screen is not enough. ---
  r.post('/2fa/setup', requireAuth, limits.password, async (req, res) => {
    await confirmPassword(req, parse(z.object({ currentPassword }), req.body).currentPassword);
    if (req.user.twoFactorEnabled) throw conflict('Two-factor authentication is already on.');
    const secret = await beginSetup(req.user.userId);
    res.json({ secret, url: otpauthUrl(secret, req.user.email) });
  });

  r.post('/2fa/enable', requireAuth, limits.password, async (req, res) => {
    if (req.user.twoFactorEnabled) throw conflict('Two-factor authentication is already on.');
    const { code } = parse(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'must be the 6 digits from your app') }), req.body);
    const recoveryCodes = await finishSetup(req.user.userId, code);
    await endAllSessions(req.user.userId);
    await startSession(res, req.user.userId);
    await audit(req, '2FA_ENABLED', 'user', req.user.userId);
    res.json({ recoveryCodes });
  });

  r.post('/2fa/disable', requireAuth, limits.password, async (req, res) => {
    const input = parse(z.object({ currentPassword, code: text(30) }), req.body);
    await confirmPassword(req, input.currentPassword);
    await verifySecondFactor(req.user.userId, input.code);
    await disable(req.user.userId);
    await audit(req, '2FA_DISABLED', 'user', req.user.userId);
    res.json({ message: 'Two-factor authentication is off.' });
  });

  // --- Account recovery. The answer is always the same, so it does not reveal who has an account. ---
  r.post('/forgot-password', limits.reset, async (req, res) => {
    const input = parse(z.object({ email }), req.body);
    if (!mailEnabled) throw new HttpError(503, 'This server cannot send email. Please contact support.');
    const account = await db.one('SELECT user_id, email, is_active FROM users WHERE email = ?', [input.email]);
    if (account && bool(account.is_active)) {
      const token = await issueResetToken(account.user_id);
      sendMailInBackground(account.email, 'Reset your Ashlar password', {
        heading: 'Choose a new password',
        paragraphs: ['Someone asked to reset the password for this account. The link works once, for 30 minutes.', 'If it was not you, ignore this email. Your password has not changed.'],
        button: { label: 'Choose a new password', url: `${config.APP_ORIGIN}/reset-password#${token}` }, // after #: never sent to a server or logged
      });
    }
    res.json({ message: 'If that address has an account, a link is on its way.' });
  });

  r.post('/reset-password', limits.reset, async (req, res) => {
    const input = parse(z.object({ token: z.string().min(20).max(100), newPassword }), req.body);
    const hash = await hashPassword(input.newPassword);
    const userId = await db.tx(async (t) => {
      const row = await t.one('SELECT user_id, expires_at FROM password_resets WHERE token_hash = ? FOR UPDATE', [sha256(input.token)]);
      if (!row || row.expires_at < Date.now()) throw new HttpError(400, 'This link has expired or was already used. Ask for a new one.');
      await t.query('DELETE FROM password_resets WHERE user_id = ?', [row.user_id]);
      await t.query('UPDATE users SET password_hash = ?, updated_at = NOW() WHERE user_id = ?', [hash, row.user_id]);
      await endAllSessions(row.user_id, t);
      return row.user_id;
    });
    await audit(req, 'PASSWORD_RESET', 'user', userId, userId);
    res.json({ message: 'Your password has been changed. You can sign in now.' }); // two-factor, if on, is still asked
  });

  r.post('/close-account', requireAuth, limits.password, async (req, res) => {
    if (req.user.role === 'admin') throw forbidden('Administrators are removed by another administrator.');
    await confirmPassword(req, parse(z.object({ currentPassword }), req.body).currentPassword);
    await closeAccount(req.user);
    await audit(req, 'CLOSE_OWN_ACCOUNT', 'user', req.user.userId);
    await endSession(req, res);
    res.status(204).end();
  });

  r.post('/change-password', requireAuth, limits.password, async (req, res) => {
    const input = parse(z.object({ currentPassword, newPassword }), req.body);
    await confirmPassword(req, input.currentPassword);
    await db.query('UPDATE users SET password_hash = ?, updated_at = NOW() WHERE user_id = ?', [await hashPassword(input.newPassword), req.user.userId]);
    await endAllSessions(req.user.userId); // sign out every other device
    await startSession(res, req.user.userId);
    await audit(req, 'PASSWORD_CHANGED', 'user', req.user.userId);
    res.json({ message: 'Password changed. Other devices have been signed out.' });
  });

  return r;
}
