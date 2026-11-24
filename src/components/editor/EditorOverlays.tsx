import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold, Italic, Underline, Strikethrough, Code, Link as LinkIcon, MessageSquare, ChevronDown, Trash2, Copy, Repeat2,
  Link2, CornerUpRight, Palette, FileText, Baseline, RemoveFormatting, Plus, CalendarDays, Clock,
} from 'lucide-react';
import type { ID } from '../../lib/types';
import {
  useStore, getBlock, pageTitle, deleteBlocks, duplicateBlocks, openModal, transact, createPage, isTrashed,
  currentWorkspace, workspaceOf, pageAncestors, toast, setSelected, navigate, makeBlock, indexInParent,
} from '../../lib/store';
import { cx, fuzzyMatch, plainText, COLORS, COLOR_LABEL, timeAgo, toISODate, formatDate } from '../../lib/utils';
import { Popover } from '../ui/Popover';
import { MenuList, type MenuItem } from '../ui/Menu';
import { PageIcon } from '../ui/PageIcon';
import { useEditorUI, closeInlineMenu, type InlineMenu } from './editorState';
import { COMMANDS, TURN_INTO, turnIntoCommand, type Command } from './commands';
import { editableFor, setCaret, getSelectionRange, focusBlock } from './caret';
import { toggleWrap, setTextColor, setLink, selectionHas, currentLinkHref, mentionPageHtml, mentionDateHtml, clearFormatting, fireInput } from './inline';
import { NewCommentBox, CommentThread } from '../modals/CommentsPanel';
import { openBlockComment } from './BlockView';
import { UserAvatar } from '../ui/UserAvatar';

// ---------------------------------------------------------------------------
// Inline menus: "/" commands, "@" mentions, "[[" links, ":" emoji
// ---------------------------------------------------------------------------

interface Row {
  key: string;
  label: string;
  icon: React.ReactNode;
  hint?: string;
  section?: string;
  run: () => void;
}

let emojiData: { label: string; unicode: string; tags?: string[] }[] | null = null;
function loadEmoji() {
  if (emojiData) return Promise.resolve(emojiData);
  return import('emojibase-data/en/compact.json').then((m: any) => (emojiData = (m.default || m).filter((e: any) => e.group !== 2 && e.unicode)));
}

function removeTrigger(menu: InlineMenu): HTMLElement | null {
  const el = editableFor(menu.blockId);
  if (!el) return null;
  const len = menu.triggerLen + menu.query.length;
  setCaret(el, menu.start, menu.start + len);
  if (len > 0) document.execCommand('delete');
  return el;
}

function searchPages(q: string, limit = 8) {
  const s = useStore.getState();
  const ws = s.wsId;
  const out = Object.values(s.blocks).filter(
    (b) => (b.type === 'page' || b.type === 'database') && !b.trashed && workspaceOf(b.id, s.blocks) === ws && !isTrashed(b.id, s.blocks) && fuzzyMatch(q, pageTitle(b)),
  );
  const recent = currentWorkspace().recent;
  out.sort((a, b) => {
    const ra = recent.indexOf(a.id), rb = recent.indexOf(b.id);
    if (q) {
      const ta = pageTitle(a).toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1;
      const tb = pageTitle(b).toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1;
      if (ta !== tb) return ta - tb;
    }
    return (ra < 0 ? 999 : ra) - (rb < 0 ? 999 : rb) || b.updatedAt - a.updatedAt;
  });
  return out.slice(0, limit);
}

function crumb(id: ID) {
  const a = pageAncestors(id);
  return a.slice(0, -1).map((p) => pageTitle(p)).join(' / ');
}

export function InlineMenuView() {
  const menu = useEditorUI((s) => s.menu);
  if (!menu) return null;
  return <InlineMenuInner menu={menu} key={menu.mode + menu.blockId + menu.start} />;
}

