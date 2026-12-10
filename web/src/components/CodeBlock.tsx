import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyText } from '../lib/clipboard';
import { langLabel } from '../lib/codemirror';
import { CodeView } from './CodeMirror';
import { useToast } from './Toaster';

/** Code with a header (language · file name) and a Copy button. */
export function CodeBlock({ code, language, filename }: { code: string; language: string; filename?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  const label = [langLabel(language), filename].filter(Boolean).join(' · ');

  const copy = async () => {
    const ok = await copyText(code);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } else toast('Copy did not work in this browser', { icon: 'none' });
  };

  return (
    <div className="codeblock">
      <div className="codeblock__bar">
        <span className="codeblock__label">{label}</span>
        <button className={copied ? 'btn btn--xs btn--copied' : 'btn btn--xs'} onClick={copy} aria-label={copied ? 'Copied' : `Copy ${label}`}>
          {copied ? <Check size={14} strokeWidth={2.4} aria-hidden /> : <Copy size={14} aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <CodeView code={code} language={language} />
    </div>
  );
}
