import type { BlockProps, ID, PropDef, PropType } from './types';
import { S, materializeList, type Spec } from './spec';
import { makeProp, makeView, opt, randomColor, TITLE_PROP } from './db';
import { blockTypeForFile, saveFile } from './files';
import { insertTree } from './store';
import { escapeHtml, sanitizeHtml, toISODate, uid } from './utils';
import { unzip } from 'fflate';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

const ext = (name: string) => (name.match(/\.([^.\/]+)$/)?.[1] || '').toLowerCase();

/** Strip extension and Notion export ids ("Page 1a2b…32hex") */
export function baseName(name: string) {
  const file = name.split('/').pop() || name;
  return cleanName(file.replace(/\.[^.]+$/, ''));
}
function cleanName(s: string) {
  return s.replace(/_all$/i, '').replace(/\s+[0-9a-f]{32}$/i, '').trim() || 'Untitled';
}

export type ImportKind = 'markdown' | 'text' | 'html' | 'csv' | 'media';

export function importKind(file: { name: string; type: string }): ImportKind {
  const e = ext(file.name);
  if (e === 'md' || e === 'markdown' || e === 'mdown' || e === 'mkd') return 'markdown';
  if (e === 'txt' || e === 'text') return 'text';
  if (e === 'html' || e === 'htm') return 'html';
  if (e === 'csv' || e === 'tsv') return 'csv';
  if (!e && file.type === 'text/plain') return 'text';
  return 'media';
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

/** Convert inline markdown to the editor's sanitized HTML subset. */
export function mdInline(src: string): string {
  const codes: string[] = [];
  let s = src.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _t, code) => {
    codes.push(`<code>${escapeHtml(code.trim() ? code.replace(/^ (.*) $/, '$1') : code)}</code>`);
    return `\u0000${codes.length - 1}\u0000`;
  });
  // backslash escapes
  const escs: string[] = [];
  s = s.replace(/\\([\\`*_{}\[\]()#+\-.!~|>])/g, (_, ch) => {
    escs.push(ch);
    return `\u0001${escs.length - 1}\u0001`;
  });
  s = escapeHtml(s);
  // images inline → link
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, url) => `<a href="${url}">${alt || url}</a>`);
  // links
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, text, url) => `<a href="${url}">${text}</a>`);
  // autolinks
  s = s.replace(/&lt;(https?:\/\/[^\s&]+)&gt;/g, '<a href="$1">$1</a>');
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2">$2</a>');
  // bold / italic / strike / highlight
  s = s.replace(/\*\*\*(?=\S)([\s\S]*?\S)\*\*\*/g, '<b><i>$1</i></b>');
  s = s.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<b>$1</b>');
  s = s.replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<b>$2</b>');
  s = s.replace(/(^|[^*\w])\*(?=[^\s*])([\s\S]*?[^\s*])\*(?!\*)/g, '$1<i>$2</i>');
  s = s.replace(/(^|[^\w])_(?=[^\s_])([\s\S]*?[^\s_])_(?!\w)/g, '$1<i>$2</i>');
  s = s.replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<s>$1</s>');
  s = s.replace(/==(?=\S)([\s\S]*?\S)==/g, '<mark>$1</mark>');
  s = s.replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  s = s.replace(/\u0001(\d+)\u0001/g, (_, i) => escapeHtml(escs[+i]));
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[+i]);
  return sanitizeHtml(s);
}

function splitTableRow(line: string): string[] {
  let l = line.trim();
  if (l.startsWith('|')) l = l.slice(1);
  if (l.endsWith('|') && !l.endsWith('\\|')) l = l.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (ch === '\\' && l[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (ch === '`') {
      inCode = !inCode;
      cur += ch;
    } else if (ch === '|' && !inCode) {
      cells.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const TODO_RE = /^\[([ xX])\]\s+(.*)$/;

export function parseMarkdown(md: string, fallbackTitle = 'Untitled'): { title: string; blocks: Spec[] } {
  const lines = md.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  // strip YAML front matter
  let start = 0;
  let fmTitle = '';
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
    if (end > 0) {
      for (const l of lines.slice(1, end)) {
        const m = l.match(/^title:\s*["']?(.*?)["']?\s*$/);
        if (m) fmTitle = m[1];
      }
      start = end + 1;
    }
  }
  const out: Spec[] = [];
  // list stack: indent → spec
  let stack: { indent: number; spec: Spec }[] = [];
  let para: string[] = [];

  const flushPara = () => {
    if (para.length) {
      out.push(S('text', mdInline(para.join(' ').trim())));
      para = [];
    }
  };
  const endList = () => {
    stack = [];
  };

  let i = start;
  while (i < lines.length) {
    const raw = lines[i];
    const line = raw.trimEnd();
    const trimmed = line.trim();

    // fenced code
    const fence = trimmed.match(/^(```+|~~~+)\s*([\w#+.-]*)/);
    if (fence) {
      flushPara();
      const marker = fence[1];
      const lang = fence[2] || '';
      const body: string[] = [];
      const indent = line.length - line.trimStart().length;
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) {
        body.push(lines[i].slice(Math.min(indent, lines[i].length - lines[i].trimStart().length)));
        i++;
      }
      i++;
      const spec = S('code', body.join('\n'), { language: normalizeLang(lang) });
      if (stack.length && indent > 0) stack[stack.length - 1].spec.c!.push(spec);
      else {
        endList();
        out.push(spec);
      }
      continue;
    }

    // block equation
    if (trimmed.startsWith('$$')) {
      flushPara();
      endList();
      let expr = trimmed.slice(2);
      if (expr.endsWith('$$') && expr.length > 2) expr = expr.slice(0, -2);
      else {
        const body: string[] = expr ? [expr] : [];
        i++;
        while (i < lines.length && !lines[i].trim().endsWith('$$')) body.push(lines[i++]);
        if (i < lines.length) {
          const last = lines[i].trim().slice(0, -2);
          if (last) body.push(last);
        }
        expr = body.join('\n');
      }
      out.push(S('equation', '', { expression: expr.trim() }));
      i++;
      continue;
    }

    if (!trimmed) {
      flushPara();
      // a blank line doesn't end a list if the next non-blank line is indented / a list item
      const next = lines.slice(i + 1).find((l) => l.trim());
      if (!next || !(LIST_RE.test(next) || /^\s{2,}/.test(next))) endList();
      i++;
      continue;
    }

    // headings
    const h = trimmed.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      flushPara();
      endList();
      const level = Math.min(3, h[1].length);
      out.push(S(`h${level}` as 'h1', mdInline(h[2])));
      i++;
      continue;
    }
    // setext headings
    if (para.length === 0 && i + 1 < lines.length && /^(=+|-+)\s*$/.test(lines[i + 1].trim()) && !LIST_RE.test(line) && lines[i + 1].trim().length >= 2) {
      endList();
      out.push(S(lines[i + 1].trim()[0] === '=' ? 'h1' : 'h2', mdInline(trimmed)));
      i += 2;
      continue;
    }

    // hr
    if (/^([-*_])(\s*\1){2,}$/.test(trimmed)) {
      flushPara();
      endList();
      out.push(S('divider'));
      i++;
      continue;
    }

    // images on their own line
    const img = trimmed.match(/^!\[([^\]]*)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)$/);
    if (img) {
      flushPara();
      endList();
      out.push(S('image', '', { url: img[2], caption: img[1] || undefined }));
      i++;
      continue;
    }

    // tables
    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      flushPara();
      endList();
      const header = splitTableRow(trimmed);
      const rows: string[][] = [header.map(mdInline)];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = splitTableRow(lines[i]);
        rows.push(header.map((_, ci) => mdInline(cells[ci] || '')));
        i++;
      }
      out.push(S('table', '', { rows, headerRow: true }));
      continue;
    }

    // blockquote / callout
    if (trimmed.startsWith('>')) {
      flushPara();
      endList();
      const body: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        body.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const callout = body[0]?.match(/^\[!(\w+)\]\s*(.*)$/);
      if (callout) {
        const kind = callout[1].toLowerCase();
        const icon = { note: 'ℹ️', tip: '💡', important: '❗', warning: '⚠️', caution: '🛑' }[kind] || '💡';
        const text = [callout[2], ...body.slice(1)].filter(Boolean).map(mdInline).join('<br>');
        out.push(S('callout', text, { icon, color: 'gray_bg' }));
      } else {
        // nested blank-line-separated paragraphs within a quote are joined by line breaks
        out.push(S('quote', body.map(mdInline).join('<br>').replace(/(<br>){3,}/g, '<br><br>')));
      }
      continue;
    }

    // Notion export callouts: <aside> 💡 text … </aside>
    if (/^<aside>/i.test(trimmed)) {
      flushPara();
      endList();
      const body: string[] = [trimmed.replace(/^<aside>/i, '')];
      i++;
      while (i < lines.length && !/<\/aside>\s*$/i.test(lines[i].trim())) body.push(lines[i++]);
      if (i < lines.length) body.push(lines[i].replace(/<\/aside>\s*$/i, ''));
      i++;
      let src = body.join('\n').trim();
      let icon = '💡';
      const em = src.match(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*/u);
      if (em) {
        icon = em[1];
        src = src.slice(em[0].length);
      } else {
        const img = src.match(/^<img[^>]*src="([^"]+)"[^>]*\/?>\s*/i);
        if (img) src = src.slice(img[0].length);
      }
      const inner = parseMarkdown(src).blocks;
      const first = inner[0] && inner[0].t === 'text' ? inner.shift()! : null;
      out.push(S('callout', first?.x || '', { icon, color: 'gray_bg' }, inner));
      continue;
    }

    // <details> on its own line followed by <summary>…</summary>
    if (/^<details>$/i.test(trimmed) && /^<summary>.*<\/summary>$/i.test((lines[i + 1] || '').trim())) {
      lines[i + 1] = '<details>' + lines[i + 1].trim();
      i++;
      continue;
    }

    // html details/summary → toggle (single line form)
    const det = trimmed.match(/^<details>\s*<summary>(.*?)<\/summary>\s*$/i);
    if (det) {
      flushPara();
      endList();
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^<\/details>/i.test(lines[i].trim())) body.push(lines[i++]);
      i++;
      const inner = parseMarkdown(body.join('\n')).blocks;
      out.push(S('toggle', mdInline(det[1]), { open: false }, inner));
      continue;
    }

    // list items
    const li = line.match(LIST_RE);
    if (li) {
      flushPara();
      const indent = li[1].length;
      let text = li[3];
      let type: Spec['t'] = /^\d/.test(li[2]) ? 'numbered' : 'bulleted';
      const props: BlockProps = {};
      const todo = text.match(TODO_RE);
      if (todo) {
        type = 'todo';
        props.checked = todo[1].toLowerCase() === 'x';
        text = todo[2];
      }
      const spec = S(type, mdInline(text), props, []);
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      if (stack.length) stack[stack.length - 1].spec.c!.push(spec);
      else out.push(spec);
      stack.push({ indent, spec });
      i++;
      continue;
    }

    // continuation of a list item (indented text)
    if (stack.length && /^\s{2,}/.test(raw)) {
      const top = stack[stack.length - 1].spec;
      const indent = raw.length - raw.trimStart().length;
      if (indent > stack[stack.length - 1].indent) {
        top.c!.push(S('text', mdInline(trimmed)));
        i++;
        continue;
      }
    }

    // paragraph text
    if (stack.length && !para.length && !/^\s/.test(raw)) {
      // lazy continuation of the previous list item
      const prevBlank = !lines[i - 1]?.trim();
      if (!prevBlank) {
        const top = stack[stack.length - 1].spec;
        top.x = (top.x ? top.x + ' ' : '') + mdInline(trimmed);
        i++;
        continue;
      }
      endList();
    }
    // hard break: two trailing spaces or backslash
    if (/( {2,}|\\)$/.test(raw)) {
      para.push(trimmed.replace(/\\$/, '') + '<br>');
    } else para.push(trimmed);
    i++;
  }
  flushPara();

  // join hard-break markers
  for (const b of out) if (b.t === 'text' && b.x) b.x = b.x.replace(/<br> /g, '<br>');

  let title = fmTitle;
  if (!title && out[0]?.t === 'h1') {
    title = out[0].x ? new DOMParser().parseFromString(out[0].x, 'text/html').body.textContent || '' : '';
    out.shift();
  }
  return { title: title.trim() || fallbackTitle, blocks: out };
}

function normalizeLang(l: string) {
  const s = l.toLowerCase();
  const map: Record<string, string> = { js: 'javascript', ts: 'typescript', py: 'python', sh: 'bash', shell: 'bash', zsh: 'bash', yml: 'yaml', rb: 'ruby', md: 'markdown', 'c++': 'cpp', cs: 'csharp', 'c#': 'csharp', golang: 'go', rs: 'rust', kt: 'kotlin', plaintext: 'plain text', text: 'plain text', '': 'plain text' };
  return map[s] ?? s;
}

// ---------------------------------------------------------------------------
// Plain text
// ---------------------------------------------------------------------------

function linkify(escaped: string) {
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
}

export function parseText(txt: string, fallbackTitle = 'Untitled'): { title: string; blocks: Spec[] } {
  const lines = txt.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Spec[] = [];
  for (const l of lines) {
    if (!l.trim()) continue;
    blocks.push(S('text', linkify(escapeHtml(l.trimEnd()))));
  }
  return { title: fallbackTitle, blocks };
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

const INLINE_TAGS = new Set(['A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'CODE', 'SPAN', 'BR', 'MARK', 'SMALL', 'SUB', 'SUP', 'FONT', 'ABBR', 'TIME', 'LABEL', 'KBD', 'INS', 'Q', 'CITE']);

function inlineHtml(el: Element): string {
  return sanitizeHtml(el.innerHTML.replace(/\n\s*/g, ' ')).trim();
}

export function parseHtml(html: string, fallbackTitle = 'Untitled'): { title: string; blocks: Spec[] } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript,template,iframe[srcdoc],meta,link').forEach((n) => n.remove());
  let title = doc.querySelector('header h1.page-title, h1.page-title')?.textContent?.trim() || doc.title?.trim() || '';
  doc.querySelector('header')?.querySelectorAll('h1.page-title, .page-header-icon, .page-cover-image').forEach((n) => n.remove());

  const convertList = (list: Element, depth = 0): Spec[] => {
    const ordered = list.tagName === 'OL';
    const out: Spec[] = [];
    for (const li of Array.from(list.children)) {
      if (li.tagName !== 'LI') continue;
      const clone = li.cloneNode(true) as Element;
      const nested: Element[] = [];
      clone.querySelectorAll(':scope > ul, :scope > ol').forEach((n) => {
        nested.push(n);
        n.remove();
      });
      const nestedBlocks: Spec[] = [];
      // block-level children inside li (p/pre/etc.)
      const blockKids = Array.from(clone.children).filter((c) => !INLINE_TAGS.has(c.tagName) && c.tagName !== 'INPUT');
      let text = '';
      if (blockKids.length && blockKids[0].tagName === 'P') {
        text = inlineHtml(blockKids[0]);
        blockKids[0].remove();
        for (const b of blockKids.slice(1)) {
          nestedBlocks.push(...convertNodes([b]));
          b.remove();
        }
      }
      const checkbox = clone.querySelector('input[type=checkbox]');
      const checked = checkbox ? (checkbox as HTMLInputElement).hasAttribute('checked') : false;
      checkbox?.remove();
      const cls = li.className || '';
      const isTodo = !!checkbox || li.closest('ul.to-do-list') !== null;
      if (!text) text = inlineHtml(clone);
      for (const n of nested) nestedBlocks.push(...convertList(n, depth + 1));
      const type = isTodo ? 'todo' : ordered ? 'numbered' : 'bulleted';
      const props: BlockProps = isTodo ? { checked: checked || /checkbox-on/.test(li.innerHTML) || /\bchecked\b/.test(cls) } : {};
      out.push(S(type, text, props, nestedBlocks));
    }
    return out;
  };

  const convertNodes = (nodes: Node[]): Spec[] => {
    const out: Spec[] = [];
    let inline = '';
    const flush = () => {
      const t = sanitizeHtml(inline.replace(/\n\s*/g, ' ')).trim();
      if (t && t !== '<br>') out.push(S('text', t));
      inline = '';
    };
    for (const n of nodes) {
      if (n.nodeType === 3) {
        inline += escapeHtml(n.textContent || '');
        continue;
      }
      if (n.nodeType !== 1) continue;
      const el = n as Element;
      const tag = el.tagName;
      if (INLINE_TAGS.has(tag) && !el.querySelector('img,table,ul,ol,pre,p,div,h1,h2,h3')) {
        inline += tag === 'BR' ? '<br>' : el.outerHTML;
        continue;
      }
      flush();
      switch (tag) {
        case 'H1':
          out.push(S('h1', inlineHtml(el)));
          break;
        case 'H2':
          out.push(S('h2', inlineHtml(el)));
          break;
        case 'H3':
        case 'H4':
        case 'H5':
        case 'H6':
          out.push(S('h3', inlineHtml(el)));
          break;
        case 'P': {
          if (el.querySelector('img') && !el.textContent?.trim()) {
            out.push(...convertNodes(Array.from(el.childNodes)));
          } else {
            const t = inlineHtml(el);
            if (t) out.push(S('text', t));
          }
          break;
        }
        case 'UL':
        case 'OL':
          out.push(...convertList(el));
          break;
        case 'BLOCKQUOTE':
          out.push(S('quote', sanitizeHtml(el.innerHTML.replace(/\n\s*/g, ' ')).trim()));
          break;
        case 'ASIDE': {
          const icon = el.querySelector('.icon')?.textContent?.trim();
          el.querySelector('.icon')?.remove();
          out.push(S('callout', inlineHtml(el), { icon: icon || '💡', color: 'gray_bg' }));
          break;
        }
        case 'PRE': {
          const code = el.querySelector('code') || el;
          const lang = (code.className.match(/language-([\w+#-]+)/) || el.className.match(/language-([\w+#-]+)/))?.[1] || '';
          out.push(S('code', code.textContent || '', { language: normalizeLang(lang) }));
          break;
        }
        case 'HR':
          out.push(S('divider'));
          break;
        case 'IMG': {
          const src = el.getAttribute('src');
          if (src) out.push(S('image', '', { url: src, caption: el.getAttribute('alt') || undefined }));
          break;
        }
        case 'FIGURE': {
          const img = el.querySelector('img');
          const cap = el.querySelector('figcaption');
          if (img?.getAttribute('src')) {
            out.push(S('image', '', { url: img.getAttribute('src')!, caption: cap?.textContent?.trim() || img.getAttribute('alt') || undefined }));
          } else if (el.querySelector('a.bookmark, a[href]') && el.classList.contains('link-to-page') === false && el.querySelector('.bookmark')) {
            out.push(S('bookmark', '', { url: el.querySelector('a')!.getAttribute('href') || '' }));
          } else if (el.querySelector('table')) {
            out.push(...convertNodes([el.querySelector('table')!]));
          } else if (el.querySelector('aside, .callout') || el.classList.contains('callout')) {
            const icon = el.querySelector('.icon')?.textContent?.trim();
            el.querySelector('.icon')?.remove();
            out.push(S('callout', inlineHtml(el), { icon: icon || '💡', color: 'gray_bg' }));
          } else out.push(...convertNodes(Array.from(el.childNodes)));
          break;
        }
        case 'VIDEO':
        case 'AUDIO': {
          const src = el.getAttribute('src') || el.querySelector('source')?.getAttribute('src');
          if (src) out.push(S(tag === 'VIDEO' ? 'video' : 'audio', '', { url: src }));
          break;
        }
        case 'IFRAME': {
          const src = el.getAttribute('src');
          if (src) out.push(S('embed', '', { url: src }));
          break;
        }
        case 'TABLE': {
          const rows: string[][] = [];
          let headerRow = false;
          let headerCol = false;
          const trs = Array.from(el.querySelectorAll('tr'));
          trs.forEach((tr, ri) => {
            const cells = Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
            if (ri === 0 && cells.length && cells.every((c) => c.tagName === 'TH')) headerRow = true;
            if (ri === 1 && cells[0]?.tagName === 'TH') headerCol = true;
            rows.push(cells.map((c) => inlineHtml(c)));
          });
          if (tr0InThead(el)) headerRow = true;
          const width = Math.max(1, ...rows.map((r) => r.length));
          for (const r of rows) while (r.length < width) r.push('');
          if (rows.length) out.push(S('table', '', { rows, headerRow, headerCol: headerCol || undefined }));
          break;
        }
        case 'DETAILS': {
          const sum = el.querySelector('summary');
          const summary = sum ? inlineHtml(sum) : '';
          sum?.remove();
          out.push(S('toggle', summary, { open: false }, convertNodes(Array.from(el.childNodes))));
          break;
        }
        case 'DL':
        case 'DIV':
        case 'SECTION':
        case 'ARTICLE':
        case 'MAIN':
        case 'HEADER':
        case 'FOOTER':
        case 'NAV':
        case 'BODY':
        case 'CENTER':
        case 'FORM':
        default:
          out.push(...convertNodes(Array.from(el.childNodes)));
      }
    }
    flush();
    return out;
  };

  const blocks = convertNodes(Array.from(doc.body.childNodes));
  if (!title && blocks[0]?.t === 'h1') {
    title = new DOMParser().parseFromString(blocks[0].x || '', 'text/html').body.textContent || '';
    blocks.shift();
  } else if (title && blocks[0]?.t === 'h1') {
    const first = new DOMParser().parseFromString(blocks[0].x || '', 'text/html').body.textContent || '';
    if (first.trim() === title) blocks.shift();
  }
  return { title: cleanName(title || fallbackTitle), blocks };
}

function tr0InThead(table: Element) {
  return !!table.querySelector('thead tr');
}

// ---------------------------------------------------------------------------
// CSV / TSV
// ---------------------------------------------------------------------------

export function parseCsvRows(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^﻿/, '');
  if (!delimiter) {
    const first = src.split('\n')[0] || '';
    const counts = [',', '\t', ';'].map((d) => [d, first.split(d).length] as const);
    delimiter = counts.sort((a, b) => b[1] - a[1])[0][0];
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const BOOL_TRUE = ['true', 'yes', 'y', '✓', '✔', '✅', 'x', '1', 'checked', 'done'];
const BOOL_FALSE = ['false', 'no', 'n', '', '0', 'unchecked'];
const NUM_RE = /^[-+]?[$€£¥]?\s?\d{1,3}(,\d{3})*(\.\d+)?%?$|^[-+]?[$€£¥]?\s?\d+(\.\d+)?%?$/;
const DATE_RE = /^(\d{4}-\d{1,2}-\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?)?|\d{1,2}\/\d{1,2}\/\d{2,4}|[A-Z][a-z]+ \d{1,2}, \d{4}( \d{1,2}:\d{2}( ?[AP]M)?)?)$/;
const URL_RE = /^(https?:\/\/|www\.)\S+$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function detectType(values: string[]): PropType {
  const vals = values.map((v) => v.trim()).filter(Boolean);
  if (!vals.length) return 'text';
  const lower = vals.map((v) => v.toLowerCase());
  if (lower.every((v) => BOOL_TRUE.includes(v) || BOOL_FALSE.includes(v)) && !lower.every((v) => /^\d+$/.test(v))) {
    const hasTrue = lower.some((v) => BOOL_TRUE.includes(v));
    const hasFalse = lower.some((v) => BOOL_FALSE.includes(v));
    const marks = lower.every((v) => ['✓', '✔', '✅', 'x'].includes(v));
    if ((hasTrue && hasFalse) || (marks && values.some((v) => !v.trim()))) return 'checkbox';
  }
  if (vals.every((v) => NUM_RE.test(v))) return 'number';
  if (vals.every((v) => DATE_RE.test(v) && !isNaN(Date.parse(v.replace(' ', 'T'))) )) return 'date';
  if (vals.every((v) => URL_RE.test(v))) return 'url';
  if (vals.every((v) => EMAIL_RE.test(v))) return 'email';
  const distinct = new Set(vals);
  if (vals.length >= 5 && distinct.size <= 10 && distinct.size <= vals.length / 2 && vals.every((v) => v.length <= 40)) return 'select';
  return 'text';
}

function parseNumber(v: string): number | undefined {
  const s = v.trim();
  if (!s) return undefined;
  const pct = s.endsWith('%');
  const n = Number(s.replace(/[$€£¥,%\s]/g, ''));
  if (isNaN(n)) return undefined;
  return pct ? n / 100 : n;
}

function parseDate(v: string): { start: string } | undefined {
  const s = v.trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return { start: toISODate(new Date(y, m - 1, d)) };
  }
  const d = new Date(s.replace(/^(\d{4}-\d{1,2}-\d{1,2}) /, '$1T'));
  if (isNaN(d.getTime())) return undefined;
  const hasTime = /\d{1,2}:\d{2}/.test(s);
  if (!hasTime) return { start: toISODate(d) };
  const pad = (n: number) => String(n).padStart(2, '0');
  return { start: `${toISODate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

export function parseCsv(text: string, fallbackTitle = 'Untitled', delimiter?: string): Spec {
  const rows = parseCsvRows(text, delimiter);
  const header = (rows[0] || ['Name']).map((h, i) => h.trim() || (i === 0 ? 'Name' : `Column ${i + 1}`));
  const body = rows.slice(1);
  const schema: Record<ID, PropDef> = { [TITLE_PROP]: { id: TITLE_PROP, name: header[0], type: 'title' } };
  const order: ID[] = [TITLE_PROP];
  const cols: { prop: PropDef; idx: number }[] = [];
  const used = new Set([header[0]]);
  header.slice(1).forEach((name, k) => {
    const idx = k + 1;
    let n = name;
    let j = 2;
    while (used.has(n)) n = `${name} ${j++}`;
    used.add(n);
    const type = detectType(body.map((r) => r[idx] || ''));
    const prop = makeProp(type, n);
    if (type === 'number' && body.some((r) => /^[-+]?\$/.test((r[idx] || '').trim()))) prop.numberFormat = 'dollar';
    else if (type === 'number' && body.some((r) => (r[idx] || '').trim().endsWith('%'))) prop.numberFormat = 'percent';
    else if (type === 'number' && body.some((r) => /\d,\d{3}/.test(r[idx] || ''))) prop.numberFormat = 'comma';
    if (type === 'date') prop.includeTime = body.some((r) => /\d{1,2}:\d{2}/.test(r[idx] || ''));
    if (type === 'select') {
      const names = Array.from(new Set(body.map((r) => (r[idx] || '').trim()).filter(Boolean)));
      prop.options = names.map((nm) => opt(nm, randomColor()));
    }
    schema[prop.id] = prop;
    order.push(prop.id);
    cols.push({ prop, idx });
  });

  const rowSpecs: Spec[] = body.map((r) => {
    const values: Record<ID, any> = {};
    for (const { prop, idx } of cols) {
      const raw = (r[idx] || '').trim();
      if (!raw) continue;
      switch (prop.type) {
        case 'number': {
          const n = parseNumber(raw);
          if (n !== undefined) values[prop.id] = n;
          break;
        }
        case 'checkbox':
          values[prop.id] = BOOL_TRUE.includes(raw.toLowerCase());
          break;
        case 'date': {
          const d = parseDate(raw);
          if (d) values[prop.id] = d;
          break;
        }
        case 'url':
          values[prop.id] = /^www\./i.test(raw) ? 'https://' + raw : raw;
          break;
        case 'select':
          values[prop.id] = prop.options!.find((o) => o.name === raw)?.id;
          break;
        default:
          values[prop.id] = raw;
      }
    }
    return S('page', escapeHtml((r[0] || '').trim()), { values });
  });

  const view = makeView('table', schema, 'Table');
  return S(
    'database',
    escapeHtml(fallbackTitle),
    { schema, propOrder: order, views: [view], activeView: view.id, inline: false },
    rowSpecs,
  );
}

// ---------------------------------------------------------------------------
// File → page spec
// ---------------------------------------------------------------------------

/** Resolve a relative asset (e.g. image) path referenced by a document within a folder upload. */
type AssetResolver = (path: string) => File | undefined;

async function attachAssets(specs: Spec[], resolve?: AssetResolver) {
  if (!resolve) return;
  const walk = async (list: Spec[]) => {
    for (const s of list) {
      if ((s.t === 'image' || s.t === 'video' || s.t === 'audio' || s.t === 'file' || s.t === 'pdf') && s.p?.url && !/^(https?:|data:|blob:)/i.test(s.p.url)) {
        const f = resolve(s.p.url);
        if (f) {
          const meta = await saveFile(f);
          const { url, ...rest } = s.p;
          s.p = { ...rest, fileId: meta.id, name: meta.name, size: meta.size, mime: meta.type };
          s.t = blockTypeForFile(f);
        }
      }
      const lone = s.t === 'text' && s.x ? s.x.match(/^<a href="([^"]+)">[^<]*<\/a>$/) : null;
      if (lone && !/^(https?:|mailto:|#|data:|blob:)/i.test(lone[1]) && !/\.(md|csv|html?)$/i.test(lone[1])) {
        const f = resolve(lone[1]);
        if (f) {
          const meta = await saveFile(f);
          s.t = blockTypeForFile(f);
          s.x = '';
          s.p = { ...(s.p || {}), fileId: meta.id, name: meta.name, size: meta.size, mime: meta.type };
        }
      }
      if (s.c) await walk(s.c);
    }
  };
  await walk(specs);
}

// ---------------------------------------------------------------------------
// ZIP archives (Notion's "Export workspace" produces nested Part-N.zip files)
// ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav',
  md: 'text/markdown', csv: 'text/csv', html: 'text/html', txt: 'text/plain', json: 'application/json',
};

function unzipAsync(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((res, rej) => unzip(data, (err, out) => (err ? rej(err) : res(out))));
}

function withPath(file: File, path: string): File {
  Object.defineProperty(file, 'webkitRelativePath', { value: path, configurable: true });
  return file;
}

/** Replace every .zip in the list by its contents (recursively), keeping folder paths. */
export async function expandZips(files: File[]): Promise<{ files: File[]; hadZip: boolean }> {
  const out: File[] = [];
  let hadZip = false;
  const visit = async (data: Uint8Array, prefix: string) => {
    const entries = await unzipAsync(data);
    for (const [path, bytes] of Object.entries(entries)) {
      if (path.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(path)) continue;
      if (ext(path) === 'zip') {
        await visit(bytes, prefix);
        continue;
      }
      const name = path.split('/').pop()!;
      const f = new File([bytes as BlobPart], name, { type: MIME[ext(name)] || '' });
      out.push(withPath(f, prefix + path));
    }
  };
  for (const f of files) {
    if (ext(f.name) === 'zip') {
      hadZip = true;
      await visit(new Uint8Array(await f.arrayBuffer()), '');
    } else out.push(f);
  }
  return { files: out, hadZip };
}

/** Convert a single file into a page (or database) spec. */
export async function fileToSpec(file: File, resolve?: AssetResolver): Promise<Spec> {
  const kind = importKind(file);
  const fallback = baseName(file.name);
  if (kind === 'csv') {
    const text = await file.text();
    return parseCsv(text, fallback, ext(file.name) === 'tsv' ? '\t' : undefined);
  }
  if (kind === 'markdown' || kind === 'text' || kind === 'html') {
    const text = await file.text();
    const { title, blocks } =
      kind === 'markdown' ? parseMarkdown(text, fallback) : kind === 'html' ? parseHtml(text, fallback) : parseText(text, fallback);
    await attachAssets(blocks, resolve);
    return S('page', escapeHtml(title), {}, blocks);
  }
  const meta = await saveFile(file);
  const type = blockTypeForFile(file);
  return S('page', escapeHtml(file.name.replace(/\.[^.]+$/, '') || file.name), {}, [
    S(type, '', { fileId: meta.id, name: meta.name, size: meta.size, mime: meta.type }),
  ]);
}

// ---------------------------------------------------------------------------
// Bulk import
// ---------------------------------------------------------------------------

export interface ImportProgress {
  name: string;
  status: 'pending' | 'importing' | 'done' | 'error';
  error?: string;
}

interface FolderNode {
  name: string;
  folders: Map<string, FolderNode>;
  files: File[];
}

function relPath(f: File): string {
  return (f as any).webkitRelativePath || (f as any).path || f.name;
}

function normalizePath(p: string) {
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

/**
 * Import files, creating one page per file. Files from a folder upload (webkitdirectory) are
 * nested by folder: each folder becomes a page that contains its files' pages. A folder named
 * like a sibling document ("Page.md" + "Page/") is merged into that document's page (Notion export layout).
 * Returns the ids of the created top-level pages.
 */
export async function importFiles(
  files: File[],
  parent: string | null,
  onProgress?: (items: ImportProgress[]) => void,
): Promise<string[]> {
  const expanded = await expandZips(files);
  files = expanded.files;
  const progress: ImportProgress[] = files.map((f) => ({ name: relPath(f), status: 'pending' }));
  const report = () => onProgress?.(progress.map((p) => ({ ...p })));
  report();
  const indexOf = new Map(files.map((f, i) => [f, i] as const));

  const byPath = new Map<string, File>();
  const byLoosePath = new Map<string, File>();
  const loose = (p: string) => p.split('/').map((seg) => seg.replace(/\s+[0-9a-f]{32}(?=(\.[^.]+)?$)/i, '').toLowerCase()).join('/');
  for (const f of files) {
    byPath.set(normalizePath(relPath(f)), f);
    byLoosePath.set(loose(normalizePath(relPath(f))), f);
  }
  const makeResolver = (f: File): AssetResolver => {
    const dir = relPath(f).split('/').slice(0, -1).join('/');
    return (p: string) => {
      let path = p;
      try {
        path = decodeURIComponent(p);
      } catch {
        /* keep raw */
      }
      const full = normalizePath(dir ? dir + '/' + path : path);
      return byPath.get(full) || byLoosePath.get(loose(full));
    };
  };
  // files referenced as assets by docs shouldn't also become their own pages
  const consumed = new Set<File>();
  const sourceOf = new WeakMap<Spec, string>();
  const idOfKey = new Map<string, string>();

  const convert = async (f: File): Promise<Spec | null> => {
    const i = indexOf.get(f)!;
    progress[i].status = 'importing';
    report();
    try {
      const base = makeResolver(f);
      const spec = await fileToSpec(f, (p) => {
        const hit = base(p);
        if (hit) consumed.add(hit);
        return hit;
      });
      sourceOf.set(spec, relPath(f));
      spec.id = uid();
      const nid = f.name.match(/([0-9a-f]{32})(?:_all)?\.[^.]+$/i)?.[1];
      if (nid) spec.p = { ...(spec.p || {}), notionId: nid.toLowerCase() };
      idOfKey.set(keyOf(relPath(f)), spec.id);
      progress[i].status = 'done';
      report();
      return spec;
    } catch (e) {
      progress[i].status = 'error';
      progress[i].error = e instanceof Error ? e.message : String(e);
      report();
      return null;
    }
  };

  const insert = (spec: Spec): ID => {
    const { blocks, rootIds } = materializeList([spec], parent);
    insertTree(blocks, rootIds, parent);
    return rootIds[0];
  };

  const isFolderUpload = expanded.hadZip || files.some((f) => relPath(f).includes('/'));
  if (!isFolderUpload) {
    const ids: ID[] = [];
    for (const f of files) {
      const spec = await convert(f);
      if (spec) ids.push(insert(spec));
    }
    return ids;
  }

  // build folder tree
  const root: FolderNode = { name: '', folders: new Map(), files: [] };
  for (const f of files) {
    if (/(^|\/)\.[^/]*$/.test(relPath(f)) || /(^|\/)(__MACOSX|\.DS_Store)/.test(relPath(f))) {
      progress[indexOf.get(f)!].status = 'done';
      continue;
    }
    const parts = relPath(f).split('/');
    let node = root;
    for (const seg of parts.slice(0, -1)) {
      if (!node.folders.has(seg)) node.folders.set(seg, { name: seg, folders: new Map(), files: [] });
      node = node.folders.get(seg)!;
    }
    node.files.push(f);
  }

  const DOC_KINDS: ImportKind[] = ['markdown', 'html', 'text', 'csv'];
  const buildFolder = async (node: FolderNode): Promise<Spec[]> => {
    // documents first so assets they reference can be consumed
    const names = new Set(node.files.map((f) => f.name));
    const docs = node.files.filter((f) => {
      if (!DOC_KINDS.includes(importKind(f))) return false;
      const dup = ext(f.name) === 'csv' && !/_all\.csv$/i.test(f.name) && names.has(f.name.replace(/\.csv$/i, '_all.csv'));
      if (dup) progress[indexOf.get(f)!].status = 'done';
      return !dup;
    });
    const media = node.files.filter((f) => !DOC_KINDS.includes(importKind(f)));
    const docSpecs = new Map<string, Spec>();
    const out: Spec[] = [];
    for (const f of docs) {
      const spec = await convert(f);
      if (!spec) continue;
      docSpecs.set(f.name.replace(/\.[^.]+$/, '').replace(/_all$/i, ''), spec);
      out.push(spec);
    }
    for (const [name, sub] of node.folders) {
      const children = await buildFolder(sub);
      const twin = docSpecs.get(name);
      if (twin && twin.t === 'page') {
        // Notion export layout: "Page.md" + "Page/" → children belong to the page,
        // placed where the page links to them
        twin.c = placeLinkedChildren(twin.c || [], children);
      } else if (twin && twin.t === 'database') {
        // "DB.csv" + "DB/" → each row's page content lives in "DB/Row.md"
        mergeRowPages(twin, children);
      } else if (children.length) {
        out.push(S('page', escapeHtml(cleanName(name)), {}, children));
      }
    }
    // assets: subfolder docs may have consumed files in this folder too, so check last
    for (const f of media) {
      if (consumed.has(f)) {
        progress[indexOf.get(f)!].status = 'done';
        continue;
      }
      const spec = await convert(f);
      if (spec) out.push(spec);
    }
    report();
    return out;
  };

  let top = root;
  while (expanded.hadZip && !top.files.length && top.folders.size === 1) {
    const only = [...top.folders.values()][0];
    if (/\s[0-9a-f]{32}$/i.test(only.name)) break;
    top = only;
  }
  const ids: ID[] = [];
  // top-level folders become pages; loose top-level files are imported as-is
  const built = await buildFolder(top);
  // links between exported pages ("Other%20Page%20<id>.md") → links to the imported pages
  const relink = (list: Spec[]) => {
    for (const sp of list) {
      if (sp.x && sp.x.includes('href=')) {
        sp.x = sp.x.replace(/href="([^"]+\.(?:md|csv))"/gi, (m, href) => {
          const id = idOfKey.get(keyOf(href));
          return id ? `href="#/${id}"` : m;
        });
      }
      if (sp.c) relink(sp.c);
    }
  };
  relink(built);
  for (const spec of built) ids.push(insert(spec));
  return ids;

  function keyOf(path: string) {
    let p = path.split('/').pop() || path;
    try {
      p = decodeURIComponent(p);
    } catch {
      /* raw */
    }
    return p.replace(/\.[^.]+$/, '').replace(/_all$/i, '').toLowerCase();
  }

  function placeLinkedChildren(blocks: Spec[], children: Spec[]): Spec[] {
    const byKey = new Map<string, Spec>();
    for (const c of children) {
      const src = sourceOf.get(c);
      if (src) byKey.set(keyOf(src), c);
    }
    const used = new Set<Spec>();
    const out = blocks.map((b) => {
      const m = b.t === 'text' && b.x ? b.x.match(/^<a href="([^"]+\.(?:md|csv))">[^<]*<\/a>$/i) : null;
      const hit = m && byKey.get(keyOf(m[1]));
      if (hit && !used.has(hit)) {
        used.add(hit);
        return hit;
      }
      return b;
    });
    return [...out, ...children.filter((c) => !used.has(c))];
  }

  function mergeRowPages(db: Spec, pages: Spec[]) {
    const schema = (db.p?.schema || {}) as Record<string, PropDef>;
    const propNames = new Set(Object.values(schema).map((d) => d.name.toLowerCase()));
    const rows = db.c || [];
    const byTitle = new Map<string, Spec[]>();
    for (const r of rows) {
      const k = (r.x || '').trim().toLowerCase();
      if (!byTitle.has(k)) byTitle.set(k, []);
      byTitle.get(k)!.push(r);
    }
    const isPropLine = (b: Spec) => {
      if (b.t !== 'text') return false;
      const lines = (b.x || '').replace(/<[^>]+>/g, '\n').split(/\n+/).map((l) => l.trim()).filter(Boolean);
      return lines.length > 0 && lines.every((l) => {
        const k = l.match(/^([^:]{1,80}):\s/);
        return !!k && propNames.has(k[1].trim().toLowerCase());
      });
    };
    for (const pg of pages) {
      if (pg.t !== 'page') continue;
      const body = [...(pg.c || [])];
      while (body.length && isPropLine(body[0])) body.shift();
      const k = (pg.x || '').trim().toLowerCase();
      const row = byTitle.get(k)?.shift();
      if (row) row.c = [...(row.c || []), ...body];
      else rows.push({ ...pg, c: body });
    }
    db.c = rows;
  }
}
