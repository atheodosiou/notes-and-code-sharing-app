import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Code2, Link2Off } from 'lucide-react';
import { untitled, type PublicShare } from '@notes/shared';
import { CodeBlock } from '../components/CodeBlock';
import { Markdown } from '../components/Markdown';
import { api, ApiError } from '../lib/api';
import { timeLeft } from '../lib/time';

const expiryText = (s: PublicShare) => (s.oneTime ? 'link works only once' : s.expiresAt ? `link expires in ${timeLeft(s.expiresAt)}` : 'link does not expire');

/** What a guest sees: one item, and no way to anything else. */
export function SharePage() {
  const { token = '' } = useParams();
  // Asked exactly once: asking again would use up a one-time link.
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['public', token],
    queryFn: () => api.publicShare(token),
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const gone = (error as ApiError | null)?.status === 404;

  return (
    <div className="page">
      <header className="public-bar">
        <div className="brand">
          <div className="brand__mark" aria-hidden>
            <Code2 size={18} strokeWidth={2.2} />
          </div>
          <span className="brand__name">Byteferry</span>
        </div>
        <span className="pill">Shared · read-only</span>
      </header>

      {isLoading && <div className="article article--public" aria-busy="true" />}

      {gone && (
        <main className="empty">
          <div className="empty__icon" aria-hidden>
            <Link2Off size={24} />
          </div>
          <h2>This link no longer works</h2>
          <p>It has expired or the owner stopped sharing it. Ask the person who sent it for a new link.</p>
        </main>
      )}

      {error && !gone && (
        <main className="empty">
          <h2>Could not load this page</h2>
          <p>Check your connection and try again.</p>
          <button className="btn btn--primary" onClick={() => refetch()}>
            Try again
          </button>
        </main>
      )}

      {data && (
        <main className="article article--public">
          <header className="article__head">
            <h1 className="article__title">{untitled(data)}</h1>
            <div className="article__meta">
              {data.tags.map((t) => (
                <span key={t} className="tag">
                  #{t}
                </span>
              ))}
              <span>
                {data.sharedBy ? `Shared by ${data.sharedBy}` : 'Shared with you'} · {expiryText(data)}
              </span>
            </div>
          </header>
          {data.body.trim() && <Markdown text={data.body} />}
          {data.blocks.map((b, i) => (
            <CodeBlock key={i} code={b.code} language={b.language} filename={b.filename} />
          ))}
          <p className="public-foot">You are seeing one shared item. Nothing else from this account is visible.</p>
        </main>
      )}
    </div>
  );
}
