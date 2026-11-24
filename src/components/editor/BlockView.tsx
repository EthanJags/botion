import { memo, useCallback, type ClipboardEvent, type MouseEvent } from 'react';
import { ChevronRight, GripVertical, Plus, MessageSquare } from 'lucide-react';
import type { Block, ID } from '../../lib/types';
import { useStore, setText, transact, makeBlock, getBlock, setSelected, insertAfter, pageOf, indexInParent } from '../../lib/store';
import { cx, plainText, sanitizeHtml } from '../../lib/utils';
import { saveFile, blockTypeForFile } from '../../lib/files';
import { EditableText } from './EditableText';
import { handleBlockKeyDown, handleAfterInput } from './keys';
import { focusBlock, getCaretRect, getCaretOffset } from './caret';
import { useEditorUI } from './editorState';
import { internalPayload, pasteTrees, markdownToSpecs, specsInsert, htmlToSpecs, htmlLooksMultiBlock } from './paste';
import { startBlockDrag } from './dnd';
import { CodeBlock } from './blocks/CodeBlock';
import { MediaBlock } from './blocks/MediaBlock';
import { EquationBlock } from './blocks/EquationBlock';
import { TableBlock } from './blocks/TableBlock';
import { PageLinkBlock, TocBlock, BreadcrumbBlock } from './blocks/MiscBlocks';
import { ColumnList } from './blocks/ColumnList';
import { IconView } from '../ui/PageIcon';
import { Database } from '../database/Database';
import { EmojiPopoverButton } from './EmojiPopoverButton';

const PLACEHOLDER: Record<string, string> = {
  text: "Write something, or press '/' for commands…",
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  todo: 'To-do',
  bulleted: 'List',
  numbered: 'List',
  toggle: 'Toggle',
  quote: 'Empty quote',
  callout: 'Type something…',
};

function toRoman(n: number) {
  const map: [number, string][] = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [v, s] of map) while (n >= v) (out += s), (n -= v);
  return out;
}
function listMarker(n: number, depth: number) {
  const k = depth % 3;
  if (k === 0) return n + '.';
  if (k === 1) return String.fromCharCode(96 + ((n - 1) % 26) + 1) + '.';
  return toRoman(n) + '.';
}
const BULLETS = ['•', '◦', '▪'];

export function BlockList({ ids, depth = 0, readOnly }: { ids: ID[]; depth?: number; readOnly?: boolean }) {
  const blocks = useStore((s) => s.blocks);
  let n = 0;
  return (
    <>
      {ids.map((id) => {
        const b = blocks[id];
        if (!b || b.trashed) return null;
        if (b.type === 'numbered') n++;
        else n = 0;
        return <BlockView key={id} id={id} number={n} depth={depth} readOnly={readOnly} />;
      })}
    </>
  );
}

export const BlockView = memo(function BlockView({ id, number, depth, readOnly }: { id: ID; number: number; depth: number; readOnly?: boolean }) {
  const b = useStore((s) => s.blocks[id]);
  const selected = useStore((s) => s.selected.includes(id));
  const commentCount = useStore((s) => {
    let c = 0;
    for (const k in s.comments) if (s.comments[k].blockId === id && !s.comments[k].threadId && !s.comments[k].resolved) c++;
    return c;
  });
  if (!b) return null;
  const color = b.props.color;
  const colorCls = color ? (color.endsWith('_bg') ? 'bg-' + color.slice(0, -3) : 'c-' + color) : '';

  return (
    <div
      className={cx('block', 'block-' + b.type, b.props.toggleable && 'block-toggleable', selected && 'selected', b.type !== 'callout' && colorCls, color?.endsWith('_bg') && 'has-bg')}
      data-block-id={id}
    >
      {!readOnly && b.type !== 'column_list' && b.type !== 'column' && <BlockHandle id={id} />}
      <BlockBody b={b} number={number} depth={depth} readOnly={readOnly} colorCls={colorCls} />
      {commentCount > 0 && (
        <button className="block-comment-count" onClick={(e) => openBlockComment(b, e.currentTarget.getBoundingClientRect())}>
          <MessageSquare size={14} /> {commentCount}
        </button>
      )}
    </div>
  );
});

