import { useMemo, useState, type ReactNode } from 'react';
import { ChevronRight, FileText, Search, Square, CheckSquare, X } from 'lucide-react';
import { closeModal, navigate, pageTitle, toast, useStore } from '../../lib/store';
import { TEMPLATES, TEMPLATE_CATEGORIES, applyTemplate, type Template } from '../../lib/templates';
import type { Spec } from '../../lib/spec';
import type { DbView, PropDef } from '../../lib/types';
import { cx, fuzzyMatch, plainText } from '../../lib/utils';
import { Modal } from '../ui/Popover';
import { VIEW_LABEL } from '../../lib/db';

function cellText(p: PropDef, v: any): ReactNode {
  if (v === undefined || v === null || v === '') return '';
  switch (p.type) {
    case 'select':
    case 'status': {
      const o = p.options?.find((x) => x.id === v);
      return o ? <span className={cx('tag', `tag-${o.color}`, p.type === 'status' && 'status')}>{o.name}</span> : '';
    }
    case 'multi_select':
      return (Array.isArray(v) ? v : []).map((id: string) => {
        const o = p.options?.find((x) => x.id === id);
        return o ? (
          <span key={id} className={cx('tag', `tag-${o.color}`)} style={{ marginRight: 4 }}>
            {o.name}
          </span>
        ) : null;
      });
    case 'checkbox':
      return v ? <CheckSquare size={14} className="tpl-check on" /> : <Square size={14} className="tpl-check" />;
    case 'date':
      return v?.start ? new Date(v.start + (v.start.length === 10 ? 'T00:00' : '')).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
    case 'person':
      return Array.isArray(v) && v.length ? '😀 You' : '';
    case 'number':
      return p.numberFormat === 'percent' ? `${Math.round(Number(v) * 100)}%` : String(v);
    default:
      return String(v);
  }
}

