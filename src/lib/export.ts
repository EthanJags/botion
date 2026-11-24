import type { Block, ID, PropDef } from './types';
import { childPages, currentWorkspace, getBlock, pageTitle, toast, useStore } from './store';
import { getFile } from './files';
import { download, escapeHtml, formatDateTime, plainText } from './utils';
import { TITLE_PROP } from './db';

// ---------------------------------------------------------------------------
// shared helpers
// ---------------------------------------------------------------------------

const blocksNow = () => useStore.getState().blocks;
const visibleKids = (b: Block, blocks: Record<ID, Block>) =>
  b.children.map((c) => blocks[c]).filter((c): c is Block => !!c && !c.trashed);

function safeFileName(s: string) {
  return (s || 'Untitled').replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 120) || 'Untitled';
}

function appLink(id: ID) {
  return `${location.origin}${location.pathname}#/${id}`;
}

function formatNumber(n: number, fmt?: PropDef['numberFormat']) {
  if (typeof n !== 'number' || isNaN(n)) return '';
  switch (fmt) {
    case 'comma':
      return n.toLocaleString();
    case 'percent':
      return `${+(n * 100).toFixed(2)}%`;
    case 'dollar':
      return n.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
    case 'euro':
      return n.toLocaleString(undefined, { style: 'currency', currency: 'EUR' });
    case 'pound':
      return n.toLocaleString(undefined, { style: 'currency', currency: 'GBP' });
    case 'yen':
      return n.toLocaleString(undefined, { style: 'currency', currency: 'JPY' });
    default:
      return String(n);
  }
}

/** Plain-text value of a database row property. */
export function formatPropValue(row: Block, prop: PropDef, blocks = blocksNow(), rowIndex = 0): string {
  if (prop.type === 'title' || prop.id === TITLE_PROP) return pageTitle(row);
  const v = row.props.values?.[prop.id];
  const optName = (id: any) => prop.options?.find((o) => o.id === id)?.name ?? '';
  switch (prop.type) {
    case 'number':
      return v === undefined || v === null || v === '' ? '' : formatNumber(Number(v), prop.numberFormat);
    case 'select':
    case 'status':
      return optName(v);
    case 'multi_select':
      return (Array.isArray(v) ? v : v ? [v] : []).map(optName).filter(Boolean).join(', ');
    case 'checkbox':
      return v ? 'Yes' : 'No';
    case 'date': {
      if (!v) return '';
      const fmt = (s: string) => (s.includes('T') ? s.replace('T', ' ').slice(0, 16) : s);
      return typeof v === 'string' ? fmt(v) : v.start ? fmt(v.start) + (v.end ? ' → ' + fmt(v.end) : '') : '';
    }
    case 'person':
    case 'created_by': {
      const name = useStore.getState().user.name || 'You';
      if (prop.type === 'created_by') return name;
      return (Array.isArray(v) ? v : v ? [v] : []).map((p: any) => (p === 'me' ? name : typeof p === 'string' ? p : p?.name || '')).join(', ');
    }
    case 'files':
      return (Array.isArray(v) ? v : []).map((f: any) => (typeof f === 'string' ? f : f?.name || f?.url || '')).join(', ');
    case 'relation':
      return (Array.isArray(v) ? v : []).map((id: ID) => pageTitle(blocks[id])).join(', ');
    case 'created_time':
      return formatDateTime(row.createdAt);
    case 'last_edited_time':
      return formatDateTime(row.updatedAt);
    case 'unique_id':
      return `${prop.prefix ? prop.prefix + '-' : ''}${v ?? rowIndex + 1}`;
    case 'formula':
      return v === undefined || v === null ? '' : String(v);
    default:
      return v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
}

function dbColumns(db: Block): PropDef[] {
  const schema = db.props.schema || {};
  const order = db.props.propOrder || Object.keys(schema);
  const cols = order.map((id) => schema[id]).filter(Boolean);
  for (const p of Object.values(schema)) if (!cols.includes(p)) cols.push(p);
  return cols;
}

function dbRows(db: Block, blocks: Record<ID, Block>) {
  return visibleKids(db, blocks).filter((r) => r.type === 'page');
}

// ---------------------------------------------------------------------------
// Rich text HTML → Markdown
// ---------------------------------------------------------------------------

function wrapMark(inner: string, mark: string, end = mark) {
  const m = inner.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  return m[2] ? `${m[1]}${mark}${m[2]}${end}${m[3]}` : inner;
}

export function htmlToMarkdown(html: string): string {
  if (!html) return '';
  if (!/[<&]/.test(html)) return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const blocks = blocksNow();
  const walk = (node: Node): string => {
    let out = '';
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) {
        out += (n.textContent || '').replace(/ /g, ' ');
        return;
      }
      if (n.nodeType !== 1) return;
      const el = n as HTMLElement;
      const tag = el.tagName;
      if (el.dataset.page) {
        const t = blocks[el.dataset.page] ? pageTitle(blocks[el.dataset.page]) : el.textContent || 'Untitled';
        out += `[${t}](${appLink(el.dataset.page)})`;
        return;
      }
      const inner = walk(el);
      switch (tag) {
        case 'B':
        case 'STRONG':
          out += wrapMark(inner, '**');
          break;
        case 'I':
        case 'EM':
          out += wrapMark(inner, '*');
          break;
        case 'S':
        case 'DEL':
        case 'STRIKE':
          out += wrapMark(inner, '~~');
          break;
        case 'CODE':
          out += inner.includes('`') ? '`` ' + el.textContent + ' ``' : '`' + el.textContent + '`';
          break;
        case 'A': {
          const href = el.getAttribute('href');
          out += href ? `[${inner}](${href})` : inner;
          break;
        }
        case 'BR':
          out += '\n';
          break;
        default:
          out += inner;
      }
    });
    return out;
  };
  return walk(doc.body.firstChild!);
}

