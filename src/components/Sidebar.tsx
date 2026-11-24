import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight, ChevronDown, ChevronsLeft, Search, Home, Inbox, Settings, Plus, MoreHorizontal, Trash2, LayoutTemplate,
  Download, Star, StarOff, Link2, Copy, PenLine, CornerUpRight, ExternalLink, AppWindow, PanelRight, SquarePen, Check, Clock,
} from 'lucide-react';
import type { Block, ID } from '../lib/types';
import {
  useStore, currentWorkspace, childPages, createPage, navigate, openModal, toggleFavorite, duplicateBlocks, trashPage,
  pageTitle, setText, moveBlocks, getBlock, isDescendant, openInNewWindow, switchWorkspace, createWorkspace, currentRoute,
  reorderFavorites, isPageLike, toast, pageAncestors,
} from '../lib/store';
import { cx, MOD, timeAgo, plainText } from '../lib/utils';
import { PageIcon, IconView } from './ui/PageIcon';
import { Menu, type MenuItem } from './ui/Menu';
import { Popover } from './ui/Popover';
import { DRAG_MIME, dropBlocksIntoPage } from './editor/dnd';
import { NIcon } from './ui/NIcon';
import { SidebarActions } from './TitleBar';
import { isDesktop } from '../lib/desktop';
import { UserAvatar } from './ui/UserAvatar';

const SIDEBAR_MIME = 'application/x-notion-clone-sidebar';
const EXPANDED_KEY = 'notion-clone-expanded';

function useExpanded() {
  const [set, setSet] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(EXPANDED_KEY) || '[]')));
  const toggle = (id: string, force?: boolean) => {
    setSet((s) => {
      const n = new Set(s);
      const on = force ?? !n.has(id);
      if (on) n.add(id);
      else n.delete(id);
      localStorage.setItem(EXPANDED_KEY, JSON.stringify([...n]));
      return n;
    });
  };
  return { expanded: set, toggle };
}

let sharedExpanded: ReturnType<typeof useExpanded> | null = null;

const PREVIEW = 10;

