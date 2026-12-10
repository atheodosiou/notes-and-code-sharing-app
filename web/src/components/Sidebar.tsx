import { usePrefs } from '../lib/prefs';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  FileText,
  Folder as FolderIcon,
  Layers,
  Link2,
  Moon,
  MoreHorizontal,
  Pin,
  Plus,
  Radio,
  Search,
  Settings as SettingsIcon,
  Sun,
  Trash2,
  Zap,
} from 'lucide-react';
import type { Folder } from '@notes/shared';
import { api } from '../lib/api';
import { useNewClips } from '../lib/clips';
import { getDeviceName, setDeviceName } from '../lib/device';
import { flattenFolders } from '../lib/folders';
import { useDebounced, useListQuery, useOnline } from '../lib/hooks';
import { useCounts, useFolders, useMe, useRefreshAll, useTags } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { Avatar } from './Avatar';
import { ConfirmDialog, DeviceDialog, FolderDialog } from './Dialogs';
import { useToast } from './Toaster';

const OPEN_KEY = 'notes.openFolders';
const readOpen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '[]');
  } catch {
    return [];
  }
};

type DialogState =
  | { kind: 'new'; parentId: string | null }
  | { kind: 'rename'; folder: Folder }
  | { kind: 'delete'; folder: Folder }
  | { kind: 'device' }
  | null;

