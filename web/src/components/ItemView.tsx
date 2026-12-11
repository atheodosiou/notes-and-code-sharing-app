import { usePrefs } from '../lib/prefs';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Copy, FolderInput, Pencil, Pin, Share2, Trash2 } from 'lucide-react';
import { untitled, type Item } from '@notes/shared';
import { api, ApiError } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { folderPath } from '../lib/folders';
import { useListQuery } from '../lib/hooks';
import { keys, useFolders, useItem, usePatchItem, useRefreshAll } from '../lib/queries';
import { ago } from '../lib/time';
import { CodeBlock } from './CodeBlock';
import { LiveButton } from './LiveButton';
import { ConfirmDialog, FolderDialog, MoveDialog } from './Dialogs';
import { Markdown } from './Markdown';
import { ShareDialog } from './ShareDialog';
import { listTitle } from './ItemList';
import { NotFoundCard } from './States';
import { useToast } from './Toaster';

export function ItemView({ id, mobile }: { id: string; mobile: boolean }) {
  const prefs = usePrefs();
  const { data: item, isLoading, error } = useItem(id);
  const { data: folders = [] } = useFolders();
  const { query, search } = useListQuery();
  const patch = usePatchItem();
  const refresh = useRefreshAll();
  const toast = useToast();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<'move' | 'trash' | 'newFolder' | 'share' | null>(null);

  if (isLoading) return <div className="detail detail--loading" aria-busy="true" />;
  if ((error as ApiError | null)?.status === 404 || (item && item.deletedAt)) {
    return (
      <div className="detail">
        <NotFoundCard inTrash={!!item?.deletedAt} />
      </div>
    );
  }
  if (error || !item) {
    return (
      <div className="detail">
        <div className="banner banner--error" role="alert" style={{ margin: 24 }}>
          Could not load this item. Check your connection and try again.
        </div>
      </div>
    );
  }

  const path = folderPath(folders, item.folderId);
  const back = `/${search}`;

  const saveBody = async (body: string) => {
    const { type, title, blocks, tags, folderId, pinned, version } = item;
    // Shown at once; the server has the last word.
    qc.setQueryData(keys.item(item.id), { ...item, body });
    try {
      const saved = await api.updateItem(item.id, { type, title, body, blocks, tags, folderId, pinned, baseVersion: version });
      qc.setQueryData(keys.item(item.id), saved);
      refresh();
    } catch (e) {
      await qc.invalidateQueries({ queryKey: keys.item(item.id) });
      toast((e as Error).message || 'Could not save', { icon: 'none' });
    }
  };

  const moveToTrash = async () => {
    await api.trashItem(item.id);
    // Leave the page first, so it never shows the item as "in Trash" for a moment.
    navigate(back);
    qc.removeQueries({ queryKey: keys.item(item.id) });
    refresh();
    toast(`Moved “${untitled(item)}” to Trash`, {
      action: {
        label: 'Undo',
        onClick: async () => {
          const restored = await api.restoreItem(item.id);
          qc.setQueryData(keys.item(item.id), restored);
          refresh();
          navigate(`/i/${item.id}${search}`);
        },
      },
    });
  };

  const copyAll = async () => {
    const text = item.blocks.map((b) => b.code).join('\n\n');
    if (await copyText(text)) toast('Copied to clipboard');
  };

  return (
    <main className="detail" aria-label={untitled(item)}>
      <div className="detail__bar">
        {mobile ? (
          <Link to={back} className="back-link">
            <ChevronLeft size={20} strokeWidth={2.2} aria-hidden />
            {listTitle(query, folders)}
          </Link>
        ) : (
          <span className="crumb">{path ?? 'No folder'}</span>
        )}
        <div className="detail__actions">
          <button
            className={item.pinned ? 'icon-btn icon-btn--box is-on' : 'icon-btn icon-btn--box'}
            aria-pressed={item.pinned}
            aria-label={item.pinned ? 'Unpin' : 'Pin'}
            onClick={() => patch.mutate({ id: item.id, patch: { pinned: !item.pinned } })}
          >
            <Pin size={16} aria-hidden />
          </button>
          <button className="icon-btn icon-btn--box" aria-label="Move to folder" onClick={() => setDialog('move')}>
            <FolderInput size={16} aria-hidden />
          </button>
          {mobile ? (
            <button className="icon-btn icon-btn--box" aria-label="Share" onClick={() => setDialog('share')}>
              <Share2 size={16} aria-hidden />
            </button>
          ) : (
            <button className="btn" onClick={() => setDialog('share')}>
              <Share2 size={15} aria-hidden />
              Share
            </button>
          )}
          <LiveButton item={item} mobile={mobile} />
          {!mobile && (
            <Link to={`/i/${item.id}/edit${search}`} className="btn">
              <Pencil size={15} aria-hidden />
              Edit
            </Link>
          )}
          <button className="icon-btn icon-btn--box icon-btn--muted" aria-label="Move to Trash" onClick={() => setDialog('trash')}>
            <Trash2 size={16} aria-hidden />
          </button>
        </div>
      </div>

      <article className="article">
        <header className="article__head">
          <h1 className="article__title">{untitled(item)}</h1>
          <div className="article__meta">
            {item.tags.map((t) => (
              <Link key={t} to={`/?tag=${encodeURIComponent(t)}`} className="tag">
                #{t}
              </Link>
            ))}
            <span>
              Edited {ago(item.updatedAt)}
              {item.updatedDevice ? ` on ${item.updatedDevice}` : ''}
            </span>
          </div>
        </header>

        {item.body.trim() && <Markdown text={item.body} onChange={saveBody} />}
        {item.blocks.map((b) => (
          <CodeBlock key={b.id} code={b.code} language={b.language} filename={b.filename} />
        ))}
        {!item.body.trim() && item.blocks.length === 0 && <p className="muted">This item is empty. Select Edit to add text or code.</p>}
      </article>

      {mobile && (
        <div className="m-actions">
          <Link to={`/i/${item.id}/edit${search}`} className="btn btn--lg">
            <Pencil size={17} aria-hidden />
            Edit
          </Link>
          {item.blocks.length > 0 && (
            <button className="btn btn--primary btn--lg m-actions__main" onClick={copyAll}>
              <Copy size={17} aria-hidden />
              Copy code
            </button>
          )}
        </div>
      )}

      {dialog === 'share' && <ShareDialog itemId={item.id} title={untitled(item)} onClose={() => setDialog(null)} />}
      {dialog === 'move' && (
        <MoveDialog
          title={untitled(item)}
          folders={folders}
          current={item.folderId}
          onClose={() => setDialog(null)}
          onNewFolder={() => setDialog('newFolder')}
          onSubmit={async (folderId) => {
            await patch.mutateAsync({ id: item.id, patch: { folderId } });
            toast(folderId ? `Moved to ${folderPath(folders, folderId)}` : 'Moved out of its folder');
          }}
        />
      )}
      {dialog === 'newFolder' && (
        <FolderDialog
          folders={folders}
          onClose={() => setDialog('move')}
          onSubmit={async (v) => {
            const f = await api.createFolder(v);
            await patch.mutateAsync({ id: item.id, patch: { folderId: f.id } });
            toast(`Moved to ${v.name}`);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'trash' && (
        <ConfirmDialog
          title="Move to Trash?"
          text={
            <>
              <strong>{untitled(item)}</strong> goes to Trash, where you can restore it for {prefs.trashDays} days.
            </>
          }
          confirm="Move to Trash"
          danger
          onClose={() => setDialog(null)}
          onConfirm={moveToTrash}
        />
      )}
    </main>
  );
}

export function EmptyDetail() {
  return (
    <div className="detail detail--empty">
      <div className="empty">
        <h2>Pick something from the list</h2>
        <p>
          <kbd>Ctrl</kbd> <kbd>K</kbd> searches everything. New items start from the New button.
        </p>
      </div>
    </div>
  );
}

export type { Item };
