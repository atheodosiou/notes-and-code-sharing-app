import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ChevronLeft, Code2, FileText, Plus, Trash2, X } from 'lucide-react';
import { nanoid } from 'nanoid/non-secure';
import { LIMITS, tagNameSchema, untitled, type Block, type Item, type ItemType } from '@notes/shared';
import { CodeEditor } from '../components/CodeMirror';
import { getPrefs } from '../lib/prefs';
import { CompareDialog } from '../components/Dialogs';
import { ConfirmDialog } from '../components/Dialogs';
import { NotFoundCard } from '../components/States';
import { useToast } from '../components/Toaster';
import { api, ApiError, ConflictError } from '../lib/api';
import { PLAIN, langLabel, languageOptions } from '../lib/codemirror';
import { flattenFolders } from '../lib/folders';
import { useIsMobile, useOnline } from '../lib/hooks';
import { keys, useFolders, useItem, useRefreshAll } from '../lib/queries';
import { ago } from '../lib/time';

interface Form {
  type: ItemType;
  title: string;
  body: string;
  blocks: Block[];
  tags: string[];
  folderId: string | null;
  pinned: boolean;
}
interface StoredDraft {
  form: Form;
  baseVersion: number | null;
  savedAt: string;
}

const LAST_LANG = 'notes.lastLanguage';
const draftKey = (id: string | undefined) => `notes.draft:${id ?? 'new'}`;
/** Code handed over by another page, e.g. "Save as item" in Quick paste. */
export interface EditorPrefill {
  title?: string;
  code: string;
  language: string;
}

const newBlock = (language?: string): Block => ({ id: nanoid(8), language: language ?? (getPrefs().language || (localStorage.getItem(LAST_LANG) ?? 'Shell')), filename: '', code: '' });
const fromItem = (i: Item): Form => ({ type: i.type, title: i.title, body: i.body, blocks: i.blocks, tags: i.tags, folderId: i.folderId, pinned: i.pinned });
const same = (a: Form, b: Form) => JSON.stringify(a) === JSON.stringify(b);
const fence = (b: Block) => `\`\`\`${langLabel(b.language) === 'text' ? '' : langLabel(b.language)}\n${b.code}\n\`\`\``;

function readDraft(id: string | undefined): StoredDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(id));
    return raw ? (JSON.parse(raw) as StoredDraft) : null;
  } catch {
    return null;
  }
}
function writeDraft(id: string | undefined, d: StoredDraft | null) {
  try {
    if (d) localStorage.setItem(draftKey(id), JSON.stringify(d));
    else localStorage.removeItem(draftKey(id));
  } catch {
    /* storage full or blocked: drafts are a bonus */
  }
}

/** Text used by "Compare". */
const asText = (f: Form) =>
  [`# ${f.title}`, f.tags.length ? f.tags.map((t) => `#${t}`).join(' ') : '', f.body, ...f.blocks.map(fence)].filter(Boolean).join('\n\n');

