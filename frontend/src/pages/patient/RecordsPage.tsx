import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { NavLink, useParams } from 'react-router';
import { Page } from '../../layout/Page.tsx';
import { api, fieldError } from '../../lib/api.ts';
import { prepareDocument } from '../../lib/image.ts';
import { useConditions, useConsents, usePrescriptions, useRecords } from '../../lib/queries.ts';
import { useMe, useNow } from '../../lib/session.tsx';
import { fmtDate } from '../../lib/time.ts';
import type { Condition, Consent, MedicalRecord } from '../../lib/types.ts';
import { Async, Empty, ErrorNote } from '../../ui/Async.tsx';
import { Button } from '../../ui/Button.tsx';
import { Conditions, Prescriptions, Records } from '../../ui/Clinical.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { SelectField, TextArea, TextField, formValues } from '../../ui/Field.tsx';
import { Portrait } from '../../ui/Portrait.tsx';
import { useToast } from '../../ui/Toast.tsx';
import { NotFound } from '../public/NotFound.tsx';
import { groupBy } from '../../lib/group.ts';

const TABS = [
  ['', 'Documents'],
  ['conditions', 'Conditions'],
  ['prescriptions', 'Prescriptions'],
  ['access', 'Who has access'],
] as const;
type Open =
  | { kind: 'record' }
  | { kind: 'condition'; edit?: Condition }
  | { kind: 'delete-record'; record: MedicalRecord }
  | { kind: 'delete-condition'; condition: Condition }
  | null;

export function RecordsPage() {
  const { tab = '' } = useParams();
  const { data: user } = useMe();
  const id = user!.patientId!;
  const [open, setOpen] = useState<Open>(null);
  const records = useRecords(id, tab === '');
  const conditions = useConditions(id, tab === 'conditions');
  const prescriptions = usePrescriptions(id, tab === 'prescriptions');
  const client = useQueryClient();
  const toast = useToast();
  const close = () => setOpen(null);
  const saved = async (message: string) => {
    await client.invalidateQueries({ queryKey: ['patient', id] });
    toast(message);
    close();
  };
  if (!TABS.some(([t]) => t === tab)) return <NotFound />;
  return (
    <Page
      title="Your records"
      actions={
        tab === '' ? (
          <Button look="primary" onClick={() => setOpen({ kind: 'record' })}>
            Add a document
          </Button>
        ) : tab === 'conditions' ? (
          <Button look="primary" onClick={() => setOpen({ kind: 'condition' })}>
            Add a condition
          </Button>
        ) : null
      }
    >
      <nav className="segments" aria-label="Kinds of records">
        {TABS.map(([path, label]) => (
          <NavLink key={path} to={`/records${path && `/${path}`}`} end>
            {label}
          </NavLink>
        ))}
      </nav>
      {tab === '' && (
        <Records
          query={records}
          empty={
            <Empty title="No documents yet">
              Add lab reports, scans or letters as a photo or PDF. They are encrypted, and no doctor sees them until you agree.
            </Empty>
          }
          actions={(r) => (
            <Button look="quiet" onClick={() => setOpen({ kind: 'delete-record', record: r })}>
              Delete<span className="sr-only"> {r.title}</span>
            </Button>
          )}
        />
      )}
      {tab === 'conditions' && (
        <Conditions
          query={conditions}
          empty={
            <Empty title="Nothing noted">Long-term conditions and allergies help a new doctor understand you quickly.</Empty>
          }
          actions={(c) => (
            <>
              <Button look="quiet" onClick={() => setOpen({ kind: 'condition', edit: c })}>
                Edit<span className="sr-only"> {c.conditionName}</span>
              </Button>
              <Button look="quiet" onClick={() => setOpen({ kind: 'delete-condition', condition: c })}>
                Delete<span className="sr-only"> {c.conditionName}</span>
              </Button>
            </>
          )}
        />
      )}
      {tab === 'prescriptions' && (
        <Prescriptions
          query={prescriptions}
          empty={<Empty title="No prescriptions">Doctors add them here after a visit.</Empty>}
        />
      )}
      {tab === 'access' && <Access />}

      {open?.kind === 'record' && <AddRecord patientId={id} onClose={close} onSaved={saved} />}
      {open?.kind === 'condition' && <EditCondition condition={open.edit} onClose={close} onSaved={saved} />}
      {open?.kind === 'delete-record' && (
        <Delete what={open.record.title} path={`/records/${open.record.recordId}`} onClose={close} onSaved={saved}>
          The document is erased for you and for every doctor who could open it.
        </Delete>
      )}
      {open?.kind === 'delete-condition' && (
        <Delete
          what={open.condition.conditionName}
          path={`/medical-conditions/${open.condition.conditionId}`}
          onClose={close}
          onSaved={saved}
        >
          Doctors will no longer see it.
        </Delete>
      )}
    </Page>
  );
}

type DialogProps = { onClose: () => void; onSaved: (message: string) => Promise<void> };

