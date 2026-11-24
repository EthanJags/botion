import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table2, KanbanSquare, LayoutGrid, Rows3, Calendar, GanttChart, LayoutTemplate, Download, FileText, Trash2, RotateCcw, Lock } from 'lucide-react';
import { NIcon } from './ui/NIcon';
import type { ID, ViewType } from '../lib/types';
import {
  useStore, getBlock, setText, updateProps, transact, makeBlock, restorePage, deletePermanently, openModal, navigate,
  isTrashed, pageTitle, openPage,
} from '../lib/store';
import { newDatabaseProps } from '../lib/db';
import { useResolvedSrc } from '../lib/files';
import { cx, plainText } from '../lib/utils';
import { EditableText } from './editor/EditableText';
import { Editor } from './editor/Editor';
import { focusBlock, setCaret } from './editor/caret';
import { Popover } from './ui/Popover';
import { IconView, PageIcon } from './ui/PageIcon';
import { EmojiPicker } from './pickers/EmojiPicker';
import { CoverPicker } from './pickers/CoverPicker';
import { Database } from './database/Database';
import { RowProperties } from './database/RowProperties';
import { PageDiscussions } from './modals/CommentsPanel';
import { TEMPLATES, applyTemplate } from '../lib/templates';
import { RANDOM_EMOJI } from './pageIcons';

export function PageView({ pageId, inPeek }: { pageId: ID; inPeek?: boolean }) {
  const page = useStore((s) => s.blocks[pageId]);
  const trashed = useStore((s) => (page ? isTrashed(pageId, s.blocks) : false));
  if (!page) {
    return (
      <div className="page-missing">
        <div className="faint" style={{ fontSize: 60 }}>🫥</div>
        <h2>This page doesn't exist</h2>
        <p className="muted">It may have been permanently deleted.</p>
        <button className="btn" onClick={() => navigate('home')}>Go home</button>
      </div>
    );
  }
  const locked = !!page.props.locked;
  const readOnly = trashed || locked;
  const isDb = page.type === 'database';
  const parent = getBlock(page.parent);
  const isRow = parent?.type === 'database';
  return (
    <div
      className={cx(
        'page-view',
        page.props.fullWidth && 'full-width',
        page.props.smallText && 'small-text',
        page.props.font === 'serif' && 'font-serif',
        page.props.font === 'mono' && 'font-mono',
        isDb && 'is-database',
        inPeek && 'in-peek',
      )}
    >
      {trashed && <TrashBanner pageId={pageId} />}
      <PageCover pageId={pageId} readOnly={readOnly} />
      <div className="page-header-wrap">
        <PageHeader pageId={pageId} readOnly={readOnly} />
        {isRow && <RowProperties pageId={pageId} />}
        {!isDb && <PageMeta pageId={pageId} />}
        {!isDb && <PageDiscussions pageId={pageId} />}
      </div>
      {isDb ? (
        <div className="page-db">
          <Database blockId={pageId} inline={false} />
        </div>
      ) : (
        <div className="page-body">
          {locked && !trashed && (
            <div className="locked-hint">
              <Lock size={12} /> Page is locked to prevent edits.
            </div>
          )}
          {page.children.filter((c) => !getBlock(c)?.trashed).length === 0 && !readOnly ? <EmptyPageStart pageId={pageId} /> : null}
          <Editor pageId={pageId} readOnly={readOnly} />
        </div>
      )}
    </div>
  );
}

function TrashBanner({ pageId }: { pageId: ID }) {
  const page = useStore((s) => s.blocks[pageId]);
  const trashedSelf = !!page?.trashed;
  return (
    <div className="trash-banner">
      <span>{trashedSelf ? 'This page is in Trash.' : 'This page is inside a page that is in Trash.'}</span>
      {trashedSelf && (
        <>
          <button className="btn btn-sm banner-btn" onClick={() => restorePage(pageId)}>
            <RotateCcw size={13} /> Restore page
          </button>
          <button
            className="btn btn-sm banner-btn"
            onClick={() => {
              if (confirm('Delete this page permanently? This cannot be undone.')) {
                deletePermanently(pageId);
                navigate('home', { replace: true });
              }
            }}
          >
            <Trash2 size={13} /> Delete from Trash
          </button>
        </>
      )}
    </div>
  );
}

export function coverStyle(cover: string | undefined, url?: string): React.CSSProperties {
  if (!cover) return {};
  if (cover.startsWith('color:')) return { background: cover.slice(6) };
  return url ? { backgroundImage: `url("${url}")` } : {};
}

