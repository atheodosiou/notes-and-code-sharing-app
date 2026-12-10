import { useEffect, useRef } from 'react';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  keymap,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { baseTheme, highlight, loadLanguage } from '../lib/codemirror';
import { editorPrefs } from '../lib/editorPrefs';
import { getPrefs, usePrefs } from '../lib/prefs';

interface EditorProps {
  value: string;
  onChange: (v: string) => void;
  language: string;
  /** "markdown" for the text field, otherwise a code language name. */
  mode?: 'code' | 'markdown';
  placeholder?: string;
  ariaLabel: string;
  minHeight?: number;
  autoFocus?: boolean;
}

/** Editable CodeMirror. Tab indents; Esc then Tab moves focus on, as CodeMirror recommends. */
export function CodeEditor({ value, onChange, language, mode = 'code', placeholder, ariaLabel, minHeight = 160, autoFocus }: EditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const lang = useRef(new Compartment());
  const user = useRef(new Compartment());
  const prefs = usePrefs();
  const kind = mode === 'code' ? 'code' : 'text';
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          user.current.of(editorPrefs(getPrefs(), kind)),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          highlightActiveLine(),
          keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
          mode === 'markdown' ? markdown() : lang.current.of([]),
          highlight,
          baseTheme,
          EditorView.theme({ '.cm-content, .cm-gutter': { minHeight: `${minHeight}px` } }),
          placeholder ? cmPlaceholder(placeholder) : [],
          EditorView.contentAttributes.of({ 'aria-label': ariaLabel, spellcheck: mode === 'markdown' ? 'true' : 'false' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    if (autoFocus) v.focus();
    return () => v.destroy();
    // The editor is created once; value changes from outside are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Outside changes (e.g. "Keep Home PC's" after a conflict) replace the text.
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    if (mode !== 'code') return;
    let alive = true;
    void loadLanguage(language).then((support) => {
      if (alive && view.current) view.current.dispatch({ effects: lang.current.reconfigure(support ?? []) });
    });
    return () => {
      alive = false;
    };
  }, [language, mode]);

  useEffect(() => {
    view.current?.dispatch({ effects: user.current.reconfigure(editorPrefs(prefs, kind)) });
  }, [prefs, kind]);

  return <div ref={host} className={mode === 'code' ? 'cm-host' : 'cm-host cm-host--text'} />;
}

/** Read-only highlighted code. Selectable, no caret. */
export function CodeView({ code, language }: { code: string; language: string }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const lang = useRef(new Compartment());
  const user = useRef(new Compartment());
  const prefs = usePrefs();

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: code,
        extensions: [
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          user.current.of(editorPrefs(getPrefs(), 'view')),
          drawSelection(),
          lang.current.of([]),
          highlight,
          baseTheme,
          EditorView.contentAttributes.of({ 'aria-label': 'Code', tabindex: '0' }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== code) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: code } });
  }, [code]);

  useEffect(() => {
    let alive = true;
    void loadLanguage(language).then((support) => {
      if (alive && view.current) view.current.dispatch({ effects: lang.current.reconfigure(support ?? []) });
    });
    return () => {
      alive = false;
    };
  }, [language]);

  useEffect(() => {
    view.current?.dispatch({ effects: user.current.reconfigure(editorPrefs(prefs, 'view')) });
  }, [prefs]);

  return <div ref={host} className="cm-host cm-host--view" />;
}
