import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LIMITS, PASSWORD_MIN, type Me } from '@notes/shared';
import { auth, leaveTo } from '../lib/auth';
import { api } from '../lib/api';
import { keys } from '../lib/queries';
import { Avatar } from './Avatar';
import { ConfirmDialog } from './Dialogs';
import { useToast } from './Toaster';

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;

export function AccountSection({ me }: { me: Me }) {
  const toast = useToast();
  const client = useQueryClient();
  const [name, setName] = useState(me.name ?? '');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [confirming, setConfirming] = useState(false);
  const providers = useQuery({ queryKey: ['providers'], queryFn: auth.providers });
  const usage = useQuery({ queryKey: ['usage'], queryFn: api.usage });
  const hasPassword = !!providers.data?.some((p) => p.providerId === 'credential');

  const attempt = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      if (done) toast(done);
    } catch (err) {
      const e = err as { code?: string; message: string };
      toast(e.code === 'SESSION_NOT_FRESH' ? 'For this, sign out, sign in again and retry.' : e.message);
    }
  };
  const submit = (work: () => Promise<unknown>, done: string) => (e: FormEvent) => {
    e.preventDefault();
    void attempt(work, done);
  };

  return (
    <section className="settings-card" aria-label="Account">
      <h2 className="settings-card__title">Account</h2>
      <div className="account">
        <Avatar me={me} size={48} />
        <div className="account__who">
          <strong>{me.name ?? me.email}</strong>
          <span className="muted small">{me.email}</span>
          {usage.data && <span className="muted small">{`${megabytes(usage.data.used)} of ${megabytes(usage.data.limit)} used`}</span>}
        </div>
      </div>

      <form className="account__form" onSubmit={submit(async () => {
        await auth.updateName(name.trim());
        await client.invalidateQueries({ queryKey: keys.me });
      }, 'Name saved')}>
        <label className="field">
          <span className="field__label">Full name</span>
          <input className="input" value={name} maxLength={LIMITS.userName} autoComplete="name" required onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn">Save name</button>
      </form>

      {hasPassword ? (
        <form className="account__form" onSubmit={submit(async () => {
          await auth.changePassword(current, next);
          setCurrent('');
          setNext('');
        }, 'Password changed. Other devices are signed out.')}>
          <label className="field">
            <span className="field__label">Current password</span>
            <input className="input" type="password" autoComplete="current-password" value={current} required onChange={(e) => setCurrent(e.target.value)} />
          </label>
          <label className="field">
            <span className="field__label">New password</span>
            <input className="input" type="password" autoComplete="new-password" value={next} required minLength={PASSWORD_MIN} onChange={(e) => setNext(e.target.value)} />
          </label>
          <button className="btn">Change password</button>
        </form>
      ) : (
        providers.data && (
          <div className="account__row">
            <span className="muted small">You sign in with GitHub. You can add a password too.</span>
            <button type="button" className="btn" onClick={() => attempt(() => auth.forgotPassword(me.email), 'Check your email for the link')}>
              Set a password
            </button>
          </div>
        )
      )}

      <div className="account__row">
        <button type="button" className="btn" onClick={() => attempt(async () => {
          await auth.signOut();
          leaveTo('/login');
        })}>
          Sign out
        </button>
        <button type="button" className="btn" onClick={() => attempt(async () => {
          await auth.signOutEverywhere();
          leaveTo('/login');
        })}>
          Sign out everywhere
        </button>
        <button type="button" className="btn btn--danger-outline" onClick={() => setConfirming(true)}>
          Delete account
        </button>
      </div>

      {confirming && (
        <ConfirmDialog
          title="Delete your account?"
          text="Every note, snippet, folder and link goes with it, now and for good. Export first if you want to keep anything."
          confirm="Delete account"
          danger
          onClose={() => setConfirming(false)}
          onConfirm={() => attempt(async () => {
            await auth.deleteAccount(deletePassword || undefined);
            leaveTo('/register');
          })}
        >
          {hasPassword && (
            <label className="field">
              <span className="field__label">Your password</span>
              <input className="input" type="password" autoComplete="current-password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
            </label>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}
