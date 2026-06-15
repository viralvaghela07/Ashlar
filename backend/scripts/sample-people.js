// Invented doctors and patients, to try the app with. Runs against whatever database DB_* points to.
//   npm run sample-people               add them; run it again later to open four more weeks of times
//   npm run sample-people -- --remove   take them out again, with everything attached to them
// They share SAMPLE_PASSWORD. Remove them before real patients use the site: they are listed like real doctors.
import crypto from 'node:crypto';
import { config } from '../src/config.js';
import { db, placeholders } from '../src/db.js';
import { discardUpload } from '../src/lib/files.js';
import { parse } from '../src/lib/http.js';
import { hashPassword, newPassword } from '../src/lib/passwords.js';
import { z } from 'zod';

const DOMAIN = 'ashlar.example'; // a reserved ending: no mail can ever reach a stranger
const STATES = { Indore: 'Madhya Pradesh', Pune: 'Maharashtra', Delhi: 'Delhi', Chennai: 'Tamil Nadu' };
// First name, last name, specialty, qualification, years, fee in rupees, clinic, city
const DOCTORS = [
  ['Aditi', 'Malviya', 'General Physician', 'MBBS, MD Medicine', 11, 500, 'Vijay Nagar Family Clinic', 'Indore'],
  ['Rajat', 'Chouhan', 'Orthopedic Surgeon', 'MBBS, MS Orthopaedics', 16, 800, 'Palasia Bone and Joint Clinic', 'Indore'],
  ['Sneha', 'Holkar', 'Gynecologist', 'MBBS, MS Obstetrics and Gynaecology', 13, 700, 'Sapna Sangeeta Women’s Clinic', 'Indore'],
  ['Meenal', 'Deshpande', 'Pediatrician', 'MBBS, MD Paediatrics', 12, 650, 'Kothrud Children’s Clinic', 'Pune'],
  ['Omkar', 'Kulkarni', 'Cardiologist', 'MBBS, MD Medicine, DM Cardiology', 18, 1100, 'Deccan Heart Clinic', 'Pune'],
  ['Tanvi', 'Joshi', 'Dentist', 'BDS, MDS Prosthodontics', 8, 500, 'Aundh Dental Studio', 'Pune'],
  ['Arjun', 'Khanna', 'Neurologist', 'MBBS, MD Medicine, DM Neurology', 20, 1400, 'Saket Neurology Clinic', 'Delhi'],
  ['Ritika', 'Sethi', 'Dermatologist', 'MBBS, MD Dermatology', 9, 900, 'Lajpat Nagar Skin Clinic', 'Delhi'],
  ['Imran', 'Siddiqui', 'ENT Specialist', 'MBBS, MS ENT', 14, 750, 'Karol Bagh ENT Clinic', 'Delhi'],
  ['Lakshmi', 'Raghavan', 'Ophthalmologist', 'MBBS, MS Ophthalmology', 22, 650, 'Mylapore Eye Clinic', 'Chennai'],
  ['Karthik', 'Subramanian', 'General Physician', 'MBBS, DNB Family Medicine', 7, 450, 'Adyar Family Practice', 'Chennai'],
  ['Divya', 'Natarajan', 'Pulmonologist', 'MBBS, MD Respiratory Medicine', 10, 850, 'Anna Nagar Chest Clinic', 'Chennai'],
];
// First name, last name, born, gender, blood group, city, condition, since, and a visit: doctor (index above), days ahead, time, reason, status
const PATIENTS = [
  ['Kavya', 'Sharma', '1991-04-18', 'Female', 'B+', 'Indore', 'Asthma', '2009-06-01', 0, 3, '10:30', 'Cough that gets worse at night', 'APPROVED'],
  ['Rohan', 'Patidar', '1978-11-02', 'Male', 'O+', 'Indore', 'High blood pressure', '2019-02-11', 1, 4, '11:00', 'Knee pain when climbing stairs', 'PENDING'],
  ['Sayali', 'Pawar', '1986-07-23', 'Female', 'A+', 'Pune', 'Migraine', '2014-09-05', 3, 2, '17:00', 'Growth check for my daughter', 'APPROVED'],
  ['Nikhil', 'Bansal', '1969-01-30', 'Male', 'AB+', 'Delhi', 'Type 2 diabetes', '2015-03-20', 6, 5, '10:30', 'Numb feet since last month', 'PENDING'],
  ['Zoya', 'Ansari', '1998-12-09', 'Female', 'O-', 'Delhi', 'Eczema', '2017-05-14', 7, 3, '16:30', 'Rash on both hands', 'APPROVED'],
  ['Vignesh', 'Murugan', '1982-08-15', 'Male', 'B-', 'Chennai', 'Thyroid disorder', '2020-10-01', 9, 6, '09:30', 'Blurred vision at a screen', 'PENDING'],
];
const TIMES = ['09:30', '10:00', '10:30', '11:00', '11:30', '16:30', '17:00', '17:30', '18:00'];
const DAYS = 28;

