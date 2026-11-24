import type { KeyboardEvent } from 'react';
import type { Block, BlockType, ID } from '../../lib/types';
import {
  getBlock, transact, makeBlock, setType, setText, indentBlocks, outdentBlocks, duplicateBlocks, moveBlocks,
  isPageLike, setSelected, useStore, canHaveChildren, breakUndoGroup, navigate, indexInParent,
} from '../../lib/store';
import { plainText } from '../../lib/utils';
import {
  splitAtCaret, isCaretAtStart, isCaretAtEnd, isCaretOnFirstLine, isCaretOnLastLine, adjacentEditable, moveCaretTo,
  focusBlock, getCaretRect, textBeforeCaret, getCaretOffset, setCaret, editableFor, textLength,
} from './caret';
import { useEditorUI } from './editorState';
import { toggleWrap, applyInlineMarkdown, setTextColor } from './inline';
import { DIGIT_TURN_INTO } from './commands';

const TEXTISH: BlockType[] = ['text', 'h1', 'h2', 'h3', 'todo', 'bulleted', 'numbered', 'toggle', 'quote', 'callout'];
export const isTextish = (t: BlockType) => TEXTISH.includes(t) || t === 'code';

function isContainer(b?: Block) {
  return !b || isPageLike(b) || b.type === 'column' || b.type === 'column_list';
}

/** blocks in visual (DOM) order inside the editor */
function blockElsIn(root: ParentNode) {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]')).filter((e) => !e.closest('.db-root') && e.offsetParent !== null);
}

export function prevVisualBlock(id: ID, root: ParentNode): ID | null {
  const els = blockElsIn(root);
  const idx = els.findIndex((e) => e.dataset.blockId === id);
  for (let i = idx - 1; i >= 0; i--) {
    const e = els[i];
    if (e.contains(els[idx])) continue; // ancestor (e.g. column)
    const b = getBlock(e.dataset.blockId!);
    if (b && (b.type === 'column' || b.type === 'column_list')) continue;
    return e.dataset.blockId!;
  }
  return null;
}

export function selectBlock(id: ID) {
  (document.activeElement as HTMLElement)?.blur?.();
  window.getSelection()?.removeAllRanges();
  setSelected([id]);
}

function newTypeAfter(b: Block): { type: BlockType; props: any } {
  switch (b.type) {
    case 'bulleted':
    case 'numbered':
      return { type: b.type, props: {} };
    case 'todo':
      return { type: 'todo', props: { checked: false } };
    case 'toggle':
      return { type: 'toggle', props: { open: false } };
    default:
      return { type: 'text', props: {} };
  }
}

export function splitBlock(b: Block, el: HTMLElement) {
  const [before, after] = splitAtCaret(el);
  const empty = !plainText(el.innerHTML).trim() && !el.querySelector('.mention');
  // Enter on an empty list item: outdent or convert to text
  if (empty && ['bulleted', 'numbered', 'todo', 'toggle', 'quote'].includes(b.type) && b.children.length === 0) {
    const parent = getBlock(b.parent);
    if (!isContainer(parent)) outdentBlocks([b.id]);
    else setType(b.id, 'text');
    focusBlock(b.id, 'start');
    return;
  }
  breakUndoGroup();
  // caret at start of a non-empty block -> insert an empty block above
  if (!plainText(before).trim() && !/<span class="mention/.test(before) && (plainText(after).trim() || /mention/.test(after))) {
    const nt = newTypeAfter(b);
    transact((tx) => {
      const nb = makeBlock(b.type === 'toggle' || b.type[0] === 'h' || b.type === 'quote' || b.type === 'callout' ? 'text' : nt.type, { parent: b.parent, props: nt.props });
      tx.put(nb);
      tx.attach(nb.id, b.parent, indexInParent(b.id));
    });
    focusBlock(b.id, 'start');
    return;
  }
  el.innerHTML = before;
  const nt = newTypeAfter(b);
  const openToggle = (b.type === 'toggle' || b.props.toggleable) && b.props.open;
  const hasKids = b.children.some((c) => !getBlock(c)?.trashed);
  let newId = '';
  transact((tx) => {
    tx.set(b.id, { text: before });
    if ((openToggle || (hasKids && b.type !== 'toggle' && !b.props.toggleable)) && !after) {
      const nb = makeBlock(b.props.toggleable || b.type === 'toggle' ? 'text' : nt.type, { parent: b.id, props: b.props.toggleable || b.type === 'toggle' ? {} : nt.props });
      tx.put(nb);
      tx.attach(nb.id, b.id, 0);
      newId = nb.id;
    } else {
      const nb = makeBlock(b.props.toggleable ? 'text' : nt.type, { parent: b.parent, text: after, props: b.props.toggleable ? {} : nt.props });
      tx.put(nb);
      tx.attach(nb.id, b.parent, indexInParent(b.id) + 1);
      newId = nb.id;
    }
  });
  focusBlock(newId, 'start');
}

