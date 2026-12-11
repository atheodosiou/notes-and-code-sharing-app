import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Clock, Trash2 } from 'lucide-react';
import { untitled, type ItemSummary } from '@notes/shared';
import { ConfirmDialog } from '../components/Dialogs';
import { ListSkeleton } from '../components/ItemList';
import { useToast } from '../components/Toaster';
import { api } from '../lib/api';
import { langLabel } from '../lib/codemirror';
import { usePrefs } from '../lib/prefs';
import { keys, useRefreshAll } from '../lib/queries';
import { dayLabel } from '../lib/time';

const DAY = 86_400_000;
const daysLeft = (deletedAt: string, keep: number) => Math.max(0, Math.ceil((new Date(deletedAt).getTime() + keep * DAY - Date.now()) / DAY));

export function TrashPage() {
  const { trashDays } = usePrefs();
  const { data: items, isLoading } = useQuery({ queryKey: ['items', { view: 'trash' }], queryFn: () => api.items({ view: 'trash' }) });
  const refresh = useRefreshAll();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, setConfirm] = useState<{ kind: 'one'; item: ItemSummary } | { kind: 'all' } | null>(null);

  const soon = items?.filter((i) => i.deletedAt && daysLeft(i.deletedAt, trashDays) <= 1) ?? [];

  const restore = async (item: ItemSummary) => {
    const restored = await api.restoreItem(item.id);
    qc.setQueryData(keys.item(item.id), restored);
    refresh();
    toast(restored.folderId ? `Restored “${untitled(item)}” to its folder` : `Restored “${untitled(item)}” to All items`);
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
            <h1 className="page__title">Trash</h1>
            <p className="muted">Items stay here for {trashDays} days, then they are deleted for good.</p>
          </div>
          {items && items.length > 0 && (
            <button className="btn btn--danger-outline" onClick={() => setConfirm({ kind: 'all' })}>
              Empty Trash
            </button>
          )}
        </div>

        {soon.length > 0 && (
          <div className="banner banner--warn" role="note">
            <Clock size={18} aria-hidden />
            <span>
              <strong>{soon.length === 1 ? untitled(soon[0]!) : `${soon.length} items`}</strong> will be deleted for good within a day.
            </span>
          </div>
        )}

        {isLoading && <ListSkeleton rows={3} />}
        {items && items.length === 0 && (
          <div className="empty">
            <div className="empty__icon" aria-hidden>
              <Trash2 size={24} />
            </div>
            <h2>Trash is empty</h2>
            <p>Deleted items wait here for {trashDays} days before they go for good.</p>
          </div>
        )}

        {items && items.length > 0 && (
          <div className="table-wrap">
            <table className="t">
              <thead>
                <tr>
                  <th scope="col" style={{ width: '34%' }}>Item</th>
                  <th scope="col" style={{ width: '18%' }}>Was in</th>
                  <th scope="col" style={{ width: '15%' }}>Deleted</th>
                  <th scope="col" style={{ width: '13%' }}>Gone in</th>
                  <th scope="col" style={{ width: '20%', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const left = it.deletedAt ? daysLeft(it.deletedAt, trashDays) : trashDays;
                  return (
                    <tr key={it.id}>
                      <th scope="row">
                        <span className="cell-stack">
                          {untitled(it)}
                          <span className="mono muted small">{it.type === 'snippet' ? `${langLabel(it.language)} · snippet` : 'note'}</span>
                        </span>
                      </th>
                      <td className="muted" data-label="Was in">{it.folderPath ?? 'No folder'}</td>
                      <td data-label="Deleted">{it.deletedAt ? dayLabel(it.deletedAt) : ''}</td>
                      <td data-label="Gone in" className={left <= 1 ? 'warn-text' : undefined}>{left <= 1 ? 'Within a day' : `${left} days`}</td>
                      <td style={{ textAlign: 'right' }}>
                        <span className="row-actions row-actions--end">
                          <button className="btn btn--sm" onClick={() => restore(it)}>
                            Restore
                          </button>
                          <button className="btn btn--sm btn--danger-text" onClick={() => setConfirm({ kind: 'one', item: it })}>
                            Delete forever
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small">Restored items go back to their folder. If the folder is gone, they go to All items.</p>
      </main>

      {confirm?.kind === 'one' && (
        <ConfirmDialog
          title="Delete forever?"
          text={
            <>
              <strong>{untitled(confirm.item)}</strong> will be gone for good. This cannot be undone.
            </>
          }
          confirm="Delete forever"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            await api.deleteForever(confirm.item.id);
            refresh();
            toast('Deleted for good');
          }}
        />
      )}
      {confirm?.kind === 'all' && (
        <ConfirmDialog
          title="Empty Trash?"
          text={`All ${items?.length ?? 0} items in Trash will be gone for good. This cannot be undone.`}
          confirm="Empty Trash"
          danger
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            const { deleted } = await api.emptyTrash();
            refresh();
            toast(`Deleted ${deleted} for good`);
          }}
        />
      )}
    </div>
  );
}
