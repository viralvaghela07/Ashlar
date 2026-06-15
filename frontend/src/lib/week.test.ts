import { expect, it } from 'vitest';
import type { Slot } from './types.ts';
import type { Visit } from './visits.ts';
import { buildWeek, copyToNextWeek } from './week.ts';

const slot = (slotDate: string, slotTime: string, isAvailable = true): Slot => ({
  slotId: 1,
  doctorId: 'd',
  slotDate,
  slotTime,
  isAvailable,
});
const visit = (at: string, state: Visit['state'], patientName = 'Kavya Iyer') => ({ at, state, patientName }) as Visit;
const rows = ['09:00', '09:30', '10:00'];
const now = '2026-12-01T09:10'; // a Tuesday

it('separates past, empty, open and booked', () => {
  const week = buildWeek(
    '2026-11-30',
    rows,
    [slot('2026-12-02', '09:30:00'), slot('2026-12-03', '09:00:00', false)],
    [visit('2026-12-03T09:00:00', 'confirmed')],
    now,
  );
  expect(week.size).toBe(21);
  expect(week.get('2026-12-01T09:00')?.kind).toBe('past');
  expect(week.get('2026-12-01T09:30')?.kind).toBe('empty');
  expect(week.get('2026-12-02T09:30')?.kind).toBe('free');
  expect(week.get('2026-12-03T09:00')).toMatchObject({ kind: 'booked', label: 'Kavya Iyer' });
});
it('keeps odd times and double visits visible, and hides cancelled ones', () => {
  const week = buildWeek(
    '2026-11-30',
    rows,
    [slot('2026-12-02', '09:15:00')],
    [visit('2026-12-04T10:00', 'confirmed'), visit('2026-12-04T10:20', 'requested'), visit('2026-12-05T09:00', 'cancelled')],
    now,
  );
  expect(week.get('2026-12-02T09:00')).toMatchObject({ kind: 'free', at: '2026-12-02T09:15' });
  expect(week.get('2026-12-04T10:00')?.label).toBe('2 visits');
  expect(week.get('2026-12-05T09:00')?.kind).toBe('empty');
});
it('copies a week without duplicating', () => {
  const copied = copyToNextWeek(
    [slot('2026-12-02', '09:00:00'), slot('2026-12-02', '09:30:00', false), slot('2026-12-09', '09:00:00')],
    '2026-11-30',
  );
  expect(Object.fromEntries(copied)).toEqual({ '2026-12-09': ['09:30'] });
});
