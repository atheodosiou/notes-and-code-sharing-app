import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Copy, Link2, UserPlus, X } from 'lucide-react';
import type { LiveGuestAction, LivePatch, LiveSessionDetail } from '@notes/shared';
import { ConfirmDialog } from '../components/Dialogs';
import { LiveEditor } from '../components/LiveEditor';
import { useToast } from '../components/Toaster';
import { api, ApiError } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { languageOptions } from '../lib/codemirror';
import { inviteUrl, useLiveDoc } from '../lib/live';
import { keys, useRefreshAll } from '../lib/queries';

export function LiveHostPage() {
  const { id = '' } = useParams();
  const { data, error } = useQuery({
    queryKey: keys.liveSession(id),
    queryFn: () => api.liveSession(id),
    retry: false,
    // This is how a waiting guest shows up.
    refetchInterval: 2500,
    refetchIntervalInBackground: true,
  });

  if ((error as ApiError | null)?.status === 404) {
    return (
      <div className="page page--center">
        <div className="empty">
          <h2>This live session has ended</h2>
          <Link to="/sessions" className="btn btn--primary">
            Live sessions
          </Link>
        </div>
      </div>
    );
  }
  if (!data) return <div className="page" aria-busy="true" />;
  return <Room session={data} />;
}

function Room({ session }: { session: LiveSessionDetail }) {
  const { id } = session;
  const live = useLiveDoc(id, async () => (await api.liveTicket(id)).token);
  const qc = useQueryClient();
  const refresh = useRefreshAll();
  const toast = useToast();
  const navigate = useNavigate();
  const [title, setTitle] = useState(session.title);
  const [dialog, setDialog] = useState<'end' | 'overwrite' | null>(null);

  useEffect(() => setTitle(session.title), [session.title]);

  const fail = (e: unknown) => toast((e as Error).message, { icon: 'none' });
  const reload = () => qc.invalidateQueries({ queryKey: keys.liveSession(id) });

  const change = (patch: LivePatch) => api.updateLive(id, patch).then(reload, fail);
  const act = (guest: string, action: LiveGuestAction) => api.liveGuest(id, guest, action).then(reload, fail);

  const copyInvite = async () => toast((await copyText(inviteUrl(id))) ? 'Invite link copied' : 'Copy did not work in this browser');

  const save = async (to: 'new' | 'original', force = false) => {
    try {
      const item = await api.saveLive(id, { to, force });
      qc.setQueryData(keys.item(item.id), item);
      refresh();
      toast(to === 'new' ? 'Saved as a new snippet' : 'Saved to the original', {
        action: { label: 'Open', onClick: () => navigate(`/i/${item.id}`) },
      });
    } catch (e) {
      if ((e as ApiError).code === 'source_changed') setDialog('overwrite');
      else fail(e);
    }
  };

  const waiting = session.guests.filter((g) => g.status === 'pending');
  const inside = session.guests.filter((g) => g.status === 'approved');

  return (
    <div className="page live">
      <header className="page__bar">
        <Link to="/sessions" className="back-link">
          <ChevronLeft size={20} strokeWidth={2.2} aria-hidden />
          Live
        </Link>
        <div className="live__actions">
          <button className="btn" onClick={copyInvite}>
            <Link2 size={15} aria-hidden />
            Copy invite link
          </button>
          <button className="btn" onClick={() => save('new')}>
            Save as snippet
          </button>
          {session.source && (
            <button className="btn" onClick={() => save('original')} title={`Save back to “${session.source.title}”`}>
              Save to original
            </button>
          )}
          <button className="btn btn--danger-outline" onClick={() => setDialog('end')}>
            End
          </button>
        </div>
      </header>

      <div className="live__bar">
        <input
          className="input live__name"
          value={title}
          maxLength={200}
          placeholder="Untitled session"
          aria-label="Title"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => title !== session.title && change({ title })}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <select className="input input--sm live__lang" value={session.language} onChange={(e) => change({ language: e.target.value })} aria-label="Language">
          {[...languageOptions.common, ...languageOptions.rest].map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <div className="seg" role="group" aria-label="What guests can do">
          {[
            { label: 'Can edit', value: true },
            { label: 'View only', value: false },
          ].map((o) => (
            <button key={o.label} type="button" aria-pressed={session.guestsCanEdit === o.value} className={session.guestsCanEdit === o.value ? 'seg__btn is-on' : 'seg__btn'} onClick={() => change({ guestsCanEdit: o.value })}>
              {o.label}
            </button>
          ))}
        </div>
        {!live?.synced && <span className="muted small">Connecting…</span>}
      </div>

      {waiting.map((g) => (
        <div key={g.id} className="banner banner--info live__banner" role="status">
          <UserPlus size={17} aria-hidden />
          <span className="banner__text">
            <strong>{g.name}</strong> wants to join
          </span>
          <button className="btn btn--primary" onClick={() => act(g.id, 'approve')}>
            Let in
          </button>
          <button className="btn" onClick={() => act(g.id, 'deny')}>
            Deny
          </button>
        </div>
      ))}

      {inside.length > 0 && (
        <ul className="guests" aria-label="Guests">
          {inside.map((g) => (
            <li key={g.id} className="chip guests__item">
              <span className={g.online ? 'dot dot--ok' : 'dot dot--warn'} aria-label={g.online ? 'Connected' : 'Not connected'} role="img" />
              {g.name}
              <button className="icon-btn icon-btn--sm" aria-label={`Remove ${g.name}`} onClick={() => act(g.id, 'remove')}>
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {live && <LiveEditor live={live} language={session.language} readOnly={!live.synced} />}

      <p className="live__foot muted small">
        <button className="link-btn" onClick={async () => live && (await copyText(live.text.toString())) && toast('Copied to clipboard')}>
          <Copy size={14} aria-hidden /> Copy code
        </button>
        Guests need your approval. Sessions unused for 7 days are removed.
      </p>

      {dialog === 'end' && (
        <ConfirmDialog
          title="End this session?"
          text="Guests are disconnected and the shared copy is deleted. Save it first if you want to keep it."
          confirm="End session"
          danger
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await api.endLive(id);
            navigate('/sessions');
            qc.removeQueries({ queryKey: keys.liveSession(id) });
            void qc.invalidateQueries({ queryKey: keys.liveSessions });
          }}
        />
      )}
      {dialog === 'overwrite' && (
        <ConfirmDialog
          title="Overwrite the original?"
          text="The original changed after this session started. Saving replaces its newer code with what is here."
          confirm="Overwrite"
          danger
          onClose={() => setDialog(null)}
          onConfirm={() => save('original', true)}
        />
      )}
    </div>
  );
}
