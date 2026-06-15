import crypto from 'node:crypto';
import { db } from '../db.js';

const TITLES = {
  APPOINTMENT_BOOKED: 'New Appointment',
  APPOINTMENT_APPROVED: 'Appointment Approved',
  APPOINTMENT_REJECTED: 'Appointment Rejected',
  APPOINTMENT_CANCELLED: 'Appointment Cancelled',
  APPOINTMENT_REQUEST: 'Appointment Request',
  APPOINTMENT_RESCHEDULE_REQUEST: 'Reschedule Request',
  CONSENT_REQUEST: 'Access Request',
  CONSENT_RESPONSE: 'Access Response',
  EMERGENCY_REQUEST: 'Emergency Request',
  EMERGENCY_APPROVED: 'Emergency Approved',
  EMERGENCY_REJECTED: 'Emergency Rejected',
  EMERGENCY_REMINDER: 'Emergency Reminder',
  NEW_EMERGENCY_REQUEST: 'New Emergency',
  PATIENT_REGISTERED: 'New Patient',
  DOCTOR_REGISTERED: 'New Doctor',
  DOCTOR_INVITATION_SENT: 'Invitation Sent',
  PRESCRIPTION_ADDED: 'New prescription',
  DOCUMENT_REJECTED: 'Document not accepted',
  DOCTOR_VERIFIED: 'You are verified',
  ISSUE_REPORTED: 'Issue Reported',
};

/** Best effort: the action being reported has already been committed. */
export async function notify(userId, message, type) {
  try {
    await insert(userId, message, type);
  } catch (err) {
    console.error('Notification failed:', err.code ?? err.name);
  }
}

async function insert(userId, message, type) {
  await db.query(
    `INSERT INTO notifications (notification_id, user_id, recipient_id, recipient_type, title, message, notification_type, is_read, created_at)
     VALUES (?,?,?,'USER',?,?,?,0,NOW())`,
    [crypto.randomUUID(), userId, userId, TITLES[type] ?? 'Notification', message.slice(0, 255), type]);
}

export async function notifyAdmins(message, type) {
  const admins = await db.query("SELECT user_id FROM users WHERE LOWER(role) = 'admin' AND is_active = 1");
  await Promise.all(admins.map((a) => notify(a.user_id, message, type)));
}