function mergeWithPrevious(b: Block, el: HTMLElement) {
  const root = el.closest('.editor-root') || document;
  const prevId = prevVisualBlock(b.id, root);
  const pageTitleEl = root.querySelector<HTMLElement>('.page-title[data-editable-for]');
  if (!prevId) {
    // merge into page title
    if (pageTitleEl && !plainText(b.text).trim() && b.children.length === 0) {
      transact((tx) => {
        tx.detach(b.id);
        tx.deleteTree(b.id);
      });
      setCaret(pageTitleEl, 'end');
    } else if (pageTitleEl) setCaret(pageTitleEl, 'end');
    return;
  }
  const prev = getBlock(prevId)!;
  if (!isTextish(prev.type) || prev.type === 'code') {
    if (!plainText(b.text).trim() && b.children.length === 0) {
      transact((tx) => {
        tx.detach(b.id);
        tx.deleteTree(b.id);
      });
    }
    selectBlock(prevId);
    return;
  }
  const prevLen = plainText(prev.text).length;
  const merged = (prev.text || '') + (el.innerHTML || '');
  transact((tx) => {
    tx.set(prevId, { text: merged });
    // children of the merged block move to the previous block (or its parent)
    const kids = tx.get(b.id)!.children;
    const target = canHaveChildren(prev) ? prevId : prev.parent;
    for (const k of kids) {
      tx.b[k] = { ...tx.b[k], parent: target };
      if (target) tx.attach(k, target);
    }
    tx.b[b.id] = { ...tx.b[b.id], children: [] };
    tx.detach(b.id);
    tx.deleteTree(b.id);
  });
  focusBlock(prevId, prevLen);
}

function mergeNext(b: Block, el: HTMLElement) {
  const next = adjacentEditable(el, 1);
  if (!next) return;
  const nextId = next.dataset.editableFor!;
  const nb = getBlock(nextId);
  if (!nb || !isTextish(nb.type) || nb.type === 'code' || isPageLike(nb)) return;
  const len = textLength(el);
  transact((tx) => {
    tx.set(b.id, { text: el.innerHTML + nb.text });
    for (const k of nb.children) {
      tx.b[k] = { ...tx.b[k], parent: b.parent };
      tx.attach(k, b.parent, indexInParent(b.id) + 1);
    }
    tx.b[nextId] = { ...tx.b[nextId], children: [] };
    tx.detach(nextId);
    tx.deleteTree(nextId);
  });
  el.innerHTML = el.innerHTML + nb.text;
  setCaret(el, len);
}