function PageCover({ pageId, readOnly }: { pageId: ID; readOnly?: boolean }) {
  const page = useStore((s) => s.blocks[pageId])!;
  const cover = page.props.cover;
  const url = useResolvedSrc(cover && !cover.startsWith('color:') ? cover : undefined);
  const [picker, setPicker] = useState<HTMLElement | null>(null);
  const [repos, setRepos] = useState(false);
  const [y, setY] = useState<number | null>(null);
  if (!cover) return null;
  const posY = y ?? page.props.coverY ?? 50;
  const startDrag = (e: React.MouseEvent) => {
    if (!repos) return;
    e.preventDefault();
    const y0 = e.clientY;
    const p0 = posY;
    const h = (e.currentTarget as HTMLElement).getBoundingClientRect().height;
    const move = (ev: MouseEvent) => setY(Math.max(0, Math.min(100, p0 - ((ev.clientY - y0) / h) * 100)));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return (
    <div className={cx('page-cover', repos && 'repositioning')} style={{ ...coverStyle(cover, url), backgroundPosition: `center ${posY}%` }} onMouseDown={startDrag}>
      {repos && <div className="cover-repos-hint">Drag image to reposition</div>}
      {!readOnly && (
        <div className="cover-actions">
          {repos ? (
            <>
              <button onClick={() => { updateProps(pageId, { coverY: posY }); setRepos(false); setY(null); }}>Save position</button>
              <button onClick={() => { setRepos(false); setY(null); }}>Cancel</button>
            </>
          ) : (
            <>
              <button onClick={(e) => setPicker(e.currentTarget)}>Change cover</button>
              {!cover.startsWith('color:') && <button onClick={() => setRepos(true)}>Reposition</button>}
            </>
          )}
        </div>
      )}
      {picker && (
        <Popover anchor={picker} onClose={() => setPicker(null)} placement="bottom-end">
          <CoverPicker
            onSelect={(c) => { updateProps(pageId, { cover: c, coverY: 50 }); setPicker(null); }}
            onRemove={() => { updateProps(pageId, { cover: undefined }); setPicker(null); }}
          />
        </Popover>
      )}
    </div>
  );
}

const DEFAULT_COVERS = [
  'color:linear-gradient(135deg,#f6d365 0%,#fda085 100%)',
  'color:linear-gradient(120deg,#a1c4fd 0%,#c2e9fb 100%)',
  'color:linear-gradient(120deg,#d4fc79 0%,#96e6a1 100%)',
  'color:linear-gradient(135deg,#fbc2eb 0%,#a6c1ee 100%)',
  'color:linear-gradient(135deg,#667eea 0%,#764ba2 100%)',
  'color:#e2b6a1',
];

function PageHeader({ pageId, readOnly }: { pageId: ID; readOnly?: boolean }) {
  const page = useStore((s) => s.blocks[pageId])!;
  const [iconPicker, setIconPicker] = useState<HTMLElement | null>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const onChange = useCallback((html: string) => setText(pageId, plainText(html) ? html.replace(/<br>/g, '') : ''), [pageId]);
  const hasIcon = !!page.props.icon;
  const hasCover = !!page.props.cover;

  // Freshly created, empty pages put the caret in the title (like Notion)
  useEffect(() => {
    if (readOnly) return;
    const p = getBlock(pageId);
    if (!p || plainText(p.text) || Date.now() - p.createdAt > 4000) return;
    const el = titleRef.current?.querySelector<HTMLElement>('.page-title');
    if (el && !el.contains(document.activeElement)) {
      (document.activeElement as HTMLElement | null)?.blur?.();
      el.focus();
    }
  }, [pageId]);

  const focusFirst = () => {
    const kids = page.children.filter((c) => !getBlock(c)?.trashed);
    const first = getBlock(kids[0]);
    if (first && ['text', 'h1', 'h2', 'h3', 'todo', 'bulleted', 'numbered', 'toggle', 'quote', 'callout'].includes(first.type) && !plainText(first.text).trim()) {
      focusBlock(first.id, 'start');
      return;
    }
    let nid = '';
    transact((tx) => {
      const nb = makeBlock('text', { parent: pageId });
      tx.put(nb);
      tx.attach(nb.id, pageId, 0);
      nid = nb.id;
    });
    focusBlock(nid, 'start');
  };

  return (
    <div className={cx('page-header', hasCover && 'with-cover', hasIcon && 'with-icon')}>
      {hasIcon && (
        <div className="page-icon-wrap">
          <button className="page-icon" disabled={readOnly} onClick={(e) => setIconPicker(e.currentTarget)}>
            <IconView icon={page.props.icon} size={78} />
          </button>
        </div>
      )}
      {!readOnly && page.type !== 'database' && (
        <div className="page-controls">
          {!hasIcon && (
            <button onClick={() => updateProps(pageId, { icon: RANDOM_EMOJI[Math.floor(Math.random() * RANDOM_EMOJI.length)] })}>
              <NIcon name="emojiFace" size={16} /> Add icon
            </button>
          )}
          {!hasCover && (
            <button onClick={() => updateProps(pageId, { cover: DEFAULT_COVERS[Math.floor(Math.random() * DEFAULT_COVERS.length)], coverY: 50 })}>
              <NIcon name="photo" size={16} /> Add cover
            </button>
          )}
          <button
            onClick={() => {
              const box = document.querySelector<HTMLElement>('.page-discussions .cm-composer [contenteditable], .page-discussions textarea, .page-discussions input');
              if (box) box.focus();
              else useStore.setState({ pageComposer: pageId });
            }}
          >
            <NIcon name="chatBubble" size={16} /> Add comment
          </button>
        </div>
      )}
      {!readOnly && page.type === 'database' && (
        <div className="page-controls">
          {!hasIcon && (
            <button onClick={() => updateProps(pageId, { icon: RANDOM_EMOJI[Math.floor(Math.random() * RANDOM_EMOJI.length)] })}>
              <NIcon name="emojiFace" size={16} /> Add icon
            </button>
          )}
          {!hasCover && (
            <button onClick={() => updateProps(pageId, { cover: DEFAULT_COVERS[0], coverY: 50 })}>
              <NIcon name="photo" size={16} /> Add cover
            </button>
          )}
        </div>
      )}
      <div ref={titleRef}>
        <EditableText
          id={pageId}
          html={page.text}
          className="page-title"
          placeholder={page.type === 'database' ? 'Untitled' : 'New page'}
          alwaysPlaceholder
          readOnly={readOnly}
          spellCheck={useStore.getState().settings.spellcheck}
          onChange={onChange}
          onPaste={(e) => {
            e.preventDefault();
            document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\n/g, ' '));
          }}
          onKeyDown={(e) => {
            const el = e.currentTarget as HTMLElement;
            if (e.key === 'Enter') {
              e.preventDefault();
              if (page.type === 'database') return;
              // split: text after caret goes to a new first block
              const sel = window.getSelection();
              if (sel && sel.rangeCount) {
                const r = sel.getRangeAt(0);
                const post = document.createRange();
                post.selectNodeContents(el);
                post.setStart(r.endContainer, r.endOffset);
                const rest = post.toString();
                if (rest) {
                  post.deleteContents();
                  setText(pageId, el.innerHTML);
                  let nid = '';
                  transact((tx) => {
                    const nb = makeBlock('text', { parent: pageId, text: rest });
                    tx.put(nb);
                    tx.attach(nb.id, pageId, 0);
                    nid = nb.id;
                  });
                  focusBlock(nid, 'start');
                  return;
                }
              }
              focusFirst();
            } else if (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && window.getSelection()?.focusOffset === (el.textContent || '').length)) {
              const first = document.querySelector<HTMLElement>(`.editor-root[data-page-id="${pageId}"] [data-editable-for]`);
              if (first && e.key === 'ArrowDown') {
                e.preventDefault();
                setCaret(first, 'start');
              }
            } else if (e.key === 'Tab') {
              e.preventDefault();
            }
          }}
        />
      </div>
      {iconPicker && (
        <Popover anchor={iconPicker} onClose={() => setIconPicker(null)}>
          <EmojiPicker
            onSelect={(icon) => { updateProps(pageId, { icon }); setIconPicker(null); }}
            onRemove={() => { updateProps(pageId, { icon: undefined }); setIconPicker(null); }}
          />
        </Popover>
      )}
    </div>
  );
}

