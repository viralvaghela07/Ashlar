import { bool } from '../db.js';
import { badRequest, conflict, notFound } from './http.js';

/** Locks the doctor row, so two people booking the same time are handled one after the other. */
export async function lockBookableDoctor(t, doctorId) {
  const doctor = await t.one(
    `SELECT d.professional_id, d.user_id, d.first_name, d.last_name, d.is_verified, u.email, u.is_active
       FROM healthcare_professionals d JOIN users u ON u.user_id = d.user_id WHERE d.professional_id = ? FOR UPDATE`, [doctorId]);
  if (!doctor || !bool(doctor.is_verified) || !bool(doctor.is_active)) throw notFound('This doctor is not available for booking.');
  return doctor;
}

/**
 * Reserves the time and returns the slot id. If the doctor published slots for that day one must be
 * free at that time; if not, any time is accepted as long as it is not already taken.
 */
export async function reserveTime(t, doctorId, when, appointmentId = null) {
  const { past } = await t.one('SELECT ? <= NOW() AS past', [when.sql]);
  if (past) throw badRequest('Please choose a time in the future.');

  const clash = await t.one(
    "SELECT appointment_id FROM appointments WHERE doctor_id = ? AND appointment_date_time = ? AND status IN ('PENDING','APPROVED') AND appointment_id <> ? LIMIT 1",
    [doctorId, when.sql, appointmentId ?? '']);
  if (clash) throw conflict('That time has just been booked. Please choose another.');

  const slots = await t.query('SELECT slot_id, slot_time, is_available FROM doctor_slots WHERE doctor_id = ? AND slot_date = ?', [doctorId, when.date]);
  if (!slots.length) return null;
  const slot = slots.find((s) => s.slot_time.slice(0, 8) === when.time);
  if (!slot) throw badRequest('The doctor has no slot at that time.');
  if (!bool(slot.is_available)) throw conflict('That slot is already booked. Please choose another.');
  await t.query('UPDATE doctor_slots SET is_available = 0 WHERE slot_id = ?', [slot.slot_id]);
  return slot.slot_id;
}

export async function releaseSlot(t, slotId) {
  if (slotId) await t.query('UPDATE doctor_slots SET is_available = 1 WHERE slot_id = ?', [slotId]);
}
