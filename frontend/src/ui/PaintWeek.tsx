import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TIMES = ['9:00', '9:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30'];
const STEP: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** An empty week to try out, before making an account. It works like the real schedule and saves nothing. */
export function PaintWeek() {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [cursor, setCursor] = useState({ col: 0, row: 0 });
  const mode = useRef<boolean | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stop = () => (mode.current = null);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, []);
  const set = (key: string, on: boolean) =>
    setOpen((before) => {
      const next = new Set(before);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const onKeyDown = (e: KeyboardEvent) => {
    const step = STEP[e.key];
    if (!step) return;
    e.preventDefault();
    const col = Math.min(6, Math.max(0, cursor.col + step[0]));
    const row = Math.min(TIMES.length - 1, Math.max(0, cursor.row + step[1]));
    setCursor({ col, row });
    root.current?.querySelector<HTMLElement>(`[data-p="${col}-${row}"]`)?.focus();
  };
  const hours = open.size / 2;
  return (
    <div className="paint">
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- arrow keys move between the buttons inside */}
      <div className="paint-grid" ref={root} onKeyDown={onKeyDown}>
        <span />
        {DAYS.map((d) => (
          <b key={d}>
            <abbr title={d}>{d.slice(0, 3)}</abbr>
          </b>
        ))}
        {TIMES.map((t, row) => [
          <span key={t} className="paint-time">
            {row % 2 === 0 && t}
          </span>,
          ...DAYS.map((d, col) => {
            const key = `${col}-${row}`;
            const on = open.has(key);
            return (
              <button
                key={key}
                type="button"
                data-p={key}
                tabIndex={cursor.col === col && cursor.row === row ? 0 : -1}
                aria-pressed={on}
                aria-label={`${d} ${t}`}
                onFocus={() => setCursor({ col, row })}
                onPointerDown={(e) => {
                  if (e.pointerType === 'touch' || e.button !== 0) return;
                  e.currentTarget.releasePointerCapture(e.pointerId);
                  mode.current = !on;
                  set(key, !on);
                }}
                onPointerEnter={() => mode.current !== null && set(key, mode.current)}
                onClick={(e) => {
                  const pointer = (e.nativeEvent as PointerEvent).pointerType;
                  if (e.detail === 0 || pointer === 'touch') set(key, !on); // a mouse already did it on press
                }}
              />
            );
          }),
        ])}
      </div>
      <p role="status">
        {open.size ? (
          <>
            <b>{hours === 1 ? '1 hour' : `${hours} hours`}</b> open. Patients could now book{' '}
            {open.size === 1 ? 'one visit' : `${open.size} visits`}.
          </>
        ) : (
          'Press or drag over the half hours you would like to work.'
        )}
      </p>
    </div>
  );
}
