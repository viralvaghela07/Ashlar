import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Flow } from '../../layout/Flow.tsx';
import { Page } from '../../layout/Page.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { groupBy } from '../../lib/group.ts';
import { homeFor, useMe, useNow } from '../../lib/session.tsx';
import { dayOf, fmtDate, fmtLongDay, fmtTime, halfHours, readDay, readerIsElsewhere, readWall } from '../../lib/time.ts';
import type { Appointment, Doctor, Slot } from '../../lib/types.ts';
import { Async, ErrorNote } from '../../ui/Async.tsx';
import { ArchMark } from '../../ui/ArchMark.tsx';
import { ButtonLink } from '../../ui/Button.tsx';
import { Calendar, type DayOffer } from '../../ui/Calendar.tsx';
import { TextArea } from '../../ui/Field.tsx';
import { Portrait } from '../../ui/Portrait.tsx';
import { Rating, rupees } from '../../ui/Status.tsx';
import { AccountFields, useAccountForm } from './AccountFields.tsx';
import { NotFound } from './NotFound.tsx';

const KINDS = ['First visit', 'Follow-up', 'Results to discuss', 'Something else'] as const;
type Step = 'time' | 'about' | 'account' | 'check';

/**
 * Booking, one question at a time. The chosen time lives in the address, so it can be reloaded or shared.
 * What the visit is about is medical, so it stays in memory only and never reaches the address or browser storage.
 * Signing in happens inside the flow; nothing typed before is lost.
 */
export function Book() {
  const { id = '' } = useParams();
  const me = useMe();
  const doctor = useQuery({
    queryKey: ['doctors', id],
    queryFn: () => api.get<Doctor>(`/doctors/${id}`),
    retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status === 404),
  });
  if (doctor.error instanceof ApiError && doctor.error.status === 404)
    return (
      <main id="main">
        <NotFound what="This doctor is not listed" />
      </main>
    );
  if (!doctor.data || me.isPending)
    return (
      <main id="main" className="page">
        <Async query={doctor}>{() => <></>}</Async>
      </main>
    );
  if (me.data && me.data.role !== 'patient')
    return (
      <main id="main">
        <Page title="Visits are booked from a patient account" narrow>
          <p>
            You are signed in as {me.data.role === 'doctor' ? 'a doctor' : 'an administrator'}. To book for yourself, sign out and
            use a patient account with another email address.
          </p>
          <div className="spacer" />
          <ButtonLink to={homeFor(me.data)}>Go back</ButtonLink>
        </Page>
      </main>
    );
  return <Steps doctor={doctor.data} signedIn={Boolean(me.data)} />;
}