const address = ([first, last]) => `${first}.${last}@${DOMAIN}`.toLowerCase();
const PEOPLE = [...DOCTORS, ...PATIENTS].map(address);

async function add(password) {
  const hash = await hashPassword(password);
  await db.tx(async (t) => {
    const { today } = await t.one('SELECT CAST(CURDATE() AS CHAR) today');
    const day = (offset) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
    /** The person's id in `table`, and whether the account was only made now. */
    const person = async (email, role, table, idColumn, values) => {
      const known = await t.one(`SELECT p.${idColumn} id, u.user_id FROM users u JOIN ${table} p ON p.user_id = u.user_id WHERE u.email = ?`, [email]);
      if (known) {
        await t.query('UPDATE users SET password_hash = ?, is_active = 1, updated_at = NOW() WHERE user_id = ?', [hash, known.user_id]);
        return { id: known.id, isNew: false };
      }
      const [id, userId] = [crypto.randomUUID(), crypto.randomUUID()];
      await t.query('INSERT INTO users (user_id, email, password_hash, role, is_active, is_verified, created_at, updated_at) VALUES (?,?,?,?,1,1,NOW(),NOW())', [userId, email, hash, role]);
      const row = { [idColumn]: id, user_id: userId, country: 'India', phone: '+91 00000 00000', ...values };
      await t.query(`INSERT INTO ${table} (${Object.keys(row).join(', ')}, created_at, updated_at) VALUES (${placeholders(Object.keys(row))},NOW(),NOW())`, Object.values(row));
      return { id, isNew: true };
    };

    const doctors = [];
    for (const [i, doctor] of DOCTORS.entries()) {
      const [first, last, specialty, qualification, years, fee, clinic, city] = doctor;
      const { id } = await person(address(doctor), 'doctor', 'healthcare_professionals', 'professional_id', {
        first_name: first, last_name: last, specialization: specialty, qualification, experience_years: years, consultation_fee: fee,
        hospital_affiliation: clinic, city, state: STATES[city], license_number: `SAMPLE-${1001 + i}`, license_expiry: day(3 * 365),
        is_verified: 1, verification_date: today,
      });
      doctors.push(id);
      const slots = [];
      for (let offset = 1; offset <= DAYS; offset += 1) {
        const date = day(offset);
        if (new Date(date).getUTCDay() === 0) continue; // Sundays are off
        // Counted from the date, so a second run finds the same times and only adds the new days.
        const dayNumber = Date.parse(date) / 86_400_000;
        for (const [n, time] of TIMES.entries()) if ((n + i + dayNumber) % 3) slots.push(id, date, time);
      }
      await t.query(`INSERT IGNORE INTO doctor_slots (doctor_id, slot_date, slot_time, is_available, created_at) VALUES ${Array(slots.length / 3).fill('(?,?,?,1,NOW())').join(',')}`, slots);
    }

    for (const patient of PATIENTS) {
      const [first, last, born, gender, blood, city, condition, since, doctor, ahead, time, reason, status] = patient;
      const { id, isNew } = await person(address(patient), 'patient', 'patients', 'patient_id', {
        first_name: first, last_name: last, date_of_birth: born, gender, blood_group: blood, city, state: STATES[city],
      });
      if (!isNew) continue;
      await t.query("INSERT INTO medical_conditions (condition_id, patient_id, condition_name, diagnosed_date, status) VALUES (?,?,?,?,'Managing')", [crypto.randomUUID(), id, condition, since]);
      const at = [doctors[doctor], day(new Date(day(ahead)).getUTCDay() === 0 ? ahead + 1 : ahead), time];
      await t.query('INSERT IGNORE INTO doctor_slots (doctor_id, slot_date, slot_time, is_available, created_at) VALUES (?,?,?,1,NOW())', at);
      const slot = await t.one('SELECT slot_id, is_available + 0 AS free FROM doctor_slots WHERE doctor_id = ? AND slot_date = ? AND slot_time = ? FOR UPDATE', at);
      if (!Number(slot.free)) continue; // somebody booked it already
      await t.query('UPDATE doctor_slots SET is_available = 0 WHERE slot_id = ?', [slot.slot_id]);
      await t.query('INSERT INTO appointments (appointment_id, patient_id, doctor_id, slot_id, appointment_date_time, reason, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,NOW(),NOW())',
        [crypto.randomUUID(), id, at[0], slot.slot_id, `${at[1]} ${time}`, reason, status]);
    }
  });
}

