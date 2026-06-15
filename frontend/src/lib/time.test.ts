import { readDay, readWall } from './time.ts';
import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  clinicNow,
  daysBetween,
  fmtRelativeDay,
  fmtTime,
  halfHours,
  monthGrid,
  readerIsElsewhere,
  startOfWeek,
  visitIcs,
} from './time.ts';
import { answerOrder, stateOf, type Visit } from './visits.ts';

describe('clinic time', () => {
  it('computes now at the clinic, across midnight', () => {
    const at = Date.parse('2026-12-31T19:00:00Z');
    expect(clinicNow('+05:30', at)).toBe('2027-01-01T00:30');
    expect(clinicNow('-03:00', at)).toBe('2026-12-31T16:00');
  });
  it('does not shift wall-clock times, whatever zone the reader is in', () => {
    for (const tz of ['UTC', 'America/New_York', 'Pacific/Auckland']) {
      process.env.TZ = tz;
      expect(fmtTime('2026-03-29T02:30')).toBe('2:30 am'); // an hour that does not exist in much of Europe that day
      expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    }
  });
  it('notices a reader in another zone', () => {
    process.env.TZ = 'Asia/Kolkata';
    expect(readerIsElsewhere('+05:30')).toBe(false);
    expect(readerIsElsewhere('+01:00')).toBe(true);
  });
});

describe('values from outside', () => {
  it('accepts only real days and times', () => {
    expect(readDay('2028-02-29')).toBe('2028-02-29');
    expect(readWall('2026-12-07T09:30')).toBe('2026-12-07T09:30');
    for (const bad of [null, '', 'garbage', '2026-02-31', '2026-99-99', '2026-12-7']) expect(readDay(bad)).toBeNull();
    for (const bad of [null, 'garbage', '2026-12-07', '2026-12-07T99:99', '2026-12-07T24:00', '2026-12-07T09:30:00Z'])
      expect(readWall(bad)).toBeNull();
  });
  it('never throws while formatting', () => {
    expect(fmtTime('nonsense')).toBe('unknown date');
    expect(fmtRelativeDay('', '2026-12-02')).toBe('unknown date');
  });
});

describe('calendar arithmetic', () => {
  it('handles leap years and month ends', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(startOfWeek('2026-12-06')).toBe('2026-11-30'); // a Sunday belongs to the week before
  });
  it('lays out a month Monday first', () => {
    const grid = monthGrid('2026-12-15');
    expect(grid[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    expect(grid.flat().filter(Boolean)).toHaveLength(31);
    expect(grid.every((w) => w.length === 7)).toBe(true);
  });
  it('names near days', () => {
    expect(fmtRelativeDay('2026-12-02T09:00', '2026-12-02')).toBe('Today');
    expect(fmtRelativeDay('2026-12-03', '2026-12-02')).toBe('Tomorrow');
  });
  it('lists half hours', () => expect(halfHours(8, 10)).toEqual(['08:00', '08:30', '09:00', '09:30']));
});

it('escapes backslashes before anything else', () => {
  expect(visitIcs({ id: 'x', at: '2026-12-05T10:30', minutes: 30, title: String.raw`A\B;C`, place: '' }, '+05:30')).toContain(
    String.raw`SUMMARY:A\\B\;C`,
  );
});

it('writes calendar files in UTC and escapes text', () => {
  const ics = visitIcs(
    { id: 'x', at: '2026-12-05T10:30:00', minutes: 30, title: 'Dr. Rao; check, again', place: 'A\nB' },
    '+05:30',
    0,
  );
  expect(ics).toContain('DTSTART:20261205T050000Z');
  expect(ics).toContain('DTEND:20261205T053000Z');
  expect(ics).toContain(String.raw`SUMMARY:Dr. Rao\; check\, again`);
  expect(ics).toContain('LOCATION:A\\nB');
});

describe('visit state', () => {
  const now = '2026-12-05T10:30';
  it('depends on both status and time', () => {
    expect(stateOf('PENDING', '2026-12-05T11:00:00', now)).toBe('requested');
    expect(stateOf('PENDING', '2026-12-05T10:00:00', now)).toBe('unanswered');
    expect(stateOf('APPROVED', '2026-12-05T10:30:00', now)).toBe('completed');
    expect(stateOf('CANCELLED', '2026-12-09T10:30:00', now)).toBe('cancelled');
  });
  it('puts severe urgent requests first', () => {
    const v = (key: string, urgency: Visit['urgency'], at: string) => ({ key, urgency, at }) as Visit;
    const order = [v('booked', null, '1'), v('low', 'LOW', '2'), v('high', 'HIGH', '9')].sort(answerOrder).map((x) => x.key);
    expect(order).toEqual(['high', 'low', 'booked']);
  });
});