export function openBlockComment(b: Block, rect: DOMRect, quote?: string) {
  const page = pageOf(b.id);
  if (!page) return;
  useEditorUI.setState({ commentFor: { blockId: b.id, pageId: page.id, quote, rect } });
}

function BlockHandle({ id }: { id: ID }) {
  return (
    <div className="block-handle" contentEditable={false}>
      <button
        className="handle-btn"
        title="Click to add below&#10;Alt-click to add a block above"
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          const b = getBlock(id);
          if (!b) return;
          const above = e.altKey;
          let nid: ID;
          const isEmptyText = b.type === 'text' && !plainText(b.text).trim() && !above;
          if (isEmptyText) nid = id;
          else
            transact((tx) => {
              const nb = makeBlock('text', { parent: b.parent, text: '' });
              tx.put(nb);
              tx.attach(nb.id, b.parent, indexInParent(id) + (above ? 0 : 1));
              nid = nb.id;
            });
          // type "/" to open the command menu
          setTimeout(() => {
            focusBlock(nid!, 'end');
            setTimeout(() => {
              document.execCommand('insertText', false, '/');
            }, 30);
          });
        }}
      >
        <Plus size={18} strokeWidth={1.6} />
      </button>
      <div
        className="handle-btn drag"
        draggable
        title="Drag to move&#10;Click to open menu"
        onDragStart={(e) => startBlockDrag(e, id)}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          const s = useStore.getState();
          if (!s.selected.includes(id)) setSelected([id]);
          useEditorUI.setState({ blockMenu: { blockId: id, anchor: e.currentTarget } });
        }}
      >
        <GripVertical size={16} strokeWidth={1.6} />
      </div>
    </div>
  );
}

function useTextHandlers(b: Block) {
  const onChange = useCallback((html: string) => setText(b.id, html), [b.id]);
  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLElement>) => handleBlockKeyDown(e, getBlock(b.id)!), [b.id]);
  const onAfterInput = useCallback((el: HTMLElement, e: InputEvent) => handleAfterInput(el, e, getBlock(b.id)!), [b.id]);
  const onPaste = useCallback((e: ClipboardEvent<HTMLDivElement>) => handlePaste(e, b.id), [b.id]);
  return { onChange, onKeyDown, onAfterInput, onPaste };
}

export async function handlePaste(e: ClipboardEvent<HTMLElement>, blockId: ID) {
  const b = getBlock(blockId);
  if (!b) return;
  const dt = e.clipboardData;
  const el = e.currentTarget as HTMLElement;
  // files (images from clipboard etc.)
  if (dt.files && dt.files.length) {
    e.preventDefault();
    const files = Array.from(dt.files);
    let after = blockId;
    for (const f of files) {
      const meta = await saveFile(f);
      after = insertAfter(after, { type: blockTypeForFile(f), props: { fileId: meta.id, name: meta.name, size: meta.size, mime: meta.type } });
    }
    return;
  }
  const internal = internalPayload(dt);
  const empty = !plainText(b.text).trim() && b.type === 'text' && !b.children.length;
  const insertSpecsHere = (fn: (parent: ID | null, idx: number) => ID[]) => {
    const idx = indexInParent(blockId) + (empty ? 0 : 1);
    const ids = fn(b.parent, idx);
    if (empty) transact((tx) => { tx.detach(blockId); tx.deleteTree(blockId); });
    const last = ids[ids.length - 1];
    if (last) focusBlock(last, 'end');
  };
  if (internal && internal.length) {
    e.preventDefault();
    // single text-ish block pasted into a non-empty block: insert as inline text
    if (internal.length === 1 && internal[0].length === 1 && ['text'].includes(internal[0][0].type) && !empty) {
      document.execCommand('insertHTML', false, internal[0][0].text);
      return;
    }
    insertSpecsHere((parent, idx) => pasteTrees(internal, parent, idx));
    return;
  }
  if (b.type === 'code') {
    e.preventDefault();
    document.execCommand('insertText', false, dt.getData('text/plain'));
    return;
  }
  const html = dt.getData('text/html');
  const text = dt.getData('text/plain');
  // URL pasted over a selection -> link
  const sel = window.getSelection();
  if (/^https?:\/\/\S+$/.test(text.trim()) && sel && !sel.isCollapsed) {
    e.preventDefault();
    document.execCommand('createLink', false, text.trim());
    el.querySelectorAll('a').forEach((a) => a.removeAttribute('style'));
    return;
  }
  if (html && htmlLooksMultiBlock(html)) {
    const specs = htmlToSpecs(html);
    if (specs.length > 1) {
      e.preventDefault();
      insertSpecsHere((parent, idx) => specsInsert(specs, parent, idx));
      return;
    }
    if (specs.length === 1 && specs[0].x) {
      e.preventDefault();
      document.execCommand('insertHTML', false, specs[0].x);
      return;
    }
  }
  if (text.includes('\n')) {
    const specs = markdownToSpecs(text);
    if (specs.length > 1 || (specs.length === 1 && specs[0].t !== 'text')) {
      e.preventDefault();
      insertSpecsHere((parent, idx) => specsInsert(specs, parent, idx));
      return;
    }
  }
  e.preventDefault();
  if (html && !htmlLooksMultiBlock(html)) document.execCommand('insertHTML', false, sanitizeHtml(html));
  else document.execCommand('insertText', false, text);
}

