import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent,
  type PointerEvent,
  type SetStateAction,
} from 'react';
import { Link } from 'react-router';
import { Page } from '../../layout/Page.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { useVisits } from '../../lib/queries.ts';
import { useMe, useNow } from '../../lib/session.tsx';
import { addDays, dayOf, fmtDay, fmtLongDay, fmtTime, fmtWeekday, halfHours, startOfWeek, timeOf } from '../../lib/time.ts';
import type { Slot } from '../../lib/types.ts';
import { buildWeek, copyToNextWeek, type Cell } from '../../lib/week.ts';
import { Async, ErrorNote } from '../../ui/Async.tsx';
import { Button } from '../../ui/Button.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { VisitStatus } from '../../ui/Status.tsx';
import { useToast } from '../../ui/Toast.tsx';
import { NotVerified } from './Today.tsx';
import { groupBy } from '../../lib/group.ts';

const ROWS = halfHours(7, 21);
const STEP: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** The doctor's week. Press or drag over empty half hours to open them; patients can then book exactly those. */
export function Schedule() {
  const { data: user } = useMe();
  const id = user!.doctorId!;
  const { now, today } = useNow();
  const client = useQueryClient();
  const toast = useToast();
  const [monday, setMonday] = useState(startOfWeek(today));
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState<Extract<Cell, { kind: 'booked' }> | null>(null);
  const visits = useVisits();
  const slots = useQuery({ queryKey: ['doctors', id, 'slots'], queryFn: () => api.get<Slot[]>(`/slots/doctor/${id}`) });
  const week = buildWeek(monday, ROWS, slots.data ?? [], visits.data ?? [], now);
  const pickedCells = [...picked].map((key) => week.get(key)).filter((c): c is Cell => c !== undefined);
  const toOpen = pickedCells.filter((c) => c.kind === 'empty');
  const toRemove = pickedCells.filter((c) => c.kind === 'free');

  const create = (days: Map<string, string[]>) =>
    Promise.all([...days].map(([slotDate, slotTimes]) => api.post('/slots/create', { slotDate, slotTimes })));
  const settle = async (message: string) => {
    setPicked(new Set());
    await client.invalidateQueries({ queryKey: ['doctors'] });
    toast(message);
  };
  const open = useMutation({
    mutationFn: () =>
      create(new Map([...groupBy(toOpen, (c) => dayOf(c.at))].map(([day, cells]) => [day, cells.map((c) => timeOf(c.at))]))),
    onSuccess: () => settle(`${toOpen.length} ${toOpen.length === 1 ? 'time is' : 'times are'} open for booking.`),
    onError: () => slots.refetch(),
  });
  const remove = useMutation({
    mutationFn: async () => {
      // A patient may have booked one of them a second ago. Remove the rest and say so.
      const results = await Promise.allSettled(toRemove.map((c) => api.del(`/slots/${c.slot.slotId}`)));
      const failed = results.filter((r) => r.status === 'rejected');
      const broken = failed.find((r) => !(r.reason instanceof ApiError && r.reason.status === 404));
      if (broken) throw broken.reason;
      return failed.length;
    },
    onSuccess: (taken) => settle(taken ? `${taken} had just been booked and stay. The others are removed.` : 'Removed.'),
    onError: () => slots.refetch(),
  });
  const copy = useMutation({
    mutationFn: async () => {
      const days = copyToNextWeek(slots.data ?? [], monday);
      await create(days);
      return [...days.values()].flat().length;
    },
    onSuccess: async (n) => {
      await settle(n ? `${n} times copied.` : 'Next week already has all of these times.');
      setMonday(addDays(monday, 7));
    },
  });
  const turn = (to: string) => {
    setPicked(new Set());
    setMonday(to);
  };
  const weekSlots = (slots.data ?? []).filter((s) => s.slotDate >= monday && s.slotDate <= addDays(monday, 6));

  return (
    <Page title="Schedule">
      {!user?.isVerified && <NotVerified />}
      <div className="week-bar">
        <h2>
          {fmtDay(monday).slice(4)} to {fmtDay(addDays(monday, 6)).slice(4)}
        </h2>
        {monday !== startOfWeek(today) && <Button onClick={() => turn(startOfWeek(today))}>This week</Button>}
        {weekSlots.length > 0 && monday >= startOfWeek(today) && (
          <Button busy={copy.isPending} onClick={() => copy.mutate()}>
            Copy to next week
          </Button>
        )}
        <span>
          <button type="button" className="icon-btn" aria-label="Previous week" onClick={() => turn(addDays(monday, -7))}>
            <CaretLeft size={18} weight="bold" />
          </button>
          <button type="button" className="icon-btn" aria-label="Next week" onClick={() => turn(addDays(monday, 7))}>
            <CaretRight size={18} weight="bold" />
          </button>
        </span>
      </div>
      {/* Always in the same place above the grid: anything floating would cover the cells being dragged over. */}
      <div className="pickbar">
        {picked.size ? (
          <>
            <p role="status">{picked.size} picked</p>
            <Button onClick={() => setPicked(new Set())}>Clear</Button>
            {toRemove.length > 0 && (
              <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
                Remove {toRemove.length} open
              </Button>
            )}
            {toOpen.length > 0 && (
              <Button look="primary" busy={open.isPending} onClick={() => open.mutate()}>
                Open {toOpen.length} for booking
              </Button>
            )}
          </>
        ) : (
          <p className="muted">
            Press half hours, or drag across several, to open them for booking. With a keyboard: arrow keys to move, space to
            pick.
          </p>
        )}
      </div>
      <ul className="legend" aria-label="Legend">
        <li>
          <i className="cell-free" /> Open for booking
        </li>
        <li>
          <i className="cell-booked" /> Visit
        </li>
        <li>
          <i className="cell-picked" /> Picked
        </li>
      </ul>
      <ErrorNote error={open.error ?? remove.error ?? copy.error} />
      <Async query={slots} rows={5}>
        {() => <WeekGrid monday={monday} today={today} week={week} picked={picked} onPicked={setPicked} onShow={setShown} />}
      </Async>
      {shown && (
        <Dialog title={`${fmtLongDay(shown.at)}, ${fmtTime(shown.at)}`} onClose={() => setShown(null)}>
          {shown.visits.map((v) => (
            <div key={v.key} className="stack">
              <div>
                <h3>{v.patientName}</h3>
                <p>{v.reason || 'No reason given'}</p>
              </div>
              <VisitStatus state={v.state} forDoctor />
              <Link to={v.state === 'requested' ? '/practice' : `/practice/patients/${v.patientId}`}>
                {v.state === 'requested' ? 'Answer this request' : 'Open patient'}
              </Link>
            </div>
          ))}
        </Dialog>
      )}
    </Page>
  );
}

