import { LockKey } from '@phosphor-icons/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Page, Section } from '../../layout/Page.tsx';
import { api, fieldError } from '../../lib/api.ts';
import { prepareDocument } from '../../lib/image.ts';
import { useConditions, useConsents, usePrescriptions, useRecords, useVisits } from '../../lib/queries.ts';
import { useNow } from '../../lib/session.tsx';
import { addDays, fmtRelativeDay, fmtTime } from '../../lib/time.ts';
import { latestFirst, type Visit } from '../../lib/visits.ts';
import { Async, Empty, ErrorNote } from '../../ui/Async.tsx';
import { Button } from '../../ui/Button.tsx';
import { Conditions, Prescriptions, Records } from '../../ui/Clinical.tsx';
import { DateBox } from '../../ui/DateBox.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { TextArea, TextField } from '../../ui/Field.tsx';
import { Portrait } from '../../ui/Portrait.tsx';
import { UrgencyMark, VisitStatus } from '../../ui/Status.tsx';
import { useToast } from '../../ui/Toast.tsx';
import { NotFound } from '../public/NotFound.tsx';
import { groupBy } from '../../lib/group.ts';

export function Patients() {
  const visits = useVisits();
  const { today } = useNow();
  const [find, setFind] = useState('');
  return (
    <Page title="Patients">
      <Async query={visits}>
        {(all) => {
          const people = [...groupBy(all.toSorted(latestFirst), (v) => v.patientId).values()];
          const hits = people.filter((v) => v[0]!.patientName.toLowerCase().includes(find.trim().toLowerCase()));
          if (!people.length) return <Empty title="No patients yet">Everyone who asks you for a visit is listed here.</Empty>;
          return (
            <>
              <TextField label="Search by name" type="search" value={find} onChange={(e) => setFind(e.target.value)} />
              <ul className="list">
                {hits.map((theirs) => {
                  const last = theirs[0]!;
                  return (
                    <li key={last.patientId}>
                      <Link className="line" to={`/practice/patients/${last.patientId}`}>
                        <Portrait name={last.patientName} size="s" />
                        <div className="line-main">
                          <h3>{last.patientName}</h3>
                          <p className="muted">
                            {theirs.length} {theirs.length === 1 ? 'visit' : 'visits'}, latest{' '}
                            {fmtRelativeDay(last.at, today).toLowerCase()}
                          </p>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {!hits.length && <Empty title="No patient with that name" />}
            </>
          );
        }}
      </Async>
    </Page>
  );
}

export function PatientPage() {
  const { id = '' } = useParams();
  const visits = useVisits();
  const theirs = visits.data?.filter((v) => v.patientId === id).sort(latestFirst);
  const [prescribing, setPrescribing] = useState(false);
  const { today } = useNow();
  if (theirs && !theirs.length) return <NotFound what="This is not one of your patients" />;
  const treating = theirs?.some((v) => v.state === 'confirmed' || v.state === 'completed');
  const name = theirs?.[0]?.patientName ?? 'Patient';
  return (
    <Page
      title={name}
      back={{ to: '/practice/patients', label: 'Patients' }}
      actions={
        treating && (
          <Button look="primary" onClick={() => setPrescribing(true)}>
            Write a prescription
          </Button>
        )
      }
    >
      <Async query={visits}>
        {() => (
          <>
            <Section title="Visits with you">
              <ul className="list">
                {theirs?.map((v) => (
                  <li key={v.key} className="line">
                    <DateBox at={v.at} />
                    <div className="line-main">
                      <h3>
                        {fmtRelativeDay(v.at, today)}, {fmtTime(v.at)}
                      </h3>
                      <p className="muted">{v.reason || 'No reason given'}</p>
                      {v.urgency && <UrgencyMark level={v.urgency} />}
                    </div>
                    <VisitStatus state={v.state} forDoctor />
                  </li>
                ))}
              </ul>
            </Section>
            <Chart patientId={id} name={name} visits={theirs ?? []} />
          </>
        )}
      </Async>
      {prescribing && <Prescribe patientId={id} name={name} onClose={() => setPrescribing(false)} />}
    </Page>
  );
}

function Chart({ patientId, name, visits }: { patientId: string; name: string; visits: Visit[] }) {
  const client = useQueryClient();
  const toast = useToast();
  const consents = useConsents('mine');
  const mine = consents.data?.filter((c) => c.patientId === patientId) ?? [];
  const allowed = mine.some((c) => c.status === 'APPROVED');
  const asked = mine.some((c) => c.status === 'PENDING');
  const conditions = useConditions(patientId, allowed);
  const records = useRecords(patientId, allowed);
  const prescriptions = usePrescriptions(patientId, allowed);
  const subject = visits.find((v) => v.state !== 'declined' && v.state !== 'cancelled');
  const ask = useMutation({
    mutationFn: () =>
      api.post('/consent-requests', {
        patientId,
        ...(subject!.kind === 'urgent' ? { emergencyRequestId: subject!.id } : { appointmentId: subject!.id }),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['consents'] });
      toast(`${name} has been asked.`);
    },
  });
  return (
    <Async query={consents} rows={1}>
      {() =>
        allowed ? (
          <>
            <Section title="Conditions">
              <Conditions query={conditions} empty={<p className="muted">None noted by the patient.</p>} />
            </Section>
            <Section title="Prescriptions">
              <Prescriptions query={prescriptions} empty={<p className="muted">None.</p>} />
            </Section>
            <Section title="Documents">
              <Records query={records} empty={<p className="muted">None uploaded.</p>} />
            </Section>
            <p className="small muted">{name} allowed this and can take it back. Each time you open this page is logged.</p>
          </>
        ) : (
          <Section title="Medical records">
            <div className="empty">
              <LockKey size={28} aria-hidden="true" />
              <h3>{asked ? `Waiting for ${name}` : 'Closed to you'}</h3>
              <p>
                {asked
                  ? 'The question is in their inbox. Records open here as soon as they agree.'
                  : 'Conditions, earlier prescriptions and documents belong to the patient. Ask when you need them for a visit.'}
              </p>
              <ErrorNote error={ask.error} />
              {!asked && subject && (
                <Button busy={ask.isPending} onClick={() => ask.mutate()}>
                  Ask to see records
                </Button>
              )}
            </div>
          </Section>
        )
      }
    </Async>
  );
}

function Prescribe({ patientId, name, onClose }: { patientId: string; name: string; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const { today } = useNow();
  const save = useMutation({
    mutationFn: async (form: FormData) => {
      const file = form.get('file') as File;
      if (file.size) form.set('file', await prepareDocument(file));
      else form.delete('file');
      form.set('patientId', patientId);
      return api.post('/medications/uploads', form);
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['patient', patientId] });
      toast(`Sent to ${name}.`);
      onClose();
    },
  });
  const bad = fieldError(save.error);
  const error = (f: string) => (bad?.field === f ? bad.message : null);
  return (
    <Dialog title={`Prescription for ${name}`} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
      >
        <TextField
          label="Medicine"
          name="medicationName"
          required
          maxLength={255}
          autoComplete="off"
          error={error('medicationName')}
        />
        <div className="pair">
          <TextField label="Dose" name="dosage" required maxLength={255} placeholder="500 mg" />
          <TextField label="How often" name="frequency" required maxLength={255} placeholder="Twice a day, after food" />
          <TextField label="From" name="startDate" type="date" required defaultValue={today} />
          <TextField label="Until" name="endDate" type="date" required min={today} defaultValue={addDays(today, 7)} />
        </div>
        <TextArea label="Instructions" name="notes" maxLength={255} rows={2} />
        <TextField
          label="Signed copy"
          name="file"
          type="file"
          accept="application/pdf,image/*"
          hint="A photo or PDF, if the pharmacy needs one."
        />
        {!bad && <ErrorNote error={save.error} />}
        <Button type="submit" look="primary" wide busy={save.isPending}>
          Send to patient
        </Button>
        <p className="small muted">Signed with your name. It cannot be changed afterwards.</p>
      </form>
    </Dialog>
  );
}
