import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { Block, ID } from '../../../lib/types';
import { useStore, openPage, pageTitle, pageAncestors, pageOf } from '../../../lib/store';
import { cx, plainText } from '../../../lib/utils';
import { PageIcon } from '../../ui/PageIcon';
import { dropBlocksIntoPage, DRAG_MIME } from '../dnd';

export function PageLinkBlock({ pageId, link }: { pageId: ID; link?: boolean }) {
  const page = useStore((s) => s.blocks[pageId]);
  const [over, setOver] = useState(false);
  if (!page) return <div className="page-link missing">{link ? 'Page not found' : ''}</div>;
  return (
    <div
      className={cx('page-link', over && 'drop-over', page.trashed && 'trashed')}
      contentEditable={false}
      onClick={(e) => openPage(pageId, e)}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).includes(DRAG_MIME)) {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (dropBlocksIntoPage(e, pageId)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <span className="page-link-icon">
        <PageIcon page={page} size={19} />
        {link && <ArrowUpRight size={10} className="link-arrow" strokeWidth={3} />}
      </span>
      <span className="page-link-title">{pageTitle(page)}</span>
    </div>
  );
}

export function TocBlock({ b }: { b: Block }) {
  const page = useStore((s) => pageOf(b.id, s.blocks));
  const blocks = useStore((s) => s.blocks);
  const heads: Block[] = [];
  const visit = (ids: ID[]) => {
    for (const id of ids) {
      const c = blocks[id];
      if (!c || c.type === 'page' || c.type === 'database') continue;
      if (c.type === 'h1' || c.type === 'h2' || c.type === 'h3') heads.push(c);
      visit(c.children);
    }
  };
  if (page) visit(page.children);
  const color = b.props.color && !b.props.color.endsWith('_bg') ? 'c-' + b.props.color : '';
  return (
    <div className={'toc ' + color} contentEditable={false}>
      {heads.length === 0 && <div className="faint">Add headings to create a table of contents.</div>}
      {heads.map((h) => (
        <div
          key={h.id}
          className={'toc-item toc-' + h.type}
          onClick={() => {
            const el = document.querySelector<HTMLElement>(`[data-block-id="${h.id}"]`);
            el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            el?.classList.add('flash');
            setTimeout(() => el?.classList.remove('flash'), 1200);
          }}
        >
          {plainText(h.text) || 'Untitled'}
        </div>
      ))}
    </div>
  );
}

export function BreadcrumbBlock({ b }: { b: Block }) {
  const page = useStore((s) => pageOf(b.id, s.blocks));
  const chain = page ? pageAncestors(page.id) : [];
  return (
    <div className="breadcrumb-block" contentEditable={false}>
      {chain.map((p, i) => (
        <span key={p.id} className="row" style={{ gap: 4, display: 'inline-flex' }}>
          {i > 0 && <span className="faint">/</span>}
          <span className="crumb" onClick={(e) => openPage(p.id, e)}>
            <PageIcon page={p} size={16} /> {pageTitle(p)}
          </span>
        </span>
      ))}
    </div>
  );
}
