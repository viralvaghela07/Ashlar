import { CheckCircle, Clock, XCircle } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Page, Section } from '../../layout/Page.tsx';
import { api, fieldError } from '../../lib/api.ts';
import { toJpeg } from '../../lib/image.ts';
import { useMe } from '../../lib/session.tsx';
import { fmtDate } from '../../lib/time.ts';
import type { Credential, OwnDoctor, Review } from '../../lib/types.ts';
import { Async, Empty, ErrorNote } from '../../ui/Async.tsx';
import { Button } from '../../ui/Button.tsx';
import { DocumentLink } from '../../ui/Clinical.tsx';
import { Dialog } from '../../ui/Dialog.tsx';
import { SelectField, TextField } from '../../ui/Field.tsx';
import { Portrait } from '../../ui/Portrait.tsx';
import { Stars } from '../../ui/Stars.tsx';
import { useToast } from '../../ui/Toast.tsx';

export const CredentialState = ({ state }: { state: Credential['verificationStatus'] }) => {
  const [StateIcon, text, tone] = (
    {
      APPROVED: [CheckCircle, 'Accepted', 'good'],
      PENDING: [Clock, 'Being checked', 'wait'],
      REJECTED: [XCircle, 'Not accepted', 'bad'],
    } as const
  )[state];
  return (
    <span className={`status status-${tone}`}>
      <StateIcon size={18} weight="fill" aria-hidden="true" /> {text}
    </span>
  );
};

