import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Split } from '../../layout/Split.tsx';
import { api } from '../../lib/api.ts';
import { homeFor, safeNext, useAuthActions, useMe, useMeta } from '../../lib/session.tsx';
import { AccessTable } from '../../ui/AccessTable.tsx';
import { ErrorNote } from '../../ui/Async.tsx';
import { LivePanel } from '../../ui/LivePanel.tsx';
import { Button } from '../../ui/Button.tsx';
import { TextField, formValues } from '../../ui/Field.tsx';
import { useToast } from '../../ui/Toast.tsx';
import { AccountFields, NewPasswordField, useAccountForm } from './AccountFields.tsx';

const OnlyYou = () => (
  <>
    <h2 className="display">Closed until you open it</h2>
    <AccessTable />
  </>
);

function Enter({ start }: { start: 'join' | 'login' }) {
  const { data: user } = useMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const keep = next ? `?next=${encodeURIComponent(next)}` : '';
  const [entered, setEntered] = useState(false);
  const account = useAccountForm({
    start,
    onEntered: (who) => {
      setEntered(true);
      void navigate(next ?? homeFor(who), { replace: true });
    },
  });
  if (user && !entered) return <Navigate to={next ?? homeFor(user)} replace />;
  const joining = start === 'join';
  return (
    <Split
      title={joining ? 'Create your account' : 'Sign in'}
      intro={
        joining
          ? 'For patients. It takes a minute, and no doctor sees your records until you allow it.'
          : 'Patients, doctors and administrators all sign in here.'
      }
      panel={joining ? <OnlyYou /> : <LivePanel rows={5} caption="You hold the key." />}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          account.submit(e.currentTarget);
        }}
      >
        <AccountFields account={account} switchable={false} />
        <Button type="submit" look="primary" wide busy={account.busy}>
          {joining ? 'Create account' : 'Sign in'}
        </Button>
      </form>
      <p className="split-other">
        {joining ? (
          <>
            Already have an account? <Link to={`/login${keep}`}>Sign in</Link>
            <br />
            Are you a doctor? <Link to="/join/doctor">Join as a doctor</Link>
          </>
        ) : (
          <>
            New here? <Link to={`/join${keep}`}>Create a patient account</Link>
            <br />
            Are you a doctor? <Link to="/join/doctor">Join as a doctor</Link>
          </>
        )}
      </p>
    </Split>
  );
}
export const Login = () => <Enter start="login" />;
export const Join = () => <Enter start="join" />;

export function ForgotPassword() {
  const { passwordResetByEmail } = useMeta();
  const send = useMutation({ mutationFn: (form: Record<string, string>) => api.post('/auth/forgot-password', form) });
  return (
    <Split
      title="Forgot your password?"
      panel={<OnlyYou />}
      intro={passwordResetByEmail && !send.isSuccess ? 'We will send you a link to choose a new one.' : undefined}
    >
      {!passwordResetByEmail ? (
        <div className="prose">
          <p>This installation cannot send email, so a link cannot be sent to you.</p>
          <p>
            Please <Link to="/help">write to support</Link>. An administrator will confirm who you are before helping you back in.
          </p>
        </div>
      ) : send.isSuccess ? (
        <p role="status">
          If that address has an account, a link is on its way. It works once, for 30 minutes. Check your spam folder too.
        </p>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate(formValues(e.currentTarget));
          }}
        >
          <TextField label="Email" name="email" type="email" autoComplete="username" required />
          <ErrorNote error={send.error} />
          <Button type="submit" look="primary" wide busy={send.isPending}>
            Send the link
          </Button>
        </form>
      )}
      <p className="split-other">
        <Link to="/login">Back to signing in</Link>
      </p>
    </Split>
  );
}

export function ResetPassword() {
  // Read once, then removed from the address bar so it does not stay in the browser history.
  const [token] = useState(() => {
    const value = window.location.hash.slice(1);
    if (value) window.history.replaceState(window.history.state, '', window.location.pathname);
    return value;
  });
  const navigate = useNavigate();
  const toast = useToast();
  const { refresh } = useAuthActions();
  const save = useMutation({
    mutationFn: (newPassword: string) => api.post('/auth/reset-password', { token, newPassword }),
    onSuccess: async () => {
      await refresh();
      toast('Password changed. Please sign in.');
      void navigate('/login', { replace: true });
    },
  });
  return (
    <Split title="Choose a new password" panel={<OnlyYou />}>
      {token ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(formValues(e.currentTarget).newPassword ?? '');
          }}
        >
          <NewPasswordField name="newPassword" />
          <ErrorNote error={save.error} />
          <Button type="submit" look="primary" wide busy={save.isPending}>
            Save
          </Button>
        </form>
      ) : (
        <p>
          This link is incomplete. <Link to="/forgot-password">Ask for a new one</Link>.
        </p>
      )}
    </Split>
  );
}
