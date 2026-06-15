import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Page, Section } from '../../layout/Page.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { groupBy } from '../../lib/group.ts';
import { useMe, useNow } from '../../lib/session.tsx';
import { dayOf, fmtDate, fmtRelativeDay, fmtTime } from '../../lib/time.ts';
import type { Doctor, Review, Slot } from '../../lib/types.ts';
import { Async } from '../../ui/Async.tsx';
import { ButtonLink } from '../../ui/Button.tsx';
import { Portrait } from '../../ui/Portrait.tsx';
import { Rating, rupees, Verified } from '../../ui/Status.tsx';
import { Stars } from '../../ui/Stars.tsx';
import { NotFound } from './NotFound.tsx';

export function DoctorPage() {
  const { id } = useParams();
  const doctor = useQuery({
    queryKey: ['doctors', id],
    queryFn: () => api.get<Doctor>(`/doctors/${id}`),
    retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status === 404),
  });
  const reviews = useQuery({ queryKey: ['doctors', id, 'reviews'], queryFn: () => api.get<Review[]>(`/reviews/doctor/${id}`) });
  if (doctor.error instanceof ApiError && doctor.error.status === 404) return <NotFound what="This doctor is not listed" />;
  const name = doctor.data ? `Dr. ${doctor.data.firstName} ${doctor.data.lastName}` : 'Doctor';
  return (
    <Page title={name} back={{ to: '/doctors', label: 'All doctors' }} heading={<>{name}</>}>
      <Async query={doctor}>
        {(d) => (
          <div className="profile">
            <div className="profile-main">
              <div className="profile-head profile-intro">
                <Portrait name={name} photo={d.photoUrl} size="l" />
                <div>
                  <p>
                    <strong>{d.specialization}</strong>
                  </p>
                  <p className="muted">{[d.hospitalAffiliation, d.city, d.state].filter(Boolean).join(', ')}</p>
                  <Rating value={d.rating} count={d.reviewCount} />
                  <Verified />
                </div>
              </div>
              <Section title="Training and experience">
                <dl className="facts">
                  <div>
                    <dt>Qualifications</dt>
                    <dd>{d.qualification ?? 'Not stated'}</dd>
                  </div>
                  <div>
                    <dt>Experience</dt>
                    <dd>{d.experienceYears ? `${d.experienceYears} years` : 'Not stated'}</dd>
                  </div>
                  <div>
                    <dt>Sees patients at</dt>
                    <dd>{d.hospitalAffiliation ?? 'Ask the doctor'}</dd>
                  </div>
                </dl>
              </Section>
              <Section title="What patients said">
                <Async query={reviews} rows={1}>
                  {(list) =>
                    list.length ? (
                      <ul className="reviews">
                        {list.map((r) => (
                          <li key={r.reviewId} className="stack">
                            <div>
                              <Stars value={r.rating} />
                              <p className="muted small">Patient, {fmtDate(r.createdAt)}</p>
                            </div>
                            {r.feedback && <p>{r.feedback}</p>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted">No reviews yet. Only patients who had a visit here can write one.</p>
                    )
                  }
                </Async>
              </Section>
            </div>
            <Booking doctor={d} name={name} />
          </div>
        )}
      </Async>
    </Page>
  );
}

function Booking({ doctor, name }: { doctor: Doctor; name: string }) {
  const { data: user } = useMe();
  const { now, today } = useNow();
  const slots = useQuery({
    queryKey: ['doctors', doctor.id, 'slots'],
    queryFn: () => api.get<Slot[]>(`/slots/doctor/${doctor.id}`),
  });
  const free = (slots.data ?? [])
    .filter((s) => s.isAvailable)
    .map((s) => `${s.slotDate}T${s.slotTime.slice(0, 5)}`)
    .filter((at) => at > now);
  const days = [...groupBy(free, dayOf)].slice(0, 3);
  return (
    <aside className="booking" aria-label="Book a visit">
      <p className="booking-price">
        {rupees(doctor.consultationFee)} <span>per visit, paid at the clinic</span>
      </p>
      <Async query={slots} rows={1}>
        {() =>
          days.length ? (
            <div className="openings">
              {days.map(([day, times]) => (
                <div key={day} className="openings-day">
                  <span className="muted">{fmtRelativeDay(day, today)}</span>
                  <div className="times">
                    {times.slice(0, 4).map((at) => (
                      <Link
                        key={at}
                        className="time"
                        to={`/book/${doctor.id}?at=${at}`}
                        aria-label={`Book ${fmtRelativeDay(day, today)} ${fmtTime(at)}`}
                      >
                        {fmtTime(at)}
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">{name} does not publish times. Suggest one and they will confirm it.</p>
          )
        }
      </Async>
      {user && user.role !== 'patient' ? (
        <p className="note">Visits are booked from a patient account.</p>
      ) : (
        <ButtonLink to={`/book/${doctor.id}`} look="primary" wide>
          {days.length ? 'See all times' : 'Suggest a time'}
        </ButtonLink>
      )}
      <p className="small muted">You choose, the doctor confirms. Cancelling is free.</p>
    </aside>
  );
}
export const BrowseButton = () => (
  <ButtonLink to="/doctors" look="primary">
    Find a doctor
  </ButtonLink>
);
