import { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Sigma } from 'lucide-react';
import type { Block } from '../../../lib/types';
import { updateProps } from '../../../lib/store';
import { Popover } from '../../ui/Popover';
import { autoOpen } from '../commands';

export function EquationBlock({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(b.props.expression || '');
  useEffect(() => {
    if (autoOpen.has(b.id)) {
      autoOpen.delete(b.id);
      setOpen(true);
    }
  }, [b.id]);
  const html = useMemo(() => {
    const expr = open ? draft : b.props.expression || '';
    if (!expr.trim()) return '';
    try {
      return katex.renderToString(expr, { displayMode: true, throwOnError: false });
    } catch (e: any) {
      return `<span class="eq-error">${e.message}</span>`;
    }
  }, [b.props.expression, draft, open]);
  return (
    <>
      <div
        ref={ref}
        className={'equation-block' + (open ? ' editing' : '')}
        onClick={() => {
          if (readOnly) return;
          setDraft(b.props.expression || '');
          setOpen(true);
        }}
      >
        {html ? (
          <div dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <div className="media-placeholder" style={{ margin: 0 }}>
            <Sigma size={20} strokeWidth={1.5} /> <span>Add a TeX equation</span>
          </div>
        )}
      </div>
      {open && ref.current && (
        <Popover anchor={ref.current} placement="bottom" onClose={() => { updateProps(b.id, { expression: draft }); setOpen(false); }}>
          <div className="equation-editor">
            <textarea
              autoFocus
              className="input mono"
              value={draft}
              placeholder="E = mc^2"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  updateProps(b.id, { expression: draft });
                  setOpen(false);
                }
              }}
            />
            <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
              <a className="faint small" href="https://katex.org/docs/supported.html" target="_blank" rel="noreferrer">
                Supported functions
              </a>
              <button className="btn btn-primary btn-sm" onClick={() => { updateProps(b.id, { expression: draft }); setOpen(false); }}>
                Done ↵
              </button>
            </div>
          </div>
        </Popover>
      )}
    </>
  );
}
