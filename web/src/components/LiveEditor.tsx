import { useEffect, useRef } from 'react';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, drawSelection, keymap } from '@codemirror/view';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import * as Y from 'yjs';
import { LIMITS } from '@notes/shared';
import { baseTheme, highlight, loadLanguage } from '../lib/codemirror';
import { editorPrefs } from '../lib/editorPrefs';
import type { LiveDoc, Peer } from '../lib/live';
import { getPrefs, usePrefs } from '../lib/prefs';

const peerTheme = EditorView.theme({
  // Names stay visible, so you can tell who is where without hovering.
  '.cm-ySelectionInfo': { opacity: '1', color: 'var(--bg)', fontFamily: 'var(--sans)', fontWeight: '600', borderRadius: '4px 4px 4px 0', padding: '0 5px' },
  '.cm-content': { paddingTop: '20px' },
});

const editing = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

/** The shared editor: everyone's typing and cursors. */
export function LiveEditor({ live, language, readOnly }: { live: LiveDoc; language: string; readOnly: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const lang = useRef(new Compartment());
  const access = useRef(new Compartment());
  const user = useRef(new Compartment());
  const prefs = usePrefs();

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: live.text.toString(),
        extensions: [
          user.current.of(editorPrefs(getPrefs(), 'code')),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          // Undo only takes back your own typing, not what others wrote.
          yCollab(live.text, live.awareness, { undoManager: new Y.UndoManager(live.text) }),
          keymap.of([...yUndoManagerKeymap, indentWithTab, ...defaultKeymap]),
          EditorState.changeFilter.of((tr) => !tr.docChanged || !tr.isUserEvent('input') || tr.newDoc.length <= LIMITS.code),
          lang.current.of([]),
          access.current.of(editing(true)),
          highlight,
          baseTheme,
          peerTheme,
          EditorView.contentAttributes.of({ 'aria-label': 'Shared code', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', tabindex: '0' }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
  }, [live.text, live.awareness]);

  useEffect(() => {
    view.current?.dispatch({ effects: access.current.reconfigure(editing(readOnly)) });
  }, [readOnly, live.text]);

  useEffect(() => {
    let alive = true;
    void loadLanguage(language).then((support) => {
      if (alive) view.current?.dispatch({ effects: lang.current.reconfigure(support ?? []) });
    });
    return () => {
      alive = false;
    };
  }, [language, live.text]);

  useEffect(() => {
    view.current?.dispatch({ effects: user.current.reconfigure(editorPrefs(prefs, 'code')) });
  }, [prefs, live.text]);

  return <div ref={host} className="cm-host live__editor" />;
}

export function Peers({ peers }: { peers: Peer[] }) {
  return (
    <ul className="peers" aria-label="Also here">
      {peers.map((p) => (
        <li key={p.clientId} className="peer">
          <span className="peer__dot" style={{ background: p.color }} aria-hidden />
          {p.name}
        </li>
      ))}
    </ul>
  );
}
