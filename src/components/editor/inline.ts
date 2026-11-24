import { getSelectionRange } from './caret';
import { escapeHtml } from '../../lib/utils';

export function fireInput(el: Element | null) {
  el?.dispatchEvent(new Event('input', { bubbles: true }));
}

function editableOfSelection(): HTMLElement | null {
  const r = getSelectionRange();
  if (!r) return null;
  const n = r.commonAncestorContainer;
  const el = (n.nodeType === 1 ? (n as HTMLElement) : n.parentElement)?.closest<HTMLElement>('[data-editable-for]');
  return el || null;
}

/** Is the whole selection inside an element matching selector? */
export function selectionHas(selector: string): boolean {
  const r = getSelectionRange();
  if (!r) return false;
  const check = (n: Node | null) => {
    const el = n && (n.nodeType === 1 ? (n as HTMLElement) : n.parentElement);
    return !!el?.closest(selector) && !!el.closest('[data-editable-for]');
  };
  if (r.collapsed) return check(r.startContainer);
  // every text node in range must be inside selector
  const root = r.commonAncestorContainer;
  if (check(root)) return true;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  let any = false;
  while ((n = walker.nextNode())) {
    if (!r.intersectsNode(n) || !n.textContent) continue;
    any = true;
    if (!check(n)) return false;
  }
  return any;
}

/** Unwrap all elements matching selector inside range */
function unwrapInRange(r: Range, selector: string) {
  const root = r.commonAncestorContainer.nodeType === 1 ? (r.commonAncestorContainer as HTMLElement) : r.commonAncestorContainer.parentElement!;
  const editable = root.closest('[data-editable-for]') || root;
  // split boundaries then unwrap intersecting matches
  const matches = Array.from(editable.querySelectorAll(selector)).filter((m) => r.intersectsNode(m));
  const anc = root.closest(selector);
  if (anc && editable.contains(anc)) matches.push(anc);
  for (const m of matches) {
    const parent = m.parentNode!;
    while (m.firstChild) parent.insertBefore(m.firstChild, m);
    parent.removeChild(m);
  }
}

/** Wrap selection in tag (toggle off if fully applied) */
export function toggleWrap(tag: string, className?: string, selector?: string) {
  const el = editableOfSelection();
  const r = getSelectionRange();
  if (!el || !r || r.collapsed) return;
  const sel = selector || (className ? `${tag}.${className.split(' ')[0]}` : tag);
  if (selectionHas(sel)) {
    const frag = r.extractContents();
    const tmp = document.createElement('div');
    tmp.appendChild(frag);
    tmp.querySelectorAll(sel).forEach((m) => {
      while (m.firstChild) m.parentNode!.insertBefore(m.firstChild, m);
      m.remove();
    });
    // if the selection was inside a matching ancestor, split it out
    const ancestor = (r.startContainer.nodeType === 1 ? (r.startContainer as HTMLElement) : r.startContainer.parentElement)?.closest(sel);
    const nodes = Array.from(tmp.childNodes);
    if (ancestor && el.contains(ancestor)) {
      const after = document.createRange();
      after.setStart(r.endContainer, r.endOffset);
      after.setEndAfter(ancestor);
      const tail = after.extractContents();
      ancestor.after(...nodes, tail);
    } else {
      r.insertNode(tmp);
      tmp.replaceWith(...nodes);
    }
    reselect(nodes);
  } else {
    const frag = r.extractContents();
    const tmp = document.createElement('div');
    tmp.appendChild(frag);
    tmp.querySelectorAll(sel).forEach((m) => {
      while (m.firstChild) m.parentNode!.insertBefore(m.firstChild, m);
      m.remove();
    });
    const w = document.createElement(tag);
    if (className) w.className = className;
    while (tmp.firstChild) w.appendChild(tmp.firstChild);
    r.insertNode(w);
    reselect([w]);
  }
  normalize(el);
  fireInput(el);
}

function reselect(nodes: Node[]) {
  if (!nodes.length) return;
  const sel = window.getSelection()!;
  const r = document.createRange();
  r.setStartBefore(nodes[0]);
  r.setEndAfter(nodes[nodes.length - 1]);
  sel.removeAllRanges();
  sel.addRange(r);
}

function normalize(el: HTMLElement) {
  // remove empty inline elements & merge adjacent identical tags
  el.querySelectorAll('b,i,u,s,code,span:not([contenteditable]),a').forEach((n) => {
    if (!n.textContent && !n.querySelector('[contenteditable="false"]')) n.remove();
  });
  el.normalize();
}