export function DoctorProfile() {
  const { data: user } = useMe();
  const id = user!.doctorId!;
  const profile = useQuery({ queryKey: ['doctors', id, 'own'], queryFn: () => api.get<OwnDoctor>(`/doctors/${id}`) });
  const documents = useQuery({
    queryKey: ['credentials', id],
    queryFn: () => api.get<Credential[]>(`/qualifications/doctor/${id}`),
  });
  const reviews = useQuery({ queryKey: ['doctors', id, 'reviews'], queryFn: () => api.get<Review[]>(`/reviews/doctor/${id}`) });
  const [adding, setAdding] = useState(false);
  return (
    <Page title="Profile and credentials" narrow>
      <Section title="Credentials" aside={<Button onClick={() => setAdding(true)}>Add a document</Button>}>
        {!user?.isVerified && (
          <p className="note">
            <span>
              Upload your medical licence and your degree as PDF. When an administrator has accepted them, patients can find you.
              You get a message either way.
            </span>
          </p>
        )}
        <Async query={documents} rows={1}>
          {(list) =>
            list.length ? (
              <ul className="list">
                {list.map((c) => (
                  <li key={c.qualificationId} className="line">
                    <div className="line-main">
                      <h3>{c.documentName}</h3>
                      <p className="muted">
                        {c.documentType}, sent {fmtDate(c.uploadedAt)}
                      </p>
                      <CredentialState state={c.verificationStatus} />
                    </div>
                    {c.documentPath && <DocumentLink href={c.documentPath} what={c.documentName} />}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="Nothing uploaded" />
            )
          }
        </Async>
      </Section>
      <Section title="What patients see" aside={user?.isVerified && <Link to={`/doctors/${id}`}>View public page</Link>}>
        <Async query={profile}>{(d) => <Edit doctor={d} />}</Async>
      </Section>
      <Section title="Reviews">
        <Async query={reviews} rows={1}>
          {(list) =>
            list.length ? (
              <ul className="list">
                {list.map((r) => (
                  <li key={r.reviewId} className="line">
                    <div className="line-main">
                      <Stars value={r.rating} />
                      <p>{r.feedback}</p>
                      <p className="muted small">
                        {r.patientName}, {fmtDate(r.createdAt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">None yet. Patients can write one after a visit.</p>
            )
          }
        </Async>
      </Section>
      {adding && <AddDocument id={id} onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Edit({ doctor: d }: { doctor: OwnDoctor }) {
  const client = useQueryClient();
  const toast = useToast();
  const done = (message: string) => () => {
    void client.invalidateQueries({ queryKey: ['doctors'] });
    toast(message);
  };
  const photo = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.set('file', await toJpeg(file, 640, true));
      return api.post('/doctors/me/photo', form);
    },
    onSuccess: done('Photo updated.'),
  });
  const save = useMutation({
    mutationFn: (form: FormData) => api.put(`/doctors/${d.id}`, Object.fromEntries(form)),
    onSuccess: done('Saved.'),
  });
  const bad = fieldError(save.error);
  const error = (f: string) => (bad?.field === f ? bad.message : null);
  const locked = d.isVerified;
  return (
    <div className="stack">
      <div className="line">
        <Portrait name={`${d.firstName} ${d.lastName}`} photo={d.photoUrl} size="l" />
        <div className="line-main">
          <TextField
            label="Photo"
            type="file"
            accept="image/*"
            disabled={photo.isPending}
            hint={photo.isPending ? 'Uploading' : 'A clear picture of your face. It is cropped to a square.'}
            error={photo.isError ? photo.error.message : null}
            onChange={(e) => e.target.files?.[0] && photo.mutate(e.target.files[0])}
          />
        </div>
      </div>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
      >
        <div className="pair">
          <TextField
            label="First name"
            name="firstName"
            required
            readOnly={locked}
            defaultValue={d.firstName}
            error={error('firstName')}
          />
          <TextField
            label="Last name"
            name="lastName"
            required
            readOnly={locked}
            defaultValue={d.lastName}
            error={error('lastName')}
          />
          <TextField
            label="Specialty"
            name="specialization"
            required
            readOnly={locked}
            defaultValue={d.specialization ?? ''}
            error={error('specialization')}
          />
          <TextField
            label="Qualifications"
            name="qualification"
            readOnly={locked}
            defaultValue={d.qualification ?? ''}
            error={error('qualification')}
          />
          <TextField
            label="Licence number"
            name="licenseNumber"
            required
            readOnly={locked}
            defaultValue={d.licenseNumber}
            hint="Not public"
            error={error('licenseNumber')}
          />
          <TextField
            label="Years of experience"
            name="experienceYears"
            type="number"
            min={0}
            max={80}
            readOnly={locked}
            defaultValue={d.experienceYears ?? ''}
            error={error('experienceYears')}
          />
        </div>
        {locked && (
          <p className="hint">
            These were checked and are fixed. <Link to="/help">Write to support</Link> if one has changed.
          </p>
        )}
        <div className="pair">
          <TextField
            label="Clinic or hospital"
            name="hospitalAffiliation"
            maxLength={200}
            defaultValue={d.hospitalAffiliation ?? ''}
          />
          <TextField label="City" name="city" maxLength={100} defaultValue={d.city ?? ''} />
          <TextField
            label="Fee per visit, in rupees"
            name="consultationFee"
            type="number"
            min={0}
            defaultValue={d.consultationFee ?? ''}
            error={error('consultationFee')}
          />
          <TextField
            label="Phone"
            name="phone"
            type="tel"
            defaultValue={d.phone ?? ''}
            hint="Not public"
            error={error('phone')}
          />
        </div>
        {!bad && <ErrorNote error={save.error} />}
        <div>
          <Button type="submit" look="primary" busy={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </div>
  );
}

function AddDocument({ id, onClose }: { id: string; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const add = useMutation({
    mutationFn: (form: FormData) => api.post('/qualifications/uploads', form),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['credentials', id] });
      toast('Sent to the administrators.');
      onClose();
    },
  });
  return (
    <Dialog title="Add a document" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate(new FormData(e.currentTarget));
        }}
      >
        <SelectField label="What is it?" name="documentType" required>
          {['Medical licence', 'Degree', 'Specialist certificate', 'Other'].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </SelectField>
        <TextField label="Name" name="documentName" required maxLength={255} placeholder="MBBS, AIIMS Delhi, 2012" />
        <TextField
          label="PDF"
          name="file"
          type="file"
          accept="application/pdf"
          required
          hint="Up to 10 MB. Only administrators can open it."
        />
        <ErrorNote error={add.error} />
        <Button type="submit" look="primary" wide busy={add.isPending}>
          Send
        </Button>
      </form>
    </Dialog>
  );
}