/** Backlinks ("N backlinks") under the title */
function PageMeta({ pageId }: { pageId: ID }) {
  const blocks = useStore((s) => s.blocks);
  const [open, setOpen] = useState(false);
  const backlinks = useMemo(() => {
    const needle = `data-page="${pageId}"`;
    const pages = new Map<ID, ID>();
    for (const k in blocks) {
      const b = blocks[k];
      if ((b.text && b.text.includes(needle)) || (b.type === 'link_to_page' && b.props.pageId === pageId) || (b.text && b.text.includes(`href="#/${pageId}"`))) {
        let p = b.parent ? blocks[b.parent] : undefined;
        while (p && p.type !== 'page' && p.type !== 'database') p = p.parent ? blocks[p.parent] : undefined;
        if (p && p.id !== pageId && !p.trashed) pages.set(p.id, p.id);
      }
    }
    return [...pages.keys()];
  }, [blocks, pageId]);
  if (!backlinks.length) return null;
  return (
    <div className="page-meta">
      <button className="backlinks-btn" onClick={() => setOpen(!open)}>
        ↗ {backlinks.length} backlink{backlinks.length > 1 ? 's' : ''}
      </button>
      {open && (
        <div className="backlinks-list">
          {backlinks.map((id) => (
            <div key={id} className="backlink" onClick={(e) => openPage(id, e)}>
              <PageIcon page={blocks[id]} size={16} /> {pageTitle(blocks[id])}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EmptyPageStart({ pageId }: { pageId: ID }) {
  const toDb = (view: ViewType) => {
    transact((tx) => {
      const p = tx.get(pageId)!;
      for (const c of p.children) tx.deleteTree(c);
      tx.set(pageId, { type: 'database', children: [], props: { ...p.props, ...newDatabaseProps(view, false) } });
      for (let i = 0; i < (view === 'table' || view === 'list' ? 3 : 0); i++) {
        const row = makeBlock('page', { parent: pageId, props: { values: {} } });
        tx.put(row);
        tx.attach(row.id, pageId);
      }
    });
  };
  const options: [string, React.ReactNode, () => void][] = [
    ['Table', <Table2 size={16} />, () => toDb('table')],
    ['Board', <KanbanSquare size={16} />, () => toDb('board')],
    ['List', <Rows3 size={16} />, () => toDb('list')],
    ['Gallery', <LayoutGrid size={16} />, () => toDb('gallery')],
    ['Calendar', <Calendar size={16} />, () => toDb('calendar')],
    ['Timeline', <GanttChart size={16} />, () => toDb('timeline')],
  ];
  const quickTemplates = TEMPLATES.slice(0, 3);
  return (
    <div className="empty-start" contentEditable={false}>
      <div className="empty-start-hint">Press Enter to continue with an empty page, or pick a template (↑↓ to select)</div>
      <div className="empty-start-list">
        <button className="empty-opt" onClick={() => focusBlockOrCreate(pageId)}>
          <FileText size={16} /> Empty page
        </button>
        {quickTemplates.map((t) => (
          <button
            key={t.id}
            className="empty-opt"
            onClick={() => {
              // apply template content into this page
              const tmpId = applyTemplate(t, pageId);
              const tmp = getBlock(tmpId)!;
              transact((tx) => {
                for (const c of tmp.children) {
                  tx.b[c] = { ...tx.b[c], parent: pageId };
                  tx.attach(c, pageId);
                }
                tx.setProps(pageId, { icon: getBlock(pageId)!.props.icon || tmp.props.icon, cover: getBlock(pageId)!.props.cover || tmp.props.cover });
                if (!plainText(getBlock(pageId)!.text)) tx.set(pageId, { text: tmp.text });
                tx.b[tmpId] = { ...tx.b[tmpId], children: [] };
                tx.detach(tmpId);
                tx.deleteTree(tmpId);
              });
            }}
          >
            <span className="emoji">{t.icon}</span> {t.name}
          </button>
        ))}
        <button className="empty-opt" onClick={() => openModal({ type: 'templates', parent: getBlock(pageId)?.parent ?? null })}>
          <LayoutTemplate size={16} /> Templates
        </button>
        <button className="empty-opt" onClick={() => openModal({ type: 'import', parent: pageId })}>
          <Download size={16} /> Import
        </button>
      </div>
      <div className="empty-start-sub">Get started with</div>
      <div className="empty-start-list row-wrap">
        {options.map(([label, icon, fn]) => (
          <button key={label} className="empty-chip" onClick={fn}>
            {icon} {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function focusBlockOrCreate(pageId: ID) {
  let nid = '';
  transact((tx) => {
    const nb = makeBlock('text', { parent: pageId });
    tx.put(nb);
    tx.attach(nb.id, pageId, 0);
    nid = nb.id;
  });
  focusBlock(nid, 'start');
}
