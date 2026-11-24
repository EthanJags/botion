import { useEffect, useRef, useState } from 'react';
import type { ID } from '../../lib/types';
import {
  useStore, getBlock, setSelected, deleteBlocks, duplicateBlocks, indentBlocks, outdentBlocks, transact, makeBlock,
  pageOf, moveBlocks, openModal, setType,
} from '../../lib/store';
import { plainText } from '../../lib/utils';
import { BlockList } from './BlockView';
import { focusBlock } from './caret';
import { copyBlocks, internalPayload, pasteTrees, markdownToSpecs, specsInsert } from './paste';
import { onEditorDragOver, onEditorDrop, hideIndicator, endBlockDrag } from './dnd';
import { useEditorUI } from './editorState';
import { DIGIT_TURN_INTO } from './commands';

function domOrdered(ids: ID[]) {
  const all = Array.from(document.querySelectorAll<HTMLElement>('[data-block-id]')).map((e) => e.dataset.blockId!);
  return [...ids].sort((a, b) => all.indexOf(a) - all.indexOf(b));
}

/** Siblings list for keyboard navigation of selected blocks (visual order, top-level + nested) */
function visualBlocks(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]'))
    .filter((e) => !e.closest('.db-root') || e.classList.contains('block-database'))
    .filter((e) => {
      const t = getBlock(e.dataset.blockId)?.type;
      return t !== 'column' && t !== 'column_list';
    })
    .map((e) => e.dataset.blockId!);
}

/** Selectable block element under a point (x is clamped into the text column so the margins count too). */
function blockAtPoint(root: HTMLElement, x: number, y: number): ID | null {
  const r = root.getBoundingClientRect();
  const cx = Math.min(Math.max(x, r.left + 2), r.right - 2);
  let el = (document.elementFromPoint(cx, y) as HTMLElement | null)?.closest('[data-block-id]') as HTMLElement | null;
  while (el && root.contains(el)) {
    const b = getBlock(el.dataset.blockId);
    if (el.closest('.db-root') && !el.classList.contains('block-database')) {
      el = el.parentElement?.closest('[data-block-id]') as HTMLElement | null;
      continue;
    }
    if (b && b.type !== 'column' && b.type !== 'column_list' && b.type !== 'page') return b.id;
    el = el.parentElement?.closest('[data-block-id]') as HTMLElement | null;
  }
  // between blocks: take the nearest block by height
  let best: ID | null = null;
  let bestDist = 12;
  for (const id of visualBlocks(root)) {
    const r = rowRect(root.querySelector<HTMLElement>(`[data-block-id="${id}"]`));
    if (!r) continue;
    const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (d <= bestDist) {
      best = id;
      bestDist = d;
    }
  }
  return best;
}

/** The block's own line(s), without its children. */
function rowRect(el: HTMLElement | null) {
  if (!el) return null;
  return (el.querySelector(':scope > .block-row, :scope > :not(.block-handle):not(.block-children)') || el).getBoundingClientRect();
}

/** Drop blocks whose ancestor is also in the list (moving/deleting the parent covers them). */
function topmost(ids: ID[]) {
  const set = new Set(ids);
  return ids.filter((id) => {
    let p = getBlock(id)?.parent;
    while (p) {
      if (set.has(p)) return false;
      p = getBlock(p)?.parent ?? null;
    }
    return true;
  });
}

/** Every block from a to b in reading order. */
function blockRange(root: HTMLElement, a: ID, b: ID): ID[] {
  const vis = visualBlocks(root);
  let i = vis.indexOf(a), j = vis.indexOf(b);
  if (i < 0 || j < 0) return [b];
  if (i > j) [i, j] = [j, i];
  return topmost(vis.slice(i, j + 1));
}

function autoScroll(root: HTMLElement, y: number) {
  const scroller = root.closest('.page-scroller') as HTMLElement | null;
  if (!scroller) return;
  const sr = scroller.getBoundingClientRect();
  if (y > sr.bottom - 40) scroller.scrollTop += 12;
  if (y < sr.top + 40) scroller.scrollTop -= 12;
}

