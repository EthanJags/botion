import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { closeModal, isPageLike, isTrashed, navigate, pageAncestors, pageTitle, useStore, workspaceOf, toast } from '../../lib/store';
import type { Block, ID } from '../../lib/types';
import { cx, fuzzyMatch, MOD, plainText } from '../../lib/utils';
import { Modal } from '../ui/Popover';
import { Menu } from '../ui/Menu';
import { PageIcon } from '../ui/PageIcon';
import { NIcon } from '../ui/NIcon';
import { UserAvatar } from '../ui/UserAvatar';

type SortMode = 'best' | 'edited' | 'created';

interface Entry {
  page: Block;
  title: string;
  path: string;
  content: string;
}

interface Result {
  entry: Entry;
  score: number;
  snippet?: { text: string; from: number; len: number };
}

const SORT_LABEL: Record<SortMode, string> = { best: 'Best matches', edited: 'Last edited', created: 'Created' };

/** Collect plain text of a page's own content (not descending into sub-pages). */
function contentText(page: Block, blocks: Record<ID, Block>): string {
  const parts: string[] = [];
  const visit = (ids: ID[]) => {
    for (const id of ids) {
      const b = blocks[id];
      if (!b || isPageLike(b)) continue;
      if (b.text) parts.push(plainText(b.text));
      if (b.props.caption) parts.push(b.props.caption);
      if (b.props.rows) parts.push(b.props.rows.flat().join(' '));
      if (b.children.length) visit(b.children);
    }
  };
  visit(page.children);
  // database rows: include text-ish property values
  if (page.props.values) {
    for (const v of Object.values(page.props.values)) if (typeof v === 'string' && v.length < 300 && !/^[\w-]{12}$/.test(v)) parts.push(v);
  }
  return parts.join(' · ').replace(/\s+/g, ' ');
}

function highlight(text: string, q: string): ReactNode {
  if (!q) return text;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = text.toLowerCase();
  const marks: [number, number][] = [];
  for (const w of words) {
    let i = lower.indexOf(w);
    while (i >= 0) {
      marks.push([i, i + w.length]);
      i = lower.indexOf(w, i + w.length);
    }
  }
  if (!marks.length) return text;
  marks.sort((a, b) => a[0] - b[0]);
  const out: ReactNode[] = [];
  let pos = 0;
  marks.forEach(([s, e], k) => {
    if (s < pos) return;
    if (s > pos) out.push(text.slice(pos, s));
    out.push(<mark key={k}>{text.slice(s, e)}</mark>);
    pos = e;
  });
  if (pos < text.length) out.push(text.slice(pos));
  return out;
}

function dateGroup(ts: number): string {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfToday - 6 * 86400000) return 'Past week';
  if (ts >= startOfToday - 29 * 86400000) return 'Past 30 days';
  return 'Older';
}
const GROUP_ORDER = ['Today', 'Past week', 'Past 30 days', 'Older'];

