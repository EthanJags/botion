import { useMemo, useState, useCallback } from 'react';
import Prism from 'prismjs';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-markdown';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-java';
import 'prismjs/components/prism-c';
import 'prismjs/components/prism-cpp';
import 'prismjs/components/prism-go';
import 'prismjs/components/prism-rust';
import 'prismjs/components/prism-yaml';
import 'prismjs/components/prism-ruby';
import 'prismjs/components/prism-swift';
import 'prismjs/components/prism-kotlin';
import 'prismjs/components/prism-csharp';
import 'prismjs/components/prism-markup-templating';
import 'prismjs/components/prism-php';
import { Copy, Check, ChevronDown, WrapText } from 'lucide-react';
import type { Block } from '../../../lib/types';
import { setText, updateProps, getBlock } from '../../../lib/store';
import { EditableText } from '../EditableText';
import { Menu } from '../../ui/Menu';
import { handleBlockKeyDown, handleAfterInput } from '../keys';

export const LANGUAGES = [
  'plain text', 'bash', 'c', 'c#', 'c++', 'css', 'go', 'html', 'java', 'javascript', 'json', 'kotlin', 'markdown',
  'php', 'python', 'ruby', 'rust', 'sql', 'swift', 'typescript', 'tsx', 'jsx', 'xml', 'yaml', 'shell', 'mermaid',
];
const PRISM_LANG: Record<string, string> = {
  javascript: 'javascript', typescript: 'typescript', tsx: 'tsx', jsx: 'jsx', python: 'python', bash: 'bash', shell: 'bash',
  json: 'json', css: 'css', html: 'markup', xml: 'markup', markdown: 'markdown', sql: 'sql', java: 'java', c: 'c', 'c++': 'cpp',
  go: 'go', rust: 'rust', yaml: 'yaml', ruby: 'ruby', swift: 'swift', kotlin: 'kotlin', 'c#': 'csharp', php: 'php',
};

export function CodeBlock({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [copied, setCopied] = useState(false);
  const lang = b.props.language || 'plain text';
  const highlighted = useMemo(() => {
    const g = PRISM_LANG[lang];
    if (!g || !Prism.languages[g]) return null;
    try {
      return Prism.highlight(b.text || '', Prism.languages[g], g);
    } catch {
      return null;
    }
  }, [b.text, lang]);
  const onChange = useCallback((t: string) => setText(b.id, t), [b.id]);

  return (
    <div className="code-block">
      <div className="code-toolbar" contentEditable={false}>
        <button className="code-lang" onClick={(e) => setMenu(e.currentTarget)} disabled={readOnly}>
          {lang[0].toUpperCase() + lang.slice(1)} <ChevronDown size={12} />
        </button>
        <div className="grow" />
        <button className="code-action" title="Wrap code" onClick={() => updateProps(b.id, { wrap: !b.props.wrap })}>
          <WrapText size={14} />
        </button>
        <button
          className="code-action"
          onClick={() => {
            navigator.clipboard.writeText(b.text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className={'code-body' + (b.props.wrap ? ' wrap' : '')}>
        {!focused && highlighted !== null && b.text ? (
          <pre
            className="code-highlight"
            tabIndex={0}
            data-editable-for={b.id}
            onFocus={() => setFocused(true)}
            onMouseDown={() => setFocused(true)}
            onClick={() => setFocused(true)}
            dangerouslySetInnerHTML={{ __html: highlighted + '\n' }}
          />
        ) : (
          <EditableText
            id={b.id}
            html={b.text}
            plain
            className="code-edit"
            placeholder=" "
            readOnly={readOnly}
            spellCheck={false}
            onChange={onChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => handleBlockKeyDown(e, getBlock(b.id)!)}
            onAfterInput={(el, e) => handleAfterInput(el, e, getBlock(b.id)!)}
          />
        )}
      </div>
      {focused && <AutoFocus id={b.id} />}
      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          search
          placeholder="Search for a language…"
          width={220}
          items={LANGUAGES.map((l) => ({ label: l[0].toUpperCase() + l.slice(1), checked: l === lang, onClick: () => updateProps(b.id, { language: l }) }))}
        />
      )}
    </div>
  );
}

function AutoFocus({ id }: { id: string }) {
  // when switching from highlighted view to editing view, focus the editable
  useMemo(() => {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-editable-for="${id}"]`);
      if (el && document.activeElement !== el && !el.contains(document.activeElement)) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount && el.contains(sel.anchorNode)) return;
        el.focus();
      }
    });
  }, [id]);
  return null;
}