export function handleBlockKeyDown(e: KeyboardEvent<HTMLElement>, b: Block) {
  const el = e.currentTarget as HTMLElement;
  const mod = e.metaKey || e.ctrlKey;
  const ui = useEditorUI.getState();
  if (ui.menu && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) return; // handled by menu

  // ----- formatting shortcuts
  if (mod && !e.altKey) {
    const k = e.key.toLowerCase();
    if (k === 'b' && !e.shiftKey) return e.preventDefault(), toggleWrap('b');
    if (k === 'i' && !e.shiftKey) return e.preventDefault(), toggleWrap('i');
    if (k === 'u' && !e.shiftKey) return e.preventDefault(), toggleWrap('u');
    if (k === 's' && e.shiftKey) return e.preventDefault(), toggleWrap('s');
    if (k === 'x' && e.shiftKey) return e.preventDefault(), toggleWrap('s');
    if (k === 'e' && !e.shiftKey) return e.preventDefault(), toggleWrap('code');
    if (k === 'h' && e.shiftKey) {
      e.preventDefault();
      setTextColor(ui.lastColor || 'bg-yellow');
      return;
    }
    if (k === 'k' && !e.shiftKey) {
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed) {
        e.preventDefault();
        e.stopPropagation();
        const r = sel.getRangeAt(0).getBoundingClientRect();
        useEditorUI.setState({ linkEdit: { rect: r, href: '' } });
      }
      return;
    }
    if (k === 'd' && !e.shiftKey) {
      e.preventDefault();
      const [nid] = duplicateBlocks([b.id]);
      if (nid) focusBlock(nid, 'end');
      return;
    }
    if (k === 'a' && !e.shiftKey) {
      const sel = window.getSelection();
      const all = sel && sel.toString().length >= (el.textContent || '').length;
      if (all || !el.textContent) {
        e.preventDefault();
        const root = el.closest('.editor-root');
        const page = root?.getAttribute('data-page-id');
        const pb = getBlock(page);
        if (pb) {
          el.blur();
          window.getSelection()?.removeAllRanges();
          setSelected(pb.children.filter((c) => !getBlock(c)?.trashed));
        }
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (b.type === 'todo') transact((tx) => tx.setProps(b.id, { checked: !b.props.checked }));
      else if (b.type === 'toggle' || b.props.toggleable) transact((tx) => tx.setProps(b.id, { open: !b.props.open }));
      else if (b.type === 'code') {
        const nb = makeBlock('text');
        transact((tx) => {
          tx.put({ ...nb, parent: b.parent });
          tx.attach(nb.id, b.parent, indexInParent(b.id) + 1);
        });
        focusBlock(nb.id, 'start');
      }
      return;
    }
    if (e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const parent = b.parent;
      const list = parent ? getBlock(parent)!.children.filter((c) => !getBlock(c)?.trashed) : [];
      const i = list.indexOf(b.id);
      const off = getCaretOffset(el);
      if (e.key === 'ArrowUp' && i > 0) moveBlocks([b.id], parent, getBlock(parent)!.children.indexOf(list[i - 1]));
      if (e.key === 'ArrowDown' && i < list.length - 1) moveBlocks([b.id], parent, getBlock(parent)!.children.indexOf(list[i + 1]) + 1);
      focusBlock(b.id, off);
      return;
    }
  }
  if (mod && e.altKey && /^Digit[0-9]$/.test(e.code)) {
    e.preventDefault();
    const t = DIGIT_TURN_INTO[e.code.slice(5)];
    if (t === 'page') {
      transact((tx) => tx.set(b.id, { type: 'page', props: {} }));
      navigate(b.id);
    } else {
      setType(b.id, t, { toggleable: undefined });
      focusBlock(b.id, 'end');
    }
    return;
  }

  switch (e.key) {
    case 'Enter': {
      if (e.nativeEvent.isComposing) return;
      if (b.type === 'code') {
        e.preventDefault();
        // keep indentation of current line
        const before = textBeforeCaret(el);
        const line = before.split('\n').pop() || '';
        const indent = line.match(/^\s*/)![0];
        document.execCommand('insertText', false, '\n' + indent);
        return;
      }
      if (e.shiftKey) {
        e.preventDefault();
        document.execCommand('insertLineBreak');
        return;
      }
      e.preventDefault();
      splitBlock(b, el);
      return;
    }
    case 'Backspace': {
      if (!isCaretAtStart(el)) return;
      e.preventDefault();
      if (b.type === 'code') {
        if (!el.textContent) setType(b.id, 'text');
        focusBlock(b.id, 'start');
        return;
      }
      if (b.type !== 'text') {
        setType(b.id, 'text', { toggleable: undefined, icon: b.type === 'callout' ? undefined : b.props.icon, color: b.type === 'callout' ? undefined : b.props.color });
        focusBlock(b.id, 'start');
        return;
      }
      const parent = getBlock(b.parent);
      if (!isContainer(parent)) {
        outdentBlocks([b.id]);
        focusBlock(b.id, 'start');
        return;
      }
      mergeWithPrevious(b, el);
      return;
    }
    case 'Delete': {
      if (!isCaretAtEnd(el) || b.type === 'code') return;
      e.preventDefault();
      mergeNext(b, el);
      return;
    }
    case 'Tab': {
      e.preventDefault();
      if (b.type === 'code') {
        if (!e.shiftKey) document.execCommand('insertText', false, '  ');
        return;
      }
      const off = getCaretOffset(el);
      if (e.shiftKey) outdentBlocks([b.id]);
      else indentBlocks([b.id]);
      focusBlock(b.id, off);
      return;
    }
    case 'ArrowUp': {
      if (e.shiftKey) {
        if (isCaretOnFirstLine(el) && isCaretAtStart(el)) {
          e.preventDefault();
          selectBlock(b.id);
        }
        return;
      }
      if (!isCaretOnFirstLine(el)) return;
      const prev = adjacentEditable(el, -1);
      if (!prev) return;
      e.preventDefault();
      moveCaretTo(prev, -1, getCaretRect()?.left);
      return;
    }
    case 'ArrowDown': {
      if (e.shiftKey) {
        if (isCaretOnLastLine(el) && isCaretAtEnd(el)) {
          e.preventDefault();
          selectBlock(b.id);
        }
        return;
      }
      if (!isCaretOnLastLine(el)) return;
      const next = adjacentEditable(el, 1);
      if (!next) return;
      e.preventDefault();
      moveCaretTo(next, 1, getCaretRect()?.left);
      return;
    }
    case 'ArrowLeft': {
      if (e.shiftKey || !isCaretAtStart(el)) return;
      const prev = adjacentEditable(el, -1);
      if (!prev) return;
      e.preventDefault();
      setCaret(prev, 'end');
      return;
    }
    case 'ArrowRight': {
      if (e.shiftKey || !isCaretAtEnd(el)) return;
      const next = adjacentEditable(el, 1);
      if (!next) return;
      e.preventDefault();
      setCaret(next, 'start');
      return;
    }
    case 'Escape': {
      e.preventDefault();
      selectBlock(b.id);
      return;
    }
  }
}