interface GridProps {
  monday: string;
  today: string;
  week: Map<string, Cell>;
  picked: ReadonlySet<string>;
  onPicked: Dispatch<SetStateAction<ReadonlySet<string>>>;
  onShow: (cell: Extract<Cell, { kind: 'booked' }>) => void;
}
function WeekGrid({ monday, today, week, picked, onPicked, onShow }: GridProps) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const root = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState({ col: 0, row: ROWS.indexOf('09:00') });
  const painting = useRef<'add' | 'remove' | null>(null);
  const pickable = (cell?: Cell) => cell?.kind === 'empty' || cell?.kind === 'free';

  useEffect(() => {
    // Start at the working day, not at seven in the morning.
    // On a phone, at today.
    const column = root.current?.querySelector<HTMLElement>('.week-head-today');
    root.current?.scrollTo({ top: 34 * 2, left: Math.max(0, (column?.offsetLeft ?? 0) - 70) });
    const stop = () => (painting.current = null);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);

  const paint = (key: string) => {
    if (!pickable(week.get(key)) || !painting.current) return;
    const mode = painting.current;
    // From the latest state: a fast drag crosses several cells before the next render.
    onPicked((before) => {
      const next = new Set(before);
      if (mode === 'add') next.add(key);
      else next.delete(key);
      return next;
    });
  };
  const toggle = (key: string) => {
    const cell = week.get(key);
    if (cell?.kind === 'booked') return onShow(cell);
    painting.current = picked.has(key) ? 'remove' : 'add';
    paint(key);
    painting.current = null;
  };
  // Dragging paints with a mouse or pen. A finger has to be able to scroll the grid, so it picks by tapping.
  const onPointerDown = (e: PointerEvent, key: string) => {
    if (e.pointerType === 'touch' || e.button !== 0 || !pickable(week.get(key))) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    painting.current = picked.has(key) ? 'remove' : 'add';
    paint(key);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = STEP[e.key];
    if (!step) return;
    e.preventDefault();
    const col = Math.min(6, Math.max(0, cursor.col + step[0]));
    const row = Math.min(ROWS.length - 1, Math.max(0, cursor.row + step[1]));
    setCursor({ col, row });
    root.current?.querySelector<HTMLElement>(`[data-cell="${col}-${row}"]`)?.focus();
  };

  return (
    // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- the cells take focus, one at a time (roving tabindex)
    <div
      className="week"
      ref={root}
      role="grid"
      aria-label="Week, by half hour"
      aria-multiselectable="true"
      onKeyDown={onKeyDown}
    >
      <div role="row" className="contents">
        <div className="week-head week-corner" role="columnheader">
          <span className="sr-only">Time</span>
        </div>
        {days.map((day) => (
          <div key={day} role="columnheader" className={`week-head${day === today ? ' week-head-today' : ''}`}>
            {fmtWeekday(day)}
            <b>{Number(day.slice(8))}</b>
            {day === today && <span className="sr-only">, today</span>}
          </div>
        ))}
      </div>
      {ROWS.map((time, row) => (
        <Fragment key={time}>
          <div role="row" className="contents">
            <div className="week-time" role="rowheader">
              {row % 2 === 0 ? fmtTime(`${monday}T${time}`) : <span className="sr-only">{fmtTime(`${monday}T${time}`)}</span>}
            </div>
            {days.map((day, col) => {
              const key = `${day}T${time}`;
              const cell = week.get(key)!;
              const on = picked.has(key);
              const says = on
                ? 'picked'
                : { past: 'past', empty: 'closed', free: 'open for booking', booked: `visit, ${cell.label}` }[cell.kind];
              return (
                <div
                  key={key}
                  role="gridcell"
                  data-cell={`${col}-${row}`}
                  tabIndex={cursor.col === col && cursor.row === row ? 0 : -1}
                  aria-selected={pickable(cell) ? on : undefined}
                  aria-label={`${fmtLongDay(day)} ${fmtTime(cell.at)}, ${says}`}
                  className={`cell cell-${cell.kind}${on ? ' cell-picked' : ''}`}
                  onFocus={() => setCursor({ col, row })}
                  onPointerDown={(e) => onPointerDown(e, key)}
                  onPointerEnter={() => paint(key)}
                  onClick={(e) => {
                    // Mouse picking already happened on pointer down; this is for touch, booked cells and assistive technology.
                    const touch = (e.nativeEvent as globalThis.PointerEvent).pointerType === 'touch' || e.detail === 0;
                    if (touch || cell.kind === 'booked') toggle(key);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== ' ' && e.key !== 'Enter') return;
                    e.preventDefault();
                    toggle(key);
                  }}
                >
                  {on ? 'Picked' : cell.kind === 'free' && timeOf(cell.at) !== time ? fmtTime(cell.at) : cell.label}
                </div>
              );
            })}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