function InlineMenuInner({ menu }: { menu: InlineMenu }) {
  const [active, setActive] = useState(0);
  const [emojiReady, setEmojiReady] = useState(!!emojiData);
  const listRef = useRef<HTMLDivElement>(null);
  const q = menu.query.trim();

  useEffect(() => {
    if (menu.mode === 'emoji') loadEmoji().then(() => setEmojiReady(true));
  }, [menu.mode]);

  const rows: Row[] = useMemo(() => {
    const block = getBlock(menu.blockId);
    if (!block) return [];
    if (menu.mode === 'slash') {
      const cmds = COMMANDS.filter((c) => !q || fuzzyMatch(q, c.label + ' ' + (c.keywords || '') + ' ' + c.id)).filter((c) => q || c.section !== 'Color');
      // when searching, prefer label prefix matches
      if (q) cmds.sort((a, b) => Number(!a.label.toLowerCase().startsWith(q.toLowerCase())) - Number(!b.label.toLowerCase().startsWith(q.toLowerCase())));
      return cmds.map((c) => ({ key: c.id, label: c.label, icon: c.icon, hint: c.hint, section: q ? undefined : c.section, run: () => runCommand(c, menu) }));
    }
    if (menu.mode === 'emoji') {
      if (!emojiReady || !emojiData || q.length < 1) return [];
      const ql = q.toLowerCase();
      return emojiData
        .filter((e) => e.label.toLowerCase().includes(ql) || e.tags?.some((t) => t.startsWith(ql)))
        .slice(0, 40)
        .map((e) => ({
          key: e.unicode,
          label: e.label,
          icon: <span className="emoji" style={{ fontSize: 18 }}>{e.unicode}</span>,
          run: () => {
            const el = removeTrigger(menu);
            document.execCommand('insertText', false, e.unicode);
            fireInput(el);
            closeInlineMenu();
          },
        }));
    }
    const pages = searchPages(q, menu.mode === 'mention' ? 6 : 10);
    const pageRows: Row[] = pages.map((p) => ({
      key: p.id,
      label: pageTitle(p),
      icon: <PageIcon page={p} size={18} />,
      hint: crumb(p.id),
      section: menu.mode === 'mention' ? 'Link to page' : undefined,
      run: () => {
        if (menu.mode === 'linkblock') {
          const el = removeTrigger(menu);
          void el;
          const b = getBlock(menu.blockId)!;
          const empty = !plainText(editableFor(menu.blockId)?.innerHTML || '').trim();
          transact((tx) => {
            if (empty) tx.set(b.id, { type: 'link_to_page', text: '', props: { pageId: p.id } });
            else {
              const nb = makeBlock('link_to_page', { parent: b.parent, props: { pageId: p.id } });
              tx.put(nb);
              tx.attach(nb.id, b.parent, indexInParent(b.id) + 1);
            }
          });
        } else {
          const el = removeTrigger(menu);
          document.execCommand('insertHTML', false, mentionPageHtml(p.id, pageTitle(p)));
          fireInput(el);
        }
        closeInlineMenu();
      },
    }));
    const out: Row[] = [...pageRows];
    if (menu.mode === 'mention') {
      const today = new Date();
      const mk = (label: string, d: Date, time = false): Row => {
        const iso = time ? d.toISOString().slice(0, 16) : toISODate(d);
        return {
          key: 'date' + label,
          label,
          icon: label.includes('Remind') ? <Clock size={18} /> : <CalendarDays size={18} />,
          hint: formatDate(iso, 'full'),
          section: 'Date',
          run: () => {
            const el = removeTrigger(menu);
            document.execCommand('insertHTML', false, mentionDateHtml(iso, label.startsWith('Remind') ? formatDate(iso, 'relative') : label === 'Today' || label === 'Tomorrow' || label === 'Yesterday' ? label : formatDate(iso, 'full')));
            fireInput(el);
            closeInlineMenu();
          },
        };
      };
      const add = (n: number) => {
        const d = new Date(today);
        d.setDate(d.getDate() + n);
        return d;
      };
      const dateRows = [mk('Today', today), mk('Tomorrow', add(1)), mk('Yesterday', add(-1)), mk('Next week', add(7)), mk('Remind me tomorrow 9 AM', (() => { const d = add(1); d.setHours(9, 0, 0, 0); return d; })(), true)];
      // natural-language-ish date: "dec 25", "2026-01-02"
      const parsed = q ? Date.parse(q) : NaN;
      if (!isNaN(parsed)) dateRows.unshift(mk(formatDate(toISODate(new Date(parsed))), new Date(parsed)));
      out.push(...dateRows.filter((r) => !q || fuzzyMatch(q, r.label) || r.label.includes('/') || !isNaN(parsed)));
      out.push({
        key: 'user',
        label: useStore.getState().user.name,
        icon: <UserAvatar size={20} />,
        section: 'People',
        run: () => {
          const el = removeTrigger(menu);
          document.execCommand('insertHTML', false, `<span class="mention mention-user" contenteditable="false">@${useStore.getState().user.name}</span>&nbsp;`);
          fireInput(el);
          closeInlineMenu();
        },
      });
    }
    if ((menu.mode === 'link' || menu.mode === 'mention') && q) {
      out.push({
        key: 'new',
        label: `New "${q}" sub-page`,
        icon: <Plus size={18} />,
        section: menu.mode === 'mention' ? 'New page' : undefined,
        run: () => {
          const el = removeTrigger(menu);
          const page = pageAncestors(menu.blockId).pop();
          const id = createPage({ parent: page?.id ?? null, title: q });
          document.execCommand('insertHTML', false, mentionPageHtml(id, q));
          fireInput(el);
          closeInlineMenu();
        },
      });
    }
    return out;
  }, [menu, q, emojiReady]);

  useEffect(() => setActive(0), [q]);

  // close when there's nothing to show after some typing
  useEffect(() => {
    if (rows.length === 0 && (menu.query.endsWith(' ') || menu.query.length > 12)) closeInlineMenu();
  }, [rows.length, menu.query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActive((a) => (rows.length ? (a + 1) % rows.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActive((a) => (rows.length ? (a - 1 + rows.length) % rows.length : 0));
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        if (!rows.length) {
          closeInlineMenu();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        rows[active]?.run();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeInlineMenu();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.inline-menu')) closeInlineMenu();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown, true);
    };
  }, [rows, active]);

  useEffect(() => {
    listRef.current?.querySelector('.menu-item.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!rows.length && menu.mode === 'emoji') return null;
  let lastSection: string | undefined;
  const title = menu.mode === 'linkblock' ? 'Link to page' : menu.mode === 'link' ? 'Link to page' : undefined;
  return (
    <Popover anchor={menu.rect} onClose={closeInlineMenu} closeOnOutside={false} offset={6}>
      <div className="menu inline-menu" style={{ width: menu.mode === 'slash' ? 324 : 330 }} ref={listRef} onMouseDown={(e) => e.preventDefault()}>
        {title && <div className="menu-section">{title}</div>}
        <div className="menu-items">
          {rows.map((r, i) => {
            const header = r.section && r.section !== lastSection ? r.section : null;
            lastSection = r.section;
            return (
              <div key={r.key}>
                {header && <div className="menu-section">{header}</div>}
                <div className={cx('menu-item', i === active && 'active')} onMouseEnter={() => setActive(i)} onClick={() => r.run()}>
                  <span className="menu-icon">{r.icon}</span>
                  <span className="menu-label">{r.label}</span>
                  {r.hint && <span className="menu-hint">{r.hint}</span>}
                </div>
              </div>
            );
          })}
          {rows.length === 0 && <div className="menu-empty">No results</div>}
        </div>
        {menu.mode === 'slash' && (
          <div className="menu-footer">
            Type <kbd>/</kbd> on the page · <kbd>esc</kbd> to close
          </div>
        )}
      </div>
    </Popover>
  );
}

function runCommand(c: Command, menu: InlineMenu) {
  const el = removeTrigger(menu);
  if (el) fireInput(el);
  if (c.special) {
    const offset = menu.start;
    const rect = menu.rect;
    if (c.special === 'emoji') {
      useEditorUI.setState({ menu: { mode: 'emoji', blockId: menu.blockId, start: offset, triggerLen: 0, query: '', rect } });
      document.execCommand('insertText', false, ':');
      useEditorUI.setState({ menu: { mode: 'emoji', blockId: menu.blockId, start: offset, triggerLen: 1, query: '', rect } });
      return;
    }
    const mode = c.special === 'link_to_page' ? 'linkblock' : 'mention';
    useEditorUI.setState({ menu: { mode, blockId: menu.blockId, start: offset, triggerLen: 0, query: '', rect } });
    return;
  }
  closeInlineMenu();
  c.run?.(menu.blockId);
}

// ---------------------------------------------------------------------------
// Floating format toolbar for text selections
// ---------------------------------------------------------------------------

let savedRange: Range | null = null;
function saveRange() {
  const r = getSelectionRange();
  savedRange = r ? r.cloneRange() : null;
}
function restoreRange() {
  if (!savedRange) return;
  const el = (savedRange.commonAncestorContainer.nodeType === 1 ? (savedRange.commonAncestorContainer as HTMLElement) : savedRange.commonAncestorContainer.parentElement)?.closest<HTMLElement>('[data-editable-for]');
  el?.focus({ preventScroll: true });
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(savedRange);
}

export function FormatToolbar() {
  const [state, setState] = useState<{ rect: DOMRect; blockId: ID } | null>(null);
  const [, force] = useState(0);
  const [sub, setSub] = useState<{ kind: 'turn' | 'color'; anchor: HTMLElement } | null>(null);
  const linkEdit = useEditorUI((s) => s.linkEdit);
  const menuOpen = useEditorUI((s) => s.menu);
  const mouseDown = useRef(false);

  useEffect(() => {
    const update = () => {
      if (mouseDown.current) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) {
        if (!sub) setState(null);
        return;
      }
      const r = sel.getRangeAt(0);
      const node = r.commonAncestorContainer;
      const el = (node.nodeType === 1 ? (node as HTMLElement) : node.parentElement)?.closest<HTMLElement>('[data-editable-for]');
      if (!el || !el.closest('.editor-root') || el.classList.contains('page-title') || el.classList.contains('code-edit') || !sel.toString().trim()) {
        if (!sub) setState(null);
        return;
      }
      setState({ rect: r.getBoundingClientRect(), blockId: el.dataset.editableFor! });
      force((n) => n + 1);
    };
    const down = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('.format-toolbar, .popover')) return;
      mouseDown.current = true;
    };
    const up = () => {
      if (!mouseDown.current) return;
      mouseDown.current = false;
      setTimeout(update);
    };
    document.addEventListener('selectionchange', update);
    document.addEventListener('mousedown', down, true);
    document.addEventListener('mouseup', up, true);
    return () => {
      document.removeEventListener('selectionchange', update);
      document.removeEventListener('mousedown', down, true);
      document.removeEventListener('mouseup', up, true);
    };
  }, [sub]);

  if (linkEdit) return <LinkEditor />;
  if (!state || menuOpen) return null;
  const block = getBlock(state.blockId);
  if (!block) return null;
  const current = TURN_INTO.find((c) => c.turnInto === block.type && !!c.turnProps?.toggleable === !!block.props.toggleable) || TURN_INTO[0];
  const btn = (active: boolean, title: string, icon: React.ReactNode, fn: () => void) => (
    <button className={cx('ft-btn', active && 'active')} title={title} onMouseDown={(e) => e.preventDefault()} onClick={fn}>
      {icon}
    </button>
  );
  return (
    <Popover anchor={state.rect} placement="top-start" offset={8} onClose={() => {}} closeOnOutside={false}>
      <div className="format-toolbar" onMouseDown={(e) => e.preventDefault()}>
        <button className="ft-btn text" onMouseDown={(e) => e.preventDefault()} onClick={(e) => { saveRange(); setSub({ kind: 'turn', anchor: e.currentTarget }); }}>
          {current.label} <ChevronDown size={12} />
        </button>
        <div className="ft-sep" />
        {btn(!!currentLinkHref(), 'Link ⌘K', <LinkIcon size={15} />, () => {
          saveRange();
          useEditorUI.setState({ linkEdit: { rect: state.rect, href: currentLinkHref() || '' } });
        })}
        {btn(false, 'Comment ⌘⇧M', <MessageSquare size={15} />, () => {
          const sel = window.getSelection();
          const quote = sel?.toString() || '';
          toggleWrap('span', 'comment-mark');
          openBlockComment(block, state.rect, quote);
          sel?.removeAllRanges();
          setState(null);
        })}
        <div className="ft-sep" />
        {btn(selectionHas('b'), 'Bold ⌘B', <Bold size={15} strokeWidth={2.4} />, () => toggleWrap('b'))}
        {btn(selectionHas('i'), 'Italic ⌘I', <Italic size={15} />, () => toggleWrap('i'))}
        {btn(selectionHas('u'), 'Underline ⌘U', <Underline size={15} />, () => toggleWrap('u'))}
        {btn(selectionHas('s'), 'Strike-through ⌘⇧S', <Strikethrough size={15} />, () => toggleWrap('s'))}
        {btn(selectionHas('code'), 'Mark as code ⌘E', <Code size={15} />, () => toggleWrap('code'))}
        <button className="ft-btn text" title="Text color" onMouseDown={(e) => e.preventDefault()} onClick={(e) => { saveRange(); setSub({ kind: 'color', anchor: e.currentTarget }); }}>
          <Baseline size={15} /> <ChevronDown size={12} />
        </button>
        {btn(false, 'Clear formatting', <RemoveFormatting size={15} />, () => clearFormatting())}
      </div>
      {sub && (
        <Popover anchor={sub.anchor} onClose={() => setSub(null)}>
          {sub.kind === 'turn' ? (
            <MenuList
              width={240}
              onClose={() => setSub(null)}
              items={[
                { section: true, label: 'Turn into' },
                ...TURN_INTO.map((c) => ({ label: c.label, icon: c.icon, checked: c === current, onClick: () => turnIntoCommand(state.blockId, c) })),
              ]}
            />
          ) : (
            <ColorMenu
              onPick={(cls) => {
                restoreRange();
                setTextColor(cls);
                if (cls) useEditorUI.setState({ lastColor: cls });
                setSub(null);
              }}
            />
          )}
        </Popover>
      )}
    </Popover>
  );
}

export function ColorMenu({ onPick, block }: { onPick: (cls: string | null) => void; block?: boolean }) {
  return (
    <div className="menu color-menu" style={{ width: 220 }}>
      <div className="menu-items">
        <div className="menu-section">{block ? 'Text color' : 'Color'}</div>
        {COLORS.map((c) => (
          <div key={c} className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c === 'default' ? null : 'c-' + c)}>
            <span className={'color-chip c-' + c}>A</span>
            <span className="menu-label">{COLOR_LABEL[c]}{c !== 'default' ? ' text' : ''}</span>
          </div>
        ))}
        <div className="menu-section">Background color</div>
        {COLORS.map((c) => (
          <div key={'bg' + c} className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(c === 'default' ? null : 'bg-' + c)}>
            <span className={'color-chip bg-' + c}>A</span>
            <span className="menu-label">{COLOR_LABEL[c]} background</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function LinkEditor() {
  const le = useEditorUI((s) => s.linkEdit)!;
  const [v, setV] = useState(le.href);
  const [active, setActive] = useState(0);
  const pages = v && !/^(https?:|mailto:|www\.)/.test(v) ? searchPages(v, 5) : [];
  const close = () => useEditorUI.setState({ linkEdit: null });
  const apply = (href: string | null) => {
    if (!savedRange) saveRange();
    restoreRange();
    setLink(href);
    close();
  };
  const submitUrl = () => {
    if (!v.trim()) return apply(null);
    if (pages.length && active > 0) return apply('#/' + pages[active - 1].id);
    const url = /^[a-z]+:/i.test(v) || v.startsWith('#') ? v : 'https://' + v;
    apply(url);
  };
  return (
    <Popover anchor={le.rect} onClose={close} offset={8}>
      <div className="link-editor">
        <input
          autoFocus
          className="input"
          placeholder="Paste link or search pages"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submitUrl();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(pages.length, a + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            }
          }}
        />
        <div className="menu-items" style={{ padding: '4px 0 0' }}>
          {v && (
            <div className={cx('menu-item', active === 0 && 'active')} onClick={submitUrl}>
              <span className="menu-icon"><Link2 size={16} /></span>
              <span className="menu-label">{v}</span>
              <span className="menu-hint">Link to web page</span>
            </div>
          )}
          {pages.map((p, i) => (
            <div key={p.id} className={cx('menu-item', active === i + 1 && 'active')} onClick={() => apply('#/' + p.id)}>
              <span className="menu-icon"><PageIcon page={p} size={16} /></span>
              <span className="menu-label">{pageTitle(p)}</span>
            </div>
          ))}
          {le.href && (
            <div className="menu-item danger" onClick={() => apply(null)}>
              <span className="menu-icon"><Trash2 size={16} /></span>
              <span className="menu-label">Remove link</span>
            </div>
          )}
        </div>
      </div>
    </Popover>
  );
}

// ---------------------------------------------------------------------------
// Block action menu (⋮⋮ click)
// ---------------------------------------------------------------------------

export function BlockActionMenu() {
  const bm = useEditorUI((s) => s.blockMenu);
  if (!bm) return null;
  const close = () => useEditorUI.setState({ blockMenu: null });
  const b = getBlock(bm.blockId);
  if (!b) return null;
  const sel = useStore.getState().selected;
  const ids = sel.includes(b.id) ? sel : [b.id];
  const textish = ['text', 'h1', 'h2', 'h3', 'todo', 'bulleted', 'numbered', 'toggle', 'quote', 'callout', 'code'].includes(b.type);
  const setColor = (color: string | null) =>
    transact((tx) => {
      for (const id of ids) tx.setProps(id, { color: color || undefined });
    });
  const items: MenuItem[] = [
    { section: true, label: ids.length > 1 ? `${ids.length} blocks` : blockLabel(b.type) },
    ...(ids.length === 1 ? [{ label: 'Comment', icon: <MessageSquare />, shortcut: '⌘⇧M', onClick: () => openBlockComment(b, (bm.anchor instanceof HTMLElement ? bm.anchor.getBoundingClientRect() : bm.anchor)) }] : []),
    { label: 'Delete', icon: <Trash2 />, shortcut: 'Del', keywords: 'remove', onClick: () => deleteBlocks(ids) },
    { label: 'Duplicate', icon: <Copy />, shortcut: '⌘D', keywords: 'copy clone', onClick: () => setSelected(duplicateBlocks(ids)) },
    ...(textish
      ? [
          {
            label: 'Turn into',
            icon: <Repeat2 />,
            keywords: 'convert transform',
            submenu: TURN_INTO.map((c) => ({ label: c.label, icon: c.icon, onClick: () => ids.forEach((id) => turnIntoCommand(id, c)) })),
          },
          {
            label: 'Turn into page in',
            icon: <FileText />,
            keywords: 'convert page',
            onClick: () => {
              transact((tx) => {
                for (const id of ids) tx.set(id, { type: 'page', props: { ...tx.get(id)!.props, color: undefined } });
              });
              openModal({ type: 'move', ids });
            },
          },
        ]
      : []),
    {
      label: 'Copy link to block',
      icon: <Link2 />,
      shortcut: '⌥⇧L',
      onClick: () => {
        const page = pageAncestors(b.id).pop();
        navigator.clipboard.writeText(`${location.origin}${location.pathname}#/${page?.id || ''}?block=${b.id}`);
        toast('Copied link to clipboard');
      },
    },
    { label: 'Move to', icon: <CornerUpRight />, shortcut: '⌘⇧P', keywords: 'move', onClick: () => openModal({ type: 'move', ids }) },
    { divider: true, label: '' },
    {
      label: 'Color',
      icon: <Palette />,
      render: () => (
        <ColorMenu
          block
          onPick={(cls) => {
            setColor(cls ? (cls.startsWith('bg-') ? cls.slice(3) + '_bg' : cls.slice(2)) : null);
            close();
          }}
        />
      ),
    },
  ];
  return (
    <Popover anchor={bm.anchor} onClose={close} placement="left-start">
      <MenuList
        items={items}
        onClose={close}
        search
        placeholder="Search actions…"
        width={265}
        footer={
          <div className="menu-footer">
            Last edited by {useStore.getState().user.name}
            <br />
            {timeAgo(b.updatedAt)}
          </div>
        }
      />
    </Popover>
  );
}

function blockLabel(t: string) {
  const c = COMMANDS.find((x) => x.id === t || x.turnInto === t);
  return c?.label || t[0].toUpperCase() + t.slice(1);
}

// ---------------------------------------------------------------------------
// Block comment popover
// ---------------------------------------------------------------------------

export function BlockCommentPopover() {
  const cf = useEditorUI((s) => s.commentFor);
  const comments = useStore((s) => s.comments);
  if (!cf) return null;
  const threads = Object.values(comments).filter((c) => c.blockId === cf.blockId && !c.threadId && !c.resolved);
  const close = () => {
    useEditorUI.setState({ commentFor: null });
  };
  return (
    <Popover anchor={cf.rect} onClose={close} placement="bottom-start">
      <div className="comment-popover">
        {threads.map((t) => (
          <CommentThread key={t.id} rootId={t.id} showContext={false} />
        ))}
        <NewCommentBox pageId={cf.pageId} blockId={cf.blockId} quote={cf.quote} onDone={(id) => { if (id) toast('Comment added'); close(); }} />
      </div>
    </Popover>
  );
}

export function EditorOverlays() {
  return (
    <>
      <InlineMenuView />
      <FormatToolbar />
      <BlockActionMenu />
      <BlockCommentPopover />
    </>
  );
}

export { navigate, focusBlock };