function Steps({ doctor, signedIn }: { doctor: Doctor; signedIn: boolean }) {
  const name = `Dr. ${doctor.firstName} ${doctor.lastName}`;
  const { now, today, utcOffset } = useNow();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const at = readWall(params.get('at'));
  const day = at ? dayOf(at) : readDay(params.get('day'));
  const choose = (next: Record<string, string>) => setParams(next, { replace: true, preventScrollReset: true });

  const [step, setStep] = useState<Step>(at ? 'about' : 'time');
  const [about, setAbout] = useState<{ kind: string; text: string }>({ kind: '', text: '' });
  // Decided once, so the number of steps does not change under somebody who signs in halfway.
  const [order] = useState<Step[]>(signedIn ? ['time', 'about', 'check'] : ['time', 'about', 'account', 'check']);
  const [sent, setSent] = useState<Appointment | null>(null);
  const account = useAccountForm({ onEntered: () => setStep('check') });

  const slots = useQuery({
    queryKey: ['doctors', doctor.id, 'slots'],
    queryFn: () => api.get<Slot[]>(`/slots/doctor/${doctor.id}`),
  });
  const byDay = groupBy(
    (slots.data ?? []).filter((s) => `${s.slotDate}T${s.slotTime}` > now),
    (s) => s.slotDate,
  );
  const publishes = byDay.size > 0;
  const offer = (d: string): DayOffer => (publishes ? byDay.get(d)?.filter((s) => s.isAvailable).length : 'any');
  const timesOn = (d: string) =>
    publishes
      ? (byDay.get(d) ?? []).filter((s) => s.isAvailable).map((s) => s.slotTime.slice(0, 5))
      : halfHours(9, 20).filter((t) => `${d}T${t}` > now);
  const stillFree = at !== null && timesOn(dayOf(at)).includes(at.slice(11));
  const gone = slots.isSuccess && at !== null && !stillFree && !sent;

  const reason = [about.kind, about.text.trim()].filter(Boolean).join(': ');
  const book = useMutation({
    mutationFn: () =>
      api.post<Appointment>('/appointments/book', { doctorId: doctor.id, appointmentDateTime: at, reason: reason || undefined }),
    onSuccess: (visit) => {
      setSent(visit);
      void client.invalidateQueries({ queryKey: ['visits'] });
      void client.invalidateQueries({ queryKey: ['doctors'] });
    },
    onError: () => slots.refetch(),
  });
  // Somebody else took the time, or the link is old: go back to choosing, and say why.
  const [taken, setTaken] = useState<string | null>(null);
  useEffect(() => {
    if (!gone || !at) return;
    setTaken(at);
    setStep('time');
    setParams({ day: dayOf(at) }, { replace: true });
  }, [gone, at, setParams]);

  if (sent) return <Sent visit={sent} name={name} />;

  const index = order.indexOf(step);
  const back = index > 0 ? () => setStep(order[index - 1]!) : undefined;
  const advance = () => setStep(order[index + 1]!);
  const common = {
    title: `Book ${name}`,
    step: index + 1,
    steps: order.length,
    exit: `/doctors/${doctor.id}`,
    onBack: back,
    aside: <Summary doctor={doctor} name={name} at={stillFree ? at : null} reason={step === 'check' ? '' : reason} />,
  };

  if (step === 'time')
    return (
      <Flow
        {...common}
        question="When would suit you?"
        intro={
          publishes
            ? 'The number under a day is how many times are free.'
            : `${name} does not publish times. Suggest one and they will confirm it.`
        }
        next="Next"
        nextDisabled={!stillFree}
        onNext={advance}
      >
        {taken && (
          <p className="note note-bad" role="alert">
            {fmtTime(taken)} on {fmtLongDay(taken)} is no longer free. Please choose another time. Nothing was booked.
          </p>
        )}
        <Async query={slots} rows={2}>
          {() => (
            <>
              <Calendar
                key={String(publishes)}
                months={2}
                today={today}
                value={day}
                offer={offer}
                onPick={(d) => choose({ day: d })}
              />
              {day && (
                <fieldset key={day} className="pick-time times-in">
                  <legend>{fmtLongDay(day)}</legend>
                  <div className="times">
                    {timesOn(day).map((t) => (
                      <button
                        key={t}
                        type="button"
                        className="time"
                        aria-pressed={at?.slice(11) === t}
                        onClick={() => (setTaken(null), choose({ at: `${day}T${t}` }))}
                      >
                        {fmtTime(`${day}T${t}`)}
                      </button>
                    ))}
                    {!timesOn(day).length && <p className="muted">Nothing is free on this day.</p>}
                  </div>
                </fieldset>
              )}
              {readerIsElsewhere(utcOffset) && (
                <p className="hint">All times are local time at the clinic, not where you are now.</p>
              )}
            </>
          )}
        </Async>
      </Flow>
    );

  if (step === 'about')
    return (
      <Flow
        {...common}
        question="What is the visit about?"
        intro="It helps the doctor prepare. Only they see it."
        next="Next"
        onNext={advance}
      >
        <fieldset>
          <legend className="sr-only">Kind of visit</legend>
          <div className="choices choices-2">
            {KINDS.map((k) => (
              <label key={k} className="choice">
                <input
                  type="radio"
                  name="kind"
                  value={k}
                  required
                  checked={about.kind === k}
                  onChange={() => setAbout({ ...about, kind: k })}
                />
                <strong>{k}</strong>
              </label>
            ))}
          </div>
        </fieldset>
        <TextArea
          label="In your own words"
          name="text"
          rows={5}
          maxLength={1800}
          value={about.text}
          onChange={(e) => setAbout({ ...about, text: e.target.value })}
          hint="What bothers you, since when, and what you already tried."
        />
        <p className="small muted">
          Chest pain, trouble breathing or heavy bleeding? Do not book. Call <a href="tel:112">112</a>.
        </p>
      </Flow>
    );

  if (step === 'account')
    return (
      <Flow
        {...common}
        question={account.mode === 'join' ? 'Who is coming?' : 'Welcome back'}
        intro={account.intro}
        next={account.mode === 'join' ? 'Create account' : 'Sign in'}
        busy={account.busy}
        onNext={account.submit}
      >
        <AccountFields account={account} />
      </Flow>
    );

  return (
    <Flow
      {...common}
      aside={undefined}
      question="Is everything right?"
      next="Ask for this visit"
      busy={book.isPending}
      nextDisabled={!stillFree}
      onNext={() => book.mutate()}
    >
      <div className="check-card">
        <div className="check-doctor">
          <Portrait name={name} photo={doctor.photoUrl} size="s" />
          <div>
            <h2>{name}</h2>
            <p className="muted">{doctor.specialization}</p>
          </div>
        </div>
        <Line label="When" change={() => setStep('time')}>
          {at && `${fmtLongDay(at)}, ${fmtTime(at)}`}
        </Line>
        <Line label="Where">
          {[doctor.hospitalAffiliation, doctor.city].filter(Boolean).join(', ') || 'The clinic will tell you'}
        </Line>
        <Line label="About" change={() => setStep('about')}>
          {reason}
        </Line>
        <Line label="Fee">{rupees(doctor.consultationFee)}, paid at the clinic</Line>
      </div>
      <ErrorNote error={book.error instanceof ApiError && book.error.status === 409 ? null : book.error} />
      <p className="muted">
        The visit is fixed once {name} confirms. You can move or cancel it at no cost. Your records stay closed unless you open
        them.
      </p>
      {!signedIn && (
        <p className="note note-bad">
          You are not signed in any more.{' '}
          <button
            type="button"
            className="link-btn"
            onClick={() => void navigate(`/login?next=${encodeURIComponent(`/book/${doctor.id}?at=${at}`)}`)}
          >
            Sign in again
          </button>
        </p>
      )}
    </Flow>
  );
}