export function setTextColor(color: string | null) {
  const el = editableOfSelection();
  const r = getSelectionRange();
  if (!el || !r || r.collapsed) return;
  const isBg = !!color && color.startsWith('bg-');
  const frag = r.extractContents();
  const tmp = document.createElement('div');
  tmp.appendChild(frag);
  tmp.querySelectorAll('span').forEach((s) => {
    const cls = Array.from(s.classList).filter((c) => (isBg || color === null ? !c.startsWith('bg-') : true) && (!isBg || color === null ? !c.startsWith('c-') : true));
    if (color === null) {
      s.className = cls.filter((c) => !c.startsWith('c-') && !c.startsWith('bg-')).join(' ');
    } else s.className = cls.join(' ');
    if (!s.className && !s.attributes.length) {
      while (s.firstChild) s.parentNode!.insertBefore(s.firstChild, s);
      s.remove();
    } else if (!s.className) s.removeAttribute('class');
  });
  let nodes: Node[];
  if (color) {
    const w = document.createElement('span');
    w.className = color;
    while (tmp.firstChild) w.appendChild(tmp.firstChild);
    nodes = [w];
  } else nodes = Array.from(tmp.childNodes);
  const holder = document.createElement('span');
  r.insertNode(holder);
  holder.replaceWith(...nodes);
  // if inside a colored ancestor span, and clearing, leave as is (simple)
  reselect(nodes);
  normalize(el);
  fireInput(el);
}

export function setLink(url: string | null) {
  const el = editableOfSelection();
  const r = getSelectionRange();
  if (!el || !r) return;
  unwrapInRange(r, 'a');
  if (url) {
    if (r.collapsed) {
      const a = document.createElement('a');
      a.href = url;
      a.textContent = url;
      r.insertNode(a);
      reselect([a]);
    } else {
      const frag = r.extractContents();
      const a = document.createElement('a');
      a.href = url;
      a.appendChild(frag);
      r.insertNode(a);
      reselect([a]);
    }
  }
  normalize(el);
  fireInput(el);
}

export function clearFormatting() {
  const el = editableOfSelection();
  const r = getSelectionRange();
  if (!el || !r || r.collapsed) return;
  const text = r.toString();
  r.deleteContents();
  const t = document.createTextNode(text);
  r.insertNode(t);
  reselect([t]);
  normalize(el);
  fireInput(el);
}

export function currentLinkHref(): string | null {
  const r = getSelectionRange();
  if (!r) return null;
  const n = r.startContainer;
  const a = (n.nodeType === 1 ? (n as HTMLElement) : n.parentElement)?.closest('a');
  return a?.getAttribute('href') || null;
}

/** Insert HTML at caret */
export function insertHtmlAtCaret(html: string) {
  document.execCommand('insertHTML', false, html);
}

export function mentionPageHtml(id: string, title: string) {
  return `<span class="mention mention-page" data-page="${escapeHtml(id)}" contenteditable="false">${escapeHtml(title || 'Untitled')}</span>&nbsp;`;
}
export function mentionDateHtml(iso: string, label: string) {
  return `<span class="mention mention-date" data-date="${escapeHtml(iso)}" contenteditable="false">@${escapeHtml(label)}</span>&nbsp;`;
}

/**
 * Inline markdown on typing: **bold**, *italic*, _italic_, `code`, ~strike~ / ~~strike~~.
 * Call after an input event. Returns true if it transformed something.
 */
export function applyInlineMarkdown(el: HTMLElement): boolean {
  const r = getSelectionRange();
  if (!r || !r.collapsed) return false;
  const node = r.startContainer;
  if (node.nodeType !== 3) return false;
  if ((node.parentElement as HTMLElement).closest('code')) return false;
  const text = node.textContent || '';
  const before = text.slice(0, r.startOffset);
  const patterns: [RegExp, string][] = [
    [/\*\*([^*\s][^*]*?)\*\*$/, 'b'],
    [/__([^_\s][^_]*?)__$/, 'b'],
    [/(?<!\*)\*([^*\s][^*]*?)\*$/, 'i'],
    [/(?<![_\w])_([^_\s][^_]*?)_$/, 'i'],
    [/`([^`]+)`$/, 'code'],
    [/~~([^~]+)~~$/, 's'],
    [/(?<!~)~([^~\s][^~]*?)~$/, 's'],
  ];
  for (const [re, tag] of patterns) {
    const m = before.match(re);
    if (!m) continue;
    const range = document.createRange();
    range.setStart(node, before.length - m[0].length);
    range.setEnd(node, r.startOffset);
    range.deleteContents();
    const w = document.createElement(tag);
    w.textContent = m[1];
    range.insertNode(w);
    // caret after the element, outside the formatting
    const space = document.createTextNode('\u200b');
    w.after(space);
    const sel = window.getSelection()!;
    const nr = document.createRange();
    nr.setStart(space, 1);
    nr.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nr);
    return true;
  }
  return false;
}
