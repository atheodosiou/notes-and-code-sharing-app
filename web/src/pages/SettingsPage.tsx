import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { CLIP_HOUR_CHOICES, TAB_SIZE_CHOICES, TRASH_DAY_CHOICES, clipHoursLabel, type Settings, type SettingsPatch } from '@notes/shared';
import { AccountSection } from '../components/AccountSection';
import { DataSection } from '../components/DataSection';
import { Sidebar } from '../components/Sidebar';
import { languageOptions } from '../lib/codemirror';
import { useIsMobile } from '../lib/hooks';
import { usePrefs } from '../lib/prefs';
import { useMe } from '../lib/queries';
import { useSaveSettings } from '../lib/settings';

function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="setting">
      <span className="setting__label">{label}</span>
      <div className="seg setting__seg" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} className={value === o.value ? 'seg__btn is-on' : 'seg__btn'} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="setting">
      <span className="setting__label">{label}</span>
      <button type="button" role="switch" className="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="settings-card" aria-label={title}>
      <h2 className="settings-card__title">{title}</h2>
      {note && <p className="muted small settings-card__note">{note}</p>}
      {children}
    </section>
  );
}

const options = <const T extends string | number>(pairs: [T, string][]) => pairs.map(([value, label]) => ({ value, label }));

export function SettingsPage() {
  const mobile = useIsMobile();
  const p: Settings = usePrefs();
  const save = useSaveSettings();
  const { data: me } = useMe();
  const set = (patch: SettingsPatch) => save(patch);

  const content = (
    <main className="page__main settings">
      <div>
        <h1 className="page__title">Settings</h1>
        <p className="muted">Saved with your account, so they are the same on every device.</p>
      </div>

      {me?.authMode === 'accounts' && <AccountSection me={me} />}

      <Section title="Appearance">
        <Choice label="Theme" value={p.theme} options={options([['light', 'Light'], ['dark', 'Dark'], ['system', 'System']])} onChange={(theme) => set({ theme })} />
        <Choice label="Text size" value={p.textSize} options={options([['small', 'Small'], ['default', 'Default'], ['large', 'Large']])} onChange={(textSize) => set({ textSize })} />
      </Section>

      <Section title="Editor">
        <Choice label="New items start as" value={p.newType} options={options([['snippet', 'Snippet'], ['note', 'Note']])} onChange={(newType) => set({ newType })} />
        <label className="setting">
          <span className="setting__label">Code language</span>
          <select className="input setting__select" value={p.language} onChange={(e) => set({ language: e.target.value })}>
            <option value="">Last used</option>
            {[...languageOptions.common, ...languageOptions.rest].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
        <Choice label="Tab size" value={p.tabSize} options={TAB_SIZE_CHOICES.map((n) => ({ value: n as number, label: String(n) }))} onChange={(tabSize) => set({ tabSize })} />
        <Toggle label="Wrap long lines" on={p.wrap} onChange={(wrap) => set({ wrap })} />
        <Toggle label="Line numbers" on={p.lineNumbers} onChange={(lineNumbers) => set({ lineNumbers })} />
      </Section>

      <Section title="Keeping things" note="Choosing a shorter time also removes what is already older than that.">
        <Choice label="New share links expire after" value={p.shareLifetime} options={options([['1h', '1 hour'], ['1d', '1 day'], ['7d', '7 days'], ['never', 'Never']])} onChange={(shareLifetime) => set({ shareLifetime })} />
        <Choice label="Quick paste clips stay" value={p.clipHours} options={CLIP_HOUR_CHOICES.map((n) => ({ value: n as number, label: clipHoursLabel(n) }))} onChange={(clipHours) => set({ clipHours })} />
        <Choice label="Trash keeps items" value={p.trashDays} options={TRASH_DAY_CHOICES.map((n) => ({ value: n as number, label: `${n} days` }))} onChange={(trashDays) => set({ trashDays })} />
      </Section>

      <DataSection />
    </main>
  );

  if (mobile) {
    return (
      <div className="app app--mobile">
        <header className="page__bar">
          <Link to="/browse" className="back-link">
            <ChevronLeft size={20} strokeWidth={2.2} aria-hidden />
            Browse
          </Link>
        </header>
        {content}
      </div>
    );
  }
  return (
    <div className="app">
      <Sidebar />
      <div className="detail-col">{content}</div>
    </div>
  );
}
