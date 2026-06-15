-- Same tables and columns the Spring Boot/Hibernate version used, so an existing database keeps working.
-- Every statement is safe to re-run.

CREATE TABLE IF NOT EXISTS users (
  user_id VARCHAR(36) NOT NULL PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL,
  is_active TINYINT(1) DEFAULT 1,
  is_verified TINYINT(1) DEFAULT 0,
  created_at DATETIME(6), updated_at DATETIME(6), last_login DATETIME(6)
);

CREATE TABLE IF NOT EXISTS admins (
  admin_id VARCHAR(255) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL UNIQUE,
  first_name VARCHAR(100) NOT NULL, last_name VARCHAR(100) NOT NULL,
  phone VARCHAR(20), department VARCHAR(100), profile_picture_url VARCHAR(500),
  created_at DATETIME(6), updated_at DATETIME(6),
  FOREIGN KEY (user_id) REFERENCES users (user_id)
);

CREATE TABLE IF NOT EXISTS patients (
  patient_id VARCHAR(255) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) UNIQUE,
  first_name VARCHAR(255), last_name VARCHAR(255), date_of_birth DATE,
  gender VARCHAR(255), blood_group VARCHAR(255), phone VARCHAR(255),
  emergency_contact_name VARCHAR(255), emergency_contact_phone VARCHAR(255),
  address VARCHAR(255), city VARCHAR(255), state VARCHAR(255), country VARCHAR(255), postal_code VARCHAR(255),
  profile_picture_url VARCHAR(255),
  created_at DATETIME(6), updated_at DATETIME(6),
  FOREIGN KEY (user_id) REFERENCES users (user_id)
);

CREATE TABLE IF NOT EXISTS healthcare_professionals (
  professional_id VARCHAR(255) NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL UNIQUE,
  first_name VARCHAR(100) NOT NULL, last_name VARCHAR(255) NOT NULL,
  specialization VARCHAR(100), license_number VARCHAR(100) NOT NULL UNIQUE, license_expiry DATE,
  qualification TEXT, consultation_fee DOUBLE, experience_years INT,
  phone VARCHAR(20), hospital_affiliation VARCHAR(200),
  address TEXT, city VARCHAR(100), state VARCHAR(100), country VARCHAR(100), postal_code VARCHAR(20),
  profile_picture_url TEXT, is_verified TINYINT(1) DEFAULT 0, verification_date DATETIME(6),
  created_at DATETIME(6), updated_at DATETIME(6),
  FOREIGN KEY (user_id) REFERENCES users (user_id)
);

CREATE TABLE IF NOT EXISTS doctor_qualifications (
  qualification_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  doctor_id VARCHAR(255) NOT NULL,
  document_name VARCHAR(255) NOT NULL, document_path VARCHAR(500) NOT NULL, document_type VARCHAR(50),
  uploaded_at DATETIME(6), verification_status VARCHAR(20) DEFAULT 'PENDING',
  FOREIGN KEY (doctor_id) REFERENCES healthcare_professionals (professional_id)
);

CREATE TABLE IF NOT EXISTS doctor_slots (
  slot_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  doctor_id VARCHAR(255) NOT NULL,
  slot_date DATE NOT NULL, slot_time TIME NOT NULL, is_available TINYINT(1) DEFAULT 1, created_at DATETIME(6),
  UNIQUE KEY uk_doctor_slot (doctor_id, slot_date, slot_time),
  FOREIGN KEY (doctor_id) REFERENCES healthcare_professionals (professional_id)
);

CREATE TABLE IF NOT EXISTS appointments (
  appointment_id VARCHAR(36) NOT NULL PRIMARY KEY,
  patient_id VARCHAR(255) NOT NULL, doctor_id VARCHAR(255) NOT NULL, slot_id BIGINT,
  appointment_date_time DATETIME(6) NOT NULL, reason TEXT, status VARCHAR(20) NOT NULL,
  created_at DATETIME(6), updated_at DATETIME(6),
  KEY idx_appointments_status_time (status, appointment_date_time),
  FOREIGN KEY (patient_id) REFERENCES patients (patient_id),
  FOREIGN KEY (doctor_id) REFERENCES healthcare_professionals (professional_id),
  FOREIGN KEY (slot_id) REFERENCES doctor_slots (slot_id)
);

CREATE TABLE IF NOT EXISTS emergency_requests (
  request_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  patient_id VARCHAR(255) NOT NULL, doctor_id VARCHAR(255) NOT NULL,
  condition_description TEXT NOT NULL, urgency_level VARCHAR(20) NOT NULL, current_location VARCHAR(255),
  request_date_time DATETIME(6) NOT NULL, status VARCHAR(20),
  created_at DATETIME(6), updated_at DATETIME(6),
  FOREIGN KEY (patient_id) REFERENCES patients (patient_id),
  FOREIGN KEY (doctor_id) REFERENCES healthcare_professionals (professional_id)
);

CREATE TABLE IF NOT EXISTS consent_request (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  doctor_id VARCHAR(255) NOT NULL, patient_id VARCHAR(255) NOT NULL,
  appointment_id VARCHAR(36), emergency_request_id BIGINT, status VARCHAR(20) NOT NULL,
  created_at DATETIME(6), updated_at DATETIME(6),
  FOREIGN KEY (doctor_id) REFERENCES healthcare_professionals (professional_id),
  FOREIGN KEY (patient_id) REFERENCES patients (patient_id),
  FOREIGN KEY (appointment_id) REFERENCES appointments (appointment_id)
);