export function Sidebar({ floating, mobile }: { floating?: boolean; mobile?: boolean }) {
  const width = useStore((s) => s.sidebarWidth);
  const wsId = useStore((s) => s.wsId);
  const workspaces = useStore((s) => s.workspaces);
  const blocks = useStore((s) => s.blocks);
  const ws = workspaces.find((w) => w.id === wsId) || workspaces[0];
  const exp = useExpanded();
  sharedExpanded = exp;
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [more, setMore] = useState<Record<string, boolean>>({});
  const route = useStore((s) => {
    const t = s.tabs.find((x) => x.id === s.activeTab);
    return t ? t.history[t.index] : 'home';
  });

  // auto-expand ancestors of current page
  useEffect(() => {
    if (!blocks[route]) return;
    const anc = pageAncestors(route).slice(0, -1);
    for (const a of anc) if (!exp.expanded.has(a.id)) exp.toggle(a.id, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  const alive = (b?: Block) => !!b && !b.trashed;
  const sec = ws.sections;
  const { recents, favs, shared, priv, teams } = useMemo(() => {
    const favs = ws.favorites.map((id) => blocks[id]).filter(alive);
    const inTeam = new Set(sec ? sec.teamspaces.flatMap((t) => t.pageIds) : []);
    const sharedSet = new Set(sec ? sec.shared : []);
    const shared = sec ? sec.shared.map((id) => blocks[id]).filter(alive) : [];
    // private: everything at the top level that isn't shared or in a teamspace (new pages land here too)
    let priv = ws.rootIds.map((id) => blocks[id]).filter((b) => alive(b) && !inTeam.has(b!.id) && !sharedSet.has(b!.id)) as Block[];
    if (sec) priv = [...priv].sort((a, b) => b.updatedAt - a.updatedAt);
    const teams = sec ? sec.teamspaces.map((t) => ({ ...t, pages: t.pageIds.map((id) => blocks[id]).filter(alive) as Block[] })) : [];
    let recents = ws.recent.map((id) => blocks[id]).filter((b) => alive(b) && isPageLike(b)) as Block[];
    if (recents.length < PREVIEW) {
      const seen = new Set(recents.map((b) => b.id));
      const extra = Object.values(blocks)
        .filter((b) => (b.type === 'page' || b.type === 'database') && !b.trashed && !seen.has(b.id) && getBlock(b.parent)?.type !== 'database' && rootWs(b.id, blocks) === ws.id)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 30 - recents.length);
      recents = [...recents, ...extra];
    }
    return { recents, favs: favs as Block[], shared: shared as Block[], priv, teams };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, blocks, sec]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = width;
    const move = (ev: MouseEvent) => useStore.setState({ sidebarWidth: Math.max(270, Math.min(600, w0 + ev.clientX - x0)) });
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.classList.remove('resizing');
    };
    document.body.classList.add('resizing');
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const toggle = (k: string) => setCollapsed((c) => ({ ...c, [k]: !c[k] }));
  const list = (key: string, pages: Block[], limit = PREVIEW) => (
    <>
      {(more[key] ? pages : pages.slice(0, limit)).map((p) => (
        <TreeItem key={key + p.id} page={p} depth={0} route={route} exp={exp} favSection={key === 'fav'} prefix={key} />
      ))}
      {pages.length > limit && (
        <button className="sidebar-item view-all" onClick={() => setMore((m) => ({ ...m, [key]: !m[key] }))}>
          <span className="si-icon"><NIcon name="ellipsis" size={20} /></span>
          <span className="si-title">{more[key] ? 'Show less' : 'View all'}</span>
        </button>
      )}
    </>
  );

  return (
    <aside className={cx('sidebar', floating && 'floating', mobile && 'mobile', isDesktop && !mobile && 'desktop')} style={mobile ? undefined : { width }}>
      {isDesktop && !mobile && !floating ? (
        <div className="sidebar-titlebar">
          <SidebarActions inSidebar />
        </div>
      ) : (
        <div className="sidebar-top">
          <div className="grow" />
          <button className="icon-btn sm sidebar-collapse" title={`Close sidebar ${MOD}\\`} onClick={() => useStore.setState(mobile ? { drawerOpen: false } : { sidebarOpen: false })}>
            <NIcon name="sidebarLeft" size={20} />
          </button>
          <button className="icon-btn sm" title={`New page ${MOD}N`} onClick={() => navigate(createPage({ parent: null }))}>
            <NIcon name="compose" size={20} />
          </button>
        </div>
      )}
      <div className="sidebar-search-wrap">
        <button className="sidebar-search" onClick={() => openModal({ type: 'search' })}>
          <span className="ss-placeholder">Search or ask</span>
          <kbd className="ss-kbd">{MOD}K</kbd>
        </button>
      </div>
      <div className="sidebar-switcher">
        <button className="sw-pill active" onClick={(e) => navigate('home', { newTab: e.metaKey || e.ctrlKey })}>
          <NIcon name="homeFill" size={20} />
          <span>Home</span>
        </button>
        <button className="sw-icon" title="Chat" aria-label="Chat" onClick={() => openModal({ type: 'search' })}>
          <NIcon name="chatBubbleFill" size={20} />
        </button>
        <button className="sw-icon" title="Calendar" aria-label="Calendar" onClick={() => toast('Calendar needs a Notion Calendar connection')}>
          <NIcon name="calendarAltFill" size={20} />
        </button>
      </div>
      <div className="sidebar-scroll">
        {recents.length > 0 && (
          <Section title="Recents" collapsed={!!collapsed.rec} onToggle={() => toggle('rec')}>
            {list('rec', recents)}
          </Section>
        )}
        {favs.length > 0 && (
          <Section title="Favorites" collapsed={!!collapsed.fav} onToggle={() => toggle('fav')}>
            {list('fav', favs, 1000)}
          </Section>
        )}
        <Section title="Agents" collapsed={!!collapsed.agents} onToggle={() => toggle('agents')}>
          <button className="sidebar-item" onClick={() => toast('Agents are not available in this app')}>
            <span className="si-icon"><NIcon name="agent" size={20} /></span>
            <span className="si-title">New agent</span>
          </button>
        </Section>
        {shared.length > 0 && (
          <Section title="Shared" collapsed={!!collapsed.shared} onToggle={() => toggle('shared')}>
            {list('shared', shared)}
          </Section>
        )}
        <Section
          title="Private"
          collapsed={!!collapsed.priv}
          onToggle={() => toggle('priv')}
          onAdd={() => navigate(createPage({ parent: null }))}
          onDropRoot={(ids) => moveBlocks(ids, null, undefined)}
        >
          {list('priv', priv)}
          {priv.length === 0 && (
            <button className="sidebar-item add-page" onClick={() => navigate(createPage({ parent: null }))}>
              <span className="si-icon"><NIcon name="plus" size={20} /></span>
              <span className="si-title">Add new</span>
            </button>
          )}
        </Section>
        {teams.length > 0 && (
          <Section title="Teamspaces" collapsed={!!collapsed.teams} onToggle={() => toggle('teams')}>
            {teams.map((t) => (
              <div key={t.id} className="teamspace-group">
                <div className="sidebar-item teamspace-head" onClick={() => toggle('team:' + t.id)}>
                  <span className="si-icon"><TeamIcon icon={t.icon} /></span>
                  <span className="si-title">{t.name}</span>
                </div>
                {!collapsed['team:' + t.id] && (
                  <>
                    {t.pages.map((p) => (
                      <TreeItem key={'team' + p.id} page={p} depth={0} route={route} exp={exp} prefix={'team:' + t.id} indent={8} />
                    ))}
                    <button className="sidebar-item add-page" style={{ paddingLeft: 18 }} onClick={() => navigate(createPage({ parent: null }))}>
                      <span className="si-icon"><NIcon name="plus" size={20} /></span>
                      <span className="si-title">Add new</span>
                    </button>
                  </>
                )}
              </div>
            ))}
            <button className="sidebar-item view-all" onClick={() => openModal({ type: 'settings', tab: 'workspace' })}>
              <span className="si-icon"><NIcon name="ellipsis" size={20} /></span>
              <span className="si-title">View all</span>
            </button>
          </Section>
        )}
        <div className="sidebar-section customize">
          <button className="sidebar-item" onClick={() => openModal({ type: 'settings' })}>
            <span className="si-icon"><NIcon name="sliders" size={20} /></span>
            <span className="si-title">Customize sidebar</span>
          </button>
        </div>
      </div>
      <SidebarFooter />
      {!floating && !mobile && <div className="sidebar-resizer" onMouseDown={startResize} onDoubleClick={() => useStore.setState({ sidebarWidth: 270 })} />}
    </aside>
  );
}

/** workspace a page belongs to (via its top-level ancestor) */
function rootWs(id: ID, blocks: Record<ID, Block>): string | undefined {
  let b: Block | undefined = blocks[id];
  let guard = 0;
  while (b && b.parent && guard++ < 50) b = blocks[b.parent];
  return b?.props.workspaceId;
}

function TeamIcon({ icon }: { icon: string }) {
  if (icon.startsWith('notion:')) {
    const color = icon.split('_')[1] || 'gray';
    return (
      <span className={'team-icon team-' + color}>
        <NIcon name="homeFill" size={14} />
      </span>
    );
  }
  return <IconView icon={icon} size={18} />;
}

function SidebarFooter() {
  const user = useStore((s) => s.user);
  const ws = useStore((s) => s.workspaces.find((w) => w.id === s.wsId) || s.workspaces[0]);
  const [apps, setApps] = useState<HTMLElement | null>(null);
  return (
    <div className="sidebar-footer">
      <WorkspaceSwitcher label={ws.name} avatar={user.avatar} />
      <button className="icon-btn sf-btn" title="Help & shortcuts" onClick={() => openModal({ type: 'shortcuts' })}>
        <NIcon name="questionMarkCircle" size={20} />
      </button>
      <button className="icon-btn sf-btn" title="Library, Trash, more" onClick={(e) => setApps(apps ? null : e.currentTarget)}>
        <NIcon name="squareGrid2X2" size={20} />
      </button>
      {apps && (
        <Menu
          anchor={apps}
          onClose={() => setApps(null)}
          items={[
            { label: 'Templates', icon: <LayoutTemplate />, onClick: () => openModal({ type: 'templates', parent: null }) },
            { label: 'Import', icon: <Download />, onClick: () => openModal({ type: 'import', parent: null }) },
            { label: 'Trash', icon: <Trash2 />, onClick: () => openModal({ type: 'trash' }) },
            { divider: true, label: '' },
            { label: 'Settings', icon: <Settings />, onClick: () => openModal({ type: 'settings' }) },
          ]}
        />
      )}
    </div>
  );
}

function TrashNavItem() {
  const [over, setOver] = useState(false);
  return (
    <div
      className={cx(over && 'drop-over')}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types).some((t) => t === SIDEBAR_MIME || t === DRAG_MIME)) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const raw = e.dataTransfer.getData(SIDEBAR_MIME) || e.dataTransfer.getData(DRAG_MIME);
        if (!raw) return;
        e.preventDefault();
        const ids: ID[] = raw.startsWith('[') ? JSON.parse(raw) : [raw];
        for (const id of ids) {
          if (isPageLike(getBlock(id))) trashPage(id);
          else import('../lib/store').then((m) => m.deleteBlocks([id]));
        }
      }}
    >
      <NavItem icon={<Trash2 size={17} />} label="Trash" onClick={() => openModal({ type: 'trash' })} />
    </div>
  );
}

