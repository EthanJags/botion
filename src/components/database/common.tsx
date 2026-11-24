import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Copy, Link2, Maximize2, PanelRight, Trash2, Pencil } from 'lucide-react';
import { Menu } from '../ui/Menu';
import { PageIcon } from '../ui/PageIcon';
import { deleteBlocks, duplicateBlocks, navigate, openPage, pageTitle, toast, useStore } from '../../lib/store';
import type { Block, DbView, ID, PropDef } from '../../lib/types';
import { TITLE_PROP } from '../../lib/db';
import { cx, escapeHtml, plainText } from '../../lib/utils';
import { useResolvedSrc } from '../../lib/files';
import { visibleProps, type QueryCtx } from '../../lib/dbquery';
import { PropValue, valueIsEmpty } from './PropertyValue';
import { setText } from '../../lib/store';

/** Inline title editor used by table cells, board cards, list rows. */
export function TitleInput({ row, onDone, placeholder = 'Untitled', className }: { row: Block; onDone: (e?: 'enter' | 'escape' | 'blur') => void; placeholder?: string; className?: string }) {
  const [v, setV] = useState(() => plainText(row.text));
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <input
      ref={ref}
      className={cx('db-title-edit', className)}
      value={v}
      placeholder={placeholder}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onChange={(e) => {
        setV(e.target.value);
        setText(row.id, escapeHtml(e.target.value));
      }}
      onBlur={() => onDone('blur')}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onDone('enter');
        if (e.key === 'Escape') onDone('escape');
      }}
    />
  );
}

export function RowTitle({ row, showIcon = true, iconSize = 18 }: { row: Block; showIcon?: boolean; iconSize?: number }) {
  const t = plainText(row.text).trim();
  return (
    <>
      {showIcon && row.props.icon && (
        <span className="db-row-icon">
          <PageIcon page={row} size={iconSize} />
        </span>
      )}
      <span className={cx('db-row-title', !t && 'untitled')}>{t || 'Untitled'}</span>
    </>
  );
}

/** Visible, non-empty properties of a row for cards / list items (title excluded). */
export function cardProps(db: Block, view: DbView, row: Block, ctx: QueryCtx): PropDef[] {
  return visibleProps(db, view).filter((p) => p.id !== TITLE_PROP && !view.hidden.includes(p.id) && !valueIsEmpty(row, p, ctx));
}

export function CardProps({ db, view, row, ctx, inline = false }: { db: Block; view: DbView; row: Block; ctx: QueryCtx; inline?: boolean }) {
  const props = cardProps(db, view, row, ctx);
  if (!props.length) return null;
  return (
    <div className={inline ? 'db-inline-props' : 'db-card-props'}>
      {props.map((p) => (
        <div key={p.id} className={cx('db-card-prop', 'db-type-' + p.type)} title={p.name}>
          <PropValue row={row} prop={p} ctx={ctx} compact />
        </div>
      ))}
    </div>
  );
}

export function RowMenu({ row, anchor, onClose, onRename }: { row: Block; anchor: HTMLElement | DOMRect | { x: number; y: number }; onClose: () => void; onRename?: () => void }) {
  const mode = useStore.getState().settings.openPagesIn;
  return (
    <Menu
      anchor={anchor}
      onClose={onClose}
      width={240}
      items={[
        {
          label: mode === 'full' ? 'Open' : mode === 'side' ? 'Open in side peek' : 'Open in center peek',
          icon: mode === 'full' ? <Maximize2 /> : <PanelRight />,
          onClick: () => openPage(row.id, undefined, true),
        },
        { label: 'Open as full page', icon: <ArrowUpRight />, onClick: () => navigate(row.id) },
        ...(onRename ? [{ label: 'Rename', icon: <Pencil />, onClick: onRename }] : []),
        { divider: true, label: '' },
        {
          label: 'Copy link',
          icon: <Link2 />,
          onClick: () => {
            navigator.clipboard?.writeText(`${location.origin}${location.pathname}#/${row.id}`);
            toast('Copied link to clipboard');
          },
        },
        { label: 'Duplicate', icon: <Copy />, shortcut: '⌘D', onClick: () => duplicateBlocks([row.id]) },
        {
          label: 'Delete',
          icon: <Trash2 />,
          danger: true,
          onClick: () => {
            deleteBlocks([row.id]);
            toast(`Moved "${pageTitle(row)}" to Trash`);
          },
        },
      ]}
    />
  );
}

