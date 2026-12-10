import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { untitled, type ItemSummary } from '@notes/shared';
import { api } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { langLabel } from '../lib/codemirror';
import { useDebounced } from '../lib/hooks';
import { keys } from '../lib/queries';
import { useTheme } from '../lib/theme';
import { useToast } from './Toaster';

interface Action {
  id: string;
  title: string;
  sub: string;
  run: () => void;
}

/** Ctrl K (Cmd K on a Mac) from anywhere: find, copy, open, or do something. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        setOpen((o) => !o);
      }
    };
    // Capture: the code editor must not see the key first.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="scrim" />
        <Dialog.Content className="palette">
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Dialog.Description className="sr-only">Search your items or run an action</Dialog.Description>
          <Palette close={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Mounted only while open, so every opening starts empty. */
function Palette({ close }: { close: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const theme = useTheme();
  const [text, setText] = useState('');
  const [selected, setSelected] = useState('');
  const q = text.trim();
  /** Enter pressed before the results were in: done as soon as they arrive. */
  const queued = useRef<'choose' | 'open' | null>(null);
  const debounced = useDebounced(q, 150);

  const found = useQuery({
    queryKey: keys.items({ view: 'all', q: debounced || undefined }),
    queryFn: () => api.items({ view: 'all', q: debounced || undefined }),
    placeholderData: (prev) => prev,
  });
  // While the answer for what you typed is on its way, Enter must not act on old rows.
  const waiting = q !== debounced || found.isPlaceholderData || found.isLoading;
  const items = q ? (found.data ?? []) : (found.data ?? []).slice(0, 4);

  const go = (to: string) => () => {
    close();
    navigate(to);
  };
  const actions: Action[] = q
    ? []
    : [
        { id: 'action:snippet', title: 'New snippet', sub: 'Create', run: go('/new?type=snippet') },
        { id: 'action:note', title: 'New note', sub: 'Create', run: go('/new?type=note') },
        { id: 'action:paste', title: 'Open Quick paste', sub: 'Go to', run: go('/paste') },
        { id: 'action:settings', title: 'Open Settings', sub: 'Go to', run: go('/settings') },
        {
          id: 'action:theme',
          title: 'Switch theme',
          sub: theme.dark ? 'To light' : 'To dark',
          run: () => {
            theme.toggle();
            close();
          },
        },
      ];

  const values = [...items.map((i) => i.id), ...actions.map((a) => a.id)];
  const first = values[0] ?? '';
  const listed = values.join();
  useEffect(() => setSelected(first), [listed, first]);

  const fetchItem = (id: string) => ({ queryKey: keys.item(id), queryFn: () => api.item(id), staleTime: 10_000 });

  // Have the selected snippet ready, so Enter copies at once.
  useEffect(() => {
    const it = items.find((i) => i.id === selected);
    if (it?.type === 'snippet') void qc.prefetchQuery(fetchItem(it.id));
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const openItem = (it: ItemSummary) => go(`/i/${it.id}`)();

  const choose = async (it: ItemSummary) => {
    if (waiting) {
      queued.current = 'choose';
      return;
    }
    if (it.type !== 'snippet') return openItem(it);
    try {
      const full = await qc.fetchQuery(fetchItem(it.id));
      const code = full.blocks.map((b) => b.code).join('\n\n');
      if (!code.trim()) return openItem(it);
      const ok = await copyText(code);
      close();
      toast(ok ? 'Copied to clipboard' : 'Copy did not work in this browser', ok ? {} : { icon: 'none' });
    } catch (e) {
      toast((e as Error).message, { icon: 'none' });
    }
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const it = items.find((i) => i.id === selected);
    if (waiting) queued.current = 'open';
    else if (it) openItem(it);
    else actions.find((a) => a.id === selected)?.run();
  };

  useEffect(() => {
    if (waiting) return;
    const what = queued.current;
    queued.current = null;
    const it = items[0];
    if (!what || !it) return;
    if (what === 'open') openItem(it);
    else void choose(it);
  }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps

  const heading = !q ? 'Recent and actions' : waiting ? 'Searching…' : `${items.length} ${items.length === 1 ? 'result' : 'results'}`;

  return (
    <Command shouldFilter={false} value={selected} onValueChange={setSelected} onKeyDown={onKeyDown} label="Command palette" loop>
      <div className="palette__input">
        <Search size={18} aria-hidden />
        <Command.Input
          value={text}
          onValueChange={(v) => {
            queued.current = null;
            setText(v);
          }} placeholder="Search or type a command" autoFocus />
        <kbd>Esc</kbd>
      </div>
      <Command.List className="palette__list">
        <Command.Group heading={heading}>
          {items.map((it) => (
            <Command.Item key={it.id} value={it.id} className="palette__row" onSelect={() => void choose(it)}>
              <span className="palette__icon" aria-hidden>
                {it.type === 'snippet' ? '</>' : 'Md'}
              </span>
              <span className="palette__main">
                <span className="palette__title">{untitled(it)}</span>
                <span className="palette__sub">
                  {it.folderPath ?? 'No folder'} · {it.type === 'snippet' ? langLabel(it.language) : 'note'}
                </span>
              </span>
              <span className="palette__hint">Enter to {it.type === 'snippet' ? 'copy' : 'open'}</span>
            </Command.Item>
          ))}
          {actions.map((a) => (
            <Command.Item key={a.id} value={a.id} className="palette__row" onSelect={a.run}>
              <span className="palette__icon" aria-hidden>
                →
              </span>
              <span className="palette__main">
                <span className="palette__title">{a.title}</span>
                <span className="palette__sub">{a.sub}</span>
              </span>
              <span className="palette__hint">Enter to run</span>
            </Command.Item>
          ))}
        </Command.Group>
        {q && !waiting && items.length === 0 && <p className="palette__none">Nothing matches “{q}”.</p>}
      </Command.List>
      <div className="palette__foot">
        <span>
          <kbd>↑↓</kbd> move
        </span>
        <span>
          <kbd>Enter</kbd> copy code
        </span>
        <span>
          <kbd>Ctrl Enter</kbd> open
        </span>
        <span className="palette__scope">Searches titles, tags and code</span>
      </div>
    </Command>
  );
}
