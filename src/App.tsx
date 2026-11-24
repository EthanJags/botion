import { Component, useEffect, useState, type ReactNode } from 'react';
import {
  useStore, undo, redo, navigate, closeTab, goBack, goForward, createPage, openModal, setActiveTab, openInNewWindow,
  setSettings, currentRoute, toggleFavorite, getBlock, duplicateBlocks,
} from './lib/store';
import { loadState, flushSave } from './lib/persist';
import { startVersioning } from './lib/versions';
import { cx } from './lib/utils';
import { Sidebar } from './components/Sidebar';
import { TabBar } from './components/TabBar';
import { TitleBar } from './components/TitleBar';
import { NIcon } from './components/ui/NIcon';
import { Topbar } from './components/Topbar';
import { PageView } from './components/PageView';
import { Home } from './components/Home';
import { Peek } from './components/Peek';
import { ModalRoot } from './components/modals/ModalRoot';
import { CommentsPanel } from './components/modals/CommentsPanel';
import { EditorOverlays } from './components/editor/EditorOverlays';
import { useEditorUI } from './components/editor/editorState';
import { RenamePopover } from './components/Sidebar';
import { MobileNav, MobileEditToolbar } from './components/Mobile';
import { useIsMobile } from './lib/useMobile';
import { isDesktop, startDesktop } from './lib/desktop';
import { ensureSections } from './lib/sidebarSections';
import { receiveSharedPage } from './lib/share';

