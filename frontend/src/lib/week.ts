import { addDays, type Day, type Wall } from './time.ts';
import type { Slot } from './types.ts';
import type { Visit } from './visits.ts';
import { groupBy } from './group.ts';

export type Cell = { at: Wall; label: string } & (
  { kind: 'empty' | 'past' } | { kind: 'free'; slot: Slot } | { kind: 'booked'; visits: Visit[] }
);
const floorToHalf = (time: string) => `${time.slice(0, 3)}${time.slice(3, 5) < '30' ? '00' : '30'}`;

/**
 * One week as a lookup from "day + half hour" to what is there. Times off the half-hour raster (a 10:15 from an
 * earlier version) are shown in the row they fall into, with their real time. A visit always wins over its slot.
 */
export function buildWeek(monday: Day, rows: string[], slots: Slot[], visits: Visit[], now: Wall): Map<string, Cell> {
  const week = new Map<string, Cell>();
  for (let d = 0; d < 7; d += 1) {
    const day = addDays(monday, d);
    for (const time of rows) {
      const at = `${day}T${time}`;
      week.set(at, { kind: at <= now ? 'past' : 'empty', at, label: '' });
    }
  }
  const keyOf = (day: Day, time: string) => `${day}T${floorToHalf(time)}`;
  for (const slot of slots) {
    const key = keyOf(slot.slotDate, slot.slotTime);
    const cell = week.get(key);
    if (cell?.kind === 'empty' && slot.isAvailable)
      week.set(key, { kind: 'free', at: `${slot.slotDate}T${slot.slotTime.slice(0, 5)}`, slot, label: 'Open' });
  }
  for (const visit of visits) {
    if (!['requested', 'confirmed', 'completed'].includes(visit.state)) continue;
    const key = keyOf(visit.at.slice(0, 10), visit.at.slice(11, 16));
    const cell = week.get(key);
    if (!cell) continue;
    const together = cell.kind === 'booked' ? [...cell.visits, visit] : [visit];
    week.set(key, {
      kind: 'booked',
      at: visit.at,
      visits: together,
      label: together.length > 1 ? `${together.length} visits` : visit.patientName,
    });
  }
  return week;
}

/** Open times of this week moved by seven days, without the ones that already exist there. */
export function copyToNextWeek(slots: Slot[], monday: Day): Map<Day, string[]> {
  const sunday = addDays(monday, 6);
  const existing = new Set(slots.map((s) => `${s.slotDate}T${s.slotTime.slice(0, 5)}`));
  const copied = slots
    .filter((s) => s.slotDate >= monday && s.slotDate <= sunday)
    .map((s) => ({ day: addDays(s.slotDate, 7), time: s.slotTime.slice(0, 5) }))
    .filter(({ day, time }) => !existing.has(`${day}T${time}`));
  return new Map([...groupBy(copied, (c) => c.day)].map(([day, list]) => [day, list.map((c) => c.time)]));
}
