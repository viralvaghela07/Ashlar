import { Router } from 'express';
import { z } from 'zod';
import { db, bool } from '../db.js';
import { isSelf, requireRole } from '../lib/guards.js';
import { badRequest, conflict, date, forbidden, notFound, parse, time } from '../lib/http.js';

const toDto = (s) => ({
  slotId: s.slot_id, doctorId: s.doctor_id, slotDate: s.slot_date, slotTime: s.slot_time.slice(0, 8),
  isAvailable: bool(s.is_available), isBooked: !bool(s.is_available),
});
const ORDER = 'ORDER BY slot_date, slot_time';

export default function slotRoutes() {
  const r = Router();
  r.post('/create', requireRole('doctor'), async (req, res) => {
    const input = parse(z.object({ doctorId: z.string().optional(), slotDate: date, slotTimes: z.array(time).min(1).max(48) }), req.body);
    if (input.doctorId && !isSelf.doctor(req.user, input.doctorId)) throw forbidden();
    const times = [...new Set(input.slotTimes)];
    const { past } = await db.one('SELECT ? < NOW() AS past', [`${input.slotDate} ${[...times].sort()[0]}`]);
    if (past) throw badRequest('Slots must be in the future.');
    const doctorId = req.user.doctorId;
    try {
      await db.tx(async (t) => {
        for (const slotTime of times) {
          await t.query('INSERT INTO doctor_slots (doctor_id, slot_date, slot_time, is_available, created_at) VALUES (?,?,?,1,NOW())',
            [doctorId, input.slotDate, slotTime]);
        }
      });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw conflict('You already have a slot at that time.');
      throw err;
    }
    const slots = await db.query(`SELECT * FROM doctor_slots WHERE doctor_id = ? AND slot_date = ? ${ORDER}`, [doctorId, input.slotDate]);
    res.status(201).json(slots.filter((s) => times.includes(s.slot_time.slice(0, 8))).map(toDto));
  });

  // Public: free times from now on. The doctor also sees past and booked ones.
  r.get('/doctor/:doctorId', async (req, res) => {
    const own = req.user && isSelf.doctor(req.user, req.params.doctorId);
    const slots = await db.query(
      `SELECT * FROM doctor_slots WHERE doctor_id = ? AND ${own ? 'slot_date >= CURDATE() - INTERVAL 60 DAY' : 'TIMESTAMP(slot_date, slot_time) > NOW()'} ${ORDER}`,
      [req.params.doctorId]);
    // Booked times are included without any detail, so the calendar can show a day as full.
    res.json(slots.map(toDto));
  });

  r.delete('/:id', requireRole('doctor'), async (req, res) => {
    const { affectedRows } = await db.query('DELETE FROM doctor_slots WHERE slot_id = ? AND doctor_id = ? AND is_available = 1', [req.params.id, req.user.doctorId]);
    if (!affectedRows) throw notFound('Only free times of your own can be removed.');
    res.status(204).end();
  });

  return r;
}
