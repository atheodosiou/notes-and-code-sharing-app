import { indentUnit } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, highlightActiveLineGutter, lineNumbers } from '@codemirror/view';
import type { Settings } from '@notes/shared';

/** What the editor settings mean to CodeMirror. */
export const editorPrefs = (p: Settings, kind: 'code' | 'text' | 'view'): Extension => [
  kind === 'code' && p.lineNumbers ? [lineNumbers(), highlightActiveLineGutter()] : [],
  kind === 'text' || p.wrap ? EditorView.lineWrapping : [],
  indentUnit.of(' '.repeat(p.tabSize)),
  EditorState.tabSize.of(p.tabSize),
];
