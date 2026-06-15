import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../lib/api.ts';
import { useNow } from '../lib/session.tsx';
import { fmtRelativeDay, fmtTime } from '../lib/time.ts';
import type { DoctorListing } from '../lib/types.ts';

export const useDoctors = () =>
  useQuery({ queryKey: ['doctors', 'search', {}], queryFn: () => api.get<DoctorListing[]>('/doctors'), refetchInterval: 60_000 });

/** The next free times across all doctors, like departures at a station. Real data, refreshed every minute. */
export function Board({ rows = 6 }: { rows?: number }) {
  const doctors = useDoctors();
  const { now, today } = useNow();
  // At most two times per doctor, so one busy calendar does not fill the board.
  const next = (doctors.data ?? [])
    .flatMap((d) =>
      d.nextOpenings
        .filter((at) => at > now)
        .slice(0, 2)
        .map((at) => ({ at, d })),
    )
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, rows);
  return (
    <section className="board" aria-label="Next free times">
      <header>
        <h2>Next free times</h2>
        <span className="board-live">
          <i aria-hidden="true" /> Live
        </span>
      </header>
      <ol>
        {next.map(({ at, d }) => (
          <li key={`${d.id}${at}`}>
            <Link to={`/book/${d.id}?at=${at}`}>
              <span className="board-time">
                <b>{fmtTime(at)}</b>
                {fmtRelativeDay(at, today)}
              </span>
              <span className="board-who">
                <b>
                  Dr. {d.firstName} {d.lastName}
                </b>
                {[d.specialization, d.city].filter(Boolean).join(', ')}
              </span>
              <span className="board-go">Book</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