function AddRecord({ patientId, onClose, onSaved }: DialogProps & { patientId: string }) {
  const { today } = useNow();
  const add = useMutation({
    mutationFn: async (form: FormData) => {
      form.set('file', await prepareDocument(form.get('file') as File));
      return api.post(`/records/uploads/${patientId}`, form);
    },
    onSuccess: () => onSaved('Document added.'),
  });
  const bad = fieldError(add.error);
  const error = (f: string) => (bad?.field === f ? bad.message : null);
  return (
    <Dialog title="Add a document" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(new FormData(e.currentTarget));
        }}
      >
        <TextField
          label="Photo or PDF"
          name="file"
          type="file"
          accept="application/pdf,image/*"
          required
          hint="Up to 10 MB. The location stored in photos is removed."
        />
        <TextField label="Name it" name="title" required maxLength={255} placeholder="Blood test" error={error('title')} />
        <div className="pair">
          <SelectField label="What is it?" name="recordType" required>
            {['Lab report', 'Scan or X-ray', 'Prescription', 'Discharge letter', 'Vaccination', 'Other'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </SelectField>
          <TextField
            label="Date on the document"
            name="recordDate"
            type="date"
            required
            max={today}
            defaultValue={today}
            error={error('recordDate')}
          />
        </div>
        <TextArea label="Notes" name="description" maxLength={5000} rows={2} />
        <details>
          <summary>Add measurements</summary>
          <div className="pair measurements">
            <TextField label="Weight, kg" name="weightKg" type="number" step="0.1" min={0} max={700} error={error('weightKg')} />
            <TextField label="Height, cm" name="heightCm" type="number" step="0.1" min={0} max={300} error={error('heightCm')} />
            <TextField label="Pulse, per minute" name="pulseRate" type="number" min={0} max={400} error={error('pulseRate')} />
            <TextField
              label="Temperature"
              name="bodyTemperature"
              type="number"
              step="0.1"
              min={0}
              max={150}
              error={error('bodyTemperature')}
            />
          </div>
        </details>
        {!bad && <ErrorNote error={add.error} />}
        <Button type="submit" look="primary" wide busy={add.isPending}>
          {add.isPending ? 'Uploading' : 'Add'}
        </Button>
      </form>
    </Dialog>
  );
}

function EditCondition({ condition: c, onClose, onSaved }: DialogProps & { condition?: Condition }) {
  const { today } = useNow();
  const save = useMutation({
    mutationFn: (form: Record<string, string>) =>
      c ? api.put(`/medical-conditions/${c.conditionId}`, form) : api.post('/medical-conditions', form),
    onSuccess: () => onSaved('Saved.'),
  });
  return (
    <Dialog title={c ? 'Edit condition' : 'Add a condition'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(formValues(e.currentTarget));
        }}
      >
        <TextField
          label="Condition or allergy"
          name="conditionName"
          required
          maxLength={255}
          defaultValue={c?.conditionName}
          placeholder="Penicillin allergy"
        />
        <div className="pair">
          <SelectField label="How is it now?" name="status" defaultValue={c?.status ?? ''}>
            <option value="">Not sure</option>
            {['Chronic', 'Managing', 'Acute', 'Resolved'].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </SelectField>
          <TextField label="Since" name="diagnosedDate" type="date" max={today} defaultValue={c?.diagnosedDate ?? ''} />
        </div>
        <TextArea label="Notes" name="notes" maxLength={1000} rows={3} defaultValue={c?.notes ?? ''} />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" wide busy={save.isPending}>
          Save
        </Button>
      </form>
    </Dialog>
  );
}

function Delete({ what, path, children, onClose, onSaved }: DialogProps & { what: string; path: string; children: string }) {
  const remove = useMutation({ mutationFn: () => api.del(path), onSuccess: () => onSaved('Deleted.') });
  return (
    <Dialog title={`Delete “${what}”?`} onClose={onClose}>
      <p>{children} This cannot be undone.</p>
      <ErrorNote error={remove.error} />
      <div className="pair">
        <Button onClick={onClose}>Keep it</Button>
        <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
          Delete
        </Button>
      </div>
    </Dialog>
  );
}

export function useAnswerConsent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, status }: { ids: number[]; status: 'APPROVED' | 'REJECTED' }) =>
      Promise.all(ids.map((id) => api.put(`/consent-requests/${id}`, { status }))),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['consents'] }),
        client.invalidateQueries({ queryKey: ['notifications'] }),
      ]),
  });
}

function Access() {
  const approved = useConsents('approved');
  const answer = useAnswerConsent();
  const toast = useToast();
  return (
    <>
      <ErrorNote error={answer.error} />
      <Async query={approved} rows={2}>
        {(list) => {
          // One doctor can hold several approvals, one per visit. Taking access back means all of them.
          const doctors = [...groupBy(list, (c: Consent) => c.doctorId).values()];
          return doctors.length ? (
            <ul className="list">
              {doctors.map((grants) => {
                const { doctorId, doctorName, updatedAt } = grants[0]!;
                return (
                  <li key={doctorId} className="line">
                    <Portrait name={doctorName} size="s" />
                    <div className="line-main">
                      <h3>Dr. {doctorName}</h3>
                      <p className="muted">
                        Can open your documents, conditions and prescriptions. You agreed on {fmtDate(updatedAt)}.
                      </p>
                    </div>
                    <div className="line-end">
                      <Button
                        look="danger"
                        busy={answer.isPending && answer.variables.ids.includes(grants[0]!.id)}
                        onClick={() =>
                          answer.mutate(
                            { ids: grants.map((g) => g.id), status: 'REJECTED' },
                            { onSuccess: () => toast(`Dr. ${doctorName} can no longer open your records.`) },
                          )
                        }
                      >
                        Take back access
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="Nobody but you">
              When a doctor you booked asks to see your records, the question appears in your inbox.
            </Empty>
          );
        }}
      </Async>
    </>
  );
}
