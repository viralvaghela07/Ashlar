import { CheckCircle, FilePdf, IdentificationCard, UserFocus } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { Flow } from '../../layout/Flow.tsx';
import { Page } from '../../layout/Page.tsx';
import { Split } from '../../layout/Split.tsx';
import { api, fieldError } from '../../lib/api.ts';
import { toJpeg } from '../../lib/image.ts';
import { homeFor, useAuthActions, useMe, useNow } from '../../lib/session.tsx';
import type { Credential, OwnDoctor, User } from '../../lib/types.ts';
import { ArchMark } from '../../ui/ArchMark.tsx';
import { Async, ErrorNote } from '../../ui/Async.tsx';
import { Button, ButtonLink } from '../../ui/Button.tsx';
import { TextField, formValues } from '../../ui/Field.tsx';
import { Portrait } from '../../ui/Portrait.tsx';
import { rupees } from '../../ui/Status.tsx';
import { CredentialState } from '../doctor/Profile.tsx';
import { NewPasswordField } from './AccountFields.tsx';
import { COMMON } from './specialties.ts';

type Draft = Record<string, string>;
const FORM_STEPS = ['you', 'practice', 'licence', 'account'] as const;
type FormStep = (typeof FORM_STEPS)[number];
/** Which step asks for a field, so a mistake the server finds leads back to the right question. */
const WHERE: Record<string, FormStep> = {
  firstName: 'you',
  lastName: 'you',
  phone: 'you',
  specialization: 'practice',
  qualification: 'practice',
  experienceYears: 'practice',
  hospitalAffiliation: 'practice',
  city: 'practice',
  consultationFee: 'practice',
  licenseNumber: 'licence',
  licenseExpiry: 'licence',
  email: 'account',
  password: 'account',
};
const STEPS = FORM_STEPS.length + 2;

