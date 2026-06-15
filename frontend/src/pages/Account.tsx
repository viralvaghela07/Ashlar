import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Page, Section } from '../layout/Page.tsx';
import { api, fieldError } from '../lib/api.ts';
import { useAuthActions, useMe, useNow } from '../lib/session.tsx';
import type { PatientProfile } from '../lib/types.ts';
import { Async, ErrorNote } from '../ui/Async.tsx';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { SelectField, TextField, formValues } from '../ui/Field.tsx';
import { useToast } from '../ui/Toast.tsx';
import { NewPasswordField } from './public/AccountFields.tsx';

export function Account() {
  const { data: user } = useMe();
  const [dialog, setDialog] = useState<'password' | '2fa' | '2fa-off' | 'close' | null>(null);
  if (!user) return null;
  const close = () => setDialog(null);
  return (
    <Page title="Account and security" narrow>
      {user.role === 'patient' && <Details id={user.patientId!} />}
      <Section title="Signing in">
        <ul className="list">
          <li className="line">
            <div className="line-main">
              <h3>Email</h3>
              <p className="muted">{user.email}</p>
            </div>
          </li>
          <li className="line">
            <div className="line-main">
              <h3>Password</h3>
              <p className="muted">Changing it signs out every other device.</p>
            </div>
            <Button onClick={() => setDialog('password')}>Change</Button>
          </li>
          <li className="line">
            <div className="line-main">
              <h3>Second step: {user.twoFactorEnabled ? 'on' : 'off'}</h3>
              <p className="muted">A code from your phone besides the password, so a stolen password is not enough.</p>
            </div>
            <Button onClick={() => setDialog(user.twoFactorEnabled ? '2fa-off' : '2fa')}>
              {user.twoFactorEnabled ? 'Turn off' : 'Turn on'}
            </Button>
          </li>
        </ul>
      </Section>
      {user.role !== 'admin' && (
        <Section title="Your data">
          <ul className="list">
            {user.role === 'patient' && (
              <li className="line">
                <div className="line-main">
                  <h3>Download everything</h3>
                  <p className="muted">Profile, visits, conditions, prescriptions and record details in one file.</p>
                </div>
                <a className="btn btn-plain" href={`/api/patients/${user.patientId}/export`} download>
                  Download
                </a>
              </li>
            )}
            <li className="line">
              <div className="line-main">
                <h3>Close this account</h3>
                <p className="muted">Cancels coming visits and ends all access.</p>
              </div>
              <Button look="danger" onClick={() => setDialog('close')}>
                Close
              </Button>
            </li>
          </ul>
        </Section>
      )}
      {dialog === 'password' && <ChangePassword onClose={close} />}
      {dialog === '2fa' && (
        <Dialog title="Turn on the second step" onClose={close}>
          <TwoFactorSetup onDone={close} />
        </Dialog>
      )}
      {dialog === '2fa-off' && <TwoFactorOff onClose={close} />}
      {dialog === 'close' && <CloseAccount onClose={close} />}
    </Page>
  );
}

function Details({ id }: { id: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const { today } = useNow();
  const { refresh } = useAuthActions();
  const profile = useQuery({ queryKey: ['patient', id, 'profile'], queryFn: () => api.get<PatientProfile>(`/patients/${id}`) });
  const save = useMutation({
    mutationFn: (form: FormData) => api.put<PatientProfile>(`/patients/${id}`, Object.fromEntries(form)), // empty fields are sent, so they can be cleared
    onSuccess: (p) => {
      client.setQueryData(['patient', id, 'profile'], p);
      void refresh();
      toast('Saved.');
    },
  });
  const bad = fieldError(save.error);
  const error = (f: string) => (bad?.field === f ? bad.message : null);
  return (
    <Section title="About you">
      <Async query={profile}>
        {(p) => (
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
                maxLength={100}
                defaultValue={p.firstName}
                error={error('firstName')}
              />
              <TextField
                label="Last name"
                name="lastName"
                required
                maxLength={100}
                defaultValue={p.lastName}
                error={error('lastName')}
              />
              <TextField
                label="Date of birth"
                name="dateOfBirth"
                type="date"
                required
                max={today}
                defaultValue={p.dateOfBirth ?? ''}
                error={error('dateOfBirth')}
              />
              <TextField label="Phone" name="phone" type="tel" required defaultValue={p.phone ?? ''} error={error('phone')} />
              <SelectField label="Blood group" name="bloodGroup" defaultValue={p.bloodGroup ?? ''}>
                <option value="">Not known</option>
                {[
                  'A+',
                  'A-',
                  'B+',
                  'B-',
                  'AB+',
                  'AB-',
                  'O+',
                  'O-',
                  ...(p.bloodGroup && !/^(A|B|AB|O)[+-]$/.test(p.bloodGroup) ? [p.bloodGroup] : []),
                ].map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </SelectField>
              <TextField label="City" name="city" maxLength={100} defaultValue={p.city ?? ''} error={error('city')} />
              <TextField
                label="Person to call in an emergency"
                name="emergencyContactName"
                maxLength={200}
                defaultValue={p.emergencyContactName ?? ''}
              />
              <TextField
                label="Their phone"
                name="emergencyContactPhone"
                type="tel"
                defaultValue={p.emergencyContactPhone ?? ''}
                error={error('emergencyContactPhone')}
              />
            </div>
            {!bad && <ErrorNote error={save.error} />}
            <div>
              <Button type="submit" look="primary" busy={save.isPending}>
                Save
              </Button>
            </div>
          </form>
        )}
      </Async>
    </Section>
  );
}

const CurrentPassword = () => (
  <TextField label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
);

function ChangePassword({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const save = useMutation({
    mutationFn: (form: Record<string, string>) => api.post('/auth/change-password', form),
    onSuccess: () => {
      toast('Password changed. Other devices are signed out.');
      onClose();
    },
  });
  return (
    <Dialog title="Change password" onClose={onClose}>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), save.mutate(formValues(e.currentTarget)))}>
        <CurrentPassword />
        <NewPasswordField name="newPassword" />
        <ErrorNote error={save.error} />
        <Button type="submit" look="primary" wide busy={save.isPending}>
          Change password
        </Button>
      </form>
    </Dialog>
  );
}