function DbPreview({ spec }: { spec: Spec }) {
  const p = spec.p || {};
  const schema = (p.schema || {}) as Record<string, PropDef>;
  const order = ((p.propOrder as string[]) || Object.keys(schema)).slice(0, 4);
  const views = (p.views || []) as DbView[];
  const rows = spec.c || [];
  return (
    <div className="tpl-db">
      <div className="tpl-db-views">
        {views.map((v, i) => (
          <span key={v.id} className={cx('tpl-db-view', i === 0 && 'active')}>
            {v.name || VIEW_LABEL[v.type]}
          </span>
        ))}
      </div>
      <div className="tpl-db-title">
        {p.icon && <span className="emoji">{p.icon}</span>} {plainText(spec.x || '') || 'Untitled'}
      </div>
      <table className="tpl-db-table">
        <thead>
          <tr>
            {order.map((id) => (
              <th key={id}>{schema[id]?.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 6).map((r, i) => (
            <tr key={i}>
              {order.map((id) => (
                <td key={id}>
                  {schema[id]?.type === 'title' ? (
                    <span className="tpl-db-rowtitle">
                      {r.p?.icon ? <span className="emoji">{r.p.icon}</span> : <FileText size={13} />} {plainText(r.x || '')}
                    </span>
                  ) : (
                    cellText(schema[id], r.p?.values?.[id])
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BlockPreview({ spec, num }: { spec: Spec; num?: number }) {
  const html = { __html: spec.x || '' };
  const kids = spec.c || [];
  const renderKids = () => <BlockList specs={kids} />;
  const color = spec.p?.color ? String(spec.p.color) : '';
  const bg = color.endsWith('_bg') ? `bg-${color.replace('_bg', '')}` : '';
  switch (spec.t) {
    case 'h1':
      return <h1 className="tpl-h1" dangerouslySetInnerHTML={html} />;
    case 'h2':
      return <h2 className="tpl-h2" dangerouslySetInnerHTML={html} />;
    case 'h3':
      return <h3 className="tpl-h3" dangerouslySetInnerHTML={html} />;
    case 'text':
      return spec.x ? <p className="tpl-p" dangerouslySetInnerHTML={html} /> : <p className="tpl-p tpl-empty">&nbsp;</p>;
    case 'todo':
      return (
        <div>
          <div className={cx('tpl-todo', spec.p?.checked && 'done')}>
            {spec.p?.checked ? <CheckSquare size={16} className="tpl-check on" /> : <Square size={16} className="tpl-check" />}
            <span dangerouslySetInnerHTML={spec.x ? html : { __html: '<span class="faint">To-do</span>' }} />
          </div>
          {kids.length > 0 && <div className="tpl-indent">{renderKids()}</div>}
        </div>
      );
    case 'bulleted':
    case 'numbered':
      return (
        <div>
          <div className="tpl-li">
            <span className="tpl-li-mark">{spec.t === 'bulleted' ? '•' : `${num ?? 1}.`}</span>
            <span dangerouslySetInnerHTML={spec.x ? html : { __html: '<span class="faint">List</span>' }} />
          </div>
          {kids.length > 0 && <div className="tpl-indent">{renderKids()}</div>}
        </div>
      );
    case 'toggle':
      return (
        <div>
          <div className="tpl-li">
            <ChevronRight size={14} className="tpl-li-mark" style={{ transform: spec.p?.open ? 'rotate(90deg)' : undefined }} />
            <span dangerouslySetInnerHTML={html} />
          </div>
          {spec.p?.open && kids.length > 0 && <div className="tpl-indent">{renderKids()}</div>}
        </div>
      );
    case 'quote':
      return <blockquote className="tpl-quote" dangerouslySetInnerHTML={spec.x ? html : { __html: '&nbsp;' }} />;
    case 'callout':
      return (
        <div className={cx('tpl-callout', bg || 'bg-gray')}>
          <span className="emoji">{spec.p?.icon || '💡'}</span>
          <div className="grow">
            <div dangerouslySetInnerHTML={html} />
            {kids.length > 0 && renderKids()}
          </div>
        </div>
      );
    case 'divider':
      return <hr className="tpl-hr" />;
    case 'code':
      return <pre className="tpl-code">{spec.x}</pre>;
    case 'column_list':
      return (
        <div className="tpl-cols">
          {kids.map((c, i) => (
            <div key={i} className="tpl-col" style={{ flex: c.p?.ratio ?? 1 }}>
              <BlockList specs={c.c || []} />
            </div>
          ))}
        </div>
      );
    case 'table':
      return (
        <table className="tpl-table">
          <tbody>
            {(spec.p?.rows || []).map((r: string[], i: number) => (
              <tr key={i} className={i === 0 && spec.p?.headerRow ? 'head' : ''}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'page':
      return (
        <div className="tpl-subpage">
          {spec.p?.icon ? <span className="emoji">{spec.p.icon}</span> : <FileText size={16} />}
          <span>{plainText(spec.x || '') || 'Untitled'}</span>
        </div>
      );
    case 'database':
      return <DbPreview spec={spec} />;
    case 'bookmark':
      return <div className="tpl-bookmark">{spec.p?.url}</div>;
    default:
      return spec.x ? <p className="tpl-p" dangerouslySetInnerHTML={html} /> : null;
  }
}

function BlockList({ specs }: { specs: Spec[] }) {
  let n = 0;
  return (
    <>
      {specs.map((s, i) => {
        n = s.t === 'numbered' ? n + 1 : 0;
        return <BlockPreview key={i} spec={s} num={n} />;
      })}
    </>
  );
}

function coverStyle(cover?: string) {
  if (!cover) return undefined;
  if (cover.startsWith('color:')) return { background: cover.slice(6) };
  return { backgroundImage: `url(${cover})`, backgroundSize: 'cover', backgroundPosition: 'center' };
}

export function TemplatesModal({ parent }: { parent: string | null }) {
  const blocks = useStore((s) => s.blocks);
  const [sel, setSel] = useState<Template>(TEMPLATES[0]);
  const [q, setQ] = useState('');
  const spec = useMemo(() => sel.build(), [sel]);

  const visible = TEMPLATES.filter((t) => !q || fuzzyMatch(q, `${t.name} ${t.category} ${t.description}`));

  const use = () => {
    const id = applyTemplate(sel, parent);
    closeModal();
    navigate(id);
    toast(`Created "${sel.name}" from template${parent && blocks[parent] ? ` in ${pageTitle(blocks[parent])}` : ''}`);
  };

  return (
    <Modal onClose={closeModal} className="tpl-modal" width={1040}>
      <div className="tpl-layout">
        <aside className="tpl-side">
          <div className="tpl-side-head">Templates</div>
          <div className="tpl-search">
            <Search size={13} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search templates" autoFocus />
          </div>
          <div className="tpl-side-list">
            {TEMPLATE_CATEGORIES.map((cat) => {
              const items = visible.filter((t) => t.category === cat);
              if (!items.length) return null;
              return (
                <div key={cat}>
                  <div className="tpl-cat">{cat}</div>
                  {items.map((t) => (
                    <button key={t.id} className={cx('tpl-item', sel.id === t.id && 'active')} onClick={() => setSel(t)} onDoubleClick={use}>
                      <span className="emoji">{t.icon}</span>
                      <span className="ellipsis">{t.name}</span>
                    </button>
                  ))}
                </div>
              );
            })}
            {visible.length === 0 && <div className="faint" style={{ padding: '8px 12px' }}>No templates found</div>}
          </div>
        </aside>
        <div className="tpl-main">
          <div className="tpl-main-head">
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="tpl-main-title">
                <span className="emoji">{sel.icon}</span> {sel.name}
              </div>
              <div className="tpl-main-desc ellipsis">{sel.description}</div>
            </div>
            <button className="btn btn-primary" onClick={use}>
              Use this template
            </button>
            <button className="icon-btn" onClick={closeModal} title="Close">
              <X size={18} />
            </button>
          </div>
          <div className="tpl-preview-scroll">
            <div className="tpl-preview">
              {spec.p?.cover ? <div className="tpl-cover" style={coverStyle(spec.p.cover)} /> : <div style={{ height: 40 }} />}
              <div className="tpl-page">
                {spec.p?.icon && <div className={cx('tpl-icon emoji', spec.p?.cover && 'over')}>{spec.p.icon}</div>}
                <div className="tpl-title">{plainText(spec.x || '')}</div>
                <BlockList specs={spec.c || []} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
