import { useMemo, useState } from 'react';
import {
  MoreHorizontal, Star, MessageSquare, Clock, Link2, Copy, CornerUpRight, Trash2, Undo2, History, Download, Upload,
  AppWindow, ExternalLink, Lock, Unlock, Globe, Check, FileText, FileCode, Printer, ClipboardCopy, PanelRight,
  Menu as MenuIcon, ChevronLeft,
} from 'lucide-react';
import { useIsMobile } from '../lib/useMobile';
import type { ID } from '../lib/types';
import {
  useStore, pageAncestors, pageTitle, openPage, toggleFavorite, duplicateBlocks, trashPage, openModal, undo, updateProps,
  navigate, openInNewWindow, toast, currentWorkspace, isPageLike, goBack,
} from '../lib/store';
import { cx, plainText, timeAgo, formatDateTime } from '../lib/utils';
import { PageIcon } from './ui/PageIcon';
import { NIcon } from './ui/NIcon';
import { UserAvatar } from './ui/UserAvatar';
import { createShareLink, emailShareLink } from '../lib/share';
import { Popover } from './ui/Popover';
import { Menu, MenuList, type MenuItem } from './ui/Menu';
import { exportPageMarkdown, exportPageHtml, exportPageToPdf, copyPageAsMarkdown } from '../lib/export';

export function Breadcrumbs({ pageId }: { pageId: ID }) {
  const blocks = useStore((s) => s.blocks);
  const chain = useMemo(() => pageAncestors(pageId, blocks), [pageId, blocks]);
  const [more, setMore] = useState<HTMLElement | null>(null);
  const collapsed = chain.length > 4;
  const shown = collapsed ? [chain[0], null, ...chain.slice(-2)] : chain;
  const hidden = collapsed ? chain.slice(1, -2) : [];
  return (
    <div className="breadcrumbs">
      {shown.map((p, i) => (
        <span key={p ? p.id : 'more'} className="crumb-wrap">
          {i > 0 && <span className="crumb-sep">/</span>}
          {p ? (
            <button className="crumb" onClick={(e) => openPage(p.id, e)}>
              {p.props.icon && <PageIcon page={p} size={20} />}
              <span className="crumb-title">{pageTitle(p)}</span>
              {p.props.locked && <Lock size={11} className="faint" />}
            </button>
          ) : (
            <button className="crumb" onClick={(e) => setMore(e.currentTarget)}>
              …
            </button>
          )}
        </span>
      ))}
      {more && (
        <Menu
          anchor={more}
          onClose={() => setMore(null)}
          items={hidden.map((p) => ({ label: pageTitle(p), icon: <PageIcon page={p} size={16} />, onClick: () => navigate(p.id) }))}
        />
      )}
    </div>
  );
}

function wordCount(pageId: ID) {
  const blocks = useStore.getState().blocks;
  let words = 0;
  const visit = (id: ID) => {
    const b = blocks[id];
    if (!b) return;
    if (b.id !== pageId && (b.type === 'page' || b.type === 'database')) return;
    if (b.id !== pageId) words += plainText(b.type === 'code' ? b.text : b.text).split(/\s+/).filter(Boolean).length;
    b.children.forEach(visit);
  };
  visit(pageId);
  return words;
}

