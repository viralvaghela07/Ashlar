import { Router } from 'express';
import { z } from 'zod';
import { db, bool, iso, placeholders } from '../db.js';
import { discardUpload, sendStored, storeUpload, uploadSingle } from '../lib/files.js';
import { isSelf, requireAuth, requireRole } from '../lib/guards.js';
import { badRequest, date, forbidden, notFound, optNumber, optText, optional, parse, phone, text } from '../lib/http.js';

// The public directory entry. No contact details, licence numbers or account data.
const publicDto = (d) => ({
  id: d.professional_id, firstName: d.first_name, lastName: d.last_name,
  specialization: d.specialization, qualification: d.qualification, experienceYears: d.experience_years,
  hospitalAffiliation: d.hospital_affiliation, city: d.city, state: d.state,
  // Only photos stored by us: a link to another site would let that site track visitors.
  photoUrl: d.profile_picture_url?.startsWith('/api/doctors/') ? d.profile_picture_url : null,
  consultationFee: d.consultation_fee, isVerified: bool(d.is_verified),
  rating: d.rating === null || d.rating === undefined ? null : Math.round(Number(d.rating) * 10) / 10, reviewCount: d.review_count ?? 0,
});
const fullDto = (d) => ({
  ...publicDto(d), email: d.email, phone: d.phone, licenseNumber: d.license_number, licenseExpiry: d.license_expiry,
  address: d.address, country: d.country, postalCode: d.postal_code, verificationDate: iso(d.verification_date), createdAt: iso(d.created_at),
});
const SELECT = `SELECT d.*, u.email, u.is_active,
    (SELECT AVG(v.rating) FROM reviews v WHERE v.doctor_id = d.professional_id) rating,
    (SELECT COUNT(*) FROM reviews v WHERE v.doctor_id = d.professional_id) review_count
  FROM healthcare_professionals d JOIN users u ON u.user_id = d.user_id`;
const LISTED = 'd.is_verified = 1 AND u.is_active = 1';
const find = (id) => db.one(`${SELECT} WHERE d.professional_id = ?`, [id]);

const COLUMNS = {
  firstName: 'first_name', lastName: 'last_name', specialization: 'specialization', licenseNumber: 'license_number',
  licenseExpiry: 'license_expiry', qualification: 'qualification', experienceYears: 'experience_years',
  consultationFee: 'consultation_fee', phone: 'phone', hospitalAffiliation: 'hospital_affiliation',
  address: 'address', city: 'city', state: 'state', country: 'country', postalCode: 'postal_code',
};
// What the administrator checked when verifying the doctor.
const CREDENTIALS = ['firstName', 'lastName', 'specialization', 'licenseNumber', 'licenseExpiry', 'qualification', 'experienceYears'];
const updateSchema = z.object({
  firstName: text(100), lastName: text(100), specialization: text(100), licenseNumber: text(100), licenseExpiry: optional(date),
  qualification: optText(1000), experienceYears: optNumber(0, 80), consultationFee: optNumber(0, 1_000_000), phone: optional(phone),
  hospitalAffiliation: optText(200), address: optText(1000), city: optText(100), state: optText(100), country: optText(100), postalCode: optText(20),
}).partial();
const searchSchema = z.object({ q: optText(100), specialty: optText(100), city: optText(100), date: optional(date) });

const OPENINGS_SHOWN = 6;
/** The next free times per doctor, in one query. */
async function openings(doctorIds, day) {
  const byDoctor = new Map(doctorIds.map((id) => [id, []]));
  if (!doctorIds.length) return byDoctor;
  const rows = await db.query(
    `SELECT doctor_id, slot_date, slot_time FROM (
       SELECT doctor_id, slot_date, slot_time, ROW_NUMBER() OVER (PARTITION BY doctor_id ORDER BY slot_date, slot_time) n
         FROM doctor_slots WHERE is_available = 1 AND TIMESTAMP(slot_date, slot_time) > NOW() ${day ? 'AND slot_date = ?' : ''}
          AND doctor_id IN (${placeholders(doctorIds)})
     ) ranked WHERE n <= ${OPENINGS_SHOWN} ORDER BY slot_date, slot_time`, [...(day ? [day] : []), ...doctorIds]);
  for (const r of rows) byDoctor.get(r.doctor_id).push(`${r.slot_date}T${r.slot_time.slice(0, 5)}`);
  return byDoctor;
}