/** Registration of a doctor. After the account exists, leaving and coming back continues with the documents. */
export function JoinDoctor() {
  const me = useMe();
  const [started, setStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  if (me.isPending) return null;
  const user = me.data;
  if (user?.role === 'doctor')
    return finished ? (
      <Finished user={user} />
    ) : user.isVerified ? (
      <Navigate to="/practice/profile" replace />
    ) : (
      <Papers user={user} onDone={() => setFinished(true)} />
    );
  if (user) return <Navigate to={homeFor(user)} replace />;
  return started ? <Questions onLeave={() => setStarted(false)} /> : <Intro onStart={() => setStarted(true)} />;
}

const Intro = ({ onStart }: { onStart: () => void }) => (
  <Split
    title="Join as a doctor"
    intro="Six short steps. Patients can book you once an administrator has checked your papers."
    panel={
      <>
        <h2 className="display">What happens with your papers</h2>
        <ol className="sent-steps">
          <li>
            <b>You upload</b> your licence and degree. They are encrypted.
          </li>
          <li>
            <b>An administrator</b> compares them with your licence number. Nobody else can open them.
          </li>
          <li>
            <b>You get a message</b> either way. If something is missing, it says what.
          </li>
          <li>
            <b>Then</b> you appear in the search, with the times you choose.
          </li>
        </ol>
      </>
    }
  >
    <div className="stack">
      <h2>Have these ready</h2>
      <ul className="ready">
        <li>
          <IdentificationCard size={28} aria-hidden="true" /> Your medical licence number
        </li>
        <li>
          <FilePdf size={28} aria-hidden="true" /> Your licence and degree as PDF
        </li>
        <li>
          <UserFocus size={28} aria-hidden="true" /> A photo of yourself, if you like
        </li>
      </ul>
      <Button look="primary" wide onClick={onStart}>
        Start
      </Button>
    </div>
    <p className="split-other">
      Already registered? <Link to="/login">Sign in</Link>
    </p>
  </Split>
);

function Questions({ onLeave }: { onLeave: () => void }) {
  const { today } = useNow();
  const { enter } = useAuthActions();
  const [step, setStep] = useState<FormStep>('you');
  // Kept in memory only. The password is never part of it.
  const [draft, setDraft] = useState<Draft>({});
  const register = useMutation({
    mutationFn: async (form: Draft) => {
      await api.post('/auth/register/doctor', form);
      return api.post<User>('/auth/login', { email: form.email, password: form.password });
    },
    onSuccess: enter, // now a doctor is signed in, and JoinDoctor continues with the papers
    onError: (error) => {
      const where = WHERE[fieldError(error)?.field ?? ''];
      if (where) setStep(where);
    },
  });
  const bad = fieldError(register.error);
  const error = (f: string) => (bad?.field === f ? bad.message : null);
  const index = FORM_STEPS.indexOf(step);
  const field = (name: string) => ({
    name,
    defaultValue: draft[name],
    error: error(name),
    onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [name]: e.target.value })),
  });
  const common = {
    title: 'Join as a doctor',
    step: index + 1,
    steps: STEPS,
    exit: '/',
    busy: register.isPending,
    next: 'Next',
    onBack: index ? () => setStep(FORM_STEPS[index - 1]!) : onLeave,
    onNext: () => {
      register.reset();
      setStep(FORM_STEPS[index + 1]!);
    },
  };
  const preview = <Preview draft={draft} />;

  if (step === 'you')
    return (
      <Flow {...common} question="Who are you?" intro="Your name as it stands on your licence." aside={preview}>
        <div className="pair">
          <TextField label="First name" autoComplete="given-name" required maxLength={100} {...field('firstName')} />
          <TextField label="Last name" autoComplete="family-name" required maxLength={100} {...field('lastName')} />
        </div>
        <TextField
          label="Phone"
          type="tel"
          autoComplete="tel"
          required
          hint="For administrators only. Patients do not see it."
          {...field('phone')}
        />
      </Flow>
    );
  if (step === 'practice')
    return (
      <Flow
        {...common}
        question="Where and how do you practise?"
        intro="This is what patients compare. You can change the clinic and fee later."
        aside={preview}
      >
        <TextField
          label="Specialty"
          required
          maxLength={100}
          list="specialties"
          autoComplete="off"
          hint="Choose from the list if yours is there, so patients find you."
          {...field('specialization')}
        />
        <datalist id="specialties">
          {COMMON.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <div className="pair">
          <TextField
            label="Qualifications"
            required
            maxLength={1000}
            placeholder="MBBS, MD Medicine"
            {...field('qualification')}
          />
          <TextField label="Years of experience" type="number" min={0} max={80} required {...field('experienceYears')} />
          <TextField label="Clinic or hospital" required maxLength={200} {...field('hospitalAffiliation')} />
          <TextField label="City" required maxLength={100} autoComplete="address-level2" {...field('city')} />
        </div>
        <TextField
          label="Fee per visit, in rupees"
          type="number"
          min={0}
          required
          hint="Patients pay you directly. Ashlar takes nothing."
          {...field('consultationFee')}
        />
      </Flow>
    );
  if (step === 'licence')
    return (
      <Flow
        {...common}
        question="Your medical licence"
        intro="An administrator compares it with the document you upload next. It is never public."
        aside={preview}
      >
        <TextField label="Licence number" required maxLength={100} autoComplete="off" {...field('licenseNumber')} />
        <TextField label="Valid until" type="date" min={today} {...field('licenseExpiry')} />
      </Flow>
    );
  return (
    <Flow
      {...common}
      question="How will you sign in?"
      intro="This creates your account. The documents come next."
      next="Create account"
      onNext={(form) =>
        register.mutate({ ...Object.fromEntries(Object.entries(draft).filter(([, v]) => v.trim())), ...formValues(form) })
      }
      aside={preview}
    >
      <TextField label="Email" type="email" autoComplete="username" required {...field('email')} />
      <NewPasswordField name="password" error={error('password')} />
      {!bad && <ErrorNote error={register.error} />}
      <p className="small muted">
        Once verified, your name, specialty, qualifications, clinic, fee, photo and reviews are public. Your licence number, email
        and phone are not.
      </p>
    </Flow>
  );
}

/** Fills in while typing: the doctor sees what patients will see. */
function Preview({ draft: d }: { draft: Draft }) {
  const name = [d.firstName, d.lastName].filter(Boolean).join(' ');
  return (
    <div className="summary">
      <p className="small muted">How patients will see you</p>
      <Portrait name={name || '?'} size="m" />
      <div>
        <h2>Dr. {name || 'Your name'}</h2>
        <p>
          {d.specialization || 'Your specialty'}
          {d.experienceYears && `, ${d.experienceYears} years`}
        </p>
        <p className="muted">{[d.hospitalAffiliation, d.city].filter(Boolean).join(', ') || 'Your clinic, your city'}</p>
        {d.qualification && <p className="muted">{d.qualification}</p>}
      </div>
      <p>
        <strong>{d.consultationFee ? rupees(Number(d.consultationFee)) : 'Your fee'}</strong>{' '}
        <span className="muted">per visit</span>
      </p>
    </div>
  );
}

