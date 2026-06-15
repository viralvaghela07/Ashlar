import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Page, Section } from '../../layout/Page.tsx';
import { api } from '../../lib/api.ts';
import { useNow } from '../../lib/session.tsx';
import { fmtDate, fmtRelativeDay, fmtTime } from '../../lib/time.ts';
import type { Credential, Issue, Urgency } from '../../lib/types.ts';
import { stateOf } from '../../lib/visits.ts';
import { Async, Empty, ErrorNote } from '../../ui/Async.tsx';
import { Button } from '../../ui/Button.tsx';
import { DocumentLink } from '../../ui/Clinical.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { TextArea, TextField, formValues } from '../../ui/Field.tsx';
import { UrgencyMark, VisitStatus } from '../../ui/Status.tsx';
import { useToast } from '../../ui/Toast.tsx';
import { CredentialState } from '../doctor/Profile.tsx';

interface AdminDoctor {
  professionalId: string;
  name: string;
  email: string;
  phone: string | null;
  specialization: string | null;
  qualification: string | null;
  experienceYears: number | null;
  licenseNumber: string;
  hospitalAffiliation: string | null;
  city: string | null;
  dateJoined: string | null;
  isVerified: boolean;
  isActive: boolean;
}
interface AdminPatient {
  patientId: string;
  name: string;
  email: string;
  phone: string | null;
  dateJoined: string | null;
  isActive: boolean;
  totalAppointments: number;
}
interface AdminUrgent {
  requestId: number;
  patientName: string;
  doctorName: string;
  urgencyLevel: Urgency;
  requestDateTime: string;
  status: string;
}
interface AdminVisit {
  appointmentId: string;
  patientName: string;
  doctorName: string;
  appointmentDateTime: string;
  status: string;
  type: 'REGULAR' | 'EMERGENCY';
}
interface LogEntry {
  id: number;
  user: string | null;
  role: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  createdAt: string;
}

const useAdmin = <T,>(path: string) => useQuery({ queryKey: ['admin', path], queryFn: () => api.get<T>(`/admin/${path}`) });

function useAct(key: QueryKey = ['admin']) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ run }: { id: string; run: () => Promise<unknown>; done: string }) => run(),
    onSuccess: async (_, { done }) => {
      await client.invalidateQueries({ queryKey: key });
      toast(done);
    },
  });
}