function TextBlock({ b, readOnly, className, placeholder }: { b: Block; readOnly?: boolean; className?: string; placeholder?: string }) {
  const h = useTextHandlers(b);
  const isHeading = b.type === 'h1' || b.type === 'h2' || b.type === 'h3';
  return (
    <EditableText
      id={b.id}
      html={b.text}
      className={className}
      placeholder={placeholder ?? PLACEHOLDER[b.type]}
      alwaysPlaceholder={isHeading}
      readOnly={readOnly}
      onChange={h.onChange}
      onKeyDown={h.onKeyDown}
      onAfterInput={h.onAfterInput}
      onPaste={h.onPaste}
      spellCheck={useStore.getState().settings.spellcheck}
    />
  );
}

function Children({ b, depth, readOnly }: { b: Block; depth: number; readOnly?: boolean }) {
  if (!b.children.length) return null;
  return (
    <div className="block-children">
      <BlockList ids={b.children} depth={depth + 1} readOnly={readOnly} />
    </div>
  );
}

function BlockBody({ b, number, depth, readOnly, colorCls }: { b: Block; number: number; depth: number; readOnly?: boolean; colorCls: string }) {
  switch (b.type) {
    case 'text':
      return (
        <>
          <div className="block-row">
            <TextBlock b={b} readOnly={readOnly} />
          </div>
          <Children b={b} depth={depth} readOnly={readOnly} />
        </>
      );
    case 'h1':
    case 'h2':
    case 'h3': {
      const open = !!b.props.open;
      return (
        <>
          <div className="block-row">
            {b.props.toggleable && <ToggleArrow b={b} />}
            <TextBlock b={b} readOnly={readOnly} className={'heading ' + b.type} />
          </div>
          {b.props.toggleable && open && (b.children.length ? <Children b={b} depth={depth} readOnly={readOnly} /> : <EmptyToggle b={b} readOnly={readOnly} />)}
        </>
      );
    }
    case 'todo':
      return (
        <>
          <div className={cx('block-row', b.props.checked && 'checked')}>
            <div className="block-prefix" contentEditable={false}>
              <button
                className={cx('todo-check', b.props.checked && 'on')}
                disabled={readOnly}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => transact((tx) => tx.setProps(b.id, { checked: !b.props.checked }))}
              >
                {b.props.checked && (
                  <svg viewBox="0 0 14 14" width="12" height="12">
                    <polygon fill="#fff" points="5.5 11.9993304 14 3.49933039 12.5 2 5.5 8.99933039 1.5 4.9968652 0 6.49933039" />
                  </svg>
                )}
              </button>
            </div>
            <TextBlock b={b} readOnly={readOnly} />
          </div>
          <Children b={b} depth={depth} readOnly={readOnly} />
        </>
      );
    case 'bulleted':
    case 'numbered':
      return (
        <>
          <div className="block-row">
            <div className="block-prefix list-marker" contentEditable={false}>
              {b.type === 'bulleted' ? <span className="bullet">{BULLETS[depth % 3]}</span> : <span className="number">{listMarker(number, listDepth(b))}</span>}
            </div>
            <TextBlock b={b} readOnly={readOnly} />
          </div>
          <Children b={b} depth={depth} readOnly={readOnly} />
        </>
      );
    case 'toggle':
      return (
        <>
          <div className="block-row">
            <ToggleArrow b={b} />
            <TextBlock b={b} readOnly={readOnly} />
          </div>
          {b.props.open && (b.children.length ? <Children b={b} depth={depth} readOnly={readOnly} /> : <EmptyToggle b={b} readOnly={readOnly} />)}
        </>
      );
    case 'quote':
      return (
        <div className="quote-wrap">
          <TextBlock b={b} readOnly={readOnly} />
          <Children b={b} depth={depth} readOnly={readOnly} />
        </div>
      );
    case 'callout': {
      return (
        <div className={cx('callout', colorCls || 'bg-gray')}>
          <div className="callout-icon" contentEditable={false}>
            <EmojiPopoverButton
              icon={b.props.icon}
              size={22}
              disabled={readOnly}
              onSelect={(icon) => transact((tx) => tx.setProps(b.id, { icon }))}
              onRemove={() => transact((tx) => tx.setProps(b.id, { icon: '' }))}
            />
          </div>
          <div className="callout-body">
            <TextBlock b={b} readOnly={readOnly} />
            <Children b={b} depth={depth} readOnly={readOnly} />
          </div>
        </div>
      );
    }
    case 'divider':
      return (
        <div className="divider-wrap" onClick={() => setSelected([b.id])}>
          <hr />
        </div>
      );
    case 'code':
      return <CodeBlock b={b} readOnly={readOnly} />;
    case 'image':
    case 'video':
    case 'audio':
    case 'file':
    case 'pdf':
    case 'bookmark':
    case 'embed':
      return <MediaBlock b={b} readOnly={readOnly} />;
    case 'equation':
      return <EquationBlock b={b} readOnly={readOnly} />;
    case 'table':
      return <TableBlock b={b} readOnly={readOnly} />;
    case 'column_list':
      return <ColumnList b={b} depth={depth} readOnly={readOnly} />;
    case 'column':
      return <BlockList ids={b.children} depth={depth} readOnly={readOnly} />;
    case 'page':
      return <PageLinkBlock pageId={b.id} />;
    case 'link_to_page':
      return <PageLinkBlock pageId={b.props.pageId!} link />;
    case 'database':
      return b.props.inline ? (
        <div className="db-root" contentEditable={false}>
          <Database blockId={b.id} inline />
        </div>
      ) : (
        <PageLinkBlock pageId={b.id} />
      );
    case 'toc':
      return <TocBlock b={b} />;
    case 'breadcrumb':
      return <BreadcrumbBlock b={b} />;
    default:
      return <div className="faint">Unsupported block: {b.type}</div>;
  }
}

function listDepth(b: Block) {
  let d = 0;
  let p = getBlock(b.parent);
  while (p && p.type === 'numbered') {
    d++;
    p = getBlock(p.parent);
  }
  return d;
}

function ToggleArrow({ b }: { b: Block }) {
  return (
    <div className="block-prefix toggle-prefix" contentEditable={false}>
      <button
        className={cx('toggle-arrow', b.props.open && 'open')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => transact((tx) => tx.setProps(b.id, { open: !b.props.open }), { history: false })}
      >
        <ChevronRight size={16} strokeWidth={2.2} />
      </button>
    </div>
  );
}

function EmptyToggle({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  return (
    <div
      className="empty-toggle"
      onClick={(e: MouseEvent) => {
        if (readOnly) return;
        e.stopPropagation();
        let nid = '';
        transact((tx) => {
          const nb = makeBlock('text', { parent: b.id });
          tx.put(nb);
          tx.attach(nb.id, b.id, 0);
          nid = nb.id;
        });
        focusBlock(nid, 'start');
      }}
    >
      {b.type === 'toggle' ? 'Empty toggle. Click or drop blocks inside.' : 'Empty toggle. Click or drop blocks inside.'}
    </div>
  );
}

export { IconView, getCaretRect, getCaretOffset };
