import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Code2, Copy, Link2Off } from 'lucide-react';
import { untitled, type LiveGuestView } from '@notes/shared';
import { LiveEditor, Peers } from '../components/LiveEditor';
import { useToast } from '../components/Toaster';
import { api, ApiError } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { langLabel } from '../lib/codemirror';
import { useLiveDoc } from '../lib/live';

const NAME_KEY = 'notes.guestName';
/** Per tab, so a reload does not ask the host again. */
const tokenKey = (id: string) => `notes.live.${id}`;

const read = (store: () => Storage, key: string) => {
  try {
    return store().getItem(key) ?? '';
  } catch {
    return '';
  }
};
const write = (store: () => Storage, key: string, value: string) => {
  try {
    store().setItem(key, value);
  } catch {
    /* private mode: the guest just asks again after a reload */
  }
};

/** What someone with the invite link sees. Nothing here asks who the owner is. */
export function LiveGuestPage() {
  const { id = '' } = useParams();
  const [token, setToken] = useState(() => read(() => sessionStorage, tokenKey(id)));
  const [ended, setEnded] = useState(false);

  const keep = (t: string) => {
    write(() => sessionStorage, tokenKey(id), t);
    setToken(t);
  };

  const { data, error } = useQuery({
    queryKey: ['live-guest', id, token],
    queryFn: async () => {
      try {
        return await api.liveMe(id, token);
      } catch (e) {
        if ((e as ApiError).status === 401) keep('');
        throw e;
      }
    },
    enabled: !!token && !ended,
    retry: false,
    gcTime: 0,
    refetchInterval: (q) => (q.state.data?.status === 'approved' ? 5000 : 2000),
    refetchIntervalInBackground: true,
  });
  const gone = ended || (error as ApiError | null)?.status === 404;

  let body;
  if (gone) {
    body = (
      <main className="empty">
        <div className="empty__icon" aria-hidden>
          <Link2Off size={24} />
        </div>
        <h2>This live session has ended</h2>
        <p>The owner closed it. Ask the person who invited you for a new link.</p>
      </main>
    );
  } else if (!token) {
    body = <JoinForm id={id} onJoined={keep} onGone={() => setEnded(true)} />;
  } else if (data?.status === 'approved') {
    return <Room id={id} token={token} view={data} onEnded={() => setEnded(true)} />;
  } else if (data?.status === 'denied') {
    body = (
      <main className="empty">
        <h2>The host did not let you in</h2>
        <p>If that was a mistake, ask them and then try again.</p>
        <button className="btn btn--primary" onClick={() => keep('')}>
          Ask again
        </button>
      </main>
    );
  } else {
    body = (
      <main className="empty" aria-live="polite">
        <h2>Waiting for the host</h2>
        <p>{error ? 'Cannot reach the server. Still trying.' : 'You will get in as soon as they approve your name. Keep this page open.'}</p>
      </main>
    );
  }

  return (
    <div className="page">
      <GuestBar />
      {body}
    </div>
  );
}

function GuestBar({ pill = 'Live session' }: { pill?: string }) {
  return (
    <header className="public-bar">
      <div className="brand">
        <div className="brand__mark" aria-hidden>
          <Code2 size={18} strokeWidth={2.2} />
        </div>
        <span className="brand__name">Byteferry</span>
      </div>
      <span className="pill">{pill}</span>
    </header>
  );
}

function JoinForm({ id, onJoined, onGone }: { id: string; onJoined: (token: string) => void; onGone: () => void }) {
  const [name, setName] = useState(() => read(() => localStorage, NAME_KEY));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setProblem('Type your name');
    setBusy(true);
    try {
      const { token } = await api.liveJoin(id, name.trim());
      write(() => localStorage, NAME_KEY, name.trim());
      onJoined(token);
    } catch (err) {
      if ((err as ApiError).status === 404) return onGone();
      setProblem((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="empty">
      <h2>Join the live session</h2>
      <p>Type your name. The host sees it and decides whether to let you in.</p>
      <form className="join" onSubmit={submit}>
        <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Your name" autoFocus />
        <button className="btn btn--primary btn--lg" disabled={busy}>
          Ask to join
        </button>
      </form>
      {problem && (
        <p className="form-error" role="alert">
          {problem}
        </p>
      )}
    </main>
  );
}

function Room({ id, token, view, onEnded }: { id: string; token: string; view: LiveGuestView; onEnded: () => void }) {
  const toast = useToast();
  // Pushed by the server, so a change shows at once instead of at the next poll.
  const [pushed, setPushed] = useState<{ title: string; language: string; canEdit: boolean } | null>(null);
  const live = useLiveDoc(
    id,
    async () => token,
    (m) => (m.type === 'ended' ? onEnded() : setPushed(m)),
  );
  const { title = '', language = 'Plain text', canEdit = false } = pushed ?? view;

  const copy = async () => {
    if (live && (await copyText(live.text.toString()))) toast('Copied to clipboard');
  };

  return (
    <div className="page live">
      <GuestBar pill={canEdit ? 'Live · you can edit' : 'Live · view only'} />
      <div className="live__bar">
        <h1 className="live__title">{untitled({ title, type: 'snippet' })}</h1>
        <span className="muted small">{live?.synced ? langLabel(language) : 'Connecting…'}</span>
        {live && <Peers peers={live.peers} />}
        <button className="btn live__end" onClick={copy}>
          <Copy size={15} aria-hidden />
          Copy
        </button>
      </div>
      {live && <LiveEditor live={live} language={language} readOnly={!canEdit || !live.synced} />}
    </div>
  );
}