CREATE TABLE IF NOT EXISTS medical_conditions (
  condition_id VARCHAR(255) NOT NULL PRIMARY KEY,
  patient_id VARCHAR(255) NOT NULL,
  condition_name VARCHAR(255), diagnosed_date DATE, status VARCHAR(255), notes VARCHAR(1000),
  FOREIGN KEY (patient_id) REFERENCES patients (patient_id)
);

CREATE TABLE IF NOT EXISTS medical_records (
  record_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  patient_id VARCHAR(255) NOT NULL,
  record_type VARCHAR(255) NOT NULL, title VARCHAR(255) NOT NULL, description TEXT, record_date DATE,
  address TEXT, marital_status VARCHAR(255), aadhaar_number VARCHAR(255), insurance_details VARCHAR(255), birth_mark VARCHAR(255),
  smoking_status VARCHAR(255), alcohol_consumption VARCHAR(255), diet_preference VARCHAR(255),
  physical_activity_level VARCHAR(255), sleep_hours DOUBLE, stress_level VARCHAR(255),
  weight_kg DOUBLE, height_cm DOUBLE, bmi DOUBLE, pulse_rate INT, body_temperature DOUBLE,
  created_by VARCHAR(255) NOT NULL, is_archived TINYINT(1) NOT NULL DEFAULT 0, file_url VARCHAR(255),
  verification_status VARCHAR(255), created_at DATE, updated_at DATE,
  FOREIGN KEY (patient_id) REFERENCES patients (patient_id)
);

CREATE TABLE IF NOT EXISTS medications (
  medication_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  patient_id VARCHAR(255) NOT NULL,
  medication_name VARCHAR(255) NOT NULL, dosage VARCHAR(255) NOT NULL, frequency VARCHAR(255) NOT NULL,
  start_date DATE NOT NULL, end_date DATE NOT NULL, prescribed_by VARCHAR(255) NOT NULL,
  document_path VARCHAR(255), notes VARCHAR(255), is_active TINYINT(1) DEFAULT 1, created_at DATETIME(6),
  FOREIGN KEY (patient_id) REFERENCES patients (patient_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  notification_id VARCHAR(255) NOT NULL PRIMARY KEY,
  user_id VARCHAR(255), recipient_id VARCHAR(255), recipient_type VARCHAR(255), title VARCHAR(255),
  message VARCHAR(255) NOT NULL, notification_type VARCHAR(255) NOT NULL, is_read TINYINT(1), created_at DATETIME(6)
);

CREATE TABLE IF NOT EXISTS reviews (
  review_id VARCHAR(36) NOT NULL PRIMARY KEY,
  appointment_id VARCHAR(36) UNIQUE, emergency_request_id BIGINT UNIQUE,
  patient_id VARCHAR(255) NOT NULL, doctor_id VARCHAR(255) NOT NULL,
  rating INT NOT NULL, feedback TEXT, created_at DATETIME(6),
  FOREIGN KEY (appointment_id) REFERENCES appointments (appointment_id),
  FOREIGN KEY (emergency_request_id) REFERENCES emergency_requests (request_id),
  FOREIGN KEY (patient_id) REFERENCES patients (patient_id),
  FOREIGN KEY (doctor_id) REFERENCES healthcare_professionals (professional_id)
);

CREATE TABLE IF NOT EXISTS issue_reports (
  issue_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL, email VARCHAR(255) NOT NULL, phone_number VARCHAR(255),
  message TEXT NOT NULL, status VARCHAR(255), admin_message TEXT,
  user_id VARCHAR(255), user_type VARCHAR(255), subject VARCHAR(255),
  created_at DATETIME(6), updated_at DATETIME(6)
);

-- New tables. No foreign keys: an upgraded database may use a different collation for users.user_id.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) CHARACTER SET ascii NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  created_at BIGINT NOT NULL,
  last_seen_at BIGINT NOT NULL,
  KEY idx_sessions_user (user_id)
);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash CHAR(64) CHARACTER SET ascii NOT NULL PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  expires_at BIGINT NOT NULL,
  KEY idx_resets_user (user_id)
);

-- Documents, encrypted, when FILE_STORE=database. In parts, because hosted databases limit the size of a row.
CREATE TABLE IF NOT EXISTS stored_files (
  name VARCHAR(80) CHARACTER SET ascii NOT NULL,
  part INT NOT NULL,
  data MEDIUMBLOB NOT NULL,
  PRIMARY KEY (name, part)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id VARCHAR(36), role VARCHAR(20),
  action VARCHAR(50) NOT NULL, target_type VARCHAR(30), target_id VARCHAR(64),
  ip VARCHAR(45), created_at DATETIME NOT NULL,
  KEY idx_audit_target (target_type, target_id),
  KEY idx_audit_created (created_at)
);

-- Upgrades for databases created by Hibernate: it may have made the status an ENUM without CANCELLED,
-- and prescriptions were only linked to a doctor by a free-text name.
ALTER TABLE appointments MODIFY status VARCHAR(20) NOT NULL;
ALTER TABLE medications MODIFY prescribed_by VARCHAR(255) NOT NULL;
