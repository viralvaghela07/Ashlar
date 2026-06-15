import { CalendarPlus } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Page, Section } from '../../layout/Page.tsx';
import { api } from '../../lib/api.ts';
import { usePrescriptions, useVisits } from '../../lib/queries.ts';
import { useNow } from '../../lib/session.tsx';
import { fmtLongDay, fmtMonth, fmtTime, halfHours, visitIcs } from '../../lib/time.ts';
import type { Doctor, Slot } from '../../lib/types.ts';
import { isOpen, type Visit } from '../../lib/visits.ts';
import { Async, ErrorNote } from '../../ui/Async.tsx';
import { Button } from '../../ui/Button.tsx';
import { Calendar } from '../../ui/Calendar.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { TextArea, formValues } from '../../ui/Field.tsx';
import { rupees, UrgencyMark, VisitStatus } from '../../ui/Status.tsx';
import { Stars } from '../../ui/Stars.tsx';
import { useToast } from '../../ui/Toast.tsx';
import { NotFound } from '../public/NotFound.tsx';

const NEXT: Record<Visit['state'], string> = {
  requested: 'The doctor has been asked. You will get a message in your inbox when they answer.',
  confirmed: 'The doctor is expecting you. Bring earlier results and a list of medicines you take.',
  completed: 'This visit is over.',
  declined: 'The doctor could not take this visit. You can choose another time or another doctor.',
  cancelled: 'This visit was cancelled. The time is free for others again.',
  unanswered: 'The doctor did not answer before the time passed. We are sorry. Please choose another time.',
};

export function VisitPage() {
  const { key } = useParams();
  const visits = useVisits();
  const visit = visits.data?.find((v) => v.key === key);
  if (visits.data && !visit) return <NotFound what="This visit is not in your account" />;
  return (
    <Page title={visit ? `Visit with ${visit.doctorName}` : 'Visit'} back={{ to: '/visits', label: 'Your visits' }}>
      <Async query={visits}>{() => visit && <Details visit={visit} />}</Async>
    </Page>
  );
}

function Details({ visit: v }: { visit: Visit }) {
  const { utcOffset } = useNow();
  const [dialog, setDialog] = useState<'move' | 'cancel' | 'review' | null>(null);
  const doctor = useQuery({
    queryKey: ['doctors', v.doctorId],
    queryFn: () => api.get<Doctor>(`/doctors/${v.doctorId}`),
    retry: false,
  });
  const prescriptions = usePrescriptions(v.patientId);
  const theirs = prescriptions.data?.filter((p) => p.prescribedBy === v.doctorName && p.startDate >= v.at.slice(0, 10)) ?? [];
  const place = [doctor.data?.hospitalAffiliation, doctor.data?.city].filter(Boolean).join(', ');
  const close = () => setDialog(null);

  const saveToCalendar = () => {
    const file = new Blob(
      [visitIcs({ id: v.key, at: v.at, minutes: 30, title: `Visit with ${v.doctorName}`, place }, utcOffset)],
      { type: 'text/calendar' },
    );
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: 'visit.ics' });
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <>
      <article className={`ticket${isOpen(v) ? '' : ' ticket-off'}`}>
        <div className="ticket-when">
          <span className="d">{Number(v.at.slice(8, 10))}</span>
          <span>{fmtMonth(v.at.slice(0, 10))}</span>
          <span className="t">
            {fmtLongDay(v.at).split(' ')[0]} <span className="nowrap">{fmtTime(v.at)}</span>
          </span>
        </div>
        <div className="ticket-body">
          <VisitStatus state={v.state} />
          <p className="prose">{NEXT[v.state]}</p>
          {v.urgency && <UrgencyMark level={v.urgency} />}
          <div className="row">
            {v.state === 'confirmed' && (
              <Button icon={<CalendarPlus size={20} aria-hidden="true" />} onClick={saveToCalendar}>
                Add to calendar
              </Button>
            )}
            {v.kind === 'booked' && isOpen(v) && (
              <>
                <Button onClick={() => setDialog('move')}>Choose another time</Button>
                <Button look="danger" onClick={() => setDialog('cancel')}>
                  Cancel visit
                </Button>
              </>
            )}
            {v.state === 'completed' && !v.review && (
              <Button look="primary" onClick={() => setDialog('review')}>
                Write a review
              </Button>
            )}
            {(v.state === 'declined' || v.state === 'unanswered' || v.state === 'cancelled') && (
              <Link to={`/doctors/${v.doctorId}`}>See free times</Link>
            )}
          </div>
        </div>
      </article>
      <div className="spacer" />
      <Section title="Details">
        <dl className="facts">
          <div>
            <dt>Doctor</dt>
            <dd>{doctor.isError ? v.doctorName : <Link to={`/doctors/${v.doctorId}`}>{v.doctorName}</Link>}</dd>
          </div>
          <div>
            <dt>Where</dt>
            <dd>{place || 'Ask the clinic'}</dd>
          </div>
          <div>
            <dt>Fee</dt>
            <dd>{rupees(v.fee)}, paid at the clinic</dd>
          </div>
          <div>
            <dt>What you wrote</dt>
            <dd>{v.reason || 'Nothing'}</dd>
          </div>
          {v.location && (
            <div>
              <dt>Where you are</dt>
              <dd>{v.location}</dd>
            </div>
          )}
        </dl>
      </Section>
      {theirs.length > 0 && (
        <Section title="Prescribed since this visit" aside={<Link to="/records/prescriptions">All prescriptions</Link>}>
          <ul className="list">
            {theirs.map((p) => (
              <li key={p.medicationId} className="line">
                <div className="line-main">
                  <h3>{p.medicationName}</h3>
                  <p className="muted">
                    {p.dosage}, {p.frequency}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {v.review && (
        <Section title="Your review">
          <Stars value={v.review.rating} />
          <p>{v.review.feedback}</p>
        </Section>
      )}
      {dialog === 'move' && <Move visit={v} onClose={close} />}
      {dialog === 'cancel' && <Cancel visit={v} onClose={close} />}
      {dialog === 'review' && <WriteReview visit={v} onClose={close} />}
    </>
  );
}

function useVisitChange(done: string, onClose: () => void) {
  const client = useQueryClient();
  const toast = useToast();
  return {
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['visits'] });
      void client.invalidateQueries({ queryKey: ['doctors'] });
      toast(done);
      onClose();
    },
  };
}

