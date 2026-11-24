import type { Block, ID } from '../../lib/types';
import { S, materializeList, type Spec } from '../../lib/spec';
import { escapeHtml, plainText, sanitizeHtml } from '../../lib/utils';
import { cloneTree, getBlock, insertTree, isPageLike, transact, useStore, pageTitle } from '../../lib/store';

export const BLOCK_MIME = 'application/x-notion-clone-blocks';

export function inlineMd(s: string): string {
  let h = escapeHtml(s);
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/__([^_]+)__/g, '<b>$1</b>');
  h = h.replace(/(^|[^*])\*([^*]+)\*/g, '$1<i>$2</i>').replace(/(^|[^\w_])_([^_]+)_/g, '$1<i>$2</i>');
  h = h.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, u) => (/^(https?:|mailto:|#)/.test(u) ? `<a href="${u}">${t}</a>` : t));
  h = h.replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2">$2</a>');
  return h;
}

/** Parse markdown-ish multi-line text into block specs (with nesting via indentation). */
export function markdownToSpecs(text: string): Spec[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const root: Spec[] = [];
  const stack: { indent: number; spec: Spec }[] = [];
  let i = 0;
  const push = (spec: Spec, indent: number) => {
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent && ['bulleted', 'numbered', 'todo', 'toggle', 'text', 'quote'].includes(parent.spec.t)) (parent.spec.c ||= []).push(spec);
    else root.push(spec);
    stack.push({ indent, spec });
  };
  while (i < lines.length) {
    const raw = lines[i];
    const indent = raw.match(/^\s*/)![0].replace(/\t/g, '    ').length;
    const line = raw.trim();
    if (!line) {
      i++;
      stack.length = 0;
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^```(\w*)/))) {
      const lang = m[1] || 'plain text';
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) body.push(lines[i++]);
      i++;
      push(S('code', body.join('\n'), { language: lang }), indent);
      continue;
    }
    if ((m = line.match(/^(#{1,3})\s+(.*)/))) push(S((['h1', 'h2', 'h3'] as const)[m[1].length - 1], inlineMd(m[2])), indent);
    else if ((m = line.match(/^[-*+]\s+\[( |x|X)\]\s*(.*)/))) push(S('todo', inlineMd(m[2]), { checked: m[1] !== ' ' }), indent);
    else if ((m = line.match(/^\[( |x|X)?\]\s*(.*)/))) push(S('todo', inlineMd(m[2]), { checked: !!m[1] && m[1] !== ' ' }), indent);
    else if ((m = line.match(/^[-*+•]\s+(.*)/))) push(S('bulleted', inlineMd(m[1])), indent);
    else if ((m = line.match(/^\d+[.)]\s+(.*)/))) push(S('numbered', inlineMd(m[1])), indent);
    else if ((m = line.match(/^>\s?(.*)/))) push(S('quote', inlineMd(m[1])), indent);
    else if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) push(S('divider'), indent);
    else if ((m = line.match(/^!\[([^\]]*)\]\(([^)]+)\)/))) push(S('image', '', { url: m[2], caption: m[1] }), indent);
    else if (/^\|.*\|$/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        const cells = lines[i].trim().slice(1, -1).split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells.map(inlineMd));
        i++;
      }
      push(S('table', '', { rows, headerRow: true }), indent);
      continue;
    } else push(S('text', inlineMd(line)), indent);
    i++;
  }
  return root;
}

/** Copy blocks to the clipboard (internal JSON + markdown + html) */
export function copyBlocks(ids: ID[], e?: ClipboardEvent) {
  const blocks = useStore.getState().blocks;
  const trees: Block[][] = ids.map((id) => cloneTree(id, blocks));
  const md = ids.map((id) => blockToMarkdown(id, blocks, 0)).join('\n');
  const payload = JSON.stringify(trees);
  if (e?.clipboardData) {
    e.clipboardData.setData('text/plain', md);
    e.clipboardData.setData(BLOCK_MIME, payload);
    e.preventDefault();
  } else {
    // fallback: async clipboard (plain text only) + in-memory
    navigator.clipboard?.writeText(md).catch(() => {});
  }
  lastInternal = { md, payload };
}

let lastInternal: { md: string; payload: string } | null = null;

/** Get internal blocks payload from a paste event, if any */
export function internalPayload(dt: DataTransfer | null): Block[][] | null {
  const raw = dt?.getData(BLOCK_MIME);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  const text = dt?.getData('text/plain');
  if (lastInternal && text && text === lastInternal.md) return JSON.parse(lastInternal.payload);
  return null;
}

/** Insert copied trees after `afterId` (fresh ids). Returns new root ids. */
export function pasteTrees(trees: Block[][], parent: ID | null, index: number): ID[] {
  const all: Block[] = [];
  const roots: ID[] = [];
  for (const tree of trees) {
    // re-clone to get fresh ids
    const map: Record<ID, Block> = {};
    for (const b of tree) map[b.id] = b;
    const fresh = cloneTree(tree[0].id, map);
    all.push(...fresh);
    roots.push(fresh[0].id);
  }
  insertTree(all, roots, parent, index);
  return roots;
}

export function specsInsert(specs: Spec[], parent: ID | null, index: number): ID[] {
  const { blocks, rootIds } = materializeList(specs, parent);
  insertTree(blocks, rootIds, parent, index);
  return rootIds;
}

export function htmlLooksMultiBlock(html: string) {
  return /<(p|div|h[1-6]|li|ul|ol|blockquote|pre|table|tr|hr)\b/i.test(html);
}

/** Convert pasted rich HTML into block specs (subset). */
export function htmlToSpecs(html: string): Spec[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: Spec[] = [];
  const inline = (el: Element) => sanitizeHtml(el.innerHTML).replace(/^(<br>)+|(<br>)+$/g, '').trim();
  const walk = (el: Element, into: Spec[], listType?: 'bulleted' | 'numbered') => {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === 3) {
        const t = node.textContent?.trim();
        if (t) into.push(S('text', escapeHtml(t)));
        continue;
      }
      if (node.nodeType !== 1) continue;
      const n = node as Element;
      const tag = n.tagName;
      if (/^H[1-6]$/.test(tag)) into.push(S((['h1', 'h2', 'h3'] as const)[Math.min(2, Number(tag[1]) - 1)], inline(n)));
      else if (tag === 'P') {
        const h = inline(n);
        if (h) into.push(S('text', h));
      } else if (tag === 'UL' || tag === 'OL') walk(n, into, tag === 'UL' ? 'bulleted' : 'numbered');
      else if (tag === 'LI') {
        const nested = Array.from(n.children).filter((c) => c.tagName === 'UL' || c.tagName === 'OL');
        nested.forEach((c) => c.remove());
        const cb = n.querySelector('input[type=checkbox]');
        const spec = cb ? S('todo', inline(n), { checked: (cb as HTMLInputElement).checked }) : S(listType || 'bulleted', inline(n));
        for (const c of nested) walk(c, (spec.c ||= []), c.tagName === 'UL' ? 'bulleted' : 'numbered');
        into.push(spec);
      } else if (tag === 'BLOCKQUOTE') into.push(S('quote', inline(n)));
      else if (tag === 'PRE') into.push(S('code', n.textContent || '', { language: 'plain text' }));
      else if (tag === 'HR') into.push(S('divider'));
      else if (tag === 'IMG') into.push(S('image', '', { url: (n as HTMLImageElement).src }));
      else if (tag === 'TABLE') {
        const rows = Array.from(n.querySelectorAll('tr')).map((tr) => Array.from(tr.children).map((td) => inline(td)));
        into.push(S('table', '', { rows, headerRow: !!n.querySelector('th') }));
      } else if (['DIV', 'SECTION', 'ARTICLE', 'MAIN', 'BODY', 'SPAN', 'FIGURE'].includes(tag) && n.querySelector('p,div,h1,h2,h3,ul,ol,li,pre,blockquote,table,img,hr')) walk(n, into, listType);
      else {
        const h = sanitizeHtml((n as HTMLElement).outerHTML);
        if (plainText(h).trim()) into.push(S('text', h));
      }
    }
  };
  walk(doc.body, out);
  return out;
}

// ---------------------------------------------------------------------------
// Markdown serialization (for copy)
// ---------------------------------------------------------------------------
function htmlToMd(html: string) {
  return plainText(
    html
      .replace(/<b>(.*?)<\/b>/g, '**$1**')
      .replace(/<i>(.*?)<\/i>/g, '*$1*')
      .replace(/<code>(.*?)<\/code>/g, '`$1`')
      .replace(/<s>(.*?)<\/s>/g, '~~$1~~')
      .replace(/<a href="([^"]*)">(.*?)<\/a>/g, '[$2]($1)'),
  );
}

export function blockToMarkdown(id: ID, blocks: Record<ID, Block>, depth: number): string {
  const b = blocks[id];
  if (!b) return '';
  const pad = '  '.repeat(depth);
  const t = htmlToMd(b.text);
  let line = '';
  switch (b.type) {
    case 'h1': line = `# ${t}`; break;
    case 'h2': line = `## ${t}`; break;
    case 'h3': line = `### ${t}`; break;
    case 'todo': line = `- [${b.props.checked ? 'x' : ' '}] ${t}`; break;
    case 'bulleted': line = `- ${t}`; break;
    case 'numbered': line = `1. ${t}`; break;
    case 'toggle': line = `- ${t}`; break;
    case 'quote': line = `> ${t}`; break;
    case 'callout': line = `> ${b.props.icon || ''} ${t}`; break;
    case 'divider': line = '---'; break;
    case 'code': line = '```' + (b.props.language || '') + '\n' + b.text + '\n```'; break;
    case 'equation': line = `$$${b.props.expression || ''}$$`; break;
    case 'page': case 'database': line = `[${pageTitle(b)}](#/${b.id})`; break;
    case 'image': line = `![${b.props.caption || ''}](${b.props.url || ''})`; break;
    case 'bookmark': case 'embed': line = b.props.url || ''; break;
    case 'table': line = (b.props.rows || []).map((r, i) => `| ${r.map(htmlToMd).join(' | ')} |` + (i === 0 ? '\n|' + r.map(() => ' --- |').join('') : '')).join('\n'); break;
    case 'column_list': case 'column': return b.children.map((c) => blockToMarkdown(c, blocks, depth)).join('\n');
    default: line = t;
  }
  const kids = isPageLike(b) ? '' : b.children.map((c) => blockToMarkdown(c, blocks, depth + 1)).join('\n');
  return pad + line + (kids ? '\n' + kids : '');
}

export function deleteIfEmptyText(id: ID) {
  const b = getBlock(id);
  if (b && b.type === 'text' && !plainText(b.text).trim() && !b.children.length) {
    transact((tx) => {
      tx.detach(id);
      tx.deleteTree(id);
    });
    return true;
  }
  return false;
}
