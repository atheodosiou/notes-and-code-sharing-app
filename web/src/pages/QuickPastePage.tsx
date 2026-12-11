import { clipHoursLabel } from '@notes/shared';
import { usePrefs } from '../lib/prefs';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ClipboardPaste, Copy, Send, Zap, Trash2 } from 'lucide-react';
import { LIMITS, type Clip } from '@notes/shared';
import { ConfirmDialog } from '../components/Dialogs';
import { Sidebar } from '../components/Sidebar';
import { OfflineBanner } from '../components/States';
import { useToast } from '../components/Toaster';
import { api } from '../lib/api';
import { useMarkClipsSeen } from '../lib/clips';
import { copyText } from '../lib/clipboard';
import { PLAIN, langLabel } from '../lib/codemirror';
import { useIsMobile } from '../lib/hooks';
import { keys, useClips } from '../lib/queries';
import { ago, timeLeft } from '../lib/time';
import type { EditorPrefill } from './EditorPage';

function ClipCard({ clip }: { clip: Clip }) {
  const navigate = useNavigate();
  const toast = useToast();

  const copy = async () => {
    toast((await copyText(clip.body)) ? 'Copied to clipboard' : 'Copy did not work in this browser');
  };
  const qc = useQueryClient();
  const remove = async () => {
    try {
      await api.deleteClip(clip.id);
      qc.setQueryData<Clip[]>(keys.clips, (list) => list?.filter((c) => c.id !== clip.id));
    } catch (e) {
      toast((e as Error).message, { icon: 'none' });
    }
  };
  const save = () => {
    const firstLine = clip.body.trim().split('\n')[0]!.trim().slice(0, 60);
    const prefill: EditorPrefill = { title: firstLine, code: clip.body, language: clip.language ?? PLAIN };
    navigate('/new?type=snippet', { state: { prefill } });
  };
  const kind = clip.kind === 'code' ? langLabel(clip.language) : clip.kind;

  return (
    <li className="clip">
      <div className="clip__head">
        <span className="clip__who">
          <span className="dot dot--ok" aria-hidden />
          <span>
            <strong>{clip.device ?? 'Unknown device'}</strong> · {ago(clip.createdAt)} · {kind}
          </span>
        </span>
        <span className="muted small">Deletes in {timeLeft(clip.expiresAt)}</span>
      </div>
      <pre className={clip.kind === 'code' ? 'clip__body clip__body--code' : 'clip__body'} tabIndex={0}>
        {clip.kind === 'link' ? (
          <a href={clip.body.trim()} target="_blank" rel="noreferrer noopener">
            {clip.body.trim()}
          </a>
        ) : (
          clip.body
        )}
      </pre>
      <div className="clip__foot">
        <div className="row-actions">
          <button className="btn btn--sm" onClick={copy}>
            <Copy size={14} aria-hidden />
            Copy
          </button>
          <button className="btn btn--sm" onClick={save}>
            Save as item
          </button>
          <button className="btn btn--sm" onClick={remove} aria-label="Delete clip">
            <Trash2 size={14} aria-hidden />
            Delete
          </button>
        </div>
      </div>
    </li>
  );
}

export function QuickPastePage() {
  const prefs = usePrefs();
  const mobile = useIsMobile();
  const toast = useToast();
  const qc = useQueryClient();
  const { data: clips, isError, refetch } = useClips();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  useMarkClipsSeen(clips);

  useEffect(() => {
    // Not on a phone: it would open the keyboard before you asked for it.
    if (!mobile) input.current?.focus();
  }, [mobile]);

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const clip = await api.createClip(text);
      qc.setQueryData<Clip[]>(keys.clips, (list) => [clip, ...(list ?? [])]);
      setText('');
      toast('Sent');
    } catch (e) {
      // The text stays in the box, so nothing is lost.
      toast((e as Error).message, { icon: 'none' });
    } finally {
      setSending(false);
    }
  };

  const paste = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (!value) return toast('The clipboard is empty', { icon: 'none' });
      setText((t) => (t ? `${t}\n${value}` : value));
    } catch {
      input.current?.focus();
      toast('Could not read the clipboard. Paste into the box instead.', { icon: 'none' });
    }
  };

  const sendButton = (className: string) => (
    <button className={className} onClick={send} disabled={!text.trim() || sending}>
      <Send size={mobile ? 17 : 15} aria-hidden />
      Send
    </button>
  );

  const content = (
    <main className="page__main paste">
      <div>
        <h1 className="page__title">Quick paste</h1>
        <p className="muted">Paste here at work, pick it up at home. Clips delete themselves after {clipHoursLabel(prefs.clipHours)} unless you save them.</p>
      </div>

      <div className="paste__box">
        <textarea
          ref={input}
          className="paste__input"
          value={text}
          maxLength={LIMITS.clip}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="Paste or type anything"
          aria-label="Text to send"
          spellCheck={false}
        />
        {!mobile && (
          <div className="paste__foot">
            <span className="muted small">Code is detected automatically · Ctrl Enter to send</span>
            {sendButton('btn btn--primary')}
          </div>
        )}
      </div>
      {mobile && (
        <div className="paste__buttons">
          <button className="btn btn--lg" onClick={paste}>
            <ClipboardPaste size={17} aria-hidden />
            Paste
          </button>
          {sendButton('btn btn--primary btn--lg')}
        </div>
      )}

      {isError && (
        <div className="banner banner--error" role="alert">
          <span className="banner__text">Could not load your clips.</span>
          <button className="btn btn--sm" onClick={() => refetch()}>
            Retry
          </button>
        </div>
      )}
      {clips && clips.length === 0 && (
        <div className="empty">
          <div className="empty__icon" aria-hidden>
            <Zap size={24} />
          </div>
          <h2>No clips yet</h2>
          <p>What you send shows up here on all your devices.</p>
        </div>
      )}
      {clips && clips.length > 0 && (
        <>
          <div className="section-head">
            <span>Recent</span>
            <button className="link-btn link-btn--muted" onClick={() => setConfirm(true)}>
              Clear all
            </button>
          </div>
          <ul className="clips">
            {clips.map((c) => (
              <ClipCard key={c.id} clip={c} />
            ))}
          </ul>
        </>
      )}
    </main>
  );

  return (
    <>
      {mobile ? (
        <div className="app app--mobile">
          <header className="page__bar">
            <Link to="/browse" className="back-link">
              <ChevronLeft size={18} aria-hidden />
              Browse
            </Link>
          </header>
          <OfflineBanner />
          {content}
        </div>
      ) : (
        <div className="app">
          <Sidebar />
          <div className="detail-col">
            <OfflineBanner />
            {content}
          </div>
        </div>
      )}
      {confirm && (
        <ConfirmDialog
          title="Clear all clips?"
          text="They are removed from all your devices. This cannot be undone."
          confirm="Clear all"
          danger
          onClose={() => setConfirm(false)}
          onConfirm={async () => {
            await api.clearClips();
            qc.setQueryData<Clip[]>(keys.clips, []);
            toast('Clips cleared');
          }}
        />
      )}
    </>
  );
}
