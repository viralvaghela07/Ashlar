import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { addDays, addMonths, fmtLongDay, fmtMonth, monthGrid, type Day } from '../lib/time.ts';

/** undefined: nothing offered that day. 0: everything taken. n: that many free times. 'any': the day can be asked for. */
export type DayOffer = number | 'any' | undefined;
interface Props {
  today: Day;
  value: Day | null;
  onPick: (day: Day) => void;
  offer: (day: Day) => DayOffer;
  months?: 1 | 2;
  lastDay?: Day;
}
const WEEKDAYS = [
  ['M', 'Monday'],
  ['T', 'Tuesday'],
  ['W', 'Wednesday'],
  ['T', 'Thursday'],
  ['F', 'Friday'],
  ['S', 'Saturday'],
  ['S', 'Sunday'],
] as const;
const MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

/** The booking calendar. The number under a day is how many times are free, so a full week is visible before clicking. */
export function Calendar({ today, value, onPick, offer, months = 1, lastDay = addDays(today, 180) }: Props) {
  const [month, setMonth] = useState((value ?? today).slice(0, 7) + '-01');
  const [cursor, setCursor] = useState<Day>(value ?? today);
  const root = useRef<HTMLDivElement>(null);
  const first = `${today.slice(0, 7)}-01`;
  const shown = Array.from({ length: months }, (_, i) => addMonths(month, i));
  const visible = (day: Day) => shown.some((m) => m.slice(0, 7) === day.slice(0, 7));
  // One tab stop for the whole calendar; arrows move inside it.
  const stop = visible(cursor) ? cursor : month < today ? today : month;

  const onKeyDown = (e: KeyboardEvent) => {
    const step = MOVES[e.key];
    if (!step) return;
    e.preventDefault();
    const next = addDays(stop, step);
    if (next < today || next > lastDay) return;
    setCursor(next);
    if (!visible(next)) setMonth(step > 0 ? addMonths(month, 1) : addMonths(month, -1));
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus());
  };

  return (
    <div className={`calendar calendar-${months}`} ref={root}>
      <button
        type="button"
        className="icon-btn cal-prev"
        aria-label="Previous month"
        disabled={month <= first}
        onClick={() => setMonth(addMonths(month, -1))}
      >
        <CaretLeft size={16} weight="bold" />
      </button>
      <button
        type="button"
        className="icon-btn cal-next"
        aria-label="Next month"
        disabled={addMonths(month, months) > lastDay}
        onClick={() => setMonth(addMonths(month, 1))}
      >
        <CaretRight size={16} weight="bold" />
      </button>
      {shown.map((m) => (
        // The keys belong to the day buttons inside; listening here saves one handler per day.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
        <table key={m} onKeyDown={onKeyDown}>
          <caption aria-live="polite">{fmtMonth(m)}</caption>
          <thead>
            <tr>
              {WEEKDAYS.map(([letter, name]) => (
                <th key={name} scope="col">
                  <abbr title={name}>{letter}</abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {monthGrid(m).map((week, i) => (
              <tr key={i}>
                {week.map((day, j) => {
                  if (!day) return <td key={j} />;
                  const o = day < today || day > lastDay ? undefined : offer(day);
                  const open = o === 'any' || (typeof o === 'number' && o > 0);
                  const says =
                    o === 'any' ? '' : o === undefined ? ', not available' : o === 0 ? ', fully booked' : `, ${o} free`;
                  return (
                    <td key={j}>
                      <button
                        type="button"
                        data-day={day}
                        tabIndex={day === stop ? 0 : -1}
                        className={`day${open ? ' day-open' : ''}${o === 0 ? ' day-full' : ''}${day === today ? ' day-today' : ''}`}
                        aria-disabled={!open || undefined}
                        aria-pressed={day === value}
                        aria-label={`${fmtLongDay(day)}${says}`}
                        onClick={() => {
                          setCursor(day);
                          if (open) onPick(day);
                        }}
                      >
                        {Number(day.slice(8))}
                        <small>{typeof o === 'number' && o > 0 ? o : o === 0 ? 'full' : ''}</small>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}
