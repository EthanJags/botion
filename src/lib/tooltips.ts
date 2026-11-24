// Notion-style hover labels: dark pill under the button, shortcut in grey, instead of the system tooltip.
// Any element with a `title` inside the app's chrome gets one; the native title is hidden while hovering.
const SHORTCUT = /\s+((?:[⌘⌥⇧⌃]|Ctrl\+|Alt\+|Shift\+)+\S*)$/;
const SCOPE = '.titlebar-bar, .sidebar, .topbar, .tb-sidebar-actions, .page-controls, .cover-actions, .block-handle';

let tip: HTMLDivElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let current: HTMLElement | null = null;

function hide() {
  clearTimeout(timer);
  tip?.remove();
  tip = null;
  if (current?.dataset.tip !== undefined) {
    current.setAttribute('title', current.dataset.tip);
    delete current.dataset.tip;
  }
  current = null;
}

function show(el: HTMLElement, text: string) {
  const m = text.match(SHORTCUT);
  tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.textContent = m ? text.slice(0, m.index) : text;
  if (m) {
    const k = document.createElement('span');
    k.className = 'kbd';
    k.textContent = m[1];
    tip.appendChild(k);
  }
  document.body.appendChild(tip);
  const r = el.getBoundingClientRect();
  const t = tip.getBoundingClientRect();
  let left = r.left + r.width / 2 - t.width / 2;
  left = Math.max(6, Math.min(left, innerWidth - t.width - 6));
  let top = r.bottom + 6;
  if (top + t.height > innerHeight - 6) top = r.top - t.height - 6;
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
}

export function installTooltips() {
  document.addEventListener('mouseover', (e) => {
    const el = (e.target as HTMLElement).closest?.('[title]') as HTMLElement | null;
    if (el === current) return;
    hide();
    if (!el || !el.closest(SCOPE) || el.isContentEditable) return;
    const text = el.getAttribute('title') || '';
    if (!text) return;
    current = el;
    el.dataset.tip = text;
    el.removeAttribute('title'); // no system tooltip
    timer = setTimeout(() => current === el && el.isConnected && show(el, text), 500);
  });
  document.addEventListener('mouseout', (e) => {
    if (current && !current.contains(e.relatedTarget as Node)) hide();
  });
  document.addEventListener('mousedown', hide, true);
  window.addEventListener('blur', hide);
  document.addEventListener('scroll', hide, true);
}