function Move({ visit, onClose }: { visit: Visit; onClose: () => void }) {
  const { now, today } = useNow();
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const slots = useQuery({
    queryKey: ['doctors', visit.doctorId, 'slots'],
    queryFn: () => api.get<Slot[]>(`/slots/doctor/${visit.doctorId}`),
  });
  const move = useMutation({
    mutationFn: () => api.put(`/appointments/${visit.id}`, { appointmentDateTime: `${day}T${time}` }),
    ...useVisitChange('New time sent. The doctor will confirm it.', onClose),
    onError: () => {
      setTime(null);
      void slots.refetch();
    },
  });
  return (
    <Dialog title="Choose another time" onClose={onClose}>
      <p className="muted">
        Now: {fmtLongDay(visit.at)}, {fmtTime(visit.at)}. You keep this time only until you send a new one; then the doctor
        confirms again.
      </p>
      <Async query={slots} rows={2}>
        {(list) => {
          const future = list.filter((s) => `${s.slotDate}T${s.slotTime}` > now);
          const free = (d: string) => future.filter((s) => s.slotDate === d && s.isAvailable);
          const times = !day
            ? []
            : future.length
              ? free(day).map((s) => s.slotTime.slice(0, 5))
              : halfHours(9, 20).filter((t) => `${day}T${t}` > now);
          return (
            <>
              <Calendar
                today={today}
                value={day}
                offer={(d) => (!future.length ? 'any' : future.some((s) => s.slotDate === d) ? free(d).length : undefined)}
                onPick={(d) => {
                  setDay(d);
                  setTime(null);
                }}
              />
              {day && (
                <fieldset key={day} className="times-in">
                  <legend>{fmtLongDay(day)}</legend>
                  <div className="times">
                    {times.map((t) => (
                      <button key={t} type="button" className="time" aria-pressed={t === time} onClick={() => setTime(t)}>
                        {fmtTime(`${day}T${t}`)}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
            </>
          );
        }}
      </Async>
      <ErrorNote error={move.error} />
      <Button look="primary" wide disabled={!day || !time} busy={move.isPending} onClick={() => move.mutate()}>
        Send new time
      </Button>
    </Dialog>
  );
}

function Cancel({ visit, onClose }: { visit: Visit; onClose: () => void }) {
  const cancel = useMutation({
    mutationFn: () => api.put(`/appointments/${visit.id}/status`, { status: 'CANCELLED' }),
    ...useVisitChange('The visit is cancelled.', onClose),
  });
  return (
    <Dialog title="Cancel this visit?" onClose={onClose}>
      <p>
        {visit.doctorName} will be told, and {fmtTime(visit.at)} on {fmtLongDay(visit.at)} becomes free for someone else. This
        cannot be undone.
      </p>
      <ErrorNote error={cancel.error} />
      <div className="pair">
        <Button onClick={onClose}>Keep it</Button>
        <Button look="danger" busy={cancel.isPending} onClick={() => cancel.mutate()}>
          Cancel visit
        </Button>
      </div>
    </Dialog>
  );
}

const WORDS = ['Bad', 'Poor', 'Fine', 'Good', 'Excellent'];
function WriteReview({ visit, onClose }: { visit: Visit; onClose: () => void }) {
  const send = useMutation({
    mutationFn: (form: Record<string, string>) =>
      api.post('/reviews', { ...(visit.kind === 'urgent' ? { requestId: visit.id } : { appointmentId: visit.id }), ...form }),
    ...useVisitChange('Thank you. Your review is public without your name.', onClose),
  });
  return (
    <Dialog title={`How was ${visit.doctorName}?`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate(formValues(e.currentTarget));
        }}
      >
        <fieldset>
          <legend>Your rating</legend>
          <div className="choices">
            {[5, 4, 3, 2, 1].map((n) => (
              <label key={n} className="choice">
                <input type="radio" name="rating" value={n} required />
                <strong>{WORDS[n - 1]}</strong> <Stars value={n} />
              </label>
            ))}
          </div>
        </fieldset>
        <TextArea
          label="What should others know?"
          name="feedbackText"
          maxLength={2000}
          hint="Everyone can read this. Leave out medical details. The doctor sees who wrote it."
        />
        <ErrorNote error={send.error} />
        <Button type="submit" look="primary" wide busy={send.isPending}>
          Publish
        </Button>
      </form>
    </Dialog>
  );
}