function NavItem({ icon, label, kbd, active, onClick }: { icon: React.ReactNode; label: string; kbd?: string; active?: boolean; onClick: (e: React.MouseEvent) => void }) {
  return (
    <button className={cx('sidebar-item nav', active && 'active')} onClick={onClick}>
      <span className="si-icon">{icon}</span>
      <span className="si-title">{label}</span>
      {kbd && <span className="si-kbd">{kbd}</span>}
    </button>
  );
}

function Section({
  title, children, collapsed, onToggle, onAdd, onDropRoot,
}: {
  title: string; children: React.ReactNode; collapsed: boolean; onToggle: () => void; onAdd?: () => void; onDropRoot?: (ids: ID[]) => void;
}) {
  const [over, setOver] = useState(false);
  return (
    <div className="sidebar-section">
      <div
        className={cx('section-header', over && 'drop-over')}
        onClick={onToggle}
        onDragOver={(e) => {
          if (onDropRoot && Array.from(e.dataTransfer.types).includes(SIDEBAR_MIME)) {
            e.preventDefault();
            setOver(true);
          }
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          setOver(false);
          const id = e.dataTransfer.getData(SIDEBAR_MIME);
          if (id && onDropRoot) onDropRoot([id]);
        }}
      >
        <span>{title}</span>
        <span className="section-chevron">{collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
        <span className="grow" />
        {onAdd && (
          <button className="icon-btn sm section-add" title="Add a page" onClick={(e) => { e.stopPropagation(); onAdd(); }}>
            <Plus size={14} />
          </button>
        )}
      </div>
      {!collapsed && <div className="section-body">{children}</div>}
    </div>
  );
}

function TreeItem({ page, depth, route, exp, favSection, prefix, indent = 0 }: { page: Block; depth: number; route: string; exp: ReturnType<typeof useExpanded>; favSection?: boolean; prefix?: string; indent?: number }) {
  const blocks = useStore((s) => s.blocks);
  const key = (prefix && prefix !== 'priv' ? prefix + ':' : favSection ? 'fav:' : '') + page.id;
  const open = exp.expanded.has(key);
  const kids = useMemo(() => (open ? childPages(page.id, blocks) : []), [open, page.id, blocks]);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [rename, setRename] = useState<HTMLElement | null>(null);
  const [drop, setDrop] = useState<'before' | 'after' | 'inside' | null>(null);
  const [limit, setLimit] = useState(30);
  const ref = useRef<HTMLDivElement>(null);
  const active = route === page.id;
  const isRow = getBlock(page.parent)?.type === 'database';

  const onDragOver = (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer.types);
    if (!types.includes(SIDEBAR_MIME) && !types.includes(DRAG_MIME)) return;
    e.preventDefault();
    e.stopPropagation();
    const r = ref.current!.getBoundingClientRect();
    const y = e.clientY - r.top;
    if (types.includes(DRAG_MIME) || favSection) setDrop('inside');
    else setDrop(y < r.height * 0.25 ? 'before' : y > r.height * 0.75 ? 'after' : 'inside');
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = drop;
    setDrop(null);
    if (dropBlocksIntoPage(e, page.id)) {
      exp.toggle(key, true);
      toast(`Moved to ${pageTitle(page)}`);
      return;
    }
    const id = e.dataTransfer.getData(SIDEBAR_MIME);
    if (!id || id === page.id || isDescendant(page.id, id)) return;
    if (favSection) {
      const ws = currentWorkspace();
      const favs = ws.favorites.filter((f) => f !== id);
      const i = favs.indexOf(page.id);
      if (ws.favorites.includes(id)) {
        favs.splice(i + (pos === 'after' ? 1 : 0), 0, id);
        reorderFavorites(favs);
      }
      return;
    }
    if (pos === 'inside') {
      if (page.type === 'database' && !isPageLike(getBlock(id))) return;
      moveBlocks([id], page.id, undefined);
      exp.toggle(key, true);
    } else {
      const parent = page.parent;
      const list = parent ? getBlock(parent)!.children : currentWorkspace().rootIds;
      const i = list.indexOf(page.id);
      moveBlocks([id], parent, pos === 'before' ? i : i + 1);
    }
  };

  const items: MenuItem[] = [
    { section: true, label: page.type === 'database' ? 'Database' : 'Page' },
    {
      label: currentWorkspace().favorites.includes(page.id) ? 'Remove from Favorites' : 'Add to Favorites',
      icon: currentWorkspace().favorites.includes(page.id) ? <StarOff /> : <Star />,
      onClick: () => toggleFavorite(page.id),
    },
    { divider: true, label: '' },
    {
      label: 'Copy link', icon: <Link2 />, onClick: () => {
        navigator.clipboard.writeText(`${location.origin}${location.pathname}#/${page.id}`);
        toast('Copied link to clipboard');
      },
    },
    { label: 'Duplicate', icon: <Copy />, shortcut: `${MOD}D`, onClick: () => duplicateBlocks([page.id]) },
    { label: 'Rename', icon: <PenLine />, shortcut: `${MOD}⇧R`, onClick: () => setRename(ref.current) },
    { label: 'Move to', icon: <CornerUpRight />, shortcut: `${MOD}⇧P`, onClick: () => openModal({ type: 'move', ids: [page.id] }) },
    { label: 'Move to Trash', icon: <Trash2 />, danger: true, onClick: () => trashPage(page.id) },
    { divider: true, label: '' },
    { label: 'Open in new tab', icon: <ExternalLink />, shortcut: `${MOD}⇧↵`, onClick: () => navigate(page.id, { newTab: true }) },
    { label: 'Open in new window', icon: <AppWindow />, onClick: () => openInNewWindow(page.id) },
    { label: 'Open in side peek', icon: <PanelRight />, shortcut: '⌥Click', onClick: () => useStore.setState({ peek: page.id }) },
  ];

  return (
    <div className="tree-node">
      <div
        ref={ref}
        className={cx('sidebar-item page-item', active && 'active', drop && 'drop-' + drop)}
        style={{ paddingLeft: 10 + indent + depth * 12 }}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(SIDEBAR_MIME, page.id);
          e.dataTransfer.setData(DRAG_MIME, JSON.stringify([page.id]));
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={onDragOver}
        onDragLeave={() => setDrop(null)}
        onDrop={onDrop}
        onClick={(e) => {
          if (e.altKey && !e.shiftKey) return useStore.setState({ peek: page.id });
          if (e.shiftKey && e.altKey) return openInNewWindow(page.id);
          navigate(page.id, { newTab: e.metaKey || e.ctrlKey, background: (e.metaKey || e.ctrlKey) && !e.shiftKey });
        }}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            navigate(page.id, { newTab: true, background: true });
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu(ref.current);
        }}
      >
        <span className="si-icon tree-icon">
          <span className="tree-page-icon">
            <PageIcon page={page} size={20} />
          </span>
          <button
            className="tree-toggle"
            onClick={(e) => {
              e.stopPropagation();
              exp.toggle(key);
            }}
          >
            <ChevronRight size={14} className={cx('chev', open && 'open')} />
          </button>
        </span>
        <span className="si-title">{pageTitle(page)}</span>
        <span className="si-actions">
          <button className="icon-btn sm" title="Delete, duplicate, and more…" onClick={(e) => { e.stopPropagation(); setMenu(e.currentTarget); }}>
            <MoreHorizontal size={15} />
          </button>
          {!isRow && (
            <button
              className="icon-btn sm"
              title={page.type === 'database' ? 'Add a new row' : 'Add a page inside'}
              onClick={(e) => {
                e.stopPropagation();
                const id = page.type === 'database' ? createPage({ parent: page.id, props: { values: {} } }) : createPage({ parent: page.id });
                exp.toggle(key, true);
                navigate(id);
              }}
            >
              <Plus size={15} />
            </button>
          )}
        </span>
      </div>
      {open && (
        <div className="tree-children">
          {kids.length === 0 && (
            <div className="tree-empty" style={{ paddingLeft: 8 + (depth + 1) * 12 + 22 }}>
              No pages inside
            </div>
          )}
          {kids.slice(0, limit).map((k) => (
            <TreeItem key={k.id} page={k} depth={depth + 1} route={route} exp={exp} favSection={favSection} prefix={prefix} indent={indent} />
          ))}
          {kids.length > limit && (
            <button className="tree-empty more" style={{ paddingLeft: 8 + (depth + 1) * 12 + 22 }} onClick={() => setLimit(limit + 50)}>
              More ({kids.length - limit})
            </button>
          )}
        </div>
      )}
      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={items}
          search
          placeholder="Search actions…"
          footer={
            <div className="menu-footer">
              Last edited by {useStore.getState().user.name}
              <br />
              {timeAgo(page.updatedAt)}
            </div>
          }
        />
      )}
      {rename && <RenamePopover page={page} anchor={rename} onClose={() => setRename(null)} />}
    </div>
  );
}

