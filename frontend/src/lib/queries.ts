import { useQuery } from '@tanstack/react-query';
import { api } from './api.ts';
import { useMe, useNow } from './session.tsx';
import type { Appointment, Condition, Consent, MedicalRecord, Prescription, UrgentRequest } from './types.ts';
import { fromAppointment, fromUrgent, type Visit } from './visits.ts';

/** All visits of whoever is signed in, booked and urgent together. */
export function useVisits() {
  const { data: user } = useMe();
  const { now } = useNow();
  const owner = user?.role === 'doctor' ? `doctor/${user.doctorId}` : `patient/${user?.patientId}`;
  return useQuery({
    queryKey: ['visits', owner],
    queryFn: async () => {
      const [booked, urgent] = await Promise.all([
        api.get<Appointment[]>(`/appointments/${owner}`),
        api.get<UrgentRequest[]>(`/emergency-requests/${owner}`),
      ]);
      return { booked, urgent };
    },
    // Derived here and not stored, so a visit turns into a past one while the page is open.
    select: ({ booked, urgent }): Visit[] => [
      ...booked.map((a) => fromAppointment(a, now)),
      ...urgent.map((u) => fromUrgent(u, now)),
    ],
    enabled: Boolean(user?.doctorId ?? user?.patientId),
  });
}
export const useConditions = (patientId: string, enabled = true) =>
  useQuery({
    queryKey: ['patient', patientId, 'conditions'],
    queryFn: () => api.get<Condition[]>(`/medical-conditions/patient/${patientId}`),
    enabled,
  });
export const useRecords = (patientId: string, enabled = true) =>
  useQuery({
    queryKey: ['patient', patientId, 'records'],
    queryFn: () => api.get<MedicalRecord[]>(`/records/patient/${patientId}`),
    enabled,
  });
export const usePrescriptions = (patientId: string, enabled = true) =>
  useQuery({
    queryKey: ['patient', patientId, 'prescriptions'],
    queryFn: () => api.get<Prescription[]>(`/medications/patient/${patientId}`),
    enabled,
  });
export const useConsents = (kind: 'pending' | 'approved' | 'mine', enabled = true) =>
  useQuery({ queryKey: ['consents', kind], queryFn: () => api.get<Consent[]>(`/consent-requests/${kind}`), enabled });