function useTheme() {
  const theme = useStore((s) => s.settings.theme);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

function useDocumentTitle(route: string) {
  const title = useStore((s) => (s.blocks[route] ? s.blocks[route].text : ''));
  const icon = useStore((s) => s.blocks[route]?.props.icon);
  useEffect(() => {
    const t = route === 'home' ? 'Home' : title ? title.replace(/<[^>]+>/g, '') : 'Untitled';
    document.title = (icon && !icon.includes(':') ? icon + ' ' : '') + t;
  }, [route, title, icon]);
}

function isTypingTarget(el: Element | null) {
  if (!el) return false;
  const h = el as HTMLElement;
  return h.isContentEditable || h.tagName === 'INPUT' || h.tagName === 'TEXTAREA' || h.tagName === 'SELECT';
}

function useGlobalShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      const s = useStore.getState();
      const active = document.activeElement;
      if (mod && (k === 'k' || k === 'p') && !e.shiftKey && !(active as HTMLElement)?.isContentEditable) {
        e.preventDefault();
        openModal({ type: 'search' });
      } else if (mod && k === 'k' && !e.shiftKey && !window.getSelection()?.toString()) {
        e.preventDefault();
        openModal({ type: 'search' });
      } else if (mod && k === 'p' && !e.shiftKey) {
        e.preventDefault();
        openModal({ type: 'search' });
      } else if (mod && k === 'z' && !isTypingTargetInput(active)) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === 'y' && !isTypingTargetInput(active)) {
        e.preventDefault();
        redo();
      } else if (mod && k === 'n' && e.shiftKey) {
        e.preventDefault();
        openInNewWindow(currentRoute());
      } else if (mod && k === 'n' && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        navigate(createPage({ parent: null }));
      } else if (mod && k === 't' && !e.shiftKey) {
        e.preventDefault();
        navigate('home', { newTab: true });
      } else if (mod && k === 'w' && !e.shiftKey) {
        e.preventDefault();
        if (s.peek) useStore.setState({ peek: null });
        else closeTab(s.activeTab);
      } else if (mod && (e.key === '\\' || e.code === 'Backslash')) {
        e.preventDefault();
        useStore.setState({ sidebarOpen: !s.sidebarOpen });
      } else if (mod && e.key === '[') {
        e.preventDefault();
        goBack();
      } else if (mod && e.key === ']') {
        e.preventDefault();
        goForward();
      } else if (mod && e.shiftKey && k === 'l') {
        e.preventDefault();
        const dark = document.documentElement.dataset.theme === 'dark';
        setSettings({ theme: dark ? 'light' : 'dark' });
      } else if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        const i = s.tabs.findIndex((t) => t.id === s.activeTab);
        const n = (i + (e.shiftKey ? -1 : 1) + s.tabs.length) % s.tabs.length;
        setActiveTab(s.tabs[n].id);
      } else if (mod && /^[1-9]$/.test(e.key) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const n = e.key === '9' ? s.tabs.length - 1 : Number(e.key) - 1;
        if (s.tabs[n]) setActiveTab(s.tabs[n].id);
      } else if (mod && e.shiftKey && k === 'm') {
        e.preventDefault();
        useStore.setState({ panel: s.panel === 'comments' ? null : 'comments' });
      } else if (mod && e.altKey && k === 's' ) {
        e.preventDefault();
        const r = currentRoute();
        if (getBlock(r)) toggleFavorite(r);
      } else if (mod && k === 'd' && !isTypingTarget(active) && !s.selected.length) {
        const r = currentRoute();
        if (getBlock(r)) {
          e.preventDefault();
          const [id] = duplicateBlocks([r]);
          if (id) navigate(id);
        }
      } else if (mod && k === 'r' && e.shiftKey) {
        const r = currentRoute();
        if (getBlock(r)) {
          e.preventDefault();
          const el = document.querySelector<HTMLElement>(`.page-title[data-editable-for="${r}"]`);
          el?.focus();
        }
      } else if (e.key === 'Escape' && s.peek && !document.querySelector('.popover-layer, .modal-overlay') && !isTypingTarget(active)) {
        useStore.setState({ peek: null });
      } else if (mod && e.key === '/' ) {
        e.preventDefault();
        openModal({ type: 'shortcuts' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function isTypingTargetInput(el: Element | null) {
  return !!el && ((el as HTMLElement).tagName === 'INPUT' || (el as HTMLElement).tagName === 'TEXTAREA');
}

function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.action && (
            <button
              onClick={() => {
                t.action!.run();
                useStore.setState({ toasts: useStore.getState().toasts.filter((x) => x.id !== t.id) });
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  componentDidUpdate(prev: { resetKey?: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: null });
  }
  componentDidCatch(err: Error) {
    console.error(err);
  }
  render() {
    if (this.state.err)
      return (
        <div className="page-missing">
          <h3>Something went wrong displaying this page</h3>
          <p className="faint small">{String(this.state.err.message)}</p>
          <button className="btn" onClick={() => this.setState({ err: null })}>Try again</button>
        </div>
      );
    return this.props.children;
  }
}

/** Read-only "published" view: ?view=1#/<pageId> */
function PublishedView() {
  const route = useStore((s) => {
    const t = s.tabs.find((x) => x.id === s.activeTab);
    return t ? t.history[t.index] : 'home';
  });
  const page = useStore((s) => s.blocks[route]);
  if (!page || !page.props.published) {
    return (
      <div className="page-missing">
        <h2>This page is not published</h2>
      </div>
    );
  }
  return (
    <div className="published">
      <div className="page-scroller">
        <div className="published-lock">
          <PageView pageId={route} />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const loaded = useStore((s) => s.loaded);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    loadState()
      .then(() => startVersioning())
      .then(() => ensureSections())
      .then(() => startDesktop())
      .then(() => receiveSharedPage())
      .catch((e) => {
        console.error(e);
        setError(String(e?.message || e));
      });
    return () => flushSave();
  }, []);
  useTheme();
  useGlobalShortcuts();
  if (error) return <div className="page-missing"><h2>Something went wrong</h2><p>{error}</p></div>;
  if (!loaded) return <div className="app-loading" />;
  if (new URLSearchParams(location.search).has('view')) return <PublishedView />;
  return <Shell />;
}

function Shell() {
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const drawerOpen = useStore((s) => s.drawerOpen);
  const mobile = useIsMobile();
  const route = useStore((s) => {
    const t = s.tabs.find((x) => x.id === s.activeTab);
    return t ? t.history[t.index] : 'home';
  });
  const panel = useStore((s) => s.panel);
  const peek = useStore((s) => s.peek);
  const peekMode = useStore((s) => s.settings.openPagesIn);
  const [hoverSidebar, setHoverSidebar] = useState(false);
  useDocumentTitle(route);
  const isPage = route !== 'home' && !!getBlock(route);

  useEffect(() => {
    const off = () => document.body.classList.remove('peek-sidebar');
    window.addEventListener('mousedown', off);
    return () => window.removeEventListener('mousedown', off);
  }, []);
  // phones: close the drawer after navigating; open peeked pages as full pages
  useEffect(() => {
    if (mobile) useStore.setState({ drawerOpen: false });
  }, [route, mobile]);
  useEffect(() => {
    if (mobile && peek) {
      useStore.setState({ peek: null });
      navigate(peek);
    }
  }, [mobile, peek]);

  const titlebarTabs = isDesktop && !mobile;
  const shell = (
    <div className={cx('app', !sidebarOpen && !mobile && 'sidebar-closed', mobile && 'is-mobile', titlebarTabs && 'desktop-app')}>
      {mobile ? (
        drawerOpen && (
          <>
            <div className="drawer-backdrop" onClick={() => useStore.setState({ drawerOpen: false })} />
            <Sidebar mobile />
          </>
        )
      ) : (
        <SidebarDock open={sidebarOpen} />
      )}
      {!mobile && !sidebarOpen && (
        <div className={cx('sidebar-hover-zone', hoverSidebar && 'open')} onMouseEnter={() => setHoverSidebar(true)} onMouseLeave={() => setHoverSidebar(false)}>
          {hoverSidebar && <Sidebar floating />}
        </div>
      )}
      <main className="main">
        {titlebarTabs ? <TitleBar /> : !mobile && <TabBar />}
        <Topbar route={route} />
        <div className="main-body">
          {route === 'home' ? (
            <Home />
          ) : (
            <div className="page-scroller" key={route}>
              <ErrorBoundary resetKey={route}>
                <PageView pageId={route} />
              </ErrorBoundary>
            </div>
          )}
          {panel === 'comments' && isPage && (
            <div className="right-panel">
              <CommentsPanel pageId={route} onClose={() => useStore.setState({ panel: null })} />
            </div>
          )}
          {!mobile && peek && peekMode !== 'center' && <ErrorBoundary resetKey={peek}><Peek /></ErrorBoundary>}
          {!mobile && (
            <button className="ai-fab" title="Notion AI" aria-label="Notion AI" onClick={() => openModal({ type: 'search' })}>
              <NIcon name="aiFace" size={24} />
            </button>
          )}
        </div>
        {mobile && <MobileNav />}
      </main>
      {!mobile && peek && peekMode === 'center' && <Peek />}
      <ModalRoot />
      <EditorOverlays />
      {mobile && <MobileEditToolbar />}
      <Toasts />
    </div>
  );
  return shell;
}

export { useEditorUI, RenamePopover };

/** Docked sidebar that animates its width open/closed like Notion (200ms ease; none while resizing). */
function SidebarDock({ open }: { open: boolean }) {
  const width = useStore((s) => s.sidebarWidth);
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(t);
  }, [open]);
  if (!mounted) return null;
  return (
    <div className={cx('sidebar-dock', !shown && 'collapsed')} style={{ width: shown ? width : 0 }}>
      <Sidebar />
    </div>
  );
}
