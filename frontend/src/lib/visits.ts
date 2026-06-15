import type { Appointment, Review, UrgentRequest, Urgency } from './types.ts';
import type { Wall } from './time.ts';

export type VisitState = 'requested' | 'confirmed' | 'completed' | 'declined' | 'cancelled' | 'unanswered';

/** A booked appointment or an urgent request: to the people involved both are "a visit". */
export interface Visit {
  key: string;
  kind: 'booked' | 'urgent';
  id: string;
  at: Wall;
  state: VisitState;
  doctorId: string;
  doctorName: string;
  specialty: string | null;
  patientId: string;
  patientName: string;
  reason: string;
  fee: number | null;
  urgency: Urgency | null;
  location: string | null;
  review: Review | null;
}

export function stateOf(status: string, at: Wall, now: Wall): VisitState {
  const past = at.slice(0, 16) <= now;
  switch (status) {
    case 'COMPLETED':
      return 'completed';
    case 'REJECTED':
      return 'declined';
    case 'CANCELLED':
      return 'cancelled';
    case 'APPROVED':
      return past ? 'completed' : 'confirmed';
    default:
      return past ? 'unanswered' : 'requested';
  }
}

export const fromAppointment = (a: Appointment, now: Wall): Visit => ({
  key: a.appointmentId,
  kind: 'booked',
  id: a.appointmentId,
  at: a.appointmentDateTime,
  state: stateOf(a.status, a.appointmentDateTime, now),
  doctorId: a.doctorId,
  doctorName: `Dr. ${a.doctor.firstName} ${a.doctor.lastName}`,
  specialty: a.doctor.specialization,
  patientId: a.patientId,
  patientName: `${a.patient.firstName} ${a.patient.lastName}`,
  reason: a.reason ?? '',
  fee: a.doctor.consultationFee,
  urgency: null,
  location: null,
  review: a.review,
});

export const fromUrgent = (u: UrgentRequest, now: Wall): Visit => ({
  key: `urgent-${u.requestId}`,
  kind: 'urgent',
  id: String(u.requestId),
  at: u.requestDateTime,
  state: stateOf(u.status, u.requestDateTime, now),
  doctorId: u.doctorId,
  doctorName: u.doctorName,
  specialty: null,
  patientId: u.patientId,
  patientName: u.patientName,
  reason: u.conditionDescription,
  fee: u.consultationFee,
  urgency: u.urgencyLevel,
  location: u.currentLocation,
  review: u.review,
});

export const isOpen = (v: Visit) => v.state === 'requested' || v.state === 'confirmed';
export const soonestFirst = (a: Visit, b: Visit) => a.at.localeCompare(b.at);
export const latestFirst = (a: Visit, b: Visit) => b.at.localeCompare(a.at);

const RANK: Record<Urgency, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
/** What a doctor should answer first: urgent requests by severity, then everything else by time. */
export const answerOrder = (a: Visit, b: Visit) =>
  (a.urgency ? RANK[a.urgency] : 3) - (b.urgency ? RANK[b.urgency] : 3) || soonestFirst(a, b);