export function AdminQueue() {
  const doctors = useAdmin<AdminDoctor[]>('doctors');
  const documents = useAdmin<Credential[]>('qualifications/all');
  const urgent = useAdmin<AdminUrgent[]>('emergency-requests');
  const issues = useAdmin<Issue[]>('issues');
  const { now, today } = useNow();
  const act = useAct();
  const [reply, setReply] = useState<Issue | null>(null);
  const [reject, setReject] = useState<Credential | null>(null);
  const busy = (id: string) => act.isPending && act.variables.id === id;
  return (
    <Page title="To do">
      <ErrorNote error={act.error} />
      <Section title="Doctors to check">
        <Async query={doctors} rows={2}>
          {(list) => {
            const waiting = list.filter((d) => d.isActive && !d.isVerified);
            if (!waiting.length) return <Empty title="Nobody is waiting" />;
            return (
              <ul className="list">
                {waiting.map((d) => {
                  const papers = documents.data?.filter((c) => c.doctorId === d.professionalId) ?? [];
                  const pending = papers.filter((c) => c.verificationStatus === 'PENDING');
                  return (
                    <li key={d.professionalId} className="check">
                      <h3>Dr. {d.name}</h3>
                      <dl className="facts">
                        <div>
                          <dt>Licence number</dt>
                          <dd>{d.licenseNumber}</dd>
                        </div>
                        <div>
                          <dt>Claims</dt>
                          <dd>
                            {[d.specialization, d.qualification, d.experienceYears && `${d.experienceYears} years`]
                              .filter(Boolean)
                              .join(', ')}
                          </dd>
                        </div>
                        <div>
                          <dt>Works at</dt>
                          <dd>{[d.hospitalAffiliation, d.city].filter(Boolean).join(', ') || 'Not stated'}</dd>
                        </div>
                        <div>
                          <dt>Contact</dt>
                          <dd>
                            {d.email}
                            <br />
                            {d.phone}
                          </dd>
                        </div>
                      </dl>
                      {papers.length ? (
                        <ul className="list papers">
                          {papers.map((c) => (
                            <li key={c.qualificationId} className="line">
                              <div className="line-main">
                                <strong>{c.documentName}</strong>
                                <p className="muted">{c.documentType}</p>
                                <CredentialState state={c.verificationStatus} />
                              </div>
                              <div className="line-end">
                                {c.documentPath && <DocumentLink href={c.documentPath} what={c.documentName} />}
                                {c.verificationStatus === 'PENDING' && (
                                  <>
                                    <Button onClick={() => setReject(c)}>
                                      Reject<span className="sr-only"> {c.documentName}</span>
                                    </Button>
                                    <Button
                                      look="primary"
                                      busy={busy(`q${c.qualificationId}`)}
                                      onClick={() =>
                                        act.mutate({
                                          id: `q${c.qualificationId}`,
                                          run: () => api.put(`/admin/doctors/qualifications/${c.qualificationId}/verify`),
                                          done:
                                            pending.length === 1
                                              ? `Dr. ${d.name} is verified and can be booked.`
                                              : 'Accepted. The other documents still need a look.',
                                        })
                                      }
                                    >
                                      Accept<span className="sr-only"> {c.documentName}</span>
                                    </Button>
                                  </>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="muted">No documents uploaded yet. Nothing to do until then.</p>
                      )}
                      {pending.length > 0 && (
                        <p className="small muted">
                          Accepting the last open document makes the doctor bookable. Compare the licence number with the medical
                          council’s register first.
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            );
          }}
        </Async>
      </Section>
      <Section title="Urgent requests without an answer">
        <Async query={urgent} rows={1}>
          {(list) => {
            const open = list.filter((u) => stateOf(u.status, u.requestDateTime, now) === 'requested');
            return open.length ? (
              <ul className="list">
                {open.map((u) => (
                  <li key={u.requestId} className="line">
                    <div className="line-main">
                      <UrgencyMark level={u.urgencyLevel} />
                      <h3>
                        {u.patientName} asked {u.doctorName}
                      </h3>
                      <p className="muted">
                        For {fmtRelativeDay(u.requestDateTime, today).toLowerCase()}, {fmtTime(u.requestDateTime)}
                      </p>
                    </div>
                    <Button
                      busy={busy(`u${u.requestId}`)}
                      onClick={() =>
                        act.mutate({
                          id: `u${u.requestId}`,
                          run: () => api.post(`/admin/emergency-requests/${u.requestId}/remind`),
                          done: 'Reminder sent.',
                        })
                      }
                    >
                      Remind the doctor
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="All answered" />
            );
          }}
        </Async>
      </Section>
      <Section title="Messages to support">
        <Async query={issues} rows={1}>
          {(list) => {
            const open = list.filter((i) => i.status !== 'resolved');
            return open.length ? (
              <ul className="list">
                {open.map((i) => (
                  <li key={i.issueId} className="line">
                    <div className="line-main">
                      <h3>{i.subject}</h3>
                      <p className="muted">
                        {i.name}, {i.userType?.toLowerCase()}, {fmtDate(i.createdAt)}
                      </p>
                      <p className="message">{i.message}</p>
                    </div>
                    <Button onClick={() => setReply(i)}>
                      Answer<span className="sr-only"> {i.subject}</span>
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No open messages" />
            );
          }}
        </Async>
      </Section>
      {reply && (
        <AskText
          title={`Answer ${reply.name}`}
          label="Your answer"
          button="Send and close"
          max={5000}
          onClose={() => setReply(null)}
          hint={
            reply.userType === 'GUEST'
              ? `This person has no account, so they cannot read it here. Write to ${reply.email} as well.`
              : 'They read it on their Help page.'
          }
          run={(adminMessage) => api.put(`/admin/issues/${reply.issueId}/status`, { status: 'resolved', adminMessage })}
          done="Answered."
        />
      )}
      {reject && (
        <AskText
          title={`Reject “${reject.documentName}”`}
          label="Why?"
          button="Reject"
          max={150}
          onClose={() => setReject(null)}
          hint="The doctor reads this and can upload another document."
          run={(reason) => api.put(`/admin/doctors/qualifications/${reject.qualificationId}/reject`, { reason })}
          done="The doctor has been told."
        />
      )}
    </Page>
  );
}

function AskText({
  title,
  label,
  hint,
  button,
  max,
  run,
  done,
  onClose,
}: {
  title: string;
  label: string;
  hint: string;
  button: string;
  max: number;
  run: (text: string) => Promise<unknown>;
  done: string;
  onClose: () => void;
}) {
  const act = useAct();
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const text = formValues(e.currentTarget).text ?? '';
          act.mutate({ id: 'text', run: () => run(text), done }, { onSuccess: onClose });
        }}
      >
        <TextArea label={label} name="text" required maxLength={max} hint={hint} />
        <ErrorNote error={act.error} />
        <Button type="submit" look="primary" wide busy={act.isPending}>
          {button}
        </Button>
      </form>
    </Dialog>
  );
}

type Person = { kind: 'patients' | 'doctors'; id: string; name: string; isActive: boolean };
export function AdminPeople() {
  const doctors = useAdmin<AdminDoctor[]>('doctors');
  const patients = useAdmin<AdminPatient[]>('patients');
  const [find, setFind] = useState('');
  const [change, setChange] = useState<Person | null>(null);
  const [inviting, setInviting] = useState(false);
  const act = useAct();
  const match = (...text: (string | null)[]) => text.join(' ').toLowerCase().includes(find.trim().toLowerCase());
  const cells = (p: Person, email: string, joined: string | null, middle: ReactNode) => (
    <tr key={p.id}>
      <td>
        <strong>{p.name}</strong>
        <span className="small muted">{email}</span>
      </td>
      <td>{middle}</td>
      <td>{joined ? fmtDate(joined) : ''}</td>
      <td>
        <Button look="quiet" onClick={() => setChange(p)}>
          {p.isActive ? 'Close account' : 'Reopen'}
          <span className="sr-only"> of {p.name}</span>
        </Button>
      </td>
    </tr>
  );
  return (
    <Page title="People" actions={<Button onClick={() => setInviting(true)}>Invite a doctor</Button>}>
      <TextField label="Search by name or email" type="search" value={find} onChange={(e) => setFind(e.target.value)} />
      <div className="spacer" />
      <Section title="Doctors">
        <Async query={doctors}>
          {(list) => (
            <Table head={['Doctor', 'Status', 'Joined', 'Account']} empty="No doctor matches.">
              {list
                .filter((d) => match(d.name, d.email, d.specialization))
                .map((d) =>
                  cells(
                    { kind: 'doctors', id: d.professionalId, name: `Dr. ${d.name}`, isActive: d.isActive },
                    d.email,
                    d.dateJoined,
                    <>
                      {!d.isActive ? 'Closed' : d.isVerified ? 'Verified' : 'Not verified'}
                      <span className="small muted">{d.specialization}</span>
                    </>,
                  ),
                )}
            </Table>
          )}
        </Async>
      </Section>
      <Section title="Patients">
        <Async query={patients}>
          {(list) => (
            <Table head={['Patient', 'Visits', 'Joined', 'Account']} empty="No patient matches.">
              {list
                .filter((p) => match(p.name, p.email))
                .map((p) =>
                  cells(
                    { kind: 'patients', id: p.patientId, name: p.name, isActive: p.isActive },
                    p.email,
                    p.dateJoined,
                    p.isActive ? p.totalAppointments : 'Closed',
                  ),
                )}
            </Table>
          )}
        </Async>
      </Section>
      {change && (
        <Dialog
          title={change.isActive ? `Close the account of ${change.name}?` : `Reopen the account of ${change.name}?`}
          onClose={() => setChange(null)}
        >
          <p>
            {change.isActive
              ? 'They are signed out at once and cannot sign in. Coming visits are cancelled and the other side is told. Medical history is kept.'
              : 'Only do this after you have made sure the request comes from this person. Cancelled visits stay cancelled.'}
          </p>
          <ErrorNote error={act.error} />
          <div className="pair">
            <Button onClick={() => setChange(null)}>Go back</Button>
            <Button
              look={change.isActive ? 'danger' : 'primary'}
              busy={act.isPending}
              onClick={() =>
                act.mutate(
                  {
                    id: change.id,
                    run: () =>
                      change.isActive
                        ? api.del(`/admin/${change.kind}/${change.id}`)
                        : api.put(`/admin/users/${change.kind}/${change.id}/reopen`),
                    done: change.isActive ? 'Account closed.' : 'Account reopened.',
                  },
                  { onSuccess: () => setChange(null) },
                )
              }
            >
              {change.isActive ? 'Close account' : 'Reopen account'}
            </Button>
          </div>
        </Dialog>
      )}
      {inviting && <Invite onClose={() => setInviting(false)} />}
    </Page>
  );
}

function Invite({ onClose }: { onClose: () => void }) {
  const act = useAct();
  return (
    <Dialog title="Invite a doctor" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = formValues(e.currentTarget);
          act.mutate(
            { id: 'invite', run: () => api.post('/admin/invite-doctor', form), done: `Invitation sent to ${form.email}.` },
            { onSuccess: onClose },
          );
        }}
      >
        <TextField label="Email" name="email" type="email" required />
        <TextField label="Name" name="name" maxLength={100} />
        <ErrorNote error={act.error} />
        <Button type="submit" look="primary" wide busy={act.isPending}>
          Send invitation
        </Button>
      </form>
    </Dialog>
  );
}

function Table({ head, empty, children }: { head: string[]; empty: string; children: ReactNode[] }) {
  if (!children.length) return <p className="muted">{empty}</p>;
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
    <div className="table-wrap" role="region" aria-label={`${head[0]} table`} tabIndex={0}>
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function AdminVisits() {
  const visits = useAdmin<AdminVisit[]>('appointments');
  const { now, today } = useNow();
  return (
    <Page title="Visits">
      <p className="muted intro">Who, when and whether it was answered. Reasons and records stay between patient and doctor.</p>
      <Async query={visits}>
        {(list) => (
          <Table head={['Patient', 'Doctor', 'When', 'Status']} empty="No visits yet.">
            {list.map((v) => (
              <tr key={`${v.type}${v.appointmentId}`}>
                <td>{v.patientName}</td>
                <td>
                  {v.doctorName}
                  {v.type === 'EMERGENCY' && <span className="small muted">Urgent request</span>}
                </td>
                <td>
                  {fmtRelativeDay(v.appointmentDateTime, today)}, {fmtTime(v.appointmentDateTime)}
                </td>
                <td>
                  <VisitStatus state={stateOf(v.status, v.appointmentDateTime, now)} />
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Async>
    </Page>
  );
}

export function AdminLog() {
  const log = useAdmin<LogEntry[]>('audit-logs');
  const { today } = useNow();
  return (
    <Page title="Access log">
      <p className="muted intro">
        The last 200 sign-ins, openings of patient data and administrative decisions. The app can add to this log but not change
        it.
      </p>
      <Async query={log}>
        {(list) => (
          <Table head={['When', 'Who', 'What', 'From address']} empty="Nothing yet.">
            {list.map((l) => (
              <tr key={l.id}>
                <td>
                  {fmtRelativeDay(l.createdAt, today)}, {fmtTime(l.createdAt)}
                </td>
                <td>
                  {l.user ?? 'Unknown'}
                  <span className="small muted">{l.role}</span>
                </td>
                <td>
                  {l.action.charAt(0) + l.action.slice(1).toLowerCase().replaceAll('_', ' ')}
                  <span className="small muted">{[l.targetType, l.targetId].filter(Boolean).join(' ')}</span>
                </td>
                <td>{l.ip}</td>
              </tr>
            ))}
          </Table>
        )}
      </Async>
    </Page>
  );
}
