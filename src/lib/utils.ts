import { nanoid } from 'nanoid';

export const uid = () => nanoid(12);

export const COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'] as const;
export type Color = (typeof COLORS)[number];

export const COLOR_LABEL: Record<string, string> = {
  default: 'Default',
  gray: 'Gray',
  brown: 'Brown',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  purple: 'Purple',
  pink: 'Pink',
  red: 'Red',
};

export function cx(...a: (string | false | null | undefined)[]) {
  return a.filter(Boolean).join(' ');
}

export function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const ALLOWED_TAGS = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'CODE', 'A', 'SPAN', 'BR', 'MARK']);

/** Sanitize rich-text HTML down to the inline subset the editor supports. */
export function sanitizeHtml(html: string): string {
  if (!html) return '';
  if (!/[<&]/.test(html)) return html;
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstChild as HTMLElement;
  const walk = (node: Node): string => {
    let out = '';
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) out += escapeHtml(n.textContent || '');
      else if (n.nodeType === 1) {
        const el = n as HTMLElement;
        const tag = el.tagName;
        const inner = walk(el);
        if (tag === 'DIV' || tag === 'P') {
          out += (out && !out.endsWith('<br>') ? '<br>' : '') + inner;
          return;
        }
        if (!ALLOWED_TAGS.has(tag)) {
          out += inner;
          return;
        }
        if (tag === 'BR') {
          out += '<br>';
          return;
        }
        const t = tag === 'STRONG' ? 'b' : tag === 'EM' ? 'i' : tag === 'STRIKE' || tag === 'DEL' ? 's' : tag.toLowerCase();
        let attrs = '';
        if (t === 'a') {
          const href = el.getAttribute('href') || '';
          if (/^(https?:|mailto:|tel:|#)/i.test(href) || (href && !/^[^/?#]*:/.test(href))) attrs += ` href="${escapeHtml(href)}"`;
        }
        if (t === 'span' || t === 'a' || t === 'mark') {
          const cls = el.getAttribute('class');
          if (cls) attrs += ` class="${escapeHtml(cls.replace(/[^\w\s-]/g, ''))}"`;
          for (const a of Array.from(el.attributes)) {
            if (a.name.startsWith('data-')) attrs += ` ${a.name}="${escapeHtml(a.value)}"`;
          }
          if (el.getAttribute('contenteditable') === 'false') attrs += ' contenteditable="false"';
        }
        out += `<${t}${attrs}>${inner}</${t}>`;
      }
    });
    return out;
  };
  return walk(root);
}

const tmp = typeof document !== 'undefined' ? document.createElement('div') : null;
export function plainText(html: string): string {
  if (!html) return '';
  if (!/[<&]/.test(html)) return html;
  if (!tmp) return html.replace(/<[^>]+>/g, '');
  tmp.innerHTML = html.replace(/<br\s*\/?>/g, '\n');
  return (tmp.textContent || '').replace(/​/g, '');
}

export function timeAgo(ts: number): string {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 45) return 'Just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${Math.max(1, m)}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(ts: number) {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function toISODate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(s: string): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(s);
}

export function formatDate(s: string | undefined, style: 'full' | 'short' | 'relative' | 'iso' = 'full') {
  if (!s) return '';
  const d = parseISODate(s);
  if (isNaN(d.getTime())) return s;
  const hasTime = s.includes('T');
  if (style === 'iso') return s.slice(0, hasTime ? 16 : 10).replace('T', ' ');
  if (style === 'relative') {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dd = new Date(d);
    dd.setHours(0, 0, 0, 0);
    const diff = Math.round((dd.getTime() - today.getTime()) / 86400000);
    const time = hasTime ? ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
    if (diff === 0) return 'Today' + time;
    if (diff === 1) return 'Tomorrow' + time;
    if (diff === -1) return 'Yesterday' + time;
  }
  const opts: Intl.DateTimeFormatOptions =
    style === 'short' ? { month: 'numeric', day: 'numeric', year: 'numeric' } : { month: 'long', day: 'numeric', year: 'numeric' };
  let out = d.toLocaleDateString(undefined, opts);
  if (hasTime) out += ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return out;
}

export function formatBytes(n?: number) {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function isMac() {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}
export const MOD = isMac() ? '⌘' : 'Ctrl+';

export function fuzzyMatch(query: string, text: string) {
  if (!query) return true;
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  if (t.includes(q)) return true;
  let i = 0;
  for (const ch of t) {
    if (ch === q[i]) i++;
    if (i === q.length) return true;
  }
  return false;
}

export function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Good evening';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function download(filename: string, content: Blob | string, type = 'text/plain') {
  const blob = typeof content === 'string' ? new Blob([content], { type }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function hostname(url?: string) {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function normalizeUrl(u: string) {
  const s = u.trim();
  if (!s) return s;
  if (/^[a-z]+:/i.test(s)) return s;
  return 'https://' + s;
}
