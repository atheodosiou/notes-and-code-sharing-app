import { Link, useParams } from 'react-router-dom';
import { Code2, FileText, Folder as FolderIcon, Lock, Menu as MenuIcon, Moon, Pin, Plus, SearchX, Sun } from 'lucide-react';
import { untitled, type Folder, type ItemSummary, type ListQuery } from '@notes/shared';
import { langLabel } from '../lib/codemirror';
import { folderPath } from '../lib/folders';
import { useListQuery, useOnline } from '../lib/hooks';
import { useFolders, useItems } from '../lib/queries';
import { usePrefs } from '../lib/prefs';
import { useTheme } from '../lib/theme';
import { shortTime } from '../lib/time';
import { NewMenu, SearchBox } from './Sidebar';

const VIEW_TITLES = { all: 'All items', notes: 'Notes', snippets: 'Snippets', pinned: 'Pinned', trash: 'Trash' } as const;

/** What the list on screen is called. */
export function listTitle(query: Partial<ListQuery>, folders: Folder[]): string {
  if (query.q) return 'Search';
  if (query.folder) return folderPath(folders, query.folder)?.split(' / ').pop() ?? 'Folder';
  return query.tag ? `#${query.tag}` : VIEW_TITLES[query.view ?? 'all'];
}

function Row({ item, active, search }: { item: ItemSummary; active: boolean; search: string }) {
  const isCode = item.type === 'snippet';
  return (
    <Link to={`/i/${item.id}${search}`} className={active ? 'row is-on' : 'row'} aria-current={active ? 'true' : undefined}>
      <div className="row__icon" aria-hidden>
        {isCode ? <Code2 size={16} /> : <FileText size={16} />}
      </div>
      <div className="row__main">
        <div className="row__top">
          <span className="row__title">{untitled(item)}</span>
          {item.pinned && <Pin size={12} className="row__pin" aria-label="Pinned" />}
          <span className="row__time">{shortTime(item.updatedAt)}</span>
        </div>
        {item.preview && <div className={isCode ? 'row__preview mono' : 'row__preview'}>{item.preview}</div>}
        <div className="row__meta">
          <span className="badge">{isCode ? langLabel(item.language) : 'note'}</span>
          {item.tags.slice(0, 3).map((t) => (
            <span key={t} className="row__tag">
              #{t}
            </span>
          ))}
        </div>
      </div>
    </Link>
  );
}

export function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading items">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="row row--skeleton">
          <div className="row__main">
            <div className="sk" style={{ width: `${[62, 48, 70, 40, 56, 66][i % 6]}%`, height: 14 }} />
            <div className="sk" style={{ width: `${[80, 70, 88, 64, 75, 58][i % 6]}%`, height: 11 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Phone header: title, sync dot, folders, theme. */
function MobileHeader({ title }: { title: string }) {
  const online = useOnline();
  const theme = useTheme();
  return (
    <div className="m-head">
      <div className="m-head__row">
        <div className="m-head__title">
          <h1>{title}</h1>
          <span className="m-head__sync">
            <span className={online ? 'dot dot--ok' : 'dot dot--warn'} aria-hidden />
            {online ? 'Synced' : 'Offline, will sync later'}
          </span>
        </div>
        <Link to="/browse" className="icon-btn icon-btn--box icon-btn--lg" aria-label="Menu">
          <MenuIcon size={18} aria-hidden />
        </Link>
        <button className="icon-btn icon-btn--box icon-btn--lg" onClick={theme.toggle} aria-label={theme.dark ? 'Switch to light theme' : 'Switch to dark theme'}>
          {theme.dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
        </button>
      </div>
      <SearchBox shortcut={false} />
    </div>
  );
}

export function ItemList({ mobile }: { mobile: boolean }) {
  const prefs = usePrefs();
  const { query, search } = useListQuery();
  const { id } = useParams();
  const { data: items, isLoading, isError, refetch } = useItems(query);
  const { data: folders = [] } = useFolders();

  const folderName = query.folder ? (folderPath(folders, query.folder) ?? 'Folder') : null;
  const title = query.q ? 'Search' : folderName ?? (query.tag ? `#${query.tag}` : VIEW_TITLES[query.view ?? 'all']);
  const count = items?.length ?? 0;

  let empty: React.ReactNode = null;
  if (items && count === 0) {
    if (query.q) {
      empty = (
        <div className="empty">
          <div className="empty__icon" aria-hidden>
            <SearchX size={24} />
          </div>
          <h2>Nothing matches “{query.q}”</h2>
          <p>Search looks in titles, tags, text and code. Try fewer or shorter words.</p>
        </div>
      );
    } else if (query.folder) {
      empty = (
        <div className="empty">
          <div className="empty__icon" aria-hidden>
            <FolderIcon size={24} />
          </div>
          <h2>{folderName?.split(' / ').pop()} is empty</h2>
          <p>Create a note or snippet here.</p>
          <NewMenu folderId={query.folder} className="btn btn--primary" />
        </div>
      );
    } else if (query.view === 'pinned') {
      empty = (
        <div className="empty">
          <div className="empty__icon" aria-hidden>
            <Pin size={24} />
          </div>
          <h2>Nothing pinned yet</h2>
          <p>Pin the things you copy all the time, so they stay one click away.</p>
        </div>
      );
    } else {
      empty = (
        <div className="empty">
          <div className="empty__icon" aria-hidden>
            <Lock size={24} />
          </div>
          <h2>Your notes live here</h2>
          <p>Save a command, a config or a note at work and pick it up at home.</p>
          <NewMenu className="btn btn--primary" />
        </div>
      );
    }
  }

  return (
    <section className="list" aria-label="Items">
      {mobile ? (
        <MobileHeader title={title} />
      ) : (
        <div className="list__head">
          <h2 className="list__title">{title}</h2>
          <span className="muted small">{items ? `${count} ${count === 1 ? 'item' : 'items'}` : ''}</span>
        </div>
      )}
      {mobile && (
        <div className="m-chips" role="navigation" aria-label="Filter">
          {(['all', 'snippets', 'notes', 'pinned'] as const).map((v) => {
            const on = !query.folder && !query.tag && (query.view ?? 'all') === v;
            return (
              <Link key={v} to={v === 'all' ? '/' : `/?view=${v}`} className={on ? 'chip chip--lg is-solid' : 'chip chip--lg'} aria-current={on ? 'page' : undefined}>
                {VIEW_TITLES[v] === 'All items' ? 'All' : VIEW_TITLES[v]}
              </Link>
            );
          })}
        </div>
      )}
      <div className="list__body">
        {isLoading && <ListSkeleton />}
        {isError && (
          <div className="banner banner--error" role="alert">
            <span>Could not load the list.</span>
            <button className="btn btn--sm" onClick={() => refetch()}>
              Retry
            </button>
          </div>
        )}
        {items?.map((it) => <Row key={it.id} item={it} active={it.id === id} search={search} />)}
        {empty}
      </div>
      {mobile && (
        <Link to={`/new?type=${prefs.newType}${query.folder ? `&folder=${query.folder}` : ''}`} className="fab" aria-label={`New ${prefs.newType}`}>
          <Plus size={26} strokeWidth={2.4} aria-hidden />
        </Link>
      )}
    </section>
  );
}
