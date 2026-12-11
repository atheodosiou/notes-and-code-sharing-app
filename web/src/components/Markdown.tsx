import { createContext, useContext } from 'react';
import ReactMarkdown from 'react-markdown';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { languageFromFence } from '../lib/codemirror';
import { CodeBlock } from './CodeBlock';

/** The line of the source that the task around a checkbox starts on. */
const TaskLine = createContext<number | null>(null);
const Toggle = createContext<((line: number) => void) | null>(null);

/** Ticks or unticks the task on one line (counted from 1). */
export function toggleTask(text: string, line: number): string {
  const lines = text.split('\n');
  lines[line - 1] = lines[line - 1]!.replace(/\[([ xX])\]/, (_, mark: string) => (mark === ' ' ? '[x]' : '[ ]'));
  return lines.join('\n');
}

function TaskBox({ checked }: { checked: boolean }) {
  const line = useContext(TaskLine);
  const toggle = useContext(Toggle);
  return <input type="checkbox" checked={checked} disabled={!toggle || line === null} onChange={() => toggle!(line!)} />;
}

/**
 * Renders a note. HTML inside the Markdown is removed, so nothing can run.
 * With onChange, task checkboxes can be ticked.
 */
export function Markdown({ text, onChange }: { text: string; onChange?: (text: string) => void }) {
  return (
    <div className="md">
      <Toggle.Provider value={onChange ? (line) => onChange(toggleTask(text, line)) : null}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          li: ({ node, children, ...props }) => (
            <li {...props}>
              <TaskLine.Provider value={node?.position?.start.line ?? null}>{children}</TaskLine.Provider>
            </li>
          ),
          input: ({ checked }) => <TaskBox checked={!!checked} />,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          ),
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const text = String(children ?? '');
            const fence = /language-([\w+#.-]+)/.exec(className ?? '')?.[1];
            // A fenced block (has a language, or spans lines) gets the full code block.
            if (fence || text.includes('\n')) {
              return <CodeBlock code={text.replace(/\n$/, '')} language={languageFromFence(fence ?? '')} />;
            }
            return <code className="ic">{children}</code>;
          },
        }}
      >
        {text}
      </ReactMarkdown>
      </Toggle.Provider>
    </div>
  );
}
