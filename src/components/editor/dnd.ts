import type { DragEvent } from 'react';
import type { ID } from '../../lib/types';
import { useStore, getBlock, moveBlocks, setSelected, transact, makeBlock, cleanupColumns, isDescendant, insertTree, isPageLike } from '../../lib/store';
import { saveFile, blockTypeForFile } from '../../lib/files';
import { useEditorUI } from './editorState';

export const DRAG_MIME = 'application/x-notion-clone-drag';

function domOrder(ids: ID[]) {
  const els = Array.from(document.querySelectorAll<HTMLElement>('[data-block-id]')).map((e) => e.dataset.blockId!);
  return [...ids].sort((a, b) => els.indexOf(a) - els.indexOf(b));
}

export function startBlockDrag(e: DragEvent, id: ID) {
  const sel = useStore.getState().selected;
  // don't drag a child together with its ancestor
  let ids = sel.includes(id) ? domOrder(sel) : [id];
  ids = ids.filter((x) => !ids.some((y) => y !== x && isDescendant(x, y)));
  e.dataTransfer.setData(DRAG_MIME, JSON.stringify(ids));
  e.dataTransfer.setData('text/plain', ids.join(','));
  e.dataTransfer.effectAllowed = 'move';
  const el = document.querySelector<HTMLElement>(`[data-block-id="${id}"]`);
  if (el) e.dataTransfer.setDragImage(el, 10, 12);
  setSelected(ids);
  setTimeout(() => useEditorUI.setState({ dragging: ids }));
}

export function endBlockDrag() {
  useEditorUI.setState({ dragging: null });
  hideIndicator();
}

type Pos = 'before' | 'after' | 'left' | 'right' | 'inside';
interface Target {
  id: ID;
  pos: Pos;
  rect: DOMRect;
}

function bodyRect(el: HTMLElement): DOMRect {
  const body = el.querySelector<HTMLElement>(':scope > .block-row, :scope > .quote-wrap, :scope > .callout, :scope > :not(.block-handle):not(.block-children):not(.block-comment-count)');
  return (body || el).getBoundingClientRect();
}

function computeTarget(x: number, y: number, root: HTMLElement): Target | null {
  const dragging = useEditorUI.getState().dragging || [];
  let el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-block-id]') || null;
  if (el && !root.contains(el)) el = null;
  // ignore blocks inside an inline database
  if (el?.closest('.db-root') && el.closest('.db-root') !== el) el = el.closest('.db-root')?.closest<HTMLElement>('[data-block-id]') || null;
  // climb out of dragged blocks
  while (el && dragging.some((d) => d === el!.dataset.blockId || isDescendant(el!.dataset.blockId!, d))) {
    el = el.parentElement?.closest<HTMLElement>('[data-block-id]') || null;
  }
  if (el) {
    const b = getBlock(el.dataset.blockId);
    if (b && (b.type === 'column' || b.type === 'column_list')) {
      // pick the nearest child block by y
      const kids = Array.from(el.querySelectorAll<HTMLElement>(b.type === 'column' ? ':scope > .block' : '.block')).filter(
        (k) => !getBlock(k.dataset.blockId)?.type.startsWith('column'),
      );
      if (!kids.length && b.type === 'column') return { id: b.id, pos: 'inside', rect: el.getBoundingClientRect() };
      el = nearestByY(kids, y, x) || null;
    }
  }
  if (!el) {
    const tops = Array.from(root.querySelectorAll<HTMLElement>('.page-blocks > .block'));
    el = nearestByY(tops, y, x) || null;
    if (!el) return null;
  }
  const id = el.dataset.blockId!;
  if (dragging.includes(id)) return null;
  const r = bodyRect(el);
  const b = getBlock(id);
  const inColumn = getBlock(b?.parent)?.type === 'column';
  if (!dragging.length || x <= r.right) {
    // allow column creation on wide pages
  }
  if (dragging.length && x > r.right - 40 && b && !isPageLikeInline(id)) return { id, pos: 'right', rect: r };
  if (dragging.length && x < r.left + 4 && x > r.left - 60 && !inColumn && b && y > r.top + 4 && y < r.bottom - 4 && false) return { id, pos: 'left', rect: r };
  const mid = r.top + r.height / 2;
  return { id, pos: y < mid ? 'before' : 'after', rect: r };
}

function isPageLikeInline(id: ID) {
  const b = getBlock(id);
  return !!b && b.type === 'database' && !!b.props.inline;
}

