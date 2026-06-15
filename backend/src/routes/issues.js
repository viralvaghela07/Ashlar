import { Router } from 'express';
import { z } from 'zod';
import { db, iso } from '../db.js';
import { requireAuth } from '../lib/guards.js';
import { email, optText, optional, parse, phone, text } from '../lib/http.js';
import { notifyAdmins } from '../lib/notifications.js';

export const issueDto = (i) => ({
  issueId: i.issue_id, name: i.name, email: i.email, phoneNumber: i.phone_number, subject: i.subject, message: i.message, status: i.status,
  adminMessage: i.admin_message, userId: i.user_id, userType: i.user_type, createdAt: iso(i.created_at), updatedAt: iso(i.updated_at),
});
const details = { phoneNumber: optional(phone), subject: optText(255), message: text(5000) };

export default function issueRoutes(limits) {
  const r = Router();

  // Open to guests. For signed-in users, identity comes from the session and not from the form.
  r.post('/', limits.issues, async (req, res) => {
    const input = parse(z.object(req.user ? details : { name: text(200), email, ...details }), req.body);
    const name = req.user?.name ?? input.name;
    const userType = req.user?.role.toUpperCase() ?? 'GUEST';
    const subject = input.subject ?? 'Support Request';
    await db.query(
      `INSERT INTO issue_reports (name, email, phone_number, message, subject, status, user_id, user_type, created_at, updated_at)
       VALUES (?,?,?,?,?,'pending',?,?,NOW(),NOW())`,
      [name, req.user?.email ?? input.email, input.phoneNumber ?? null, input.message, subject, req.user?.userId ?? null, userType]);
    await notifyAdmins(`New Issue Reported by ${userType}: ${name} - Subject: ${subject}`, 'ISSUE_REPORTED');
    res.status(201).json({ message: 'Issue submitted.' });
  });

  r.get('/mine', requireAuth, async (req, res) => {
    const rows = await db.query('SELECT * FROM issue_reports WHERE user_id = ? ORDER BY created_at DESC', [req.user.userId]);
    res.json(rows.map(issueDto));
  });

  return r;
}