export function RenamePopover({ page, anchor, onClose }: { page: Block; anchor: HTMLElement; onClose: () => void }) {
  const [v, setV] = useState(plainText(page.text));
  return (
    <Popover anchor={anchor} onClose={onClose}>
      <div className="rename-pop">
        <IconView icon={page.props.icon} size={20} fallback={<PageIcon page={page} size={20} />} />
        <input
          autoFocus
          className="input"
          value={v}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            setV(e.target.value);
            setText(page.id, e.target.value.replace(/&/g, '&amp;').replace(/</g, '&lt;'));
          }}
          onKeyDown={(e) => e.key === 'Enter' && onClose()}
        />
      </div>
    </Popover>
  );
}

function WorkspaceSwitcher({ label, avatar }: { label?: string; avatar?: string }) {
  const workspaces = useStore((s) => s.workspaces);
  const wsId = useStore((s) => s.wsId);
  const user = useStore((s) => s.user);
  const ws = workspaces.find((w) => w.id === wsId) || workspaces[0];
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <button className="ws-switcher" onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <span className="ws-icon avatar">
          <IconView icon={avatar || ws.icon} size={16} />
        </span>
        <span className="ws-name">{label || ws.name}</span>
        <NIcon name="arrowChevronSingleDown" size={16} className="ws-chev" />
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={() => setAnchor(null)}>
          <div className="ws-menu">
            <div className="ws-menu-head">
              <span className="ws-icon lg">
                <IconView icon={ws.icon} size={28} />
              </span>
              <div>
                <div className="ws-menu-name">{ws.name}</div>
                <div className="faint small">Free Plan · 1 member</div>
              </div>
            </div>
            <div className="row" style={{ padding: '0 12px 8px', gap: 6 }}>
              <button className="btn btn-sm" onClick={() => { setAnchor(null); openModal({ type: 'settings', tab: 'workspace' }); }}>
                <Settings size={13} /> Settings
              </button>
            </div>
            <div className="menu-divider" />
            <div className="menu-section">{user.email || user.name}</div>
            <div className="menu-items">
              {workspaces.map((w) => (
                <div key={w.id} className="menu-item" onClick={() => { switchWorkspace(w.id); setAnchor(null); }}>
                  <span className="menu-icon"><IconView icon={w.icon} size={18} /></span>
                  <span className="menu-label">{w.name}</span>
                  {w.id === wsId && <Check size={14} className="menu-check" />}
                </div>
              ))}
              <div
                className="menu-item"
                onClick={() => {
                  const name = prompt('Workspace name', 'New workspace');
                  if (name) createWorkspace(name, '🌿');
                  setAnchor(null);
                }}
              >
                <span className="menu-icon"><Plus size={16} /></span>
                <span className="menu-label">New workspace</span>
              </div>
            </div>
          </div>
        </Popover>
      )}
    </>
  );
}

