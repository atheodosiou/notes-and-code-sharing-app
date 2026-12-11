import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Link2 } from 'lucide-react';
import { untitled, type ShareLink } from '@notes/shared';
import { ConfirmDialog } from '../components/Dialogs';
import { ListSkeleton } from '../components/ItemList';
import { shareUrl } from '../components/ShareDialog';
import { useToast } from '../components/Toaster';
import { api } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { useShares } from '../lib/queries';
import { openedText, timeLeft } from '../lib/time';

const nameOf = (l: ShareLink) => untitled({ title: l.itemTitle, type: l.itemType });

function Expires({ link }: { link: ShareLink }) {
  if (link.expired) return <span className="warn-text">Expired</span>;
  if (link.oneTime) return <span className="badge">After 1st view</span>;
  return <>{link.expiresAt ? `in ${timeLeft(link.expiresAt)}` : 'Never'}</>;
}

export function SharedLinksPage() {
  const { data: links, isLoading, isError, refetch } = useShares();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['shares'] });

  const copy = async (path: string, done = 'Link copied') => {
    toast((await copyText(shareUrl(path))) ? done : 'Copy did not work in this browser');
  };
  const run = async (change: () => Promise<unknown>) => {
    try {
      await change();
    } catch (e) {
      toast((e as Error).message, { icon: 'none' });
    }
    await refresh();
  };

  return (
    <div className="page">
      <header className="page__bar">
        <Link to="/" className="back-link">
          <ChevronLeft size={18} aria-hidden />
          All items
        </Link>
      </header>
      <main className="page__main">
        <div className="page__title-row">
          <div>
            <h1 className="page__title">Shared links</h1>
            <p className="muted">Anyone with a link can read that one item until the link ends.</p>
          </div>
          {links && links.length > 0 && (
            <button className="btn btn--danger-outline" onClick={() => setConfirm(true)}>
              Stop all links
            </button>
          )}
        </div>

        {isLoading && <ListSkeleton rows={3} />}
        {isError && (
          <div className="banner banner--error" role="alert">
            <span className="banner__text">Could not load your links.</span>
            <button className="btn btn--sm" onClick={() => refetch()}>
              Retry
            </button>
          </div>
        )}
        {links && links.length === 0 && (
          <div className="empty">
            <div className="empty__icon" aria-hidden>
              <Link2 size={24} />
            </div>
            <h2>Nothing is shared</h2>
            <p>Open a note or snippet and select Share to make a read-only link.</p>
          </div>
        )}

        {links && links.length > 0 && (
          <div className="table-wrap">
            <table className="t t--links">
              <thead>
                <tr>
                  <th scope="col" style={{ width: '30%' }}>Item</th>
                  <th scope="col" style={{ width: '16%' }}>Folder</th>
                  <th scope="col" style={{ width: '14%' }}>Expires</th>
                  <th scope="col" style={{ width: '20%' }}>Opened</th>
                  <th scope="col" style={{ width: '20%', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {links.map((l) => (
                  <tr key={l.id}>
                    <th scope="row">
                      <span className="cell-stack">
                        <Link to={`/i/${l.itemId}`}>{nameOf(l)}</Link>
                        <span className="mono muted small">{l.path ? `${l.path.slice(0, 6)}…` : '/s/…'}</span>
                      </span>
                    </th>
                    <td className="muted" data-label="Folder">{l.folderPath ?? 'No folder'}</td>
                    <td data-label="Expires">
                      <Expires link={l} />
                    </td>
                    <td className="muted" data-label="Opened">{openedText(l.viewCount, l.lastViewedAt)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="row-actions row-actions--end">
                        {l.expired ? (
                          <>
                            <button
                              className="btn btn--sm"
                              aria-label={`Renew link to ${nameOf(l)}`}
                              onClick={() =>
                                run(async () => {
                                  const next = await api.renewShare(l.id);
                                  if (next.path) await copy(next.path, 'New link copied');
                                })
                              }
                            >
                              Renew
                            </button>
                            <button className="btn btn--sm btn--danger-text" aria-label={`Remove link to ${nameOf(l)}`} onClick={() => run(() => api.removeShare(l.id))}>
                              Remove
                            </button>
                          </>
                        ) : (
                          <>
                            <button className="btn btn--sm" disabled={!l.path} aria-label={`Copy link to ${nameOf(l)}`} onClick={() => l.path && copy(l.path)}>
                              Copy link
                            </button>
                            <button
                              className="btn btn--sm btn--danger-text"
                              aria-label={`Stop link to ${nameOf(l)}`}
                              onClick={() =>
                                run(async () => {
                                  await api.removeShare(l.id);
                                  toast('Link stopped');
                                })
                              }
                            >
                              Stop
                            </button>
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {confirm && (
        <ConfirmDialog
          title="Stop all links?"
          text="Nobody can open any of them any more. This cannot be undone."
          confirm="Stop all links"
          danger
          onClose={() => setConfirm(false)}
          onConfirm={async () => {
            await api.stopAllShares();
            await refresh();
            toast('All links stopped');
          }}
        />
      )}
    </div>
  );
}
