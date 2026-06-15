// People for the browser tests. Never part of the app: it only runs against a database whose name contains "test".
import crypto from 'node:crypto';
import { config } from '../../src/config.js';
import { db } from '../../src/db.js';
import { hashPassword } from '../../src/lib/passwords.js';

if (!config.DB_NAME.includes('test') || config.isProduction) {
  console.error('Refusing to add test people to a database that is not named *test*.');
  process.exit(1);
}
const TEST_DOMAIN = 'example.test';

const PASSWORD = 'test-visit-2468';
const DOCTORS = [
  ['Ananya', 'Rao', 'Cardiologist', 'DM Cardiology, MD Medicine', 14, 900, 'Lakeside Heart Clinic', 'Bengaluru', 'Karnataka'],
  ['Farhan', 'Qureshi', 'General Physician', 'MBBS, MD Medicine', 9, 500, 'Civil Lines Family Practice', 'Jamshedpur', 'Jharkhand'],
  ['Meenal', 'Deshpande', 'Pediatrician', 'MD Pediatrics', 11, 650, 'Little Steps Children’s Clinic', 'Pune', 'Maharashtra'],
  ['Joseph', 'Kurian', 'Orthopedic Surgeon', 'MS Orthopaedics', 17, 800, 'Harbour Bone & Joint Centre', 'Kochi', 'Kerala'],
  ['Ritika', 'Sethi', 'Dermatologist', 'MD Dermatology', 7, 700, 'Sector 17 Skin Clinic', 'Chandigarh', 'Punjab'],
  ['Devika', 'Nair', 'General Physician', 'MBBS, DNB Family Medicine', 6, 450, 'Indiranagar Health Centre', 'Bengaluru', 'Karnataka'],
  ['Sameer', 'Bhatt', 'Dentist', 'MDS Prosthodontics', 12, 600, 'Navrang Dental Studio', 'Ahmedabad', 'Gujarat'],
  ['Pritam', 'Mahato', 'Ophthalmologist', 'MS Ophthalmology', 20, 550, 'Bistupur Eye Hospital', 'Jamshedpur', 'Jharkhand'],
];
const day = async (offset) => (await db.one('SELECT CAST(CURDATE() + INTERVAL ? DAY AS CHAR) d', [offset])).d;