export function TwoFactorSetup({ onDone }: { onDone: () => void }) {
  const { refresh } = useAuthActions();
  const begin = useMutation({
    mutationFn: async (form: Record<string, string>) => {
      const setup = await api.post<{ secret: string; url: string }>('/auth/2fa/setup', form);
      return { ...setup, qr: await QRCode.toDataURL(setup.url, { width: 200, margin: 1 }) }; // drawn here: the secret goes to no QR service
    },
  });
  const enable = useMutation({
    mutationFn: (form: Record<string, string>) => api.post<{ recoveryCodes: string[] }>('/auth/2fa/enable', form),
  });

  if (enable.data)
    return (
      <div className="stack">
        <p>
          It is on. Write these recovery codes down and keep them away from your phone. Each one signs you in once. They are not
          shown again.
        </p>
        <ul className="codes">
          {enable.data.recoveryCodes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button look="primary" wide onClick={() => void refresh().then(onDone)}>
          I have written them down
        </Button>
      </div>
    );
  if (begin.data)
    return (
      <form className="stack" onSubmit={(e) => (e.preventDefault(), enable.mutate(formValues(e.currentTarget)))}>
        <p>Scan this with an authenticator app, then type the code it shows.</p>
        <img className="qr" src={begin.data.qr} alt="QR code for an authenticator app" width="200" height="200" />
        <details>
          <summary>Cannot scan? Type this key instead</summary>
          <p className="key">{begin.data.secret}</p>
        </details>
        <TextField
          label="6-digit code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
        />
        <ErrorNote error={enable.error} />
        <Button type="submit" look="primary" wide busy={enable.isPending}>
          Turn on
        </Button>
      </form>
    );
  return (
    <form className="stack" onSubmit={(e) => (e.preventDefault(), begin.mutate(formValues(e.currentTarget)))}>
      <p>You need an authenticator app on your phone, such as Google Authenticator or Aegis.</p>
      <CurrentPassword />
      <ErrorNote error={begin.error} />
      <Button type="submit" look="primary" wide busy={begin.isPending}>
        Continue
      </Button>
    </form>
  );
}

function TwoFactorOff({ onClose }: { onClose: () => void }) {
  const { refresh } = useAuthActions();
  const off = useMutation({
    mutationFn: (form: Record<string, string>) => api.post('/auth/2fa/disable', form),
    onSuccess: () => refresh().then(onClose),
  });
  return (
    <Dialog title="Turn off the second step" onClose={onClose}>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), off.mutate(formValues(e.currentTarget)))}>
        <CurrentPassword />
        <TextField label="Code from your app, or a recovery code" name="code" autoComplete="one-time-code" required />
        <ErrorNote error={off.error} />
        <Button type="submit" look="danger" wide busy={off.isPending}>
          Turn off
        </Button>
      </form>
    </Dialog>
  );
}

function CloseAccount({ onClose }: { onClose: () => void }) {
  const { forget } = useAuthActions();
  const navigate = useNavigate();
  const toast = useToast();
  const end = useMutation({
    mutationFn: (form: Record<string, string>) => api.post('/auth/close-account', form),
    onSuccess: () => {
      forget();
      toast('Your account is closed.');
      void navigate('/');
    },
  });
  return (
    <Dialog title="Close your account?" onClose={onClose}>
      <form className="stack" onSubmit={(e) => (e.preventDefault(), end.mutate(formValues(e.currentTarget)))}>
        <p>
          Coming visits are cancelled, the other side is told, and you are signed out everywhere. Past visits and prescriptions
          are kept. Support can reopen the account after checking who you are.
        </p>
        <CurrentPassword />
        <ErrorNote error={end.error} />
        <Button type="submit" look="danger" wide busy={end.isPending}>
          Close my account
        </Button>
      </form>
    </Dialog>
  );
}
