import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Code2 } from 'lucide-react';
import { LIMITS, PASSWORD_MIN } from '@notes/shared';
import type { ApiError } from '../lib/api';
import { auth, leaveTo, safeNext, useAuthConfig } from '../lib/auth';
import { useMe } from '../lib/queries';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth__card">
        <div className="brand">
          <div className="brand__mark" aria-hidden>
            <Code2 size={18} strokeWidth={2.2} />
          </div>
          <span className="brand__name">Byteferry</span>
        </div>
        <h1 className="auth__title">{title}</h1>
        {children}
      </div>
    </main>
  );
}

interface FieldProps {
  label: string;
  type: 'text' | 'email' | 'password';
  autoComplete: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}

function Field({ label, type, autoComplete, value, onChange, hint }: FieldProps) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <input
        className="input"
        type={type}
        autoComplete={autoComplete}
        value={value}
        required
        minLength={autoComplete === 'new-password' ? PASSWORD_MIN : undefined}
        maxLength={type === 'text' ? LIMITS.userName : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && <span className="muted small">{hint}</span>}
    </label>
  );
}

/** Runs one request at a time and keeps its error. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  };
  const submit = (work: () => Promise<unknown>) => (e: FormEvent) => {
    e.preventDefault();
    void run(work);
  };
  return { busy, error, run, submit };
}

const Problem = ({ text }: { text: string | null }) => (text ? <p className="auth__error" role="alert">{text}</p> : null);

function GitHubButton() {
  const { data } = useAuthConfig();
  const { busy, error, run } = useSubmit();
  if (!data?.github) return null;
  return (
    <>
      <button type="button" className="btn btn--block" disabled={busy} onClick={() => run(async () => window.location.assign((await auth.github()).url))}>
        Continue with GitHub
      </button>
      <Problem text={error?.message ?? null} />
      <p className="auth__or muted small">or with email</p>
    </>
  );
}

/** Signed-in people have nothing to do on these pages. */
function useSignedIn() {
  const me = useMe();
  return !!me.data;
}

const LINK_PROBLEMS: Record<string, string> = {
  TOKEN_EXPIRED: 'That link has expired. Sign in and we will send a new one.',
  INVALID_TOKEN: 'That link does not work any more. Sign in and we will send a new one.',
  account_not_linked: 'This email already has an account that is not activated. Use “Forgot password?” to take it over, then activate it.',
  email_not_found: 'GitHub did not share an email address. Make one visible to the app, or sign up with email.',
};

export function LoginPage() {
  const [params] = useSearchParams();
  const signedIn = useSignedIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmit();
  const next = safeNext(params.get('next'));
  const linkError = params.get('error');

  if (signedIn) return <Navigate to={next} replace />;

  const message =
    error?.code === 'EMAIL_NOT_VERIFIED'
      ? 'Your account is not activated yet. We sent you the link again, check your email.'
      : (error?.message ?? (linkError ? (LINK_PROBLEMS[linkError] ?? 'Signing in did not work. Try again.') : null));

  return (
    <Card title="Sign in">
      <GitHubButton />
      <form className="auth__form" onSubmit={submit(async () => {
        await auth.signIn(email, password);
        leaveTo(next);
      })}>
        <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
        <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
        <Problem text={message} />
        <button className="btn btn--primary btn--block" disabled={busy}>
          Sign in
        </button>
      </form>
      <p className="auth__links">
        <Link to="/forgot-password">Forgot password?</Link>
        <Link to="/register">Create account</Link>
      </p>
    </Card>
  );
}

export function RegisterPage() {
  const signedIn = useSignedIn();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [again, setAgain] = useState(false);
  const { busy, error, run, submit } = useSubmit();

  if (signedIn) return <Navigate to="/" replace />;

  if (sent) {
    return (
      <Card title="Check your email">
        <p>
          We sent a link to <strong>{email}</strong>. Open it to activate your account.
        </p>
        <p className="muted small">Nothing there? Look in spam, or send it again.</p>
        <Problem text={error?.message ?? null} />
        <button type="button" className="btn btn--block" disabled={busy || again} onClick={() => run(async () => {
          await auth.resendActivation(email);
          setAgain(true);
        })}>
          {again ? 'Sent' : 'Send it again'}
        </button>
        <p className="auth__links">
          <Link to="/login">Back to sign in</Link>
        </p>
      </Card>
    );
  }

  return (
    <Card title="Create account">
      <GitHubButton />
      <form className="auth__form" onSubmit={submit(async () => {
        await auth.signUp(name.trim(), email, password);
        setSent(true);
      })}>
        <Field label="Full name" type="text" autoComplete="name" value={name} onChange={setName} />
        <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
        <Field label="Password" type="password" autoComplete="new-password" value={password} onChange={setPassword} hint={`At least ${PASSWORD_MIN} characters.`} />
        <Problem text={error?.message ?? null} />
        <button className="btn btn--primary btn--block" disabled={busy}>
          Create account
        </button>
      </form>
      <p className="auth__links">
        <Link to="/login">I already have an account</Link>
      </p>
    </Card>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit();
  return (
    <Card title={sent ? 'Check your email' : 'Forgot password'}>
      {sent ? (
        <p>
          If <strong>{email}</strong> has an account, a link to choose a new password is on its way. It works for one hour.
        </p>
      ) : (
        <form className="auth__form" onSubmit={submit(async () => {
          await auth.forgotPassword(email);
          setSent(true);
        })}>
          <Field label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
          <Problem text={error?.message ?? null} />
          <button className="btn btn--primary btn--block" disabled={busy}>
            Send the link
          </button>
        </form>
      )}
      <p className="auth__links">
        <Link to="/login">Back to sign in</Link>
      </p>
    </Card>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const { busy, error, submit } = useSubmit();

  return (
    <Card title={done ? 'Password changed' : 'Choose a new password'}>
      {done ? (
        <p>You are signed out everywhere. Sign in with your new password.</p>
      ) : !token ? (
        <p>That link does not work any more. Ask for a new one.</p>
      ) : (
        <form className="auth__form" onSubmit={submit(async () => {
          await auth.resetPassword(token, password);
          setDone(true);
        })}>
          <Field label="New password" type="password" autoComplete="new-password" value={password} onChange={setPassword} hint={`At least ${PASSWORD_MIN} characters.`} />
          <Problem text={error?.message ?? null} />
          <button className="btn btn--primary btn--block" disabled={busy}>
            Save password
          </button>
        </form>
      )}
      <p className="auth__links">
        {done ? <a href="/login">Sign in</a> : <Link to="/forgot-password">Send me a new link</Link>}
      </p>
    </Card>
  );
}