const Line = ({ label, change, children }: { label: string; change?: () => void; children: ReactNode }) => (
  <div className="check-line">
    <span className="muted">{label}</span>
    <p>{children}</p>
    {change && (
      <button type="button" className="link-btn" onClick={change}>
        Change<span className="sr-only"> {label.toLowerCase()}</span>
      </button>
    )}
  </div>
);

function Summary({ doctor, name, at, reason }: { doctor: Doctor; name: string; at: string | null; reason: string }) {
  return (
    <div className="summary">
      <div className="check-doctor">
        <Portrait name={name} photo={doctor.photoUrl} size="s" />
        <div>
          <h2>{name}</h2>
          <p className="muted">{doctor.specialization}</p>
          <Rating value={doctor.rating} count={doctor.reviewCount} />
        </div>
      </div>
      <dl>
        <div>
          <dt>When</dt>
          <dd>{at ? `${fmtLongDay(at)}, ${fmtTime(at)}` : 'Not chosen yet'}</dd>
        </div>
        {reason && (
          <div>
            <dt>About</dt>
            <dd className="clamp">{reason}</dd>
          </div>
        )}
        <div>
          <dt>Where</dt>
          <dd>{[doctor.hospitalAffiliation, doctor.city].filter(Boolean).join(', ') || 'The clinic will tell you'}</dd>
        </div>
        <div>
          <dt>Fee, paid at the clinic</dt>
          <dd>{rupees(doctor.consultationFee)}</dd>
        </div>
      </dl>
    </div>
  );
}

function Sent({ visit, name }: { visit: Appointment; name: string }) {
  const at = visit.appointmentDateTime;
  return (
    <main id="main" className="sent dark">
      <div className="sent-in">
        <ArchMark size={104} build />
        <Page title={`Sent to ${name}`}>
          <p className="lead">
            You asked for {fmtLongDay(at)} at {fmtTime(at)}. It is held for you until they answer.
          </p>
          <ol className="sent-steps">
            <li>
              <b>Now</b> {name} sees your request.
            </li>
            <li>
              <b>Next</b> Their answer arrives in your inbox.
            </li>
            <li>
              <b>{fmtDate(at)}</b> Bring earlier results and a list of medicines you take.
            </li>
          </ol>
          <div className="row">
            <ButtonLink to={`/visits/${visit.appointmentId}`} look="light">
              Open the visit
            </ButtonLink>
            <ButtonLink to="/records" look="outline">
              Add a document
            </ButtonLink>
          </div>
          <p>
            <Link to="/doctors">Back to the doctors</Link>
          </p>
        </Page>
      </div>
    </main>
  );
}
