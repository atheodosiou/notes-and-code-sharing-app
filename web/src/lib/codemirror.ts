import { HighlightStyle, LanguageDescription, syntaxHighlighting, type LanguageSupport } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { EditorView } from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

export const PLAIN = 'Plain text';

/** The ones you will pick most, shown first in the menu. */
const COMMON = ['Shell', 'Python', 'SQL', 'YAML', 'JSON', 'JavaScript', 'TypeScript', 'Dockerfile', 'Nginx', 'Go', 'HTML', 'CSS', 'Markdown', 'PowerShell', 'TOML'];

export const languageOptions: { common: string[]; rest: string[] } = (() => {
  const all = languages.map((l) => l.name);
  return {
    common: [PLAIN, ...COMMON.filter((n) => all.includes(n))],
    rest: all.filter((n) => !COMMON.includes(n)).sort((a, b) => a.localeCompare(b)),
  };
})();

/** Short label for a code block header: "bash", "python", "sql". */
export function langLabel(name: string | null | undefined): string {
  if (!name || name === PLAIN) return 'text';
  if (name === 'Shell') return 'bash';
  return name.toLowerCase();
}

const loaded = new Map<string, Promise<LanguageSupport | null>>();

/** Loads a language's parser on demand. Unknown names give plain text. */
export function loadLanguage(name: string | null | undefined): Promise<LanguageSupport | null> {
  const key = name || PLAIN;
  if (key === PLAIN) return Promise.resolve(null);
  let p = loaded.get(key);
  if (!p) {
    const desc = LanguageDescription.matchLanguageName(languages, key, true);
    p = desc ? desc.load().catch(() => null) : Promise.resolve(null);
    loaded.set(key, p);
  }
  return p;
}

/** Maps Markdown fence names ("bash", "py", "sql") to a language. */
export function languageFromFence(info: string): string {
  const name = info.trim().split(/\s+/)[0] ?? '';
  if (!name) return PLAIN;
  const desc = LanguageDescription.matchLanguageName(languages, name, true);
  return desc?.name ?? PLAIN;
}

/** Colours come from the same CSS variables as the rest of the app, so light and dark just work. */
export const highlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: 'var(--k)' },
    { tag: [t.string, t.special(t.string), t.number, t.bool, t.null, t.regexp, t.atom], color: 'var(--s)' },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--c)', fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName, t.className, t.typeName, t.standard(t.variableName)], color: 'var(--f)' },
    { tag: [t.definition(t.variableName), t.propertyName, t.attributeName], color: 'var(--text)' },
    { tag: [t.heading], fontWeight: '700', color: 'var(--text)' },
    { tag: [t.emphasis], fontStyle: 'italic' },
    { tag: [t.strong], fontWeight: '700' },
    { tag: [t.link, t.url], color: 'var(--accent)', textDecoration: 'underline' },
    { tag: [t.meta, t.processingInstruction], color: 'var(--muted)' },
    { tag: [t.invalid], color: 'var(--danger)' },
  ]),
);

export const baseTheme = EditorView.theme({
  '&': { backgroundColor: 'transparent', color: 'var(--text)', fontSize: 'var(--code-size)' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.7' },
  '.cm-content': { padding: '14px 0', caretColor: 'var(--accent)' },
  '.cm-line': { padding: '0 16px 0 6px' },
  '.cm-gutters': { backgroundColor: 'transparent', color: 'var(--muted)', border: 'none', opacity: '0.75' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 8px 0 14px', minWidth: '2ch' },
  '&.cm-focused': { outline: 'none' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--text)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'var(--selection) !important' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-placeholder': { color: 'var(--muted)' },
  '.cm-matchingBracket': { backgroundColor: 'var(--soft)', outline: 'none' },
});