export function NewMenu({ folderId, className = 'btn btn--primary btn--block' }: { folderId?: string; className?: string }) {
  const navigate = useNavigate();
  const go = (type: 'snippet' | 'note') => navigate(`/new?type=${type}${folderId ? `&folder=${folderId}` : ''}`);
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <button className={className}>
          <Plus size={16} strokeWidth={2.2} aria-hidden />
          New
        </button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" sideOffset={6} align="start">
          <Menu.Item className="menu__item" onSelect={() => go('snippet')}>
            <Code2 size={16} aria-hidden /> Snippet
          </Menu.Item>
          <Menu.Item className="menu__item" onSelect={() => go('note')}>
            <FileText size={16} aria-hidden /> Note
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** `shortcut`: show the Ctrl K hint (desktop). The key itself opens the command palette. */
export function SearchBox({ shortcut = true }: { shortcut?: boolean }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [value, setValue] = useState(params.get('q') ?? '');
  const debounced = useDebounced(value, 200);

  useEffect(() => {
    const current = params.get('q') ?? '';
    if (debounced === current) return;
    const next = new URLSearchParams(params);
    if (debounced) next.set('q', debounced);
    else next.delete('q');
    const onList = location.pathname === '/' || location.pathname.startsWith('/i/');
    if (onList) setParams(next, { replace: true });
    else if (debounced) navigate(`/?${next.toString()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  // Keep the box in step when the URL changes (Back, clicking a tag).
  useEffect(() => setValue(params.get('q') ?? ''), [params]);

  return (
    <label className="search">
      <Search size={16} aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setValue('')}
        placeholder={shortcut ? 'Search… (Ctrl K)' : 'Search notes and code'}
        aria-label="Search notes and code"
      />
    </label>
  );
}

/** Sidebar on desktop; the "Browse" page on a phone. */
export function Sidebar({ variant = 'desktop' }: { variant?: 'desktop' | 'page' }) {
  const prefs = usePrefs();
  const { query } = useListQuery();
  const location = useLocation();
  const { data: counts } = useCounts();
  const { data: folders = [] } = useFolders();
  const { data: tags = [] } = useTags();
  const refresh = useRefreshAll();
  const toast = useToast();
  const navigate = useNavigate();
  const online = useOnline();
  const theme = useTheme();
  const { data: me } = useMe();
  const newClips = useNewClips();
  const onPaste = location.pathname === '/paste';
  const [device, setDevice] = useState(getDeviceName);
  const [open, setOpen] = useState<string[]>(readOpen);
  const [dialog, setDialog] = useState<DialogState>(null);

  const onListPage = location.pathname === '/' || location.pathname.startsWith('/i/');
  const nothingElse = !query.folder && !query.tag;
  const isView = (v: string) => onListPage && nothingElse && query.view === v;

  const toggleOpen = (id: string) => {
    const next = open.includes(id) ? open.filter((x) => x !== id) : [...open, id];
    setOpen(next);
    try {
      localStorage.setItem(OPEN_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const nodes = flattenFolders(folders);
  const visible = nodes.filter((n) => {
    // A folder shows when every parent above it is open.
    let p = n.parentId;
    while (p) {
      if (!open.includes(p)) return false;
      p = folders.find((f) => f.id === p)?.parentId ?? null;
    }
    return true;
  });

  const nav = [
    { view: 'all', label: 'All items', icon: Layers, count: counts?.all },
    { view: 'notes', label: 'Notes', icon: FileText, count: counts?.notes },
    { view: 'snippets', label: 'Snippets', icon: Code2, count: counts?.snippets },
    { view: 'pinned', label: 'Pinned', icon: Pin, count: counts?.pinned },
  ] as const;

  return (
    <nav className={variant === 'page' ? 'sidebar sidebar--page' : 'sidebar'} aria-label="Main">
      {variant === 'desktop' && (
        <>
          <div className="brand">
            <div className="brand__mark" aria-hidden>
              <Code2 size={18} strokeWidth={2.2} />
            </div>
            <div className="brand__text">
              <span className="brand__name">Byteferry</span>
              <span className="brand__host">{window.location.host}</span>
            </div>
          </div>
          <NewMenu />
          <SearchBox />
        </>
      )}

      <div className="nav-group">
        {nav.map((n) => (
          <Link key={n.view} to={n.view === 'all' ? '/' : `/?view=${n.view}`} className={isView(n.view) ? 'nav-row is-on' : 'nav-row'} aria-current={isView(n.view) ? 'page' : undefined}>
            <n.icon size={variant === 'page' ? 19 : 16} aria-hidden />
            <span className="nav-row__label">{n.label}</span>
            <span className="nav-row__count">{n.count ?? ''}</span>
          </Link>
        ))}
        <Link to="/paste" className={onPaste ? 'nav-row is-on' : 'nav-row'} aria-current={onPaste ? 'page' : undefined}>
          <Zap size={variant === 'page' ? 19 : 16} aria-hidden />
          <span className="nav-row__label">Quick paste</span>
          {!onPaste && newClips > 0 && <span className="nav-row__new">{newClips} new</span>}
        </Link>
        <Link to="/sessions" className={location.pathname === '/sessions' ? 'nav-row is-on' : 'nav-row'} aria-current={location.pathname === '/sessions' ? 'page' : undefined}>
          <Radio size={variant === 'page' ? 19 : 16} aria-hidden />
          <span className="nav-row__label">Live sessions</span>
        </Link>
        {variant === 'page' && (
          <Link to="/shared" className="nav-row">
            <Link2 size={19} aria-hidden />
            <span className="nav-row__label">Shared links</span>
          </Link>
        )}
        {variant === 'page' && (
          <Link to="/trash" className="nav-row">
            <Trash2 size={19} aria-hidden />
            <span className="nav-row__label">Trash</span>
            <span className="nav-row__count">{counts?.trash ?? ''}</span>
          </Link>
        )}
        <Link to="/settings" className={location.pathname === '/settings' ? 'nav-row is-on' : 'nav-row'} aria-current={location.pathname === '/settings' ? 'page' : undefined}>
          <SettingsIcon size={variant === 'page' ? 19 : 16} aria-hidden />
          <span className="nav-row__label">Settings</span>
        </Link>
      </div>

      <div className="nav-group">
        <div className="section-head">
          <span>Folders</span>
          <button className="icon-btn icon-btn--sm" aria-label="New folder" onClick={() => setDialog({ kind: 'new', parentId: null })}>
            <Plus size={15} strokeWidth={2.2} aria-hidden />
          </button>
        </div>
        {nodes.length === 0 && <p className="hint">Group items into folders, like Work and Home lab.</p>}
        {visible.map((f) => {
          const on = onListPage && query.folder === f.id;
          return (
            <div key={f.id} className={on ? 'folder-row is-on' : 'folder-row'} style={{ paddingLeft: 4 + f.depth * 18 }}>
              {f.hasChildren ? (
                <button className="folder-row__toggle" aria-label={open.includes(f.id) ? `Close ${f.name}` : `Open ${f.name}`} aria-expanded={open.includes(f.id)} onClick={() => toggleOpen(f.id)}>
                  {open.includes(f.id) ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                </button>
              ) : (
                <span className="folder-row__toggle" aria-hidden />
              )}
              <Link to={`/?folder=${f.id}`} className="folder-row__link" aria-current={on ? 'page' : undefined}>
                <FolderIcon size={variant === 'page' ? 18 : 15} aria-hidden />
                <span className="folder-row__name">{f.name}</span>
                <span className="nav-row__count">{f.count}</span>
              </Link>
              <Menu.Root>
                <Menu.Trigger asChild>
                  <button className="icon-btn icon-btn--sm folder-row__more" aria-label={`More for ${f.name}`}>
                    <MoreHorizontal size={15} aria-hidden />
                  </button>
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Content className="menu" sideOffset={4} align="end">
                    <Menu.Item className="menu__item" onSelect={() => setDialog({ kind: 'new', parentId: f.id })}>
                      New folder inside
                    </Menu.Item>
                    <Menu.Item className="menu__item" onSelect={() => setDialog({ kind: 'rename', folder: f })}>
                      Rename
                    </Menu.Item>
                    <Menu.Item className="menu__item menu__item--danger" onSelect={() => setDialog({ kind: 'delete', folder: f })}>
                      Delete folder
                    </Menu.Item>
                  </Menu.Content>
                </Menu.Portal>
              </Menu.Root>
            </div>
          );
        })}
      </div>

      {tags.length > 0 && (
        <div className="nav-group">
          <div className="section-head">
            <span>Tags</span>
          </div>
          <div className="tag-cloud">
            {tags.slice(0, 30).map((t) => (
              <Link key={t.name} to={`/?tag=${encodeURIComponent(t.name)}`} className={onListPage && query.tag === t.name ? 'chip is-on' : 'chip'}>
                #{t.name}
              </Link>
            ))}
          </div>
        </div>
      )}

      {me?.authMode === 'accounts' && (
        <Link to="/settings" className="who">
          <Avatar me={me} />
          <span className="who__text">
            <span className="who__name">{me.name ?? me.email}</span>
            {me.name && <span className="who__email">{me.email}</span>}
          </span>
        </Link>
      )}

      <div className="sidebar__foot">
        <button className="device" onClick={() => setDialog({ kind: 'device' })} title="Rename this device">
          <span className={online ? 'dot dot--ok' : 'dot dot--warn'} aria-hidden />
          <span className="device__text">
            {online ? 'Synced' : 'Offline'} · {device}
          </span>
        </button>
        {variant === 'desktop' && (
          <Link to="/trash" className="icon-btn icon-btn--box" aria-label={`Trash, ${counts?.trash ?? 0} items`}>
            <Trash2 size={16} aria-hidden />
          </Link>
        )}
        <button className="icon-btn icon-btn--box" onClick={theme.toggle} aria-label={theme.dark ? 'Switch to light theme' : 'Switch to dark theme'}>
          {theme.dark ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
        </button>
      </div>

      {dialog?.kind === 'new' && (
        <FolderDialog
          folders={folders}
          initial={{ parentId: dialog.parentId }}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const f = await api.createFolder(v);
            if (v.parentId && !open.includes(v.parentId)) toggleOpen(v.parentId);
            refresh();
            navigate(`/?folder=${f.id}`);
          }}
        />
      )}
      {dialog?.kind === 'rename' && (
        <FolderDialog
          folders={folders}
          initial={{ id: dialog.folder.id, name: dialog.folder.name, parentId: dialog.folder.parentId }}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            await api.updateFolder(dialog.folder.id, { name: v.name });
            refresh();
          }}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDialog
          title={`Delete “${dialog.folder.name}”?`}
          text={
            dialog.folder.count > 0
              ? `Its ${dialog.folder.count} ${dialog.folder.count === 1 ? 'item goes' : 'items go'} to Trash, where you can restore them for ${prefs.trashDays} days. Folders inside it are deleted too.`
              : 'The folder is empty. Folders inside it are deleted too.'
          }
          confirm="Delete folder"
          danger
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            const { trashed } = await api.deleteFolder(dialog.folder.id);
            refresh();
            if (query.folder === dialog.folder.id) navigate('/');
            toast(trashed ? `Folder deleted · ${trashed} moved to Trash` : 'Folder deleted');
          }}
        />
      )}
      {dialog?.kind === 'device' && (
        <DeviceDialog
          current={device}
          onClose={() => setDialog(null)}
          onSave={(name) => {
            setDeviceName(name);
            setDevice(getDeviceName());
          }}
        />
      )}
    </nav>
  );
}