export function Topbar({ route }: { route: string }) {
  const page = useStore((s) => s.blocks[route]);
  const favorites = useStore((s) => s.workspaces.find((w) => w.id === s.wsId)?.favorites || []);
  const panel = useStore((s) => s.panel);
  const hasComments = useStore((s) => Object.values(s.comments).some((c) => c.pageId === page?.id && !c.resolved));
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [share, setShare] = useState<HTMLElement | null>(null);
  const mobile = useIsMobile();
  const hamburger = mobile && (
    <button className="icon-btn mobile-menu-btn" aria-label="Open sidebar" onClick={() => useStore.setState({ drawerOpen: true })}>
      <MenuIcon size={20} />
    </button>
  );
  if (route === 'home' || !page) {
    return (
      <div className="topbar">
        {hamburger}
        <div className="breadcrumbs">
          <span className="crumb static">{route === 'home' ? 'Home' : ''}</span>
        </div>
      </div>
    );
  }
  const fav = favorites.includes(page.id);
  return (
    <div className="topbar">
      {hamburger}
      {mobile && (
        <button className="icon-btn" aria-label="Back" onClick={() => goBack()}>
          <ChevronLeft size={20} />
        </button>
      )}
      <Breadcrumbs pageId={page.id} />
      <div className="topbar-actions">
        <span className="edited tb-wide" title={'Last edited ' + formatDateTime(page.updatedAt)}>
          Edited {timeAgo(page.updatedAt).replace('Just now', 'just now')}
        </span>
        <button className="topbar-share" onClick={(e) => setShare(e.currentTarget)}>
          <NIcon name={page.props.published ? 'globe' : 'lock'} size={16} />
          <span>Share</span>
        </button>
        {(panel === 'comments' || hasComments) && (
          <button className={cx('topbar-btn tb-wide', panel === 'comments' && 'active')} title="View all comments" onClick={() => useStore.setState({ panel: panel === 'comments' ? null : 'comments' })}>
            <NIcon name="chatBubble" size={20} />
          </button>
        )}
        <button
          className="topbar-btn"
          title="Copy link"
          onClick={() => {
            navigator.clipboard.writeText(`${location.origin}${location.pathname}#/${page.id}`);
            toast('Copied link to clipboard');
          }}
        >
          <NIcon name="link" size={20} />
        </button>
        <button className={cx('topbar-btn', fav && 'fav-on')} title={fav ? 'Remove from Favorites' : 'Add to Favorites'} onClick={() => toggleFavorite(page.id)}>
          <NIcon name={fav ? 'starFill' : 'star'} size={20} />
        </button>
        <button className="topbar-btn" title="Style, export, and more…" onClick={(e) => setMenu(e.currentTarget)}>
          <NIcon name="ellipsis" size={20} />
        </button>
      </div>
      {menu && <PageMenu pageId={page.id} anchor={menu} onClose={() => setMenu(null)} />}
      {share && <SharePopover pageId={page.id} anchor={share} onClose={() => setShare(null)} />}
    </div>
  );
}