function shortDate(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

export function SearchModal({ scope }: { scope?: ID }) {
  const blocks = useStore((s) => s.blocks);
  const wsId = useStore((s) => s.wsId);
  const workspaces = useStore((s) => s.workspaces);
  const ws = workspaces.find((w) => w.id === wsId) || workspaces[0];

  const [q, setQ] = useState('');
  const [titleOnly, setTitleOnly] = useState(false);
  const [sort, setSort] = useState<SortMode>('best');
  const [inPage, setInPage] = useState<ID | undefined>(scope);
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState<{ kind: 'sort' | 'in' | 'by'; el: HTMLElement } | null>(null);
  const [preview, setPreview] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  // Index of all live pages in this workspace
  const index = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    for (const b of Object.values(blocks)) {
      if (!isPageLike(b)) continue;
      if (isTrashed(b.id, blocks)) continue;
      if ((workspaceOf(b.id, blocks) || wsId) !== wsId) continue;
      const anc = pageAncestors(b.id, blocks);
      out.push({
        page: b,
        title: pageTitle(b),
        path: anc
          .slice(0, -1)
          .map((a) => pageTitle(a))
          .join(' / '),
        content: contentText(b, blocks),
      });
    }
    return out;
  }, [blocks, wsId]);

  const inScope = (e: Entry) => {
    if (!inPage) return true;
    if (e.page.id === inPage) return true;
    return pageAncestors(e.page.id, blocks).some((a) => a.id === inPage);
  };

  const query = q.trim();

  const groups = useMemo<{ label: string; items: Result[] }[]>(() => {
    if (!query) {
      // Like Notion: recently visited pages (not the one you're on), topped up with recent edits, grouped by date
      const current = useStore.getState().tabs.find((t) => t.id === useStore.getState().activeTab);
      const here = current ? current.history[current.index] : undefined;
      const seen = new Set<ID>(here ? [here] : []);
      const picked: Entry[] = [];
      for (const id of ws.recent) {
        const e = index.find((x) => x.page.id === id);
        if (e && !seen.has(id) && inScope(e)) (seen.add(id), picked.push(e));
      }
      for (const e of [...index].sort((a, b) => b.page.updatedAt - a.page.updatedAt)) {
        if (picked.length >= 24) break;
        if (seen.has(e.page.id) || !inScope(e) || (e.page.parent && blocks[e.page.parent]?.type === 'database')) continue;
        seen.add(e.page.id);
        picked.push(e);
      }
      const byGroup: Record<string, Result[]> = {};
      for (const e of picked) (byGroup[dateGroup(e.page.updatedAt)] ||= []).push({ entry: e, score: 0 });
      return GROUP_ORDER.filter((g) => byGroup[g]).map((g) => ({ label: g, items: byGroup[g] }));
    }
    const lq = query.toLowerCase();
    const words = lq.split(/\s+/).filter(Boolean);
    const results: Result[] = [];
    for (const e of index) {
      if (!inScope(e)) continue;
      const lt = e.title.toLowerCase();
      const lc = titleOnly ? '' : e.content.toLowerCase();
      let score = 0;
      if (lt === lq) score = 100;
      else if (lt.startsWith(lq)) score = 80;
      else if (lt.includes(lq)) score = 60;
      else if (words.every((w) => lt.includes(w))) score = 50;
      let snippet: Result['snippet'];
      if (!titleOnly) {
        const ci = lc.indexOf(words[0]);
        const allIn = words.every((w) => lt.includes(w) || lc.includes(w));
        if (ci >= 0 && (score > 0 || allIn)) {
          if (!score) score = lc.includes(lq) ? 40 : 30;
          const start = Math.max(0, ci - 40);
          const end = Math.min(e.content.length, ci + 110);
          snippet = { text: (start > 0 ? '…' : '') + e.content.slice(start, end) + (end < e.content.length ? '…' : ''), from: ci - start, len: words[0].length };
        }
      }
      if (!score && fuzzyMatch(lq, lt)) score = 10;
      if (!score) continue;
      // light recency boost
      score += Math.max(0, 5 - (Date.now() - e.page.updatedAt) / (86400000 * 7));
      results.push({ entry: e, score, snippet });
    }
    const keyTs = (r: Result) => (sort === 'created' ? r.entry.page.createdAt : r.entry.page.updatedAt);
    if (sort === 'best') results.sort((a, b) => b.score - a.score);
    else results.sort((a, b) => keyTs(b) - keyTs(a));
    if (sort === 'best') {
      // best match: top hits first, rest grouped by date
      const top = results.slice(0, 3);
      const rest = results.slice(3);
      const out: { label: string; items: Result[] }[] = top.length ? [{ label: 'Best matches', items: top }] : [];
      const byGroup: Record<string, Result[]> = {};
      for (const r of rest) (byGroup[dateGroup(r.entry.page.updatedAt)] ||= []).push(r);
      for (const g of GROUP_ORDER) if (byGroup[g]) out.push({ label: g, items: byGroup[g] });
      return out;
    }
    const byGroup: Record<string, Result[]> = {};
    for (const r of results) (byGroup[dateGroup(keyTs(r))] ||= []).push(r);
    return GROUP_ORDER.filter((g) => byGroup[g]).map((g) => ({ label: g, items: byGroup[g] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, query, titleOnly, sort, inPage, ws.recent]);

  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => setActive(0), [query, titleOnly, sort, inPage]);
  useEffect(() => {
    listRef.current?.querySelector('.search-row.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const open = (id: ID, newTab: boolean) => {
    closeModal();
    navigate(id, newTab ? { newTab: true } : {});
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(flat.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      const r = flat[active];
      if (r) {
        navigator.clipboard.writeText(`${location.origin}${location.pathname}#/${r.entry.page.id}`);
        toast('Copied link to clipboard');
      }
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const r = flat[active];
      if (r) open(r.entry.page.id, e.metaKey || e.ctrlKey);
    }
  };

  const inPageBlock = inPage ? blocks[inPage] : undefined;
  let idx = -1;

  const activeEntry = flat[active]?.entry;
  return (
    <Modal onClose={closeModal} className={cx('search-modal', preview && 'with-preview')} width={preview ? 1005 : 755}>
      <div className="search-wrap" onKeyDown={onKey}>
        <div className="search-head">
          <NIcon name="magnifyingGlass" size={20} className="search-head-icon" />
          <input
            ref={inputRef}
            className="search-input"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Search or ask a question in ${ws?.name || 'Workspace'}...`}
            spellCheck={false}
          />
          {q && (
            <button className="search-head-btn" onClick={() => (setQ(''), inputRef.current?.focus())} title="Clear">
              <NIcon name="xMarkSmall" size={16} />
            </button>
          )}
          <button className={cx('search-head-btn', preview && 'on')} title={preview ? 'Hide preview' : 'Show preview'} onClick={() => setPreview((v) => !v)}>
            <NIcon name="sidebarLeft" size={20} style={{ transform: 'scaleX(-1)' }} />
          </button>
          <button className={cx('search-head-btn', (titleOnly || !!inPage || sort !== 'best') && 'on')} title="Filters" onClick={(e) => setMenu({ kind: 'sort', el: e.currentTarget })}>
            <NIcon name="filterCircle" size={20} />
          </button>
          <button className="btn-text mobile-only" onClick={closeModal}>
            Cancel
          </button>
        </div>
        <div className="search-filters">
          <button className={cx('search-filter', titleOnly && 'on')} onClick={() => setTitleOnly((v) => !v)}>
            <span className="menu-aa small">Aa</span> Title only
          </button>
          <button className="search-filter" onClick={(e) => setMenu({ kind: 'by', el: e.currentTarget })}>
            <NIcon name="person" size={16} /> Created by <NIcon name="arrowChevronSingleDown" size={12} />
          </button>
          <button className={cx('search-filter', !!inPage && 'on')} onClick={(e) => setMenu({ kind: 'in', el: e.currentTarget })}>
            <NIcon name="page" size={16} /> In{inPageBlock ? `: ${pageTitle(inPageBlock)}` : ''} <NIcon name="arrowChevronSingleDown" size={12} />
          </button>
          <button className="search-filter" onClick={(e) => setMenu({ kind: 'sort', el: e.currentTarget })}>
            <NIcon name="plus" size={14} /> Filter
          </button>
          {inPage && (
            <button className="chip-clear" onClick={() => setInPage(undefined)}>
              Clear
            </button>
          )}
        </div>
        <div className="search-main">
          <div className="search-results" ref={listRef}>
            {groups.map((g) => (
              <Fragment key={g.label}>
                <div className="search-group">{g.label}</div>
                {g.items.map((r) => {
                  idx++;
                  const i = idx;
                  const e = r.entry;
                  return (
                    <div
                      key={g.label + e.page.id}
                      className={cx('search-row', i === active && 'active')}
                      onMouseMove={() => i !== active && setActive(i)}
                      onClick={(ev) => open(e.page.id, ev.metaKey || ev.ctrlKey)}
                    >
                      <span className="search-row-icon">
                        <PageIcon page={e.page} size={20} />
                      </span>
                      <div className="search-row-main">
                        <div className="search-row-title">
                          <span className="ellipsis">{highlight(e.title, query)}</span>
                          {e.path && <span className="search-row-path ellipsis">— {e.path}</span>}
                        </div>
                        {r.snippet && (
                          <div className="search-row-snippet ellipsis">
                            {r.snippet.text.slice(0, r.snippet.from)}
                            <mark>{r.snippet.text.slice(r.snippet.from, r.snippet.from + r.snippet.len)}</mark>
                            {r.snippet.text.slice(r.snippet.from + r.snippet.len)}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </Fragment>
            ))}
            {flat.length === 0 && (
              <div className="search-empty">
                <div className="search-empty-title">{query ? 'No results' : 'No pages yet'}</div>
                <div className="faint">{query ? 'Some pages may be in Trash, or try a different search term.' : 'Create a page to get started.'}</div>
              </div>
            )}
          </div>
          {preview && activeEntry && <SearchPreview entry={activeEntry} onOpen={(nt) => open(activeEntry.page.id, nt)} />}
        </div>
        <div className="search-foot">
          <span><kbd className="k">⌘</kbd><kbd className="k">↵</kbd> Open in new tab</span>
          <span><kbd className="k">⌘</kbd><kbd className="k">L</kbd> Copy link</span>
          <span><kbd className="k">⇧</kbd><kbd className="k">⌘</kbd><kbd className="k">K</kbd> Command Search</span>
          <span className="grow" />
          <button className="search-head-btn" title="Search settings" onClick={(e) => setMenu({ kind: 'sort', el: e.currentTarget })}>
            <NIcon name="sliders" size={16} />
          </button>
        </div>
      </div>
      {menu?.kind === 'sort' && (
        <Menu
          anchor={menu.el}
          onClose={() => setMenu(null)}
          width={200}
          items={(['best', 'edited', 'created'] as SortMode[]).map((m) => ({
            label: m === 'best' ? 'Best matches' : m === 'edited' ? 'Last edited: Newest first' : 'Created: Newest first',
            checked: sort === m,
            onClick: () => setSort(m),
          }))}
        />
      )}
      {menu?.kind === 'by' && (
        <Menu
          anchor={menu.el}
          onClose={() => setMenu(null)}
          width={240}
          items={[{ label: useStore.getState().user.name || 'You', icon: <UserAvatar size={20} />, checked: true }]}
        />
      )}
      {menu?.kind === 'in' && (
        <Menu
          anchor={menu.el}
          onClose={() => setMenu(null)}
          search
          placeholder="Search for a page…"
          width={280}
          items={index
            .filter((e) => e.page.parent === null || blocks[e.page.parent]?.type !== 'database')
            .sort((a, b) => b.page.updatedAt - a.page.updatedAt)
            .slice(0, 200)
            .map((e) => ({
              id: e.page.id,
              label: e.title,
              hint: e.path,
              icon: <PageIcon page={e.page} size={16} />,
              checked: inPage === e.page.id,
              onClick: () => setInPage(e.page.id),
            }))}
          footer={
            inPage ? (
              <div className="menu-footer" style={{ cursor: 'pointer' }} onClick={() => (setInPage(undefined), setMenu(null))}>
                <Check size={12} /> Search all pages
              </div>
            ) : undefined
          }
        />
      )}
    </Modal>
  );
}

/** Right-hand preview of the highlighted result, like Notion's search. */
function SearchPreview({ entry, onOpen }: { entry: Entry; onOpen: (newTab: boolean) => void }) {
  const blocks = useStore((s) => s.blocks);
  const page = entry.page;
  const rows: ReactNode[] = [];
  const visit = (ids: ID[], depth: number) => {
    for (const id of ids) {
      if (rows.length >= 18) return;
      const b = blocks[id];
      if (!b) continue;
      if (b.type === 'page' || b.type === 'database') {
        rows.push(<div key={id} className="sp-block sp-link"><PageIcon page={b} size={16} /> {pageTitle(b)}</div>);
        continue;
      }
      if (b.type === 'bookmark' || b.type === 'embed') {
        rows.push(<div key={id} className="sp-block sp-chip">{b.type === 'bookmark' ? 'Bookmark' : 'Embed'}</div>);
        continue;
      }
      if (b.type === 'image') {
        rows.push(<div key={id} className="sp-block sp-chip">Image</div>);
        continue;
      }
      const t = plainText(b.text || '');
      if (t) rows.push(<div key={id} className={cx('sp-block', /^h[123]|heading/.test(b.type) && 'sp-heading')} data-depth={depth}>{t}</div>);
      if (b.children.length) visit(b.children, depth + 1);
    }
  };
  visit(page.children, 0);
  const cover = page.props.cover as string | undefined;
  return (
    <div className="search-preview">
      <div
        className="sp-cover"
        style={cover?.startsWith('color:') ? { background: cover.slice(6) } : cover && /^(https?:|data:)/.test(cover) ? { backgroundImage: `url(${cover})` } : undefined}
      >
        <div className="sp-actions">
          <button title="Copy link" onClick={() => { navigator.clipboard.writeText(`${location.origin}${location.pathname}#/${page.id}`); toast('Copied link to clipboard'); }}>
            <NIcon name="link" size={14} />
          </button>
          <button title="Open" onClick={() => onOpen(false)}>
            <NIcon name="arrowUpRightSquare" size={14} />
          </button>
        </div>
      </div>
      <div className="sp-body">
        {entry.path && <div className="sp-path">{entry.path}</div>}
        <div className="sp-title">{entry.title}</div>
        {rows.length ? rows : <div className="sp-block faint">Empty page</div>}
      </div>
    </div>
  );
}