export function InboxPanel({ anchor, onClose }: { anchor: HTMLElement; onClose: () => void }) {
  const blocks = useStore((s) => s.blocks);
  const wsId = useStore((s) => s.wsId);
  const comments = useStore((s) => s.comments);
  const pages = useMemo(() => {
    return Object.values(blocks)
      .filter((b) => (b.type === 'page' || b.type === 'database') && !b.trashed)
      .filter((b) => {
        let r: Block | undefined = b;
        while (r && r.parent) r = blocks[r.parent];
        return r?.props.workspaceId === wsId;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 30);
  }, [blocks, wsId]);
  const recentComments = Object.values(comments).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
  return (
    <Popover anchor={anchor} placement="right-start" onClose={onClose}>
      <div className="inbox-panel">
        <div className="inbox-head">Inbox</div>
        {recentComments.length > 0 && <div className="menu-section">Comments</div>}
        {recentComments.map((c) => (
          <div key={c.id} className="inbox-item" onClick={() => { navigate(c.pageId); useStore.setState({ panel: 'comments' }); onClose(); }}>
            <UserAvatar size={20} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="ellipsis"><b>{c.author}</b> commented in <b>{pageTitle(blocks[c.pageId])}</b></div>
              <div className="faint ellipsis small">{c.text}</div>
            </div>
            <span className="faint small">{timeAgo(c.createdAt)}</span>
          </div>
        ))}
        <div className="menu-section">Recent updates</div>
        {pages.map((p) => (
          <div key={p.id} className="inbox-item" onClick={(e) => { navigate(p.id, { newTab: e.metaKey || e.ctrlKey }); onClose(); }}>
            <PageIcon page={p} size={18} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="ellipsis">{pageTitle(p)}</div>
              <div className="faint small row" style={{ gap: 4 }}>
                <Clock size={11} /> Edited {timeAgo(p.updatedAt)}
              </div>
            </div>
          </div>
        ))}
      </div>
    </Popover>
  );
}

export { currentRoute, sharedExpanded };
