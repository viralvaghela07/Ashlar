/**
 * Appointment times are the clinic's wall-clock times: "2026-12-05T10:30" means half past ten at the clinic, wherever
 * the reader is. They are therefore never passed through the browser's own time zone: all arithmetic is done as if
 * they were UTC, and "now" is computed at the clinic.
 */
export type Day = string; // YYYY-MM-DD
export type Wall = string; // YYYY-MM-DDTHH:mm[:ss]

const DAY_MS = 86_400_000;
const LOCALE = 'en-IN';
const utc = (value: Wall | Day) => Date.parse(value.length === 10 ? `${value}T00:00Z` : `${value.slice(0, 16)}Z`);
/** A date that cannot be read is shown as such. One bad value must never take a whole screen down. */
const format = (value: Wall | Day, options: Intl.DateTimeFormatOptions) => {
  const ms = value ? utc(value) : NaN;
  return Number.isNaN(ms) ? 'unknown date' : new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: 'UTC' }).format(ms);
};

/** For values from the address bar, which anybody can edit: a real day or time, or null. */
export function readDay(value: string | null): Day | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = utc(value);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(value) ? value : null;
}
export function readWall(value: string | null): Wall | null {
  const [day, time] = value?.split('T') ?? [];
  return readDay(day ?? null) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time ?? '') ? value : null;
}

export function offsetMinutes(offset: string): number {
  const [, sign, h, m] = /^([+-])(\d{2}):(\d{2})$/.exec(offset) ?? [];
  return (sign === '-' ? -1 : 1) * (Number(h ?? 0) * 60 + Number(m ?? 0));
}
export const clinicNow = (offset: string, now = Date.now()): Wall =>
  new Date(now + offsetMinutes(offset) * 60_000).toISOString().slice(0, 16);

export const dayOf = (wall: Wall): Day => wall.slice(0, 10);
export const timeOf = (wall: Wall): string => wall.slice(11, 16);
export const addDays = (day: Day, n: number): Day => new Date(utc(day) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: Day, to: Day): number => Math.round((utc(to) - utc(from)) / DAY_MS);
/** Monday = 0 */
export const weekday = (day: Day): number => (new Date(utc(day)).getUTCDay() + 6) % 7;
export const startOfWeek = (day: Day): Day => addDays(day, -weekday(day));

export function addMonths(day: Day, n: number): Day {
  const d = new Date(utc(`${day.slice(0, 7)}-01`));
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
/** The month as weeks of seven days, Monday first; null where the day belongs to another month. */
export function monthGrid(month: Day): (Day | null)[][] {
  const first = `${month.slice(0, 7)}-01`;
  const length = daysBetween(first, addMonths(first, 1));
  const cells: (Day | null)[] = [
    ...Array<null>(weekday(first)).fill(null),
    ...Array.from({ length }, (_, i) => addDays(first, i)),
  ];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
}

export const fmtMonth = (day: Day) => format(day, { month: 'long', year: 'numeric' });
export const fmtDay = (v: Day | Wall) => format(v, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
export const fmtLongDay = (v: Day | Wall) => format(v, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
export const fmtDate = (v: Day | Wall) => format(v, { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtWeekday = (v: Day) => format(v, { weekday: 'short' });
export const fmtTime = (v: Wall) => format(v, { hour: 'numeric', minute: '2-digit', hour12: true });
export function fmtRelativeDay(v: Day | Wall, today: Day): string {
  const n = daysBetween(today, dayOf(v));
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  return v.slice(0, 4) === today.slice(0, 4) ? fmtDay(v) : fmtDate(v);
}

/** Half-hour times from `from` to `to` (exclusive), as HH:mm. */
export function halfHours(from: number, to: number): string[] {
  return Array.from(
    { length: (to - from) * 2 },
    (_, i) => `${String(from + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`,
  );
}

/** Whether the reader's own clock differs from the clinic's at that moment (it may differ only part of the year). */
export const readerIsElsewhere = (offset: string, at = new Date()) => -at.getTimezoneOffset() !== offsetMinutes(offset);

const icsEscape = (s: string) => s.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
/** Calendar file for one visit. Times are written in UTC, so every calendar app shows the right moment. */
export function visitIcs(
  v: { id: string; at: Wall; minutes: number; title: string; place: string },
  offset: string,
  stamp = Date.now(),
): string {
  const compact = (ms: number) => `${new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  const start = utc(v.at) - offsetMinutes(offset) * 60_000;
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ashlar//EN',
    'BEGIN:VEVENT',
    `UID:${v.id}@ashlar`,
    `DTSTAMP:${compact(stamp)}`,
    `DTSTART:${compact(start)}`,
    `DTEND:${compact(start + v.minutes * 60_000)}`,
    `SUMMARY:${icsEscape(v.title)}`,
    `LOCATION:${icsEscape(v.place)}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