export default function doctorRoutes(limits) {
  const r = Router();

  // --- Public: people can look for a doctor before making an account ---
  r.get('/', async (req, res) => {
    const f = parse(searchSchema, req.query);
    const where = [LISTED];
    const params = [];
    if (f.specialty) { where.push('d.specialization = ?'); params.push(f.specialty); }
    if (f.city) { where.push('d.city = ?'); params.push(f.city); }
    if (f.q) {
      const like = `%${f.q.replace(/^dr\.?\s+/i, '').replace(/[\\%_]/g, '\\$&')}%`;
      where.push("(CONCAT(d.first_name, ' ', d.last_name) LIKE ? OR d.specialization LIKE ? OR d.hospital_affiliation LIKE ?)");
      params.push(like, like, like);
    }
    const rows = await db.query(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY d.first_name, d.last_name LIMIT 200`, params);
    const next = await openings(rows.map((d) => d.professional_id), f.date);
    const doctors = rows.map((d) => ({ ...publicDto(d), nextOpenings: next.get(d.professional_id) }))
      .filter((d) => !f.date || d.nextOpenings.length);
    // Soonest first; doctors who publish no times come last.
    doctors.sort((a, b) => (a.nextOpenings[0] ?? '9999').localeCompare(b.nextOpenings[0] ?? '9999'));
    res.json(doctors);
  });

  // How many times are free on each of the next days, over all doctors.
  r.get('/availability', async (req, res) => {
    const rows = await db.query(
      `SELECT s.slot_date AS day, COUNT(*) AS free FROM doctor_slots s
         JOIN healthcare_professionals d ON d.professional_id = s.doctor_id JOIN users u ON u.user_id = d.user_id
        WHERE ${LISTED} AND s.is_available = 1 AND TIMESTAMP(s.slot_date, s.slot_time) > NOW() AND s.slot_date < CURDATE() + INTERVAL 90 DAY
        GROUP BY s.slot_date ORDER BY s.slot_date`);
    res.json(rows);
  });

  r.get('/facets', async (req, res) => {
    const rows = await db.query(`SELECT d.specialization, d.city FROM healthcare_professionals d JOIN users u ON u.user_id = d.user_id WHERE ${LISTED}`);
    const count = (key) => Object.entries(rows.reduce((all, row) => (row[key] ? { ...all, [row[key]]: (all[row[key]] ?? 0) + 1 } : all), {}))
      .map(([name, doctors]) => ({ name, doctors })).sort((a, b) => b.doctors - a.doctors || a.name.localeCompare(b.name));
    res.json({ specialties: count('specialization'), cities: count('city') });
  });

  r.get('/:id', async (req, res) => {
    const doctor = await find(req.params.id);
    const privileged = req.user && (req.user.role === 'admin' || isSelf.doctor(req.user, req.params.id));
    if (!doctor || (!privileged && !(bool(doctor.is_verified) && bool(doctor.is_active)))) throw notFound('Doctor not found.');
    res.json(privileged ? fullDto(doctor) : publicDto(doctor));
  });

  r.get('/:id/photo', async (req, res) => {
    const doctor = await db.one('SELECT photo_path FROM healthcare_professionals WHERE professional_id = ?', [req.params.id]);
    if (!doctor?.photo_path) throw notFound();
    await sendStored(res, doctor.photo_path, 'photos');
  });

  // --- The doctor's own profile ---
  r.put('/:id', requireAuth, async (req, res) => {
    if (!isSelf.doctor(req.user, req.params.id)) throw forbidden();
    const input = parse(updateSchema, req.body);
    const current = await find(req.params.id);
    const changed = Object.keys(COLUMNS).filter((f) => input[f] !== undefined && String(input[f] ?? '') !== String(current[COLUMNS[f]] ?? ''));
    if (bool(current.is_verified) && changed.some((f) => CREDENTIALS.includes(f))) {
      throw badRequest('Verified credentials cannot be edited. Please contact an administrator.');
    }
    if (changed.length) {
      await db.query(`UPDATE healthcare_professionals SET ${changed.map((f) => `${COLUMNS[f]} = ?`).join(', ')}, updated_at = NOW() WHERE professional_id = ?`,
        [...changed.map((f) => input[f]), req.params.id]);
    }
    res.json(fullDto(await find(req.params.id)));
  });

  r.post('/me/photo', requireRole('doctor'), limits.uploads, uploadSingle, async (req, res) => {
    const id = req.user.doctorId;
    const { photo_path: previous } = await db.one('SELECT photo_path FROM healthcare_professionals WHERE professional_id = ?', [id]);
    const stored = await storeUpload(req.file, 'photos', ['jpg']);
    await db.query('UPDATE healthcare_professionals SET photo_path = ?, profile_picture_url = ? WHERE professional_id = ?',
      [stored, `/api/doctors/${id}/photo?v=${Date.now()}`, id]);
    if (previous) await discardUpload(previous);
    res.status(201).json(fullDto(await find(id)));
  });

  return r;
}