async function remove() {
  const files = [];
  const count = await db.tx(async (t) => {
    const users = (await t.query(`SELECT user_id FROM users WHERE email IN (${placeholders(PEOPLE)})`, PEOPLE)).map((u) => u.user_id);
    if (!users.length) return 0;
    const mine = placeholders(users);
    const doctor = `doctor_id IN (SELECT professional_id FROM healthcare_professionals WHERE user_id IN (${mine}))`;
    const patient = `patient_id IN (SELECT patient_id FROM patients WHERE user_id IN (${mine}))`;
    for (const [table, column, where] of [['medical_records', 'file_url', patient], ['medications', 'document_path', patient], ['doctor_qualifications', 'document_path', doctor], ['healthcare_professionals', 'photo_path', `user_id IN (${mine})`]]) {
      files.push(...(await t.query(`SELECT ${column} AS file FROM ${table} WHERE ${where} AND ${column} IS NOT NULL`, users)).map((r) => r.file));
    }
    // Visits a real person booked with a sample doctor go as well: there is nobody to see them.
    for (const table of ['reviews', 'consent_request', 'appointments', 'emergency_requests']) await t.query(`DELETE FROM ${table} WHERE ${doctor} OR ${patient}`, [...users, ...users]);
    for (const table of ['doctor_slots', 'doctor_qualifications']) await t.query(`DELETE FROM ${table} WHERE ${doctor}`, users);
    for (const table of ['medical_conditions', 'medical_records', 'medications']) await t.query(`DELETE FROM ${table} WHERE ${patient}`, users);
    for (const table of ['notifications', 'sessions', 'password_resets', 'healthcare_professionals', 'patients', 'users']) await t.query(`DELETE FROM ${table} WHERE user_id IN (${mine})`, users);
    return users.length;
  });
  for (const file of files) await discardUpload(file);
  return count;
}

const where = `"${config.DB_NAME}" on ${config.DB_HOST}`;
try {
  if (process.argv.includes('--remove')) {
    console.log(`${await remove()} sample accounts removed from ${where}.`);
  } else {
    const { password } = parse(z.object({ password: newPassword }), { password: process.env.SAMPLE_PASSWORD || crypto.randomBytes(12).toString('base64url') });
    await add(password);
    console.log(`Sample people are in ${where}. All of them sign in with the password: ${password}\n`);
    for (const d of DOCTORS) console.log(`  doctor   ${address(d).padEnd(40)} ${d[2]}, ${d[7]}`);
    for (const p of PATIENTS) console.log(`  patient  ${address(p).padEnd(40)} ${p[5]}`);
  }
} catch (err) {
  console.error(`Nothing was changed. ${err.code ?? ''} ${err.sqlMessage ?? err.message}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