async function load() {
  const hash = await hashPassword(PASSWORD);
  const user = async (email, role) => {
    const id = crypto.randomUUID();
    await db.query('INSERT INTO users (user_id, email, password_hash, role, is_active, is_verified, created_at, updated_at) VALUES (?,?,?,?,1,?,NOW(),NOW())', [id, email, hash, role, role === 'doctor' ? 1 : 0]);
    return id;
  };
  const doctors = [];
  for (const [i, [first, last, specialty, qualification, years, fee, hospital, city, state]] of DOCTORS.entries()) {
    const id = crypto.randomUUID();
    const userId = await user(`${first}.${last}@${TEST_DOMAIN}`.toLowerCase(), 'doctor');
    await db.query(
      `INSERT INTO healthcare_professionals (professional_id, user_id, first_name, last_name, specialization, license_number, license_expiry, qualification, consultation_fee,
         experience_years, phone, hospital_affiliation, city, state, country, is_verified, verification_date, created_at, updated_at)
       VALUES (?,?,?,?,?,?,CURDATE() + INTERVAL 3 YEAR,?,?,?,'+91 00000 00000',?,?,?,'India',1,NOW(),NOW(),NOW())`,
      [id, userId, first, last, specialty, `TEST-${1001 + i}`, qualification, fee, years, hospital, city, state]);
    doctors.push({ id, userId });
    if (i === 7) continue; // one doctor who takes requests without publishing times
    for (let offset = 0; offset < 21; offset += 1) {
      const date = await day(offset);
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      if (weekday === 0 || (offset + i) % 4 === 3) continue;
      const times = ['09:00', '09:30', '10:30', '11:00', '15:00', '16:30', '17:00', '18:30'].filter((_, n) => (n + i + offset) % 3 !== 0);
      for (const time of times) await db.query('INSERT INTO doctor_slots (doctor_id, slot_date, slot_time, is_available, created_at) VALUES (?,?,?,1,NOW())', [id, date, time]);
    }
  }
  const patients = [];
  for (const [first, last, born, blood] of [['Kavya', 'Iyer', '1991-04-18', 'B+'], ['Rohan', 'Das', '1978-11-02', 'O+'], ['Nisha', 'Verma', '1985-07-23', 'A-']]) {
    const id = crypto.randomUUID();
    const userId = await user(`${first}.${last}@${TEST_DOMAIN}`.toLowerCase(), 'patient');
    await db.query("INSERT INTO patients (patient_id, user_id, first_name, last_name, date_of_birth, blood_group, phone, city, country, created_at, updated_at) VALUES (?,?,?,?,?,?,'+91 00000 00000','Bengaluru','India',NOW(),NOW())", [id, userId, first, last, born, blood]);
    patients.push({ id, userId });
  }
  const visit = async (patient, doctor, offset, time, reason, status) => {
    const id = crypto.randomUUID();
    const date = await day(offset);
    let slot = null;
    if (status === 'PENDING' || status === 'APPROVED') {
      await db.query('INSERT IGNORE INTO doctor_slots (doctor_id, slot_date, slot_time, is_available, created_at) VALUES (?,?,?,0,NOW())', [doctor.id, date, time]);
      slot = (await db.one('SELECT slot_id FROM doctor_slots WHERE doctor_id = ? AND slot_date = ? AND slot_time = ?', [doctor.id, date, time])).slot_id;
      await db.query('UPDATE doctor_slots SET is_available = 0 WHERE slot_id = ?', [slot]);
    }
    await db.query('INSERT INTO appointments (appointment_id, patient_id, doctor_id, slot_id, appointment_date_time, reason, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,NOW() - INTERVAL 2 DAY,NOW())', [id, patient.id, doctor.id, slot, `${date} ${time}`, reason, status]);
    return id;
  };
  const [kavya, rohan, nisha] = patients;
  const [ananya, farhan, meenal] = doctors;
  const past = [
    [await visit(kavya, farhan, -24, '10:30', 'Fever for three days', 'COMPLETED'), kavya, farhan, 5, 'Listened carefully and explained what to watch for at home.'],
    [await visit(rohan, ananya, -41, '11:00', 'Blood pressure follow-up', 'COMPLETED'), rohan, ananya, 5, 'Clear about the medicine and why the dose changed.'],
    [await visit(nisha, ananya, -12, '16:30', 'Palpitations at night', 'COMPLETED'), nisha, ananya, 4, 'Good advice. Waited about twenty minutes.'],
    [await visit(nisha, meenal, -55, '09:30', 'Vaccination for my son', 'COMPLETED'), nisha, meenal, 5, 'Very patient with a nervous four-year-old.'],
  ];
  for (const [appointment, patient, doctor, rating, feedback] of past) await db.query('INSERT INTO reviews (review_id, appointment_id, patient_id, doctor_id, rating, feedback, created_at) SELECT ?, appointment_id, ?, ?, ?, ?, appointment_date_time + INTERVAL 1 DAY FROM appointments WHERE appointment_id = ?', [crypto.randomUUID(), patient.id, doctor.id, rating, feedback, appointment]);
  const upcoming = await visit(kavya, ananya, 3, '10:30', 'Chest tightness when climbing stairs', 'APPROVED');
  await visit(kavya, meenal, 6, '15:00', 'Growth check for my daughter', 'PENDING');
  await visit(rohan, ananya, 2, '09:30', 'Repeat ECG', 'PENDING');
  await visit(nisha, ananya, 3, '17:00', 'Results of the Holter test', 'APPROVED');
  await db.query("INSERT INTO consent_request (doctor_id, patient_id, appointment_id, status, created_at, updated_at) VALUES (?,?,?,'PENDING',NOW(),NOW())", [ananya.id, kavya.id, upcoming]);
  await db.query("INSERT INTO notifications (notification_id, user_id, recipient_id, recipient_type, title, message, notification_type, is_read, created_at) VALUES (?,?,?,'USER','Access Request','Dr. Ananya Rao has requested access to your medical records for your appointment.','CONSENT_REQUEST',0,NOW())", [crypto.randomUUID(), kavya.userId, kavya.userId]);
  await db.query("INSERT INTO medical_conditions (condition_id, patient_id, condition_name, diagnosed_date, status, notes) VALUES (?,?,'Asthma','2009-06-01','Managing','Worse in winter. Inhaler when needed.')", [crypto.randomUUID(), kavya.id]);
  await db.query("INSERT INTO medications (patient_id, medication_name, dosage, frequency, start_date, end_date, prescribed_by, prescribed_by_doctor_id, notes, is_active, created_at) VALUES (?,'Salbutamol inhaler','100 mcg','2 puffs when needed',CURDATE() - INTERVAL 24 DAY,CURDATE() + INTERVAL 66 DAY,'Dr. Farhan Qureshi',?,'Not more than 8 puffs a day',1,NOW())", [kavya.id, farhan.id]);
  await db.query("INSERT INTO emergency_requests (patient_id, doctor_id, condition_description, urgency_level, current_location, request_date_time, status, created_at, updated_at) VALUES (?,?,'Swelling in the left ankle since this morning','MEDIUM','Home',TIMESTAMP(CURDATE() + INTERVAL 1 DAY, '11:30:00'),'PENDING',NOW(),NOW())", [rohan.id, ananya.id]);
}

try {
  await load();
  console.log('Test people created.');
} finally {
  await db.close();
}
