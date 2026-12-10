import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Upload } from 'lucide-react';
import { IMPORT_MAX_BYTES, type ImportResult } from '@notes/shared';
import { api, ApiError } from '../lib/api';
import { useRefreshAll } from '../lib/queries';

const counted = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Export and import, on the Settings page. */
export function DataSection() {
  const input = useRef<HTMLInputElement>(null);
  const refresh = useRefreshAll();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [problem, setProblem] = useState('');

  const read = async (list: FileList) => {
    setResult(null);
    setProblem('');
    const files = [...list];
    // JSON adds a little around the text, so leave some room.
    if (files.reduce((n, f) => n + f.size, 0) > IMPORT_MAX_BYTES * 0.8) {
      return setProblem('Too much at once. Choose fewer or smaller files.');
    }
    setBusy(true);
    try {
      const sent = await Promise.all(files.map(async (f) => ({ name: f.name, content: await f.text() })));
      setResult(await api.importFiles(sent));
      refresh();
      void qc.invalidateQueries({ queryKey: ['item'] });
    } catch (e) {
      setProblem((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="settings-card" aria-label="Your data">
      <h2 className="settings-card__title">Your data</h2>
      <p className="muted small settings-card__note">Exports hold your folders and items. Trash, clips, share links and live sessions are left out.</p>

      <div className="setting">
        <span className="setting__label">Export everything</span>
        <span className="setting__buttons">
          <a className="btn" href="/api/export?format=zip" download>
            <Download size={15} aria-hidden />
            Markdown .zip
          </a>
          <a className="btn" href="/api/export?format=json" download>
            <Download size={15} aria-hidden />
            JSON
          </a>
        </span>
      </div>

      <div className="setting">
        <span className="setting__label">
          Import
          <span className="muted small setting__hint">A JSON export or .md files. Items are added; nothing is replaced.</span>
        </span>
        <span className="setting__buttons">
          <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
            <Upload size={15} aria-hidden />
            {busy ? 'Importing…' : 'Choose files'}
          </button>
          <input
            ref={input}
            type="file"
            multiple
            accept=".json,.md,.markdown,.txt"
            className="sr-only"
            tabIndex={-1}
            aria-label="Files to import"
            onChange={(e) => {
              if (e.target.files?.length) void read(e.target.files);
              e.target.value = '';
            }}
          />
        </span>
      </div>

      {result && (
        <div className="banner banner--info setting__result" role="status">
          <span className="banner__text">
            Imported {counted(result.items, 'item')}
            {result.folders ? ` and ${counted(result.folders, 'new folder')}` : ''}.
            {result.skipped.length > 0 && ` Left out: ${result.skipped.length}.`}
          </span>
          {result.skipped.length > 0 && (
            <ul className="setting__skipped">
              {result.skipped.slice(0, 20).map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {problem && (
        <div className="banner banner--error setting__result" role="alert">
          {problem}
        </div>
      )}
    </section>
  );
}