const PAPERS = [
  ['Medical licence', 'Your current licence or registration certificate'],
  ['Degree', 'Your medical degree, for example MBBS'],
] as const;

function Papers({ user, onDone }: { user: User; onDone: () => void }) {
  const id = user.doctorId!;
  const client = useQueryClient();
  const [step, setStep] = useState<'papers' | 'photo'>('papers');
  const documents = useQuery({
    queryKey: ['credentials', id],
    queryFn: () => api.get<Credential[]>(`/qualifications/doctor/${id}`),
  });
  const profile = useQuery({ queryKey: ['doctors', id, 'own'], queryFn: () => api.get<OwnDoctor>(`/doctors/${id}`) });
  const upload = useMutation({
    mutationFn: ({ type, file }: { type: string; file: File }) => {
      const form = new FormData();
      form.set('documentType', type);
      form.set('documentName', file.name.replace(/\.pdf$/i, '').slice(0, 200) || type);
      form.set('file', file);
      return api.post('/qualifications/uploads', form);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['credentials', id] }),
  });
  const photo = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.set('file', await toJpeg(file, 640, true));
      return api.post('/doctors/me/photo', form);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['doctors'] }),
  });
  const sent = (type: string) => documents.data?.find((c) => c.documentType === type && c.verificationStatus !== 'REJECTED');
  const complete = PAPERS.every(([type]) => sent(type));
  const common = { title: 'Join as a doctor', steps: STEPS, exit: '/practice' };
  if (step === 'papers')
    return (
      <Flow
        {...common}
        step={FORM_STEPS.length + 1}
        question="Show that you are a doctor"
        intro="Two PDFs, up to 10 MB each. They are encrypted, and only administrators can open them. You can leave and finish this later."
        next={complete ? 'Next' : 'Upload both to continue'}
        nextDisabled={!complete}
        onNext={() => setStep('photo')}
      >
        <Async query={documents} rows={2}>
          {() => (
            <div className="papers-grid">
              {PAPERS.map(([type, text]) => {
                const done = sent(type);
                const busy = upload.isPending && upload.variables.type === type;
                return (
                  <div key={type} className={`paper${done ? ' paper-done' : ''}`}>
                    {done ? <CheckCircle size={32} weight="fill" aria-hidden="true" /> : <FilePdf size={32} aria-hidden="true" />}
                    <h2>{type}</h2>
                    {done ? (
                      <>
                        <p>{done.documentName}</p>
                        <CredentialState state={done.verificationStatus} />
                      </>
                    ) : (
                      <TextField
                        label={busy ? 'Uploading' : text}
                        type="file"
                        accept="application/pdf"
                        required
                        disabled={upload.isPending}
                        error={upload.isError && upload.variables.type === type ? upload.error.message : null}
                        onChange={(e) => e.target.files?.[0] && upload.mutate({ type, file: e.target.files[0] })}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Async>
      </Flow>
    );
  const url = profile.data?.photoUrl;
  return (
    <Flow
      {...common}
      step={FORM_STEPS.length + 2}
      question="Add a photo of yourself"
      intro="Patients like to know who they will meet. A clear picture of your face is enough. It is public once you are verified."
      next={url ? 'Finish' : 'Finish without a photo'}
      busy={photo.isPending}
      onBack={() => setStep('papers')}
      onNext={onDone}
    >
      <div className="photo-pick">
        <Portrait name={user.name} photo={url} size="l" />
        <TextField
          label={url ? 'Choose another picture' : 'Choose a picture'}
          type="file"
          accept="image/*"
          disabled={photo.isPending}
          hint="It is cropped to a square. The location stored in it is removed."
          error={photo.isError ? photo.error.message : null}
          onChange={(e) => e.target.files?.[0] && photo.mutate(e.target.files[0])}
        />
      </div>
    </Flow>
  );
}

const Finished = ({ user }: { user: User }) => (
  <main id="main" className="sent dark">
    <div className="sent-in">
      <ArchMark size={104} build />
      <Page title={`Thank you, ${user.name}`}>
        <p className="lead">Your papers are with the administrators. You get a message as soon as they have looked.</p>
        <p>You can already open times in your week. They become bookable the moment you are verified.</p>
        <div className="row">
          <ButtonLink to="/practice/schedule" look="light">
            Open my first times
          </ButtonLink>
          <ButtonLink to="/practice" look="outline">
            Go to my practice
          </ButtonLink>
        </div>
      </Page>
    </div>
  </main>
);
