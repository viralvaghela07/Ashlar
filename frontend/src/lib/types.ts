export type Role = 'patient' | 'doctor' | 'admin';
export interface User {
  userId: string;
  email: string;
  role: Role;
  name: string;
  firstName: string;
  lastName: string;
  patientId: string | null;
  doctorId: string | null;
  isVerified?: boolean;
  twoFactorEnabled: boolean;
  mustSetupTwoFactor: boolean;
}
export interface Meta {
  utcOffset: string;
  passwordResetByEmail: boolean;
}
export interface Doctor {
  id: string;
  firstName: string;
  lastName: string;
  specialization: string | null;
  qualification: string | null;
  experienceYears: number | null;
  hospitalAffiliation: string | null;
  city: string | null;
  state: string | null;
  photoUrl: string | null;
  consultationFee: number | null;
  isVerified: boolean;
  rating: number | null;
  reviewCount: number;
}
export interface DoctorListing extends Doctor {
  nextOpenings: string[];
}
export interface OwnDoctor extends Doctor {
  email: string;
  phone: string | null;
  licenseNumber: string;
  licenseExpiry: string | null;
  address: string | null;
  country: string | null;
  postalCode: string | null;
}
export interface Facet {
  name: string;
  doctors: number;
}
export interface Slot {
  slotId: number;
  doctorId: string;
  slotDate: string;
  slotTime: string;
  isAvailable: boolean;
}
export interface Review {
  reviewId: string;
  rating: number;
  feedback: string | null;
  createdAt: string;
  patientName?: string;
}
export type AppointmentStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'COMPLETED';
export interface Appointment {
  appointmentId: string;
  patientId: string;
  doctorId: string;
  patient: { patientId: string; firstName: string; lastName: string };
  doctor: {
    professionalId: string;
    firstName: string;
    lastName: string;
    specialization: string | null;
    consultationFee: number | null;
  };
  appointmentDateTime: string;
  reason: string | null;
  status: AppointmentStatus;
  review: Review | null;
}
export type Urgency = 'HIGH' | 'MEDIUM' | 'LOW';
export interface UrgentRequest {
  requestId: number;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  conditionDescription: string;
  urgencyLevel: Urgency;
  currentLocation: string | null;
  requestDateTime: string;
  status: Exclude<AppointmentStatus, 'CANCELLED'>;
  consultationFee: number | null;
  review: Review | null;
}
export interface Condition {
  conditionId: string;
  conditionName: string;
  diagnosedDate: string | null;
  status: string | null;
  notes: string | null;
}
export interface MedicalRecord {
  recordId: number;
  recordType: string;
  title: string;
  description: string | null;
  recordDate: string | null;
  fileUrl: string | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  pulseRate: number | null;
  bodyTemperature: number | null;
  aadhaarNumber: string | null;
}
export interface Prescription {
  medicationId: number;
  patientId: string;
  medicationName: string;
  dosage: string;
  frequency: string;
  startDate: string;
  endDate: string;
  prescribedBy: string;
  notes: string | null;
  documentPath: string | null;
}
export interface Consent {
  id: number;
  doctorId: string;
  doctorName: string;
  patientId: string;
  patientName: string;
  appointmentId: string | null;
  emergencyRequestId: number | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  updatedAt: string;
}
export interface Notification {
  notificationId: string;
  title: string | null;
  message: string;
  notificationType: string;
  isRead: boolean;
  createdAt: string;
}
export interface PatientProfile {
  patientId: string;
  email: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  bloodGroup: string | null;
  phone: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
}
export interface Credential {
  qualificationId: number;
  doctorId: string;
  documentName: string;
  documentType: string | null;
  documentPath: string | null;
  uploadedAt: string;
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
}
export interface Issue {
  issueId: number;
  name: string;
  email: string;
  subject: string | null;
  message: string;
  status: 'pending' | 'in-progress' | 'resolved';
  adminMessage: string | null;
  userType: string | null;
  createdAt: string;
}
