import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useNotifications } from '../layout/Shell.tsx';
import { Page, Section } from '../layout/Page.tsx';
import { api } from '../lib/api.ts';
import { useConsents } from '../lib/queries.ts';
import { useMe, useNow } from '../lib/session.tsx';
import { fmtRelativeDay, fmtTime } from '../lib/time.ts';
import type { Notification, Role } from '../lib/types.ts';
import { Async, Empty, ErrorNote } from '../ui/Async.tsx';
import { Button } from '../ui/Button.tsx';
import { Portrait } from '../ui/Portrait.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useAnswerConsent } from './patient/RecordsPage.tsx';

/** Where a message leads, so it can be acted on and not only read. */
function target(n: Notification, role: Role): string | null {
  const t = n.notificationType;
  if (role === 'patient')
    return /APPOINTMENT|EMERGENCY/.test(t) ? '/visits' : t === 'PRESCRIPTION_ADDED' ? '/records/prescriptions' : null;
  if (role === 'doctor')
    return /REQUEST|REMINDER|CANCELLED/.test(t)
      ? '/practice'
      : t === 'CONSENT_RESPONSE'
        ? '/practice/patients'
        : /DOCUMENT|VERIFIED/.test(t)
          ? '/practice/profile'
          : null;
  return t === 'DOCTOR_REGISTERED' || t === 'ISSUE_REPORTED' || t === 'NEW_EMERGENCY_REQUEST' ? '/admin' : null;
}

export function Inbox() {
  const { data: user } = useMe();
  const { today } = useNow();
  const client = useQueryClient();
  const messages = useNotifications(user);
  const readAll = useMutation({
    mutationFn: () => api.put(`/notifications/user/${user!.userId}/read-all`),
    onSuccess: () => client.invalidateQueries({ queryKey: ['notifications'] }),
  });
  const read = (n: Notification) => {
    if (!n.isRead)
      void api
        .put(`/notifications/${n.notificationId}/read`)
        .then(() => client.invalidateQueries({ queryKey: ['notifications'] }));
  };
  const unread = messages.data?.some((n) => !n.isRead);
  return (
    <Page
      title="Inbox"
      narrow
      actions={
        unread ? (
          <Button busy={readAll.isPending} onClick={() => readAll.mutate()}>
            Mark all as read
          </Button>
        ) : null
      }
    >
      {user?.role === 'patient' && <Questions />}
      <Async query={messages}>
        {(all) => {
          // An open question is shown above with its buttons, not a second time as a message.
          const list = all.filter((n) => user?.role !== 'patient' || n.notificationType !== 'CONSENT_REQUEST' || n.isRead);
          return list.length ? (
            <ul className="list">
              {list.map((n) => {
                const to = target(n, user!.role);
                const body = (
                  <div className="line-main">
                    <h3>
                      {!n.isRead && <span className="sr-only">Unread: </span>}
                      {n.message}
                    </h3>
                    <p className="muted small">
                      {fmtRelativeDay(n.createdAt, today)}, {fmtTime(n.createdAt)}
                    </p>
                  </div>
                );
                return (
                  <li key={n.notificationId} className={n.isRead ? undefined : 'unread'}>
                    {to ? (
                      <Link className="line" to={to} onClick={() => read(n)}>
                        {body}
                      </Link>
                    ) : (
                      <div className="line">
                        {body}
                        {!n.isRead && (
                          <Button look="quiet" onClick={() => read(n)}>
                            Mark as read
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="No messages">Answers from doctors and changes to your visits arrive here.</Empty>
          );
        }}
      </Async>
    </Page>
  );
}

function Questions() {
  const pending = useConsents('pending');
  const answer = useAnswerConsent();
  const toast = useToast();
  if (!pending.data?.length) return null;
  return (
    <Section title="Needs your decision">
      <ErrorNote error={answer.error} />
      <ul className="list">
        {pending.data.map((c) => (
          <li key={c.id} className="line">
            <Portrait name={c.doctorName} size="s" />
            <div className="line-main">
              <h3>May Dr. {c.doctorName} open your records?</h3>
              <p className="muted">
                For the visit you booked. Includes documents, conditions and prescriptions. You can take it back at any time.
              </p>
            </div>
            <div className="line-end">
              <Button
                onClick={() =>
                  answer.mutate({ ids: [c.id], status: 'REJECTED' }, { onSuccess: () => toast('Declined. Nothing was shared.') })
                }
              >
                No
              </Button>
              <Button
                look="primary"
                onClick={() =>
                  answer.mutate(
                    { ids: [c.id], status: 'APPROVED' },
                    { onSuccess: () => toast(`Dr. ${c.doctorName} can now open your records.`) },
                  )
                }
              >
                Yes, allow
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
