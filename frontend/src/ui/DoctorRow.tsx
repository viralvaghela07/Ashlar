import { Link } from 'react-router';
import { groupBy } from '../lib/group.ts';
import { dayOf, fmtRelativeDay, fmtTime } from '../lib/time.ts';
import type { DoctorListing } from '../lib/types.ts';
import { Portrait } from './Portrait.tsx';
import { Rating, rupees, Verified } from './Status.tsx';

export function DoctorRow({ doctor: d, today }: { doctor: DoctorListing; today: string }) {
  const name = `Dr. ${d.firstName} ${d.lastName}`;
  const days = [...groupBy(d.nextOpenings, dayOf)].slice(0, 2);
  return (
    <article className="doctor">
      <Portrait name={name} photo={d.photoUrl} size="m" />
      <div className="doctor-info">
        <h2>
          <Link to={`/doctors/${d.id}`}>{name}</Link>
        </h2>
        <p>
          {d.specialization}
          {d.experienceYears ? `, ${d.experienceYears} years` : ''}
        </p>
        <p className="muted">{[d.hospitalAffiliation, d.city].filter(Boolean).join(', ')}</p>
        <p>
          <Rating value={d.rating} count={d.reviewCount} />
        </p>
        <Verified />
        <p className="doctor-fee">
          <strong>{rupees(d.consultationFee)}</strong> <span className="muted">per visit</span>
        </p>
      </div>
      <div className="openings">
        <h3>{days.length ? 'Next free times' : 'Takes requests'}</h3>
        {days.map(([day, times]) => (
          <div key={day} className="openings-day">
            <span className="muted">{fmtRelativeDay(day, today)}</span>
            <div className="times">
              {times.slice(0, 3).map((at) => (
                <Link
                  key={at}
                  className="time"
                  to={`/book/${d.id}?at=${at}`}
                  aria-label={`Book ${fmtRelativeDay(day, today)} ${fmtTime(at)} with ${name}`}
                >
                  {fmtTime(at)}
                </Link>
              ))}
            </div>
          </div>
        ))}
        {!days.length && <p className="muted">This doctor does not publish times. Suggest one and they will confirm it.</p>}
        <p className="openings-all">
          <Link to={`/book/${d.id}`}>{days.length ? 'All times' : 'Suggest a time'}</Link>
        </p>
      </div>
    </article>
  );
}