/** Text drag that leaves its block becomes a block selection (like Notion). */
function startCrossBlockDrag(root: HTMLElement, anchor: ID) {
  let blockMode = false;
  const move = (ev: MouseEvent) => {
    const over = blockAtPoint(root, ev.clientX, ev.clientY);
    if (!over) return;
    if (!blockMode && over === anchor) return;
    if (!blockMode) {
      blockMode = true;
      document.body.classList.add('block-selecting');
      (document.activeElement as HTMLElement)?.blur?.();
    }
    window.getSelection()?.removeAllRanges();
    setSelected(blockRange(root, anchor, over));
    autoScroll(root, ev.clientY);
  };
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    document.body.classList.remove('block-selecting');
    if (blockMode) window.getSelection()?.removeAllRanges();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

type Box = { x0: number; y0: number; x1: number; y1: number };
let showMarquee: ((b: Box | null) => void) | null = null;

/** Drag a selection box from empty space (inside the page or in its side margins). */
export function startMarquee(root: HTMLElement, x0: number, y0: number, fromMargin = false) {
  let started = false;
  const scroller = root.closest('.page-scroller') as HTMLElement | null;
  const sTop0 = scroller?.scrollTop || 0;
  const move = (ev: MouseEvent) => {
    if (!started && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
    if (!started) {
      started = true;
      (document.activeElement as HTMLElement)?.blur?.();
      document.body.classList.add('block-selecting');
    }
    window.getSelection()?.removeAllRanges();
    const dy = (scroller?.scrollTop || 0) - sTop0;
    const box = { x0, y0: y0 - dy, x1: ev.clientX, y1: ev.clientY };
    showMarquee?.(box);
    const left = Math.min(box.x0, box.x1), right = Math.max(box.x0, box.x1), top = Math.min(box.y0, box.y1), bottom = Math.max(box.y0, box.y1);
    const hits: ID[] = [];
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]'))) {
      if (el.parentElement?.closest('.db-root')) continue;
      const b = getBlock(el.dataset.blockId);
      if (!b || b.type === 'column' || b.type === 'column_list') continue;
      const r = rowRect(el)!;
      // a box dragged in from the side margin selects every line it crosses vertically
      if ((fromMargin || (r.right > left && r.left < right)) && r.bottom > top && r.top < bottom) hits.push(b.id);
    }
    setSelected(topmost(hits));
    autoScroll(root, ev.clientY);
  };
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    document.body.classList.remove('block-selecting');
    showMarquee?.(null);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

export function Editor({ pageId, readOnly }: { pageId: ID; readOnly?: boolean }) {
  const page = useStore((s) => s.blocks[pageId]);
  const rootRef = useRef<HTMLDivElement>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  useEffect(() => {
    showMarquee = setMarquee;
    return () => {
      if (showMarquee === setMarquee) showMarquee = null;
    };
  }, []);

  // a drag that starts in the page's side margins also draws a selection box
  useEffect(() => {
    if (readOnly) return;
    const root = rootRef.current;
    const scroller = root?.closest('.page-scroller') as HTMLElement | null;
    if (!root || !scroller) return;
    const down = (e: MouseEvent) => {
      if (e.button !== 0 || root.contains(e.target as Node)) return;
      const t = e.target as HTMLElement;
      if (t.closest('button, input, textarea, a, [contenteditable="true"], .page-cover, .page-header, .page-title, .page-controls, .db-root, .comments, .popover, .modal')) return;
      const r = root.getBoundingClientRect();
      if (e.clientY < r.top || e.clientY > r.bottom + 40) return;
      e.preventDefault();
      startMarquee(root, e.clientX, e.clientY, true);
    };
    scroller.addEventListener('mousedown', down);
    return () => scroller.removeEventListener('mousedown', down);
  }, [readOnly, pageId]);

  // keyboard + clipboard for selected blocks
  useEffect(() => {
    const belongs = (ids: ID[]) => ids.length > 0 && ids.every((id) => pageOf(getBlock(id)?.parent || id)?.id === pageId);
    const onKey = (e: KeyboardEvent) => {
      const sel = useStore.getState().selected;
      if (!belongs(sel) || readOnly) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.isContentEditable || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      if (document.querySelector('.modal-overlay')) return;
      const mod = e.metaKey || e.ctrlKey;
      const root = rootRef.current!;
      const ordered = domOrdered(sel);
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        const vis = visualBlocks(root);
        const before = vis[vis.indexOf(ordered[0]) - 1];
        deleteBlocks(ordered);
        if (before && getBlock(before)) focusBlock(before, 'end');
      } else if (e.key === 'Escape') {
        setSelected([]);
      } else if (e.key === 'Enter' && !mod) {
        e.preventDefault();
        const id = ordered[ordered.length - 1];
        setSelected([]);
        const b = getBlock(id);
        if (b?.type === 'page' || b?.type === 'database') useStore.getState();
        focusBlock(id, 'end');
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const vis = visualBlocks(root);
        if (mod && e.shiftKey) {
          // move selected blocks
          const first = getBlock(ordered[0])!;
          const parent = first.parent;
          const list = parent ? getBlock(parent)!.children : [];
          const i = list.indexOf(ordered[0]);
          const j = list.indexOf(ordered[ordered.length - 1]);
          if (e.key === 'ArrowUp' && i > 0) moveBlocks(ordered, parent, i - 1);
          if (e.key === 'ArrowDown' && j < list.length - 1) moveBlocks(ordered, parent, j + 2);
          return;
        }
        if (e.shiftKey) {
          const edge = e.key === 'ArrowUp' ? ordered[0] : ordered[ordered.length - 1];
          const n = vis[vis.indexOf(edge) + (e.key === 'ArrowUp' ? -1 : 1)];
          if (n) setSelected([...new Set([...sel, n])]);
        } else {
          const edge = e.key === 'ArrowUp' ? ordered[0] : ordered[ordered.length - 1];
          const n = vis[vis.indexOf(edge) + (e.key === 'ArrowUp' ? -1 : 1)];
          if (n) setSelected([n]);
        }
        document.querySelector(`[data-block-id="${useStore.getState().selected.slice(-1)[0]}"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Tab') {
        e.preventDefault();
        if (e.shiftKey) outdentBlocks(ordered);
        else indentBlocks(ordered);
      } else if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setSelected(duplicateBlocks(ordered));
      } else if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelected(page.children.filter((c) => !getBlock(c)?.trashed));
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openModal({ type: 'move', ids: ordered });
      } else if (mod && e.altKey && /^Digit[0-8]$/.test(e.code)) {
        e.preventDefault();
        for (const id of ordered) setType(id, DIGIT_TURN_INTO[e.code.slice(5)]);
      } else if (mod && e.key === 'Enter') {
        e.preventDefault();
        transact((tx) => {
          for (const id of ordered) {
            const b = tx.get(id)!;
            if (b.type === 'todo') tx.setProps(id, { checked: !b.props.checked });
            if (b.type === 'toggle' || b.props.toggleable) tx.setProps(id, { open: !b.props.open });
          }
        });
      } else if (e.key === '/' && sel.length) {
        // "/" with blocks selected opens the block menu
        e.preventDefault();
        const el = document.querySelector<HTMLElement>(`[data-block-id="${ordered[0]}"] .handle-btn.drag`);
        if (el) useEditorUI.setState({ blockMenu: { blockId: ordered[0], anchor: el } });
      }
    };
    const onCopy = (e: ClipboardEvent) => {
      const sel = useStore.getState().selected;
      if (!belongs(sel)) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.isContentEditable || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      copyBlocks(domOrdered(sel), e);
    };
    const onCut = (e: ClipboardEvent) => {
      const sel = useStore.getState().selected;
      if (!belongs(sel) || readOnly) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.isContentEditable || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      copyBlocks(domOrdered(sel), e);
      deleteBlocks(sel);
    };
    const onPaste = (e: ClipboardEvent) => {
      const sel = useStore.getState().selected;
      if (!belongs(sel) || readOnly) return;
      const active = document.activeElement as HTMLElement | null;
      if (active && (active.isContentEditable || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      const last = getBlock(domOrdered(sel).slice(-1)[0]);
      if (!last) return;
      const list = last.parent ? getBlock(last.parent)!.children : [];
      const idx = list.indexOf(last.id) + 1;
      const internal = internalPayload(e.clipboardData);
      const ids = internal ? pasteTrees(internal, last.parent, idx) : specsInsert(markdownToSpecs(e.clipboardData?.getData('text/plain') || ''), last.parent, idx);
      setSelected(ids);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
    };
  }, [pageId, readOnly, page]);

  // clear block selection when clicking elsewhere
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || t.closest('.block-handle, .popover, .modal')) return;
      if (useStore.getState().selected.length) setSelected([]);
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, []);

  if (!page) return null;

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || readOnly) return;
    const t = e.target as HTMLElement;
    if (t.closest('.db-root, .resize-handle, .column-gap, .block-handle, iframe')) return;
    const root = rootRef.current!;
    // shift-click: select every block from the current one to the clicked one
    if (e.shiftKey) {
      const to = blockAtPoint(root, e.clientX, e.clientY);
      const sel = useStore.getState().selected;
      const active = document.activeElement as HTMLElement | null;
      const from = sel.length ? domOrdered(sel)[0] : (active?.closest('[data-block-id]') as HTMLElement | null)?.dataset.blockId;
      if (to && from && root.contains(document.querySelector(`[data-block-id="${from}"]`)) && (sel.length || from !== to)) {
        e.preventDefault();
        active?.blur?.();
        window.getSelection()?.removeAllRanges();
        setSelected(blockRange(root, from, to));
        return;
      }
    }
    const inText = t.closest('[contenteditable="true"], .code-block, .equation-block, .simple-table-wrap');
    if (inText) {
      // dragging from a block's text into another block switches to selecting whole blocks
      const anchorEl = inText.closest('[data-block-id]') as HTMLElement | null;
      if (anchorEl) startCrossBlockDrag(root, anchorEl.dataset.blockId!);
      return;
    }
    if (t.closest('button, input, textarea, a, .media-block, .page-link, .toc, .callout-icon')) return;
    startMarquee(root, e.clientX, e.clientY);
  };

  return (
    <div
      ref={rootRef}
      className="editor-root"
      data-page-id={pageId}
      onMouseDown={onMouseDown}
      onDragOver={(e) => !readOnly && onEditorDragOver(e, rootRef.current!)}
      onDragLeave={(e) => {
        if (!rootRef.current!.contains(e.relatedTarget as Node)) hideIndicator();
      }}
      onDrop={(e) => !readOnly && onEditorDrop(e, rootRef.current!, pageId)}
      onDragEnd={() => endBlockDrag()}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        const a = t.closest('a[href]') as HTMLAnchorElement | null;
        if (a && t.closest('.editable')) {
          e.preventDefault();
          const href = a.getAttribute('href')!;
          if (href.startsWith('#/')) {
            const id = href.slice(2).split('?')[0];
            import('../../lib/store').then((m) => m.openPage(id, e));
          } else window.open(href, '_blank', 'noopener');
        }
        const mention = t.closest('.mention-page') as HTMLElement | null;
        if (mention?.dataset.page) {
          e.preventDefault();
          import('../../lib/store').then((m) => m.openPage(mention.dataset.page!, e));
        }
      }}
    >
      <div className="page-blocks">
        <BlockList ids={page.children} readOnly={readOnly} />
      </div>
      {!readOnly && (() => {
        const kids = page.children.filter((c) => !getBlock(c)?.trashed);
        const last = getBlock(kids[kids.length - 1]);
        const lastEmpty = !!last && last.type === 'text' && !plainText(last.text).trim() && !last.children.length;
        return kids.length > 0 && !lastEmpty ? <div className="ghost-block" onMouseDown={(e) => e.stopPropagation()} onClick={() => (document.querySelector('.page-click-area') as HTMLElement | null)?.click()}>Press / to insert blocks</div> : null;
      })()}
      {!readOnly && (
        <div
          className="page-click-area"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => {
            // focus last text block if empty, otherwise create one
            const kids = page.children.filter((c) => !getBlock(c)?.trashed);
            const last = getBlock(kids[kids.length - 1]);
            if (last && last.type === 'text' && !plainText(last.text).trim() && !last.children.length) {
              focusBlock(last.id, 'end');
              return;
            }
            let nid = '';
            transact((tx) => {
              const nb = makeBlock('text', { parent: pageId });
              tx.put(nb);
              tx.attach(nb.id, pageId);
              nid = nb.id;
            });
            focusBlock(nid, 'start');
          }}
        />
      )}
      {marquee && (
        <div
          className="marquee"
          style={{
            left: Math.min(marquee.x0, marquee.x1),
            top: Math.min(marquee.y0, marquee.y1),
            width: Math.abs(marquee.x1 - marquee.x0),
            height: Math.abs(marquee.y1 - marquee.y0),
          }}
        />
      )}
    </div>
  );
}
