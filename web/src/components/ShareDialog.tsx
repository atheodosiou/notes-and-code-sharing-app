import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import type { ShareLifetime } from '@notes/shared';
import { api } from '../lib/api';
import { copyText } from '../lib/clipboard';
import { getPrefs } from '../lib/prefs';
import { useShares } from '../lib/queries';
import { openedText } from '../lib/time';
import { ModalShell } from './Dialogs';
import { useToast } from './Toaster';

const LIFETIMES: { value: ShareLifetime; label: string }[] = [
  { value: '1h', label: '1 hour' },
  { value: '1d', label: '1 day' },
  { value: '7d', label: '7 days' },
  { value: 'never', label: 'Never' },
];

export const shareUrl = (path: string) => `${window.location.origin}${path}`;

export function ShareDialog({ itemId, title, onClose }: { itemId: string; title: string; onClose: () => void }) {
  const { data: links } = useShares(itemId);
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // The choice for the next link, used while there is none.
  const [draft, setDraft] = useState<{ lifetime: ShareLifetime; oneTime: boolean }>({ lifetime: getPrefs().shareLifetime, oneTime: false });

  const link = links?.find((l) => !l.expired) ?? null;
  const spent = !link && !!links?.length;
  const { lifetime, oneTime } = link ?? draft;
  const url = link?.path ? shareUrl(link.path) : null;

  const run = async (change: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await change();
      await qc.invalidateQueries({ queryKey: ['shares'] });
    } catch (e) {
      toast((e as Error).message, { icon: 'none' });
    } finally {
      setBusy(false);
    }
  };

  const set = (patch: Partial<typeof draft>) => {
    if (link) void run(() => api.updateShare(link.id, patch));
    else setDraft((d) => ({ ...d, ...patch }));
  };

  const copy = async () => {
    if (!url) return;
    toast((await copyText(url)) ? 'Link copied' : 'Copy did not work in this browser');
  };

  return (
    <ModalShell title={`Share “${title}”`} description="The person with this link sees this item only, read-only. No folders, no other notes, no sign-in." onClose={onClose}>
      <div className="switch-row">
        <span id="public-link">Public link</span>
        <button
          type="button"
          role="switch"
          className="switch"
          aria-checked={!!link}
          aria-labelledby="public-link"
          disabled={busy || !links}
          onClick={() => run(() => (link ? api.removeShare(link.id) : api.createShare(itemId, draft)))}
        />
      </div>
      {spent && <p className="dialog__text">The last link has expired. Switch on to make a new one.</p>}
      {link && url && (
        <div className="share-url">
          <input className="input" readOnly value={url} aria-label="Link" onFocus={(e) => e.target.select()} />
          <button className="btn" onClick={copy}>
            <Copy size={15} aria-hidden />
            Copy link
          </button>
        </div>
      )}
      {link && !url && <p className="dialog__text">This link still works, but it can’t be shown again. Switch it off and on for a new one.</p>}

      <div className="field">
        <span className="field__label" id="expires-label">
          Link expires
        </span>
        <div className="seg seg--four" role="group" aria-labelledby="expires-label">
          {LIFETIMES.map((l) => (
            <button key={l.value} type="button" disabled={busy} aria-pressed={lifetime === l.value} className={lifetime === l.value ? 'seg__btn is-on' : 'seg__btn'} onClick={() => set({ lifetime: l.value })}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <label className="check-row">
        <input type="checkbox" checked={oneTime} disabled={busy} onChange={(e) => set({ oneTime: e.target.checked })} />
        Expire after first view
      </label>

      <div className="share-foot">
        <span className="muted small">{link ? openedText(link.viewCount, link.lastViewedAt) : ''}</span>
        <span className="share-foot__end">
          <Link to="/shared" className="link-btn" onClick={onClose}>
            All shared links
          </Link>
          <button className="btn btn--primary" onClick={onClose}>
            Done
          </button>
        </span>
      </div>
    </ModalShell>
  );
}
