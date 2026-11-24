import type { ID } from '../../lib/types';

export function editableFor(id: ID, root: ParentNode = document): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[data-editable-for="${id}"]`);
}

export function getSelectionRange(): Range | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  return sel.getRangeAt(0);
}

/** Character offset of the caret (start of selection) within el */
export function getCaretOffset(el: HTMLElement): number {
  const r = getSelectionRange();
  if (!r || !el.contains(r.startContainer)) return 0;
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  return pre.toString().length;
}

export function getSelectionOffsets(el: HTMLElement): [number, number] {
  const r = getSelectionRange();
  if (!r || !el.contains(r.startContainer)) return [0, 0];
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  const start = pre.toString().length;
  return [start, start + r.toString().length];
}

/** Place caret at text offset (or 'start'/'end') */
export function setCaret(el: HTMLElement, pos: number | 'start' | 'end', endPos?: number) {
  el.focus({ preventScroll: true });
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  if (pos === 'start') {
    range.selectNodeContents(el);
    range.collapse(true);
  } else if (pos === 'end') {
    range.selectNodeContents(el);
    range.collapse(false);
  } else {
    const a = locate(el, pos);
    range.setStart(a.node, a.offset);
    if (endPos !== undefined) {
      const b = locate(el, endPos);
      range.setEnd(b.node, b.offset);
    } else range.collapse(true);
  }
  sel.removeAllRanges();
  sel.addRange(range);
}

function locate(el: HTMLElement, offset: number): { node: Node; offset: number } {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let node: Node | null = walker.nextNode();
  let last: Node | null = null;
  while (node) {
    const len = node.textContent?.length || 0;
    // skip text inside non-editable mentions
    const ne = (node.parentElement as HTMLElement | null)?.closest('[contenteditable="false"]');
    if (ne && ne !== el) {
      if (remaining <= len) {
        // place after the mention
        const parent = ne.parentNode!;
        return { node: parent, offset: Array.from(parent.childNodes).indexOf(ne as ChildNode) + 1 };
      }
      remaining -= len;
      node = walker.nextNode();
      continue;
    }
    if (remaining <= len) return { node, offset: remaining };
    remaining -= len;
    last = node;
    node = walker.nextNode();
  }
  if (last) return { node: last, offset: last.textContent?.length || 0 };
  return { node: el, offset: el.childNodes.length };
}

export function textLength(el: HTMLElement) {
  return (el.textContent || '').length;
}

export function isCaretAtStart(el: HTMLElement) {
  const r = getSelectionRange();
  if (!r || !r.collapsed) return false;
  return getCaretOffset(el) === 0;
}

export function isCaretAtEnd(el: HTMLElement) {
  const r = getSelectionRange();
  if (!r || !r.collapsed) return false;
  return getCaretOffset(el) >= textLength(el);
}

function caretRect(): DOMRect | null {
  const r = getSelectionRange();
  if (!r) return null;
  const rects = r.getClientRects();
  if (rects.length) return rects[0];
  // collapsed in an empty node: use a temporary marker
  const span = document.createElement('span');
  span.textContent = '​';
  const rr = r.cloneRange();
  rr.insertNode(span);
  const rect = span.getBoundingClientRect();
  span.remove();
  return rect;
}

export function getCaretRect(): DOMRect | null {
  return caretRect();
}

export function isCaretOnFirstLine(el: HTMLElement) {
  if (!el.textContent) return true;
  const c = caretRect();
  if (!c || (c.top === 0 && c.height === 0)) return true;
  const r = el.getBoundingClientRect();
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
  return c.top - r.top < lh * 0.75;
}

export function isCaretOnLastLine(el: HTMLElement) {
  if (!el.textContent) return true;
  const c = caretRect();
  if (!c || (c.top === 0 && c.height === 0)) return true;
  const r = el.getBoundingClientRect();
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
  return r.bottom - c.bottom < lh * 0.75;
}

function cleanFragmentHtml(html: string) {
  return html.replace(/^(<br>)+$/, '').replace(/<(b|i|u|s|code|span|a)[^>]*><\/\1>/g, '');
}

/** Split an editable's HTML at the caret / selection -> [before, after] */
export function splitAtCaret(el: HTMLElement): [string, string] {
  const r = getSelectionRange();
  if (!r || !el.contains(r.startContainer)) return [el.innerHTML, ''];
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  const post = document.createRange();
  post.selectNodeContents(el);
  post.setStart(r.endContainer, r.endOffset);
  const a = document.createElement('div');
  a.appendChild(pre.cloneContents());
  const b = document.createElement('div');
  b.appendChild(post.cloneContents());
  return [cleanFragmentHtml(a.innerHTML), cleanFragmentHtml(b.innerHTML)];
}

/** Text before the caret inside el */
export function textBeforeCaret(el: HTMLElement): string {
  const r = getSelectionRange();
  if (!r || !el.contains(r.startContainer)) return '';
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  return pre.toString();
}

/** Delete `count` characters immediately before the caret (within the current text node(s)). */
export function deleteBeforeCaret(el: HTMLElement, count: number) {
  const off = getCaretOffset(el);
  setCaret(el, Math.max(0, off - count), off);
  document.execCommand('delete');
}

export function focusBlock(id: ID, pos: number | 'start' | 'end' = 'end', root?: ParentNode) {
  const tryFocus = (attempt = 0) => {
    const el = editableFor(id, root || document);
    if (!el) {
      if (attempt < 8) {
        let done = false;
        const next = () => { if (!done) { done = true; tryFocus(attempt + 1); } };
        requestAnimationFrame(next);
        setTimeout(next, 16);
      }
      return;
    }
    setCaret(el, pos);
    const rect = el.getBoundingClientRect();
    if (rect.bottom > window.innerHeight - 40 || rect.top < 80) el.scrollIntoView({ block: 'nearest' });
  };
  // Wait for React to commit (it flushes discrete updates in a microtask), then focus.
  // A late check repairs focus if the element we focused was replaced by a re-render.
  queueMicrotask(() => tryFocus());
  setTimeout(() => {
    const el = editableFor(id, root || document);
    const a = document.activeElement;
    if (el && (!a || a === document.body || !a.isConnected)) tryFocus();
  }, 40);
}

/** All editable elements of the editor that contains `el`, in visual order */
export function editablesIn(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-editable-for]')).filter((e) => e.offsetParent !== null && !e.closest('.db-root'));
}

export function adjacentEditable(el: HTMLElement, dir: -1 | 1): HTMLElement | null {
  const root = el.closest('.editor-root') || document;
  const all = editablesIn(root);
  const i = all.indexOf(el);
  if (i < 0) return null;
  return all[i + dir] || null;
}

/** Move caret into another editable trying to keep horizontal position */
export function moveCaretTo(target: HTMLElement, dir: -1 | 1, x?: number) {
  target.focus({ preventScroll: true });
  if (x !== undefined && (document as any).caretRangeFromPoint) {
    const r = target.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(target).lineHeight) || 24;
    const y = dir === 1 ? r.top + lh / 2 : r.bottom - lh / 2;
    const range: Range | null = (document as any).caretRangeFromPoint(Math.min(Math.max(x, r.left + 1), r.right - 1), y);
    if (range && target.contains(range.startContainer)) {
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      target.scrollIntoView({ block: 'nearest' });
      return;
    }
  }
  setCaret(target, dir === 1 ? 'start' : 'end');
  target.scrollIntoView({ block: 'nearest' });
}

export function selectionInside(el: HTMLElement) {
  const r = getSelectionRange();
  return !!r && el.contains(r.commonAncestorContainer);
}