// ---------------------------------------------------------------------------
// Card preview (gallery / board)
// ---------------------------------------------------------------------------

function previewKey(row: Block, blocks: Record<ID, Block>, mode: DbView['cardCover']): string {
  if (mode === 'cover') return row.props.cover ? 'cover:' + row.props.cover : '';
  if (mode !== 'content') return '';
  // first image in the page content (searching nested blocks a little)
  const queue = [...row.children];
  let guard = 0;
  const lines: string[] = [];
  while (queue.length && guard++ < 60) {
    const b = blocks[queue.shift()!];
    if (!b) continue;
    if (b.type === 'image' && (b.props.fileId || b.props.url)) return 'img:' + (b.props.fileId ? 'file:' + b.props.fileId : b.props.url);
    if (b.type === 'page' || b.type === 'database') continue;
    if (lines.length < 8) {
      const t = plainText(b.text).trim();
      if (t) lines.push((b.type === 'todo' ? (b.props.checked ? '☑ ' : '☐ ') : b.type === 'bulleted' ? '• ' : '') + t);
      else if (b.type === 'divider') lines.push('—');
    }
    if (b.type !== 'column_list' && b.type !== 'column' && b.type !== 'toggle') continue;
    queue.push(...b.children);
  }
  if (lines.length) return 'txt:' + lines.join('\n');
  return row.props.cover ? 'cover:' + row.props.cover : '';
}

function CoverImage({ src, y }: { src: string; y?: number }) {
  const url = useResolvedSrc(src);
  if (!url) return <div className="db-card-cover-empty" />;
  return <img src={url} alt="" style={{ objectPosition: `center ${y ?? 50}%` }} />;
}

export function CardPreview({ row, mode, className }: { row: Block; mode: DbView['cardCover']; className?: string }) {
  const key = useStore((s) => previewKey(row, s.blocks, mode));
  if (!mode || mode === 'none') return null;
  if (!key) return <div className={cx('db-card-preview', 'empty', className)} />;
  if (key.startsWith('cover:')) {
    const c = key.slice(6);
    if (c.startsWith('color:')) return <div className={cx('db-card-preview', className)} style={{ background: c.slice(6) }} />;
    return (
      <div className={cx('db-card-preview', className)}>
        <CoverImage src={c} y={row.props.coverY} />
      </div>
    );
  }
  if (key.startsWith('img:'))
    return (
      <div className={cx('db-card-preview', className)}>
        <CoverImage src={key.slice(4)} />
      </div>
    );
  return (
    <div className={cx('db-card-preview', 'text', className)}>
      <div className="db-card-preview-text">
        {key
          .slice(4)
          .split('\n')
          .map((l, i) => (
            <div key={i}>{l}</div>
          ))}
      </div>
    </div>
  );
}

/** Native DnD helpers shared by views. */
export const ROW_MIME = 'application/x-notion-db-row';
export function setRowDrag(e: React.DragEvent, rowId: ID, dbId: ID) {
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData(ROW_MIME, JSON.stringify({ rowId, dbId }));
  e.dataTransfer.setData('text/plain', '');
}
export function hasRowDrag(e: React.DragEvent) {
  return Array.from(e.dataTransfer.types).includes(ROW_MIME);
}
export function getRowDrag(e: React.DragEvent): { rowId: ID; dbId: ID } | null {
  try {
    return JSON.parse(e.dataTransfer.getData(ROW_MIME));
  } catch {
    return null;
  }
}
