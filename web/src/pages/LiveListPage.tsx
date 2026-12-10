import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, Plus, Radio } from 'lucide-react';
import { Sidebar } from '../components/Sidebar';
import { useToast } from '../components/Toaster';
import { api } from '../lib/api';
import { langLabel } from '../lib/codemirror';
import { useIsMobile } from '../lib/hooks';
import { keys } from '../lib/queries';
import { ago } from '../lib/time';

export function LiveListPage() {
  const mobile = useIsMobile();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, isError } = useQuery({ queryKey: keys.liveSessions, queryFn: api.liveSessions, staleTime: 0 });
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      const s = await api.startLive({});
      navigate(`/sessions/${s.id}`);
    } catch (e) {
      toast((e as Error).message, { icon: 'none' });
      setBusy(false);
    }
  };

  const page = (
    <main className="page__main">
      <div className="page__title-row">
        <div>
          <h1 className="page__title">Live sessions</h1>
          <p className="muted">Edit one piece of code together. Guests join with a link and their name, and wait until you let them in.</p>
        </div>
        <button className="btn btn--primary" onClick={start} disabled={busy}>
          <Plus size={16} strokeWidth={2.2} aria-hidden />
          New session
        </button>
      </div>
      {isError && (
        <div className="banner banner--error" role="alert">
          Could not load your sessions. Check your connection and try again.
        </div>
      )}
      {data?.length === 0 && (
        <div className="empty">
          <div className="empty__icon" aria-hidden>
            <Radio size={24} />
          </div>
          <h2>No live sessions</h2>
          <p>Start one here, or use the Live button on any note or snippet.</p>
        </div>
      )}
      <div className="live-list">
        {data?.map((s) => (
          <Link key={s.id} to={`/sessions/${s.id}`} className="live-card">
            <span className="live-card__title">{s.title || 'Untitled session'}</span>
            <span className="muted small">
              {langLabel(s.language)} · {s.guestsCanEdit ? 'guests can edit' : 'view only'} · changed {ago(s.updatedAt)}
            </span>
          </Link>
        ))}
      </div>
    </main>
  );

  if (mobile) {
    return (
      <div className="page">
        <div className="page__bar">
          <Link to="/browse" className="back-link">
            <ChevronLeft size={20} strokeWidth={2.2} aria-hidden />
            Browse
          </Link>
        </div>
        {page}
      </div>
    );
  }
  return (
    <div className="app app--page">
      <Sidebar />
      {page}
    </div>
  );
}