function SharePopover({ pageId, anchor, onClose }: { pageId: ID; anchor: HTMLElement; onClose: () => void }) {
  const page = useStore((s) => s.blocks[pageId])!;
  const user = useStore((s) => s.user);
  const [tab, setTab] = useState<'share' | 'publish'>('share');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const link = `${location.origin}${location.pathname}#/${pageId}`;
  const shareLink = async () => {
    setBusy(true);
    try {
      return await createShareLink(pageId);
    } finally {
      setBusy(false);
    }
  };
  const sendInvite = async () => {
    const to = email.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
    if (!to.length) return toast('Enter an email address to share with');
    const bad = to.find((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (bad) return toast(`"${bad}" isn't a valid email address`);
    try {
      const url = await shareLink();
      navigator.clipboard.writeText(url).catch(() => {});
      emailShareLink(to, pageTitle(page), url);
      setEmail('');
      toast('Email draft opened · link copied');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not share this page');
    }
  };
  const copyShareLink = async () => {
    try {
      const url = await shareLink();
      const copied = await navigator.clipboard.writeText(url).then(() => true, () => false);
      if (copied) toast('Copied link · anyone with it can view this page');
      else toast(url, { label: 'Open', run: () => window.open(url, '_blank') });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not create a link');
    }
  };
  return (
    <Popover anchor={anchor} onClose={onClose} placement="bottom-end" offset={8}>
      <div className="share-pop">
        <div className="share-tabs">
          <button className={cx(tab === 'share' && 'active')} onClick={() => setTab('share')}>Share</button>
          <button className={cx(tab === 'publish' && 'active')} onClick={() => setTab('publish')}>Publish</button>
          <div className="grow" />
          <button className="share-learn" onClick={() => toast('Pages here are stored on this computer only')}>
            <NIcon name="questionMarkCircle" size={14} /> Learn about sharing
          </button>
        </div>
        {tab === 'share' ? (
          <>
            <div className="share-body">
              <div className="share-invite">
                <input
                  className="share-input"
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && sendInvite()}
                  placeholder="Email or group, separated by commas"
                />
                <button className="share-btn-primary" disabled={busy} onClick={() => sendInvite()}>{busy ? 'Sharing…' : 'Share'}</button>
              </div>
              <div className="share-person">
                <UserAvatar size={32} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="share-name">{user.name} <span className="share-you">(You)</span></div>
                  {user.email && <div className="share-email">{user.email}</div>}
                </div>
                <span className="share-access">Full access <NIcon name="arrowChevronSingleDown" size={12} /></span>
              </div>
              <div className="share-label">General access</div>
              <div className="share-general">
                <span className="share-lock-tile"><NIcon name="globe" size={16} /></span>
                <span className="share-access strong">Anyone with the link can view</span>
              </div>
            </div>
            <div className="share-footer">
              <button className="share-advanced" onClick={() => setTab('publish')}><NIcon name="gear" size={16} /> Advanced</button>
              <button className="share-copy" disabled={busy} onClick={() => copyShareLink()}>
                <NIcon name="link" size={16} /> Copy link
              </button>
            </div>
          </>
        ) : (
          <div className="share-body">
            <div className="publish-hero">
              <NIcon name="globe" size={34} />
              <div style={{ fontWeight: 600 }}>{page.props.published ? 'This page is live' : 'Publish to web'}</div>
              <div className="faint small center">Published pages open read-only for anyone who can open this app's address.</div>
            </div>
            {page.props.published ? (
              <>
                <div className="row">
                  <input className="input" readOnly value={link + '?view=1'} onFocus={(e) => e.target.select()} />
                  <button className="btn btn-sm" onClick={() => { navigator.clipboard.writeText(link + '?view=1'); toast('Copied link'); }}>Copy</button>
                </div>
                <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
                  <button className="btn btn-sm" onClick={() => window.open(`${location.pathname}?view=1#/${pageId}`, '_blank')}>View site</button>
                  <button className="btn btn-sm btn-danger" onClick={() => updateProps(pageId, { published: false })}>Unpublish</button>
                </div>
              </>
            ) : (
              <button className="btn btn-primary btn-block" onClick={() => updateProps(pageId, { published: true })}>
                Publish
              </button>
            )}
          </div>
        )}
      </div>
    </Popover>
  );
}

/** Notion's "Today at 1:37 PM" / "Yesterday at …" / "Nov 3, 2025, 4:10 PM" */
function editedLabel(ts: number) {
  const d = new Date(ts);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = new Date(); day.setHours(0, 0, 0, 0);
  if (ts >= day.getTime()) return `Today at ${time}`;
  if (ts >= day.getTime() - 86400000) return `Yesterday at ${time}`;
  return formatDateTime(ts);
}

function PageMenu({ pageId, anchor, onClose }: { pageId: ID; anchor: HTMLElement; onClose: () => void }) {
  const page = useStore((s) => s.blocks[pageId])!;
  const user = useStore((s) => s.user);
  const p = page.props;
  const font = p.font || 'default';
  const ni = (name: string) => <NIcon name={name} size={20} />;
  const words = wordCount(pageId);
  const items: MenuItem[] = [
    { label: 'Copy link', icon: ni('link'), shortcut: '⌘L', onClick: () => { navigator.clipboard.writeText(`${location.origin}${location.pathname}#/${pageId}`); toast('Copied link to clipboard'); } },
    { label: 'Copy page contents', icon: ni('clipboard'), onClick: () => copyPageAsMarkdown(pageId).then(() => toast('Copied page contents')) },
    { label: 'Duplicate', icon: ni('duplicate'), shortcut: '⌘D', onClick: () => { const [id] = duplicateBlocks([pageId]); if (id) navigate(id); } },
    { label: 'Move to', icon: ni('arrowTurnUpRight'), shortcut: '⌘⇧P', onClick: () => openModal({ type: 'move', ids: [pageId] }) },
    { label: 'Version history', icon: ni('clockArrowBack'), onClick: () => openModal({ type: 'history', pageId }) },
    { label: 'Updates & analytics', icon: ni('clock'), onClick: () => openModal({ type: 'history', pageId }) },
    { divider: true, label: '' },
    {
      label: 'Appearance & layout',
      icon: <span className="menu-aa">Aa</span>,
      submenu: [
        { label: 'Default', checked: font === 'default', onClick: () => updateProps(pageId, { font: 'default' }) },
        { label: 'Serif', checked: font === 'serif', onClick: () => updateProps(pageId, { font: 'serif' }) },
        { label: 'Mono', checked: font === 'mono', onClick: () => updateProps(pageId, { font: 'mono' }) },
        { divider: true, label: '' },
        { label: 'Small text', toggle: !!p.smallText, onClick: () => updateProps(pageId, { smallText: !p.smallText }) },
        { label: 'Full width', toggle: !!p.fullWidth, onClick: () => updateProps(pageId, { fullWidth: !p.fullWidth }) },
      ],
    },
    { divider: true, label: '' },
    {
      label: 'Use with AI',
      icon: ni('aiFace'),
      submenu: [{ label: 'Ask AI about this page', icon: ni('sparkles'), onClick: () => openModal({ type: 'search' }) }],
    },
    { divider: true, label: '' },
    { label: 'Suggest edits', icon: ni('commentPencilSmall'), onClick: () => useStore.setState({ panel: 'comments' }) },
    { label: 'Notify me', icon: ni('bell'), hint: 'Comments', submenu: [{ label: 'All comments', checked: true }, { label: 'Replies & mentions' }, { label: 'Nothing' }] },
    { label: 'Available offline', icon: ni('cloudArrowDownSmall'), toggle: false, onClick: () => toast('Everything in this app is already stored on this computer') },
    { divider: true, label: '' },
    { label: 'Lock page', icon: ni(p.locked ? 'lock' : 'lockOpen'), toggle: !!p.locked, onClick: () => updateProps(pageId, { locked: !p.locked }) },
    { label: 'Archive', icon: ni('archiveBox'), onClick: () => trashPage(pageId) },
    { label: 'Move to Trash', icon: ni('trash'), danger: true, onClick: () => trashPage(pageId) },
    { divider: true, label: '' },
    {
      label: 'More',
      icon: ni('ellipsis'),
      submenu: [
        { label: 'Undo', icon: <Undo2 />, shortcut: '⌘Z', onClick: () => undo() },
        { label: 'Import', icon: <Download />, onClick: () => openModal({ type: 'import', parent: pageId }) },
        { label: 'Export Markdown', icon: <FileText />, onClick: () => exportPageMarkdown(pageId) },
        { label: 'Export HTML', icon: <FileCode />, onClick: () => exportPageHtml(pageId) },
        { label: 'Export PDF', icon: <Printer />, onClick: () => exportPageToPdf(pageId) },
        { divider: true, label: '' },
        { label: 'Open in new tab', icon: <ExternalLink />, onClick: () => navigate(pageId, { newTab: true }) },
        { label: 'Open in new window', icon: <AppWindow />, shortcut: '⌘⇧N', onClick: () => openInNewWindow(pageId) },
        { label: 'Open in side peek', icon: <PanelRight />, onClick: () => useStore.setState({ peek: pageId }) },
      ],
    },
  ];
  return (
    <Popover anchor={anchor} onClose={onClose} placement="bottom-end" offset={8}>
      <MenuList
        width={256}
        items={items}
        onClose={onClose}
        search
        placeholder="Search actions..."
        footer={
          <div className="menu-footer page-menu-footer">
            <div>Last edited</div>
            <div className="page-menu-editor">
              <UserAvatar size={14} />
              {user.name}
            </div>
            <div>{editedLabel(page.updatedAt)}</div>
            <div>{words} {words === 1 ? 'word' : 'words'}</div>
          </div>
        }
      />
    </Popover>
  );
}

export { isPageLike, currentWorkspace, Check };