function nearestByY(els: HTMLElement[], y: number, _x: number): HTMLElement | undefined {
  let best: HTMLElement | undefined;
  let bestD = Infinity;
  for (const e of els) {
    const r = e.getBoundingClientRect();
    const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

let indicator: HTMLDivElement | null = null;
function showIndicator(t: Target) {
  if (!indicator) {
    indicator = document.createElement('div');
    indicator.className = 'drop-indicator';
    document.body.appendChild(indicator);
  }
  const s = indicator.style;
  if (t.pos === 'before' || t.pos === 'after' || t.pos === 'inside') {
    s.left = t.rect.left + 'px';
    s.width = t.rect.width + 'px';
    s.height = '4px';
    s.top = (t.pos === 'before' ? t.rect.top - 2 : t.pos === 'inside' ? t.rect.top + 2 : t.rect.bottom - 2) + 'px';
  } else {
    s.top = t.rect.top + 'px';
    s.height = t.rect.height + 'px';
    s.width = '4px';
    s.left = (t.pos === 'left' ? t.rect.left - 6 : t.rect.right + 2) + 'px';
  }
  s.display = 'block';
}
export function hideIndicator() {
  if (indicator) indicator.style.display = 'none';
}

export function onEditorDragOver(e: DragEvent, root: HTMLElement) {
  const types = Array.from(e.dataTransfer.types);
  if (!types.includes(DRAG_MIME) && !types.includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = types.includes('Files') ? 'copy' : 'move';
  const t = computeTarget(e.clientX, e.clientY, root);
  if (t) showIndicator(t);
  else hideIndicator();
}

function parentAndIndex(t: Target): { parent: ID | null; index: number } {
  const b = getBlock(t.id)!;
  if (t.pos === 'inside') return { parent: t.id, index: 0 };
  const parent = b.parent;
  const list = parent ? getBlock(parent)!.children : [];
  const i = list.indexOf(t.id);
  return { parent, index: t.pos === 'before' ? i : i + 1 };
}

export async function onEditorDrop(e: DragEvent, root: HTMLElement, pageId: ID) {
  const types = Array.from(e.dataTransfer.types);
  if (!types.includes(DRAG_MIME) && !types.includes('Files')) return;
  e.preventDefault();
  hideIndicator();
  const t = computeTarget(e.clientX, e.clientY, root);
  if (types.includes('Files') && e.dataTransfer.files.length) {
    const files = Array.from(e.dataTransfer.files);
    let parent: ID | null = pageId;
    let index = getBlock(pageId)?.children.length ?? 0;
    if (t) ({ parent, index } = parentAndIndex(t.pos === 'left' || t.pos === 'right' ? { ...t, pos: 'after' } : t));
    const blocks = [];
    for (const f of files) {
      const meta = await saveFile(f);
      blocks.push(makeBlock(blockTypeForFile(f), { parent, props: { fileId: meta.id, name: meta.name, size: meta.size, mime: meta.type } }));
    }
    insertTree(blocks, blocks.map((b) => b.id), parent, index);
    return;
  }
  const raw = e.dataTransfer.getData(DRAG_MIME);
  endBlockDrag();
  if (!raw || !t) return;
  const ids: ID[] = JSON.parse(raw);
  if (ids.includes(t.id) || ids.some((d) => isDescendant(t.id, d))) return;
  if (t.pos === 'left' || t.pos === 'right') {
    makeColumns(ids, t.id, t.pos);
    return;
  }
  const { parent, index } = parentAndIndex(t);
  moveBlocks(ids, parent, index);
}

/** Move `ids` beside `targetId`, creating / extending a column layout */
export function makeColumns(ids: ID[], targetId: ID, side: 'left' | 'right') {
  transact((tx) => {
    const target = tx.get(targetId)!;
    const parent = tx.get(target.parent);
    for (const id of ids) tx.detach(id);
    if (parent && parent.type === 'column') {
      const list = tx.get(parent.parent)!;
      const col = makeBlock('column', { parent: list.id, children: [] });
      tx.put(col);
      const at = tx.get(list.id)!.children.indexOf(parent.id) + (side === 'right' ? 1 : 0);
      tx.attach(col.id, list.id, at);
      for (const id of ids) tx.attach(id, col.id);
      const cols = tx.get(list.id)!.children;
      for (const c of cols) tx.setProps(c, { ratio: 1 / cols.length });
    } else {
      const containerId = target.parent;
      const list = makeBlock('column_list', { parent: containerId });
      tx.put(list);
      const at = containerId ? tx.get(containerId)!.children.indexOf(targetId) : 0;
      tx.detach(targetId);
      tx.attach(list.id, containerId, at);
      const a = makeBlock('column', { parent: list.id, props: { ratio: 0.5 } });
      const b = makeBlock('column', { parent: list.id, props: { ratio: 0.5 } });
      tx.put(a);
      tx.put(b);
      const first = side === 'right' ? a : b;
      const second = side === 'right' ? b : a;
      tx.attach(a.id, list.id);
      tx.attach(b.id, list.id);
      tx.attach(targetId, first.id);
      for (const id of ids) tx.attach(id, second.id);
    }
    cleanupColumns(tx);
  });
}

/** Sidebar / page-link drop: move dragged blocks into a page */
export function dropBlocksIntoPage(e: DragEvent, pageId: ID): boolean {
  const raw = e.dataTransfer.getData(DRAG_MIME);
  if (!raw) return false;
  const ids: ID[] = JSON.parse(raw);
  endBlockDrag();
  const target = getBlock(pageId);
  if (!target || ids.includes(pageId) || ids.some((d) => isDescendant(pageId, d))) return false;
  if (target.type === 'database' && !ids.every((i) => isPageLike(getBlock(i)))) return false;
  moveBlocks(ids, pageId, undefined);
  return true;
}