/** Called after each input event: markdown shortcuts + inline menus */
export function handleAfterInput(el: HTMLElement, e: InputEvent, b: Block) {
  const data = e.data;
  const ui = useEditorUI.getState();
  // update/close open inline menu
  if (ui.menu && ui.menu.blockId === b.id) {
    const off = getCaretOffset(el);
    const text = el.textContent || '';
    const qStart = ui.menu.start + ui.menu.triggerLen;
    if (off < qStart || (ui.menu.triggerLen > 0 && text.slice(ui.menu.start, ui.menu.start + ui.menu.triggerLen) !== triggerText(ui.menu.mode))) {
      useEditorUI.setState({ menu: null });
    } else {
      const q = text.slice(qStart, off);
      if (q.length > 40 || q.includes('\n') || (ui.menu.mode !== 'slash' && /\s\s/.test(q)) || (ui.menu.mode === 'emoji' && /\s/.test(q))) useEditorUI.setState({ menu: null });
      else useEditorUI.setState({ menu: { ...ui.menu, query: q } });
    }
  }
  if (b.type === 'code') return;
  if (e.inputType !== 'insertText' || !data) return;

  const before = textBeforeCaret(el);
  const rect = () => getCaretRect() || el.getBoundingClientRect();

  if (data === '/') {
    useEditorUI.setState({ menu: { mode: 'slash', blockId: b.id, start: before.length - 1, triggerLen: 1, query: '', rect: rect() } });
    return;
  }
  if (data === '@' && (before.length === 1 || /\s/.test(before[before.length - 2]))) {
    useEditorUI.setState({ menu: { mode: 'mention', blockId: b.id, start: before.length - 1, triggerLen: 1, query: '', rect: rect() } });
    return;
  }
  if (data === '[' && before.endsWith('[[')) {
    useEditorUI.setState({ menu: { mode: 'link', blockId: b.id, start: before.length - 2, triggerLen: 2, query: '', rect: rect() } });
    return;
  }
  if (data === ':' && (before.length === 1 || /\s/.test(before[before.length - 2]))) {
    useEditorUI.setState({ menu: { mode: 'emoji', blockId: b.id, start: before.length - 1, triggerLen: 1, query: '', rect: rect() } });
    return;
  }

  // block-level markdown shortcuts (typed at the very start of the block)
  if (data === ' ') {
    const prefix = before.slice(0, -1).replace(/ /g, ' ');
    if (before.length - 1 === prefix.length && before === (el.textContent || '').slice(0, before.length)) {
      const map: Record<string, [BlockType, any?]> = {
        '#': ['h1'], '##': ['h2'], '###': ['h3'], '-': ['bulleted'], '*': ['bulleted'], '+': ['bulleted'], '•': ['bulleted'],
        '[]': ['todo', { checked: false }], '[ ]': ['todo', { checked: false }], '[x]': ['todo', { checked: true }],
        '>': ['toggle', { open: true }], '"': ['quote'], '“': ['quote'], '1.': ['numbered'], 'a.': ['numbered'], 'i.': ['numbered'],
        '#>': ['h1', { toggleable: true, open: true }], '##>': ['h2', { toggleable: true, open: true }], '###>': ['h3', { toggleable: true, open: true }],
      };
      const hit = map[prefix];
      if (hit && (b.type === 'text' || (prefix.startsWith('#') && b.type[0] === 'h') || b.type === 'bulleted' || b.type === 'numbered' || b.type === 'todo')) {
        if (hit[0] === b.type && !hit[1]) return;
        setCaret(el, 0, before.length);
        document.execCommand('delete');
        setText(b.id, el.innerHTML);
        setType(b.id, hit[0], { toggleable: undefined, ...(hit[1] || {}) });
        focusBlock(b.id, 'start');
        return;
      }
    }
  }
  if (data === '`' && before === '```' && (el.textContent || '') === '```') {
    el.textContent = '';
    setText(b.id, '');
    setType(b.id, 'code', { language: 'plain text' });
    focusBlock(b.id, 'start');
    return;
  }
  if (data === '-' && before === '---' && (el.textContent || '') === '---' && b.type === 'text') {
    el.textContent = '';
    transact((tx) => {
      tx.set(b.id, { type: 'divider', text: '' });
      const nb = makeBlock('text', { parent: b.parent });
      tx.put(nb);
      tx.attach(nb.id, b.parent, indexInParent(b.id) + 1);
      setTimeout(() => focusBlock(nb.id, 'start'));
    });
    return;
  }
  // inline markdown (**bold**, `code`…)
  if ('*_`~'.includes(data)) {
    if (applyInlineMarkdown(el)) setText(b.id, el.innerHTML);
  }
}

function triggerText(mode: string) {
  return mode === 'slash' ? '/' : mode === 'mention' ? '@' : mode === 'link' ? '[[' : ':';
}

export { editableFor };
export const _unused = useStore;