// ---------------------------------------------------------------------------
// Markdown export
// ---------------------------------------------------------------------------

function mdTable(rows: string[][]): string {
  if (!rows.length) return '';
  const width = Math.max(...rows.map((r) => r.length));
  const cell = (s: string) => (s || '').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
  const line = (r: string[]) => '| ' + Array.from({ length: width }, (_, i) => cell(r[i] || '')).join(' | ') + ' |';
  return [line(rows[0]), '| ' + Array.from({ length: width }, () => '---').join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n');
}

function dbMarkdown(db: Block, blocks: Record<ID, Block>): string {
  const cols = dbColumns(db);
  const rows = dbRows(db, blocks);
  return mdTable([cols.map((c) => c.name), ...rows.map((r, i) => cols.map((c) => formatPropValue(r, c, blocks, i)))]);
}

function blocksToMarkdown(list: Block[], blocks: Record<ID, Block>, indent = ''): string {
  const parts: string[] = [];
  let num = 0;
  for (const b of list) {
    num = b.type === 'numbered' ? num + 1 : 0;
    const text = htmlToMarkdown(b.text);
    const cont = (s: string, pad: string) => s.replace(/\n/g, '  \n' + pad);
    const kids = visibleKids(b, blocks);
    const childMd = (pad: string) => (kids.length && b.type !== 'page' && b.type !== 'database' ? '\n' + blocksToMarkdown(kids, blocks, pad) : '');
    let md = '';
    switch (b.type) {
      case 'h1':
      case 'h2':
      case 'h3': {
        const n = Number(b.type[1]);
        md = indent + '#'.repeat(n) + ' ' + text.replace(/\n/g, ' ') + childMd(indent);
        break;
      }
      case 'text':
        md = indent + cont(text, indent) + childMd(indent + '    ');
        break;
      case 'bulleted':
      case 'toggle':
        md = indent + '- ' + cont(text, indent + '  ') + childMd(indent + '    ');
        break;
      case 'numbered':
        md = indent + `${num}. ` + cont(text, indent + '   ') + childMd(indent + '    ');
        break;
      case 'todo':
        md = indent + `- [${b.props.checked ? 'x' : ' '}] ` + cont(text, indent + '  ') + childMd(indent + '    ');
        break;
      case 'quote':
        md = (text + (kids.length ? '\n\n' + blocksToMarkdown(kids, blocks) : '')).split('\n').map((l) => indent + '> ' + l).join('\n');
        break;
      case 'callout': {
        const icon = b.props.icon && !b.props.icon.startsWith('file:') && !/^(https?:|data:)/.test(b.props.icon) ? b.props.icon + ' ' : '';
        md = (icon + text + (kids.length ? '\n\n' + blocksToMarkdown(kids, blocks) : '')).split('\n').map((l) => indent + '> ' + l).join('\n');
        break;
      }
      case 'divider':
        md = indent + '---';
        break;
      case 'code': {
        const code = b.text;
        const fence = code.includes('```') ? '~~~~' : '```';
        const lang = b.props.language && b.props.language !== 'plain text' ? b.props.language : '';
        md = [indent + fence + lang, ...code.split('\n').map((l) => indent + l), indent + fence].join('\n');
        break;
      }
      case 'equation':
        md = `${indent}$$\n${indent}${(b.props.expression || '').replace(/\n/g, '\n' + indent)}\n${indent}$$`;
        break;
      case 'image': {
        const src = b.props.url || b.props.name || 'image';
        md = `${indent}![${b.props.caption ? plainText(b.props.caption) : ''}](${encodeURI(src)})`;
        break;
      }
      case 'video':
      case 'audio':
      case 'file':
      case 'pdf': {
        const name = b.props.name || b.props.url || b.type;
        md = `${indent}[${name}](${encodeURI(b.props.url || name)})`;
        break;
      }
      case 'bookmark':
      case 'embed':
        md = b.props.url ? `${indent}[${b.props.caption ? plainText(b.props.caption) : b.props.url}](${b.props.url})` : '';
        break;
      case 'table': {
        const rows = (b.props.rows || []).map((r) => r.map(htmlToMarkdown));
        md = mdTable(b.props.headerRow ? rows : [rows[0]?.map(() => '') || [], ...rows]).split('\n').map((l) => indent + l).join('\n');
        break;
      }
      case 'column_list':
        md = kids.map((col) => blocksToMarkdown(visibleKids(col, blocks), blocks, indent)).filter(Boolean).join('\n\n');
        break;
      case 'column':
        md = blocksToMarkdown(kids, blocks, indent);
        break;
      case 'page':
        md = `${indent}[${pageTitle(b)}](${encodeURI(safeFileName(pageTitle(b)))}.md)`;
        break;
      case 'database':
        md = b.props.inline
          ? `${indent}### ${pageTitle(b)}\n\n` + dbMarkdown(b, blocks).split('\n').map((l) => indent + l).join('\n')
          : `${indent}[${pageTitle(b)}](${encodeURI(safeFileName(pageTitle(b)))}.md)`;
        break;
      case 'link_to_page': {
        const target = blocks[b.props.pageId || ''];
        md = target ? `${indent}[${pageTitle(target)}](${appLink(target.id)})` : '';
        break;
      }
      case 'toc':
      case 'breadcrumb':
        md = '';
        break;
      default:
        md = indent + text;
    }
    if (md) parts.push(md);
  }
  // keep lists tight, separate other blocks with blank lines
  let out = '';
  parts.forEach((p, i) => {
    if (i === 0) out = p;
    else {
      const prevList = /^\s*([-*] |\d+\. )/.test(parts[i - 1]);
      const curList = /^\s*([-*] |\d+\. )/.test(p);
      out += (prevList && curList ? '\n' : '\n\n') + p;
    }
  });
  return out;
}

/** Markdown for a page (title as "# Title"). */
export function pageToMarkdown(pageId: ID): string {
  const blocks = blocksNow();
  const page = blocks[pageId];
  if (!page) return '';
  const title = `# ${pageTitle(page)}`;
  if (page.type === 'database') return `${title}\n\n${dbMarkdown(page, blocks)}\n`;
  let props = '';
  const parent = page.parent ? blocks[page.parent] : undefined;
  if (parent?.type === 'database') {
    // database row: list property values first
    const cols = dbColumns(parent).filter((c) => c.type !== 'title');
    props = cols.map((c) => `${c.name}: ${formatPropValue(page, c, blocks)}`).join('  \n');
  }
  const body = blocksToMarkdown(visibleKids(page, blocks), blocks);
  return [title, props, body].filter(Boolean).join('\n\n') + '\n';
}

export function exportPageMarkdown(pageId: ID) {
  const md = pageToMarkdown(pageId);
  download(safeFileName(pageTitle(getBlock(pageId))) + '.md', md, 'text/markdown;charset=utf-8');
  return md;
}

export async function copyPageAsMarkdown(pageId: ID) {
  const md = pageToMarkdown(pageId);
  try {
    await navigator.clipboard.writeText(md);
    toast('Copied page as Markdown');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = md;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('Copied page as Markdown');
  }
}

/** All pages of the current workspace concatenated into one Markdown file. */
export function exportWorkspaceZipless() {
  const ws = currentWorkspace();
  if (!ws) return;
  const blocks = blocksNow();
  const parts: string[] = [];
  const seen = new Set<ID>();
  const visit = (id: ID, isRow = false) => {
    const b = blocks[id];
    if (!b || b.trashed || seen.has(id)) return;
    seen.add(id);
    if (!isRow || visibleKids(b, blocks).length) parts.push(pageToMarkdown(id));
    if (b.type === 'database') for (const r of dbRows(b, blocks)) visit(r.id, true);
    else for (const c of childPages(id, blocks)) visit(c.id);
  };
  for (const r of ws.rootIds) visit(r);
  download(safeFileName(ws.name || 'Workspace') + '.md', parts.join('\n\n---\n\n'), 'text/markdown;charset=utf-8');
  toast(`Exported ${parts.length} page${parts.length === 1 ? '' : 's'}`);
}

// ---------------------------------------------------------------------------
// HTML export
// ---------------------------------------------------------------------------

const EXPORT_CSS = `
*{box-sizing:border-box}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;color:rgb(55,53,47);background:#fff;font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,"Apple Color Emoji",Arial,sans-serif,"Segoe UI Emoji";font-size:16px;line-height:1.5;-webkit-font-smoothing:antialiased}
article{max-width:720px;margin:0 auto;padding:0 32px 96px}
article.full{max-width:none}
.cover{height:30vh;max-height:280px;min-height:160px;background-size:cover;background-position:center}
.icon{font-size:78px;line-height:1.1;margin-top:64px}
.cover + article .icon{margin-top:-42px;position:relative}
.icon img{width:78px;height:78px;object-fit:cover;border-radius:4px}
h1.page-title{font-size:40px;font-weight:700;line-height:1.2;margin:16px 0 24px}
.no-icon h1.page-title{margin-top:80px}
h1,h2,h3{font-weight:600;line-height:1.3;margin:1.4em 0 4px}
h1{font-size:1.875em}h2{font-size:1.5em}h3{font-size:1.25em}
p{margin:2px 0;padding:3px 2px;min-height:1.5em;white-space:pre-wrap;word-break:break-word}
a{color:inherit;text-decoration:underline;text-decoration-color:rgba(55,53,47,.4);text-underline-offset:2px}
code{font-family:"SFMono-Regular",Menlo,Consolas,"PT Mono",monospace;font-size:85%;background:rgba(135,131,120,.15);color:#eb5757;border-radius:4px;padding:.2em .4em}
pre{background:#f7f6f3;border-radius:4px;padding:32px 16px 32px 32px;overflow:auto;font-size:85%;line-height:1.5;tab-size:2;position:relative;margin:4px 0}
pre code{background:none;color:inherit;padding:0;font-size:inherit}
pre .lang{position:absolute;top:8px;left:12px;font-size:12px;color:rgba(55,53,47,.5);font-family:inherit}
ul,ol{margin:2px 0;padding-left:1.7em}
li{padding:3px 0}
li > p{padding:0;margin:0}
ul.todo{list-style:none;padding-left:0}
ul.todo li{display:flex;gap:8px;align-items:flex-start}
.checkbox{flex:none;width:16px;height:16px;margin-top:4px;border:1.5px solid rgba(55,53,47,.85);border-radius:2px;display:inline-flex;align-items:center;justify-content:center;font-size:12px;color:#fff}
.checkbox.on{background:#2383e2;border-color:#2383e2}
.done{text-decoration:line-through;color:rgba(55,53,47,.5)}
.indent{padding-left:1.5em}
blockquote{margin:4px 0;padding:3px 14px;border-left:3px solid currentColor;font-size:1.1em}
.callout{display:flex;gap:10px;padding:16px 16px 16px 12px;border-radius:4px;margin:4px 0;background:#f1f1ef}
.callout .c-icon{font-size:1.3em;line-height:1.2}
.callout .c-icon img{width:22px;height:22px;object-fit:cover;border-radius:3px}
.callout > div{flex:1;min-width:0}
hr{border:0;border-top:1px solid rgba(55,53,47,.16);margin:14px 0}
figure{margin:8px 0}
figure img,figure video{max-width:100%;border-radius:2px;display:block}
figure audio{width:100%}
figcaption{font-size:14px;color:rgba(55,53,47,.65);padding-top:6px}
.file,.bookmark,.page-link{display:flex;align-items:center;gap:8px;padding:6px 4px;border-radius:4px;text-decoration:none;color:inherit;margin:2px 0}
.bookmark{border:1px solid rgba(55,53,47,.16);padding:12px 14px;flex-direction:column;align-items:flex-start;gap:2px}
.bookmark .url{font-size:12px;color:rgba(55,53,47,.65);word-break:break-all}
.page-link{font-weight:500;text-decoration:underline;text-decoration-color:rgba(55,53,47,.25)}
.equation{text-align:center;padding:8px;font-family:"Times New Roman",serif;font-size:1.15em;overflow-x:auto}
table{border-collapse:collapse;margin:8px 0;font-size:14px;width:max-content;max-width:100%}
th,td{border:1px solid rgba(55,53,47,.16);padding:7px 9px;text-align:left;vertical-align:top;min-width:100px}
th{background:#f7f6f3;font-weight:500;color:rgba(55,53,47,.8)}
.db-title{font-size:1.25em;font-weight:600;margin:1.2em 0 4px}
.columns{display:flex;gap:46px;margin:4px 0}
.columns > div{flex:1;min-width:0}
details summary{cursor:pointer;padding:3px 2px}
details > div{padding-left:1.5em}
.props{margin:0 0 20px;border-bottom:1px solid rgba(55,53,47,.09);padding-bottom:12px;font-size:14px}
.props div{display:flex;gap:12px;padding:4px 0}
.props span:first-child{width:160px;color:rgba(55,53,47,.65);flex:none}
mark{background:#fbf3db;color:inherit}
.c-gray{color:#787774}.c-brown{color:#9f6b53}.c-orange{color:#d9730d}.c-yellow{color:#cb912f}.c-green{color:#448361}.c-blue{color:#337ea9}.c-purple{color:#9065b0}.c-pink{color:#c14c8a}.c-red{color:#d44c47}
.bg-gray{background:#f1f1ef}.bg-brown{background:#f4eeee}.bg-orange{background:#fbecdd}.bg-yellow{background:#fbf3db}.bg-green{background:#edf3ec}.bg-blue{background:#e7f3f8}.bg-purple{background:rgba(244,240,247,.8)}.bg-pink{background:rgba(249,238,243,.8)}.bg-red{background:#fdebec}
.mention{color:inherit;opacity:.9;text-decoration:none;border-bottom:1px solid rgba(55,53,47,.25)}
.serif{font-family:Lyon-Text,Georgia,ui-serif,serif}.mono{font-family:iawriter-mono,Nitti,Menlo,Courier,monospace}
.small{font-size:14px}
@media print{article{padding:0 0 24px}.cover{max-height:200px}a{text-decoration:none}pre,figure,table,.callout{break-inside:avoid}}
`;

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

async function fileDataUrl(fileId?: string): Promise<string | undefined> {
  if (!fileId) return undefined;
  try {
    const f = await getFile(fileId);
    return f ? await blobToDataUrl(f.blob) : undefined;
  } catch {
    return undefined;
  }
}

/** Resolve "file:<id>" or url to something embeddable */
async function srcFor(v?: string): Promise<string | undefined> {
  if (!v) return undefined;
  if (v.startsWith('file:')) return fileDataUrl(v.slice(5));
  return v;
}

function colorClass(c?: string) {
  if (!c || c === 'default') return '';
  return c.endsWith('_bg') ? 'bg-' + c.slice(0, -3) : 'c-' + c;
}

function richHtml(html: string, blocks: Record<ID, Block>) {
  if (!html) return '';
  if (!html.includes('data-page')) return html;
  // turn page mentions into links to the app
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  doc.querySelectorAll<HTMLElement>('[data-page]').forEach((el) => {
    const id = el.dataset.page!;
    const a = doc.createElement('a');
    a.href = appLink(id);
    a.className = 'mention';
    a.textContent = blocks[id] ? pageTitle(blocks[id]) : el.textContent || 'Untitled';
    el.replaceWith(a);
  });
  return (doc.body.firstChild as HTMLElement).innerHTML;
}

async function iconHtml(icon: string | undefined, cls: string) {
  if (!icon) return '';
  if (icon.startsWith('file:') || /^(https?:|data:)/.test(icon)) {
    const src = await srcFor(icon);
    return src ? `<span class="${cls}"><img src="${escapeHtml(src)}" alt=""></span>` : '';
  }
  return `<span class="${cls}">${escapeHtml(icon)}</span>`;
}

function dbTableHtml(db: Block, blocks: Record<ID, Block>) {
  const cols = dbColumns(db);
  const rows = dbRows(db, blocks);
  const head = cols.map((c) => `<th>${escapeHtml(c.name)}</th>`).join('');
  const body = rows
    .map(
      (r, i) =>
        '<tr>' +
        cols
          .map((c) => {
            const v = formatPropValue(r, c, blocks, i);
            if (c.type === 'title') return `<td><a href="${appLink(r.id)}">${escapeHtml(v || 'Untitled')}</a></td>`;
            if (c.type === 'url' && v) return `<td><a href="${escapeHtml(v)}">${escapeHtml(v)}</a></td>`;
            if (c.type === 'checkbox') return `<td>${v === 'Yes' ? '☑' : '☐'}</td>`;
            return `<td>${escapeHtml(v)}</td>`;
          })
          .join('') +
        '</tr>',
    )
    .join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

async function blocksToHtml(list: Block[], blocks: Record<ID, Block>, depth = 0): Promise<string> {
  let out = '';
  let i = 0;
  while (i < list.length) {
    const b = list[i];
    // group list items
    if (b.type === 'bulleted' || b.type === 'numbered' || b.type === 'todo') {
      const type = b.type;
      const group: Block[] = [];
      while (i < list.length && list[i].type === type) group.push(list[i++]);
      const tag = type === 'numbered' ? 'ol' : 'ul';
      const style = type === 'bulleted' ? ` style="list-style-type:${['disc', 'circle', 'square'][depth % 3]}"` : type === 'numbered' ? ` type="${['1', 'a', 'i'][depth % 3]}"` : '';
      out += `<${tag}${type === 'todo' ? ' class="todo"' : ''}${style}>`;
      for (const it of group) {
        const kids = visibleKids(it, blocks);
        const inner = richHtml(it.text, blocks);
        const kidHtml = kids.length ? await blocksToHtml(kids, blocks, depth + 1) : '';
        const cls = colorClass(it.props.color);
        if (type === 'todo') {
          out += `<li class="${cls}"><span class="checkbox${it.props.checked ? ' on' : ''}">${it.props.checked ? '✓' : ''}</span><div style="flex:1;min-width:0"><span class="${it.props.checked ? 'done' : ''}">${inner}</span>${kidHtml}</div></li>`;
        } else out += `<li class="${cls}">${inner}${kidHtml}</li>`;
      }
      out += `</${tag}>`;
      continue;
    }
    i++;
    const kids = visibleKids(b, blocks);
    const text = richHtml(b.text, blocks);
    const cls = colorClass(b.props.color);
    const kidHtml = async () => (kids.length ? await blocksToHtml(kids, blocks, depth + 1) : '');
    switch (b.type) {
      case 'h1':
      case 'h2':
      case 'h3':
        if (b.props.toggleable) out += `<details${b.props.open ? ' open' : ''}><summary><${b.type} style="display:inline" class="${cls}">${text}</${b.type}></summary><div>${await kidHtml()}</div></details>`;
        else out += `<${b.type} class="${cls}">${text}</${b.type}>`;
        break;
      case 'toggle':
        out += `<details class="${cls}"${b.props.open ? ' open' : ''}><summary>${text || '&nbsp;'}</summary><div>${await kidHtml()}</div></details>`;
        break;
      case 'quote':
        out += `<blockquote class="${cls}">${text}${await kidHtml()}</blockquote>`;
        break;
      case 'callout':
        out += `<div class="callout ${cls || 'bg-gray'}">${await iconHtml(b.props.icon || '💡', 'c-icon')}<div>${text}${await kidHtml()}</div></div>`;
        break;
      case 'divider':
        out += '<hr>';
        break;
      case 'code': {
        const lang = b.props.language && b.props.language !== 'plain text' ? b.props.language : '';
        out += `<pre>${lang ? `<span class="lang">${escapeHtml(lang)}</span>` : ''}<code>${escapeHtml(b.text)}</code></pre>`;
        if (b.props.caption) out += `<figcaption>${b.props.caption}</figcaption>`;
        break;
      }
      case 'equation':
        out += `<div class="equation">${escapeHtml(b.props.expression || '')}</div>`;
        break;
      case 'image': {
        const src = (await fileDataUrl(b.props.fileId)) || b.props.url;
        const w = b.props.width ? ` style="width:${b.props.width}%"` : '';
        const align = b.props.align === 'center' ? ' style="display:flex;flex-direction:column;align-items:center"' : b.props.align === 'right' ? ' style="display:flex;flex-direction:column;align-items:flex-end"' : '';
        if (src) out += `<figure${align}><img src="${escapeHtml(src)}"${w} alt="">${b.props.caption ? `<figcaption>${b.props.caption}</figcaption>` : ''}</figure>`;
        break;
      }
      case 'video':
      case 'audio': {
        const src = (await fileDataUrl(b.props.fileId)) || b.props.url;
        if (!src) break;
        const isYoutube = b.type === 'video' && /youtube\.com|youtu\.be|vimeo\.com/.test(src);
        out += isYoutube
          ? `<a class="bookmark" href="${escapeHtml(src)}"><span>▶ Video</span><span class="url">${escapeHtml(src)}</span></a>`
          : `<figure><${b.type} controls src="${escapeHtml(src)}"></${b.type}>${b.props.caption ? `<figcaption>${b.props.caption}</figcaption>` : ''}</figure>`;
        break;
      }
      case 'file':
      case 'pdf': {
        const src = (await fileDataUrl(b.props.fileId)) || b.props.url;
        const name = b.props.name || b.props.url || 'File';
        out += `<a class="file" ${src ? `href="${escapeHtml(src)}" download="${escapeHtml(name)}"` : ''}>📎 ${escapeHtml(name)}</a>`;
        break;
      }
      case 'bookmark':
      case 'embed':
        if (b.props.url)
          out += `<a class="bookmark" href="${escapeHtml(b.props.url)}"><span>${b.props.caption ? b.props.caption : escapeHtml(b.props.title || b.props.url)}</span><span class="url">${escapeHtml(b.props.url)}</span></a>`;
        break;
      case 'table': {
        const rows = b.props.rows || [];
        out +=
          '<table><tbody>' +
          rows
            .map(
              (r, ri) =>
                '<tr>' +
                r
                  .map((c, ci) => {
                    const tag = (b.props.headerRow && ri === 0) || (b.props.headerCol && ci === 0) ? 'th' : 'td';
                    return `<${tag}>${richHtml(c, blocks)}</${tag}>`;
                  })
                  .join('') +
                '</tr>',
            )
            .join('') +
          '</tbody></table>';
        break;
      }
      case 'column_list': {
        let cols = '';
        for (const col of kids) cols += `<div style="flex:${col.props.ratio ?? 1}">${await blocksToHtml(visibleKids(col, blocks), blocks, depth)}</div>`;
        out += `<div class="columns">${cols}</div>`;
        break;
      }
      case 'column':
        out += await kidHtml();
        break;
      case 'page':
        out += `<a class="page-link" href="${appLink(b.id)}">${(await iconHtml(b.props.icon, 'pl-icon')) || '📄'} ${escapeHtml(pageTitle(b))}</a>`;
        break;
      case 'database':
        if (b.props.inline) out += `<div class="db-title">${escapeHtml(pageTitle(b))}</div>${dbTableHtml(b, blocks)}`;
        else out += `<a class="page-link" href="${appLink(b.id)}">${(await iconHtml(b.props.icon, 'pl-icon')) || '🗃️'} ${escapeHtml(pageTitle(b))}</a>`;
        break;
      case 'link_to_page': {
        const t = blocks[b.props.pageId || ''];
        if (t) out += `<a class="page-link" href="${appLink(t.id)}">↗ ${(await iconHtml(t.props.icon, 'pl-icon')) || ''} ${escapeHtml(pageTitle(t))}</a>`;
        break;
      }
      case 'toc':
      case 'breadcrumb':
        break;
      default:
        out += `<p class="${cls}">${text}</p>${kids.length ? `<div class="indent">${await kidHtml()}</div>` : ''}`;
    }
  }
  return out;
}

/** Build a standalone HTML document for a page. */
export async function pageToHtml(pageId: ID): Promise<string> {
  const blocks = blocksNow();
  const page = blocks[pageId];
  if (!page) return '';
  const title = pageTitle(page);
  let cover = '';
  if (page.props.cover) {
    if (page.props.cover.startsWith('color:')) cover = `<div class="cover" style="background:${escapeHtml(page.props.cover.slice(6))}"></div>`;
    else {
      const src = await srcFor(page.props.cover);
      if (src) cover = `<div class="cover" style="background-image:url('${escapeHtml(src)}');background-position:center ${page.props.coverY ?? 50}%"></div>`;
    }
  }
  const icon = await iconHtml(page.props.icon, 'icon');
  let props = '';
  const parent = page.parent ? blocks[page.parent] : undefined;
  if (parent?.type === 'database') {
    props =
      '<div class="props">' +
      dbColumns(parent)
        .filter((c) => c.type !== 'title')
        .map((c) => `<div><span>${escapeHtml(c.name)}</span><span>${escapeHtml(formatPropValue(page, c, blocks))}</span></div>`)
        .join('') +
      '</div>';
  }
  const body = page.type === 'database' ? dbTableHtml(page, blocks) : await blocksToHtml(visibleKids(page, blocks), blocks);
  const font = page.props.font === 'serif' ? 'serif' : page.props.font === 'mono' ? 'mono' : '';
  const artCls = [page.props.fullWidth ? 'full' : '', icon ? '' : 'no-icon', font, page.props.smallText ? 'small' : ''].filter(Boolean).join(' ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${EXPORT_CSS}</style>
</head>
<body>
${cover}
<article class="${artCls}">
${icon}
<h1 class="page-title">${escapeHtml(title)}</h1>
${props}
${body}
</article>
</body>
</html>`;
}

export async function exportPageHtml(pageId: ID) {
  const html = await pageToHtml(pageId);
  download(safeFileName(pageTitle(getBlock(pageId))) + '.html', html, 'text/html;charset=utf-8');
  return html;
}

/** Open the page as HTML in a new window and invoke the print dialog (Save as PDF). */
export async function exportPageToPdf(pageId: ID) {
  // open synchronously so popup blockers allow it
  const w = window.open('', '_blank');
  if (!w) {
    toast('Allow pop-ups to export as PDF');
    return;
  }
  w.document.write('<!doctype html><title>Preparing…</title><p style="font-family:sans-serif;color:#888;padding:24px">Preparing PDF…</p>');
  const html = await pageToHtml(pageId);
  w.document.open();
  w.document.write(html);
  w.document.close();
  const doPrint = () => {
    const imgs = Array.from(w.document.images);
    Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : new Promise((r) => ((im.onload = r), (im.onerror = r)))))).then(() => {
      setTimeout(() => {
        w.focus();
        w.print();
      }, 150);
    });
  };
  if (w.document.readyState === 'complete') doPrint();
  else w.addEventListener('load', doPrint);
}