function TagInput({ tags, onChange }: { tags: string[]; onChange: (t: string[]) => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const add = (raw: string) => {
    const parsed = tagNameSchema.safeParse(raw);
    if (!raw.trim()) return true;
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Not a valid tag');
      return false;
    }
    if (tags.length >= LIMITS.tags) {
      setError(`Up to ${LIMITS.tags} tags`);
      return false;
    }
    if (!tags.includes(parsed.data)) onChange([...tags, parsed.data]);
    setText('');
    setError('');
    return true;
  };
  return (
    <div className="field">
      <label className="field__label" htmlFor="tag-input">
        Tags
      </label>
      <div className="tag-input">
        {tags.map((t) => (
          <span key={t} className="tag tag--edit">
            #{t}
            <button type="button" aria-label={`Remove ${t} tag`} onClick={() => onChange(tags.filter((x) => x !== t))}>
              <X size={12} strokeWidth={2.4} aria-hidden />
            </button>
          </span>
        ))}
        <input
          id="tag-input"
          value={text}
          onChange={(e) => {
            setError('');
            const v = e.target.value;
            if (/[,\s]$/.test(v)) add(v.slice(0, -1));
            else setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && !text && tags.length) onChange(tags.slice(0, -1));
          }}
          onBlur={() => add(text)}
          placeholder={tags.length ? 'Add tag…' : 'docker, sql, work…'}
          aria-describedby={error ? 'tag-error' : undefined}
        />
      </div>
      {error && (
        <span id="tag-error" className="form-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

function LanguageSelect({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  return (
    <select id={id} className="input input--sm" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Language">
      <optgroup label="Common">
        {languageOptions.common.map((l) => (
          <option key={l}>{l}</option>
        ))}
      </optgroup>
      <optgroup label="All languages">
        {languageOptions.rest.map((l) => (
          <option key={l}>{l}</option>
        ))}
      </optgroup>
    </select>
  );
}

export function EditorPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const prefill = (useLocation().state as { prefill?: EditorPrefill } | null)?.prefill;
  const isNew = !id;
  const { data: item, isLoading, error } = useItem(id);
  const { data: folders = [] } = useFolders();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const refresh = useRefreshAll();
  const toast = useToast();
  const mobile = useIsMobile();
  const online = useOnline();

  const listSearch = useMemo(() => {
    const p = new URLSearchParams(params);
    p.delete('type');
    const s = p.toString();
    return s ? `?${s}` : '';
  }, [params]);

  const [form, setForm] = useState<Form | null>(null);
  const [baseVersion, setBaseVersion] = useState<number | null>(null);
  const [initial, setInitial] = useState<Form | null>(null);
  const [offerDraft, setOfferDraft] = useState<StoredDraft | null>(null);
  const [conflict, setConflict] = useState<Item | null>(null);
  const [comparing, setComparing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  // Start the form once, from the item or from the "New" choice.
  useEffect(() => {
    if (form) return;
    let start: Form | null = null;
    if (isNew) {
      const asked = params.get('type');
      const type: ItemType = asked === 'note' || asked === 'snippet' ? asked : getPrefs().newType;
      start = { type, title: prefill?.title ?? '', body: '', blocks: type === 'snippet' ? [{ ...newBlock(prefill?.language), code: prefill?.code ?? '' }] : [], tags: [], folderId: params.get('folder'), pinned: false };
    } else if (item) {
      start = fromItem(item);
      setBaseVersion(item.version);
    }
    if (!start) return;
    setForm(start);
    setInitial(start);
    const d = readDraft(id);
    if (d && !same(d.form, start)) setOfferDraft(d);
  }, [form, isNew, item, id, params, prefill]);

  // Keep a draft on this device while typing.
  useEffect(() => {
    if (!form || !initial) return;
    const t = setTimeout(() => {
      if (same(form, initial)) {
        writeDraft(id, null);
        setDraftSavedAt(null);
      } else {
        const savedAt = new Date().toISOString();
        writeDraft(id, { form, baseVersion, savedAt });
        setDraftSavedAt(savedAt);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [form, initial, id, baseVersion]);

  const update = useCallback((patch: Partial<Form>) => setForm((f) => (f ? { ...f, ...patch } : f)), []);
  const updateBlock = (bid: string, patch: Partial<Block>) =>
    setForm((f) => (f ? { ...f, blocks: f.blocks.map((b) => (b.id === bid ? { ...b, ...patch } : b)) } : f));

  const switchType = (type: ItemType) => {
    if (!form || form.type === type) return;
    if (type === 'note') {
      // Keep the code: it moves into the text as fenced blocks.
      const code = form.blocks.filter((b) => b.code.trim()).map(fence);
      update({ type, blocks: [], body: [form.body.trim(), ...code].filter(Boolean).join('\n\n') });
    } else {
      update({ type, blocks: form.blocks.length ? form.blocks : [newBlock()] });
    }
  };

  const save = useCallback(
    async (force?: { baseVersion: number }) => {
      if (!form || saving) return;
      setSaving(true);
      setSaveError(null);
      try {
        const payload = { ...form, title: form.title.trim() };
        let saved: Item;
        if (isNew) saved = await api.createItem(payload);
        else saved = await api.updateItem(id!, { ...payload, baseVersion: force?.baseVersion ?? baseVersion ?? 0 });
        writeDraft(id, null);
        qc.setQueryData(keys.item(saved.id), saved);
        refresh();
        setConflict(null);
        toast(isNew ? 'Saved' : 'Changes saved');
        navigate(`/i/${saved.id}${listSearch}`, { replace: true });
      } catch (e) {
        if (e instanceof ConflictError) setConflict(e.current);
        else if (e instanceof ApiError && e.status === 0) setSaveError('You’re offline. Your edit is kept on this device; save again when you’re back.');
        else setSaveError((e as Error).message || 'Could not save');
      } finally {
        setSaving(false);
      }
    },
    [form, saving, isNew, id, baseVersion, qc, refresh, toast, navigate, listSearch],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  const leave = () => {
    // A draft that is still on offer was not touched, so it stays.
    if (!offerDraft) writeDraft(id, null);
    navigate(isNew ? `/${listSearch}` : `/i/${id}${listSearch}`);
  };
  const cancel = () => {
    if (form && initial && !same(form, initial)) setDiscarding(true);
    else leave();
  };

  if (!isNew && (error as ApiError | null)?.status === 404) {
    return (
      <div className="page page--center">
        <NotFoundCard />
      </div>
    );
  }
  if (!form || (!isNew && isLoading)) return <div className="page" aria-busy="true" />;

  const folderOptions = flattenFolders(folders);
  const dirty = initial ? !same(form, initial) : false;

  return (
    <div className="page page--editor">
      <header className="editor-bar">
        {mobile ? (
          <button className="link-btn link-btn--muted" onClick={cancel}>
            Cancel
          </button>
        ) : (
          <Link to={isNew ? `/${listSearch}` : `/i/${id}${listSearch}`} className="back-link"
            onClick={(e) => {
              e.preventDefault();
              cancel();
            }}
          >
            <ChevronLeft size={16} aria-hidden />
            {isNew ? 'All items' : 'Back'}
          </Link>
        )}
        {mobile ? (
          <span className="editor-bar__title">{isNew ? `New ${form.type}` : `Edit ${form.type}`}</span>
        ) : (
          <div className="seg" role="group" aria-label="Type">
            <button type="button" aria-pressed={form.type === 'note'} className={form.type === 'note' ? 'seg__btn is-on' : 'seg__btn'} onClick={() => switchType('note')}>
              <FileText size={15} aria-hidden /> Note
            </button>
            <button type="button" aria-pressed={form.type === 'snippet'} className={form.type === 'snippet' ? 'seg__btn is-on' : 'seg__btn'} onClick={() => switchType('snippet')}>
              <Code2 size={15} aria-hidden /> Snippet
            </button>
          </div>
        )}
        <div className="editor-bar__end">
          {!mobile && <span className="muted small">{draftSavedAt && dirty ? 'Draft kept on this device' : ''}</span>}
          {!mobile && (
            <button className="btn" onClick={cancel}>
              Cancel
            </button>
          )}
          <button className="btn btn--primary" onClick={() => save()} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
            {!mobile && <span className="kbd-hint">Ctrl S</span>}
          </button>
        </div>
      </header>

      {discarding && (
        <ConfirmDialog
          title="Discard changes?"
          text="What you changed since the last save will be lost."
          confirm="Discard"
          danger
          onClose={() => setDiscarding(false)}
          onConfirm={() => {
            writeDraft(id, null);
            navigate(isNew ? `/${listSearch}` : `/i/${id}${listSearch}`);
          }}
        />
      )}

      <main className="editor">
        {!online && (
          <div className="banner banner--warn" role="status">
            <AlertCircle size={18} aria-hidden />
            <span>You’re offline. Keep typing: the draft stays on this device. Save when you’re back.</span>
          </div>
        )}
        {offerDraft && (
          <div className="banner banner--info" role="status">
            <span className="banner__text">
              You have an unsaved draft from {ago(offerDraft.savedAt)}.
            </span>
            <button
              className="btn btn--sm btn--primary"
              onClick={() => {
                setForm(offerDraft.form);
                setOfferDraft(null);
              }}
            >
              Restore draft
            </button>
            <button
              className="btn btn--sm"
              onClick={() => {
                writeDraft(id, null);
                setOfferDraft(null);
              }}
            >
              Discard
            </button>
          </div>
        )}
        {conflict && (
          <div className="banner banner--info banner--stack" role="alert">
            <span>
              <strong>Changed {conflict.updatedDevice ? `on ${conflict.updatedDevice}` : 'somewhere else'}</strong> {ago(conflict.updatedAt)}, while you were editing here.
            </span>
            <div className="row-actions">
              <button className="btn btn--sm btn--primary" onClick={() => save({ baseVersion: conflict.version })}>
                Keep mine
              </button>
              <button
                className="btn btn--sm"
                onClick={() => {
                  const theirs = fromItem(conflict);
                  setForm(theirs);
                  setInitial(theirs);
                  setBaseVersion(conflict.version);
                  setConflict(null);
                  writeDraft(id, null);
                }}
              >
                Keep {conflict.updatedDevice ? `${conflict.updatedDevice}’s` : 'theirs'}
              </button>
              <button className="btn btn--sm" onClick={() => setComparing(true)}>
                Compare
              </button>
            </div>
          </div>
        )}
        {saveError && (
          <div className="banner banner--error" role="alert">
            <AlertCircle size={18} aria-hidden />
            <span className="banner__text">Couldn’t save “{untitled(form)}”. {saveError}</span>
            <button className="btn btn--sm btn--danger-outline" onClick={() => save()}>
              Retry
            </button>
          </div>
        )}

        {mobile && (
          <div className="seg seg--full" role="group" aria-label="Type">
            <button type="button" aria-pressed={form.type === 'note'} className={form.type === 'note' ? 'seg__btn is-on' : 'seg__btn'} onClick={() => switchType('note')}>
              Note
            </button>
            <button type="button" aria-pressed={form.type === 'snippet'} className={form.type === 'snippet' ? 'seg__btn is-on' : 'seg__btn'} onClick={() => switchType('snippet')}>
              Snippet
            </button>
          </div>
        )}

        <label className="field">
          <span className="field__label">Title</span>
          <input
            ref={titleRef}
            className="input input--title"
            value={form.title}
            maxLength={LIMITS.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder={form.type === 'snippet' ? 'Docker cleanup' : 'Migration plan'}
            autoFocus={isNew && !mobile}
          />
        </label>

        <div className="field-row">
          <div className="field-row__wide">
            <TagInput tags={form.tags} onChange={(tags) => update({ tags })} />
          </div>
          <label className="field">
            <span className="field__label">Folder</span>
            <select className="input" value={form.folderId ?? ''} onChange={(e) => update({ folderId: e.target.value || null })}>
              <option value="">No folder</option>
              {folderOptions.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.path}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="field">
          <span className="field__label" id="body-label">
            {form.type === 'snippet' ? 'Description' : 'Text'} <span className="muted">(Markdown)</span>
          </span>
          <div className="text-editor">
            <CodeEditor
              key={form.type /* new label, placeholder and height when the type changes */}
              value={form.body}
              onChange={(body) => update({ body })}
              language="Markdown"
              mode="markdown"
              ariaLabel={form.type === 'snippet' ? 'Description' : 'Text'}
              placeholder={form.type === 'snippet' ? 'What it does, when to use it…' : 'Write in Markdown: # headings, - lists, - [ ] checkboxes, ```code```'}
              minHeight={form.type === 'snippet' ? 56 : 320}
            />
          </div>
        </div>

        {form.type === 'snippet' &&
          form.blocks.map((b, i) => (
            <div key={b.id} className="field">
              <span className="field__label">{form.blocks.length > 1 ? `Code ${i + 1}` : 'Code'}</span>
              <div className="code-editor">
                <div className="code-editor__bar">
                  <LanguageSelect
                    value={b.language || PLAIN}
                    onChange={(language) => {
                      try {
                        localStorage.setItem(LAST_LANG, language);
                      } catch {
                        /* ignore */
                      }
                      updateBlock(b.id, { language });
                    }}
                  />
                  <input
                    className="input input--sm input--mono"
                    value={b.filename}
                    onChange={(e) => updateBlock(b.id, { filename: e.target.value })}
                    placeholder="file name (optional)"
                    aria-label="File name"
                    maxLength={120}
                  />
                  {form.blocks.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn icon-btn--muted"
                      aria-label={`Remove code ${i + 1}`}
                      onClick={() => update({ blocks: form.blocks.filter((x) => x.id !== b.id) })}
                    >
                      <Trash2 size={16} aria-hidden />
                    </button>
                  )}
                </div>
                <CodeEditor value={b.code} onChange={(code) => updateBlock(b.id, { code })} language={b.language} ariaLabel={`Code ${i + 1}`} placeholder="Paste or type code" minHeight={mobile ? 160 : 220} />
              </div>
            </div>
          ))}

        {form.type === 'snippet' && form.blocks.length < LIMITS.blocks && (
          <button type="button" className="btn btn--dashed" onClick={() => update({ blocks: [...form.blocks, newBlock(form.blocks.at(-1)?.language)] })}>
            <Plus size={16} aria-hidden />
            Add another code block
          </button>
        )}
      </main>

      {comparing && conflict && (
        <CompareDialog
          mine={asText(form)}
          theirs={asText(fromItem(conflict))}
          theirsLabel={`Saved ${conflict.updatedDevice ? `on ${conflict.updatedDevice}` : ''} ${ago(conflict.updatedAt)}`}
          onClose={() => setComparing(false)}
        />
      )}
    </div>
  );
}
