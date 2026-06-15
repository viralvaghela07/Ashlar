import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Page, Section } from '../../layout/Page.tsx';
import { api } from '../../lib/api.ts';
import { useVisits } from '../../lib/queries.ts';
import { useMe, useNow } from '../../lib/session.tsx';
import { dayOf, fmtLongDay, fmtRelativeDay, fmtTime } from '../../lib/time.ts';
import { answerOrder, soonestFirst, type Visit } from '../../lib/visits.ts';
import { Async, Empty, ErrorNote } from '../../ui/Async.tsx';
import { Button, ButtonLink } from '../../ui/Button.tsx';
import { UrgencyMark, VisitStatus } from '../../ui/Status.tsx';
import { useToast } from '../../ui/Toast.tsx';
import { groupBy } from '../../lib/group.ts';

export const NotVerified = () => (
  <p className="note">
    <span>
      Patients cannot find you yet. An administrator has to check your licence and degree first.{' '}
      <Link to="/join/doctor">Finish your registration</Link>
    </span>
  </p>
);

export function Today() {
  const { data: user } = useMe();
  const { now, today } = useNow();
  const visits = useVisits();
  return (
    <Page title="Today" heading={fmtLongDay(today)}>
      {!user?.isVerified && <NotVerified />}
      <Async query={visits}>
        {(all) => {
          const waiting = all.filter((v) => v.state === 'requested').sort(answerOrder);
          const fixed = all
            .filter((v) => v.state === 'confirmed' || (v.state === 'completed' && dayOf(v.at) === today))
            .sort(soonestFirst);
          const todays = fixed.filter((v) => dayOf(v.at) === today);
          const later = groupBy(
            fixed.filter((v) => dayOf(v.at) > today),
            (v) => dayOf(v.at),
          );
          const next = todays.find((v) => v.at.slice(0, 16) > now);
          return (
            <>
              {waiting.length > 0 && (
                <Section title={`Needs your answer (${waiting.length})`}>
                  <Requests visits={waiting} />
                </Section>
              )}
              <Section title="Today’s visits">
                {todays.length ? (
                  <ol className="list">
                    {todays.map((v) => (
                      <VisitLine key={v.key} visit={v} mark={v === next ? 'Next' : undefined} />
                    ))}
                  </ol>
                ) : (
                  <Empty title="No visits today" action={<ButtonLink to="/practice/schedule">Open more times</ButtonLink>} />
                )}
              </Section>
              {[...later].slice(0, 5).map(([day, list]) => (
                <Section key={day} title={fmtRelativeDay(day, today)}>
                  <ol className="list">
                    {list.map((v) => (
                      <VisitLine key={v.key} visit={v} />
                    ))}
                  </ol>
                </Section>
              ))}
            </>
          );
        }}
      </Async>
    </Page>
  );
}

function VisitLine({ visit: v, mark }: { visit: Visit; mark?: string }) {
  return (
    <li>
      <Link className="line" to={`/practice/patients/${v.patientId}`}>
        <strong className="agenda-time">{fmtTime(v.at)}</strong>
        <div className="line-main">
          <h3>{v.patientName}</h3>
          <p className="muted">{v.reason || 'No reason given'}</p>
          {v.urgency && <UrgencyMark level={v.urgency} />}
        </div>
        {mark ? <strong>{mark}</strong> : v.state === 'completed' ? <VisitStatus state="completed" /> : null}
      </Link>
    </li>
  );
}

export function Requests({ visits }: { visits: Visit[] }) {
  const client = useQueryClient();
  const toast = useToast();
  const { today } = useNow();
  const answer = useMutation({
    mutationFn: ({ visit, status }: { visit: Visit; status: 'APPROVED' | 'REJECTED' }) =>
      api.put(`/${visit.kind === 'urgent' ? 'emergency-requests' : 'appointments'}/${visit.id}/status`, { status }),
    onSuccess: (_, { visit, status }) =>
      toast(`${visit.patientName} has been told: ${status === 'APPROVED' ? 'confirmed' : 'declined'}.`),
    onSettled: () => client.invalidateQueries({ queryKey: ['visits'] }),
  });
  return (
    <>
      <ErrorNote error={answer.error} />
      <ul className="list">
        {visits.map((v) => {
          const busy = (status: string) =>
            answer.isPending && answer.variables.visit.key === v.key && answer.variables.status === status;
          return (
            <li key={v.key} className="line">
              <div className="line-main">
                {v.urgency && <UrgencyMark level={v.urgency} />}
                <h3>{v.patientName}</h3>
                <p>
                  <strong>
                    {fmtRelativeDay(v.at, today)}, {fmtTime(v.at)}
                  </strong>
                </p>
                <p className="muted">{v.reason || 'No reason given'}</p>
                {v.location && <p className="muted">Is at: {v.location}</p>}
              </div>
              <div className="line-end">
                <Button busy={busy('REJECTED')} onClick={() => answer.mutate({ visit: v, status: 'REJECTED' })}>
                  Decline<span className="sr-only"> {v.patientName}</span>
                </Button>
                <Button look="primary" busy={busy('APPROVED')} onClick={() => answer.mutate({ visit: v, status: 'APPROVED' })}>
                  Confirm<span className="sr-only"> {v.patientName}</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
