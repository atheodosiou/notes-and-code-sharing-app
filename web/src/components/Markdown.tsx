import ReactMarkdown from 'react-markdown';
import rehypeSanitize from 'rehype-sanitize';
import remarkGfm from 'remark-gfm';
import { languageFromFence } from '../lib/codemirror';
import { CodeBlock } from './CodeBlock';

/** Renders a note. HTML inside the Markdown is removed, so nothing can run. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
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
    </div>
  );
}
