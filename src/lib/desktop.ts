import {
  useStore, navigate, createPage, closeTab, openModal, setSettings, goBack, goForward, setActiveTab, currentRoute, undo, redo, pageTitle,
} from './store';
import { plainText } from './utils';
import type { Block } from './types';

interface DesktopBridge {
  platform: string;
  info: () => Promise<{ platform: string; snapshot: boolean; version: string }>;
  onCommand: (fn: (cmd: string, arg?: any) => void) => () => void;
  onFullscreen: (fn: (v: boolean) => void) => () => void;
  newWindow: (route: string) => void;
  chooseSnapshot: () => Promise<boolean>;
  spotlight?: (items: SpotlightItem[]) => void;
  onAgentRequest?: (fn: (tool: string, args: Record<string, unknown>) => Promise<unknown>) => void;
}

export interface SpotlightItem {
  id: string;
  title: string;
  icon?: string;
  path?: string;
  text: string;
}

export const desktop: DesktopBridge | undefined = (window as any).desktop;
export const isDesktop = !!desktop;

if (desktop) {
  const html = document.documentElement;
  html.classList.add('desktop', 'platform-' + desktop.platform);
  desktop.onFullscreen((v) => html.classList.toggle('fullscreen', v));
}

function handle(cmd: string, arg?: any) {
  const s = useStore.getState();
  const active = document.activeElement as HTMLElement | null;
  const inField = !!active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA');
  switch (cmd) {
    case 'new-page':
      return navigate(createPage({ parent: null }));
    case 'open-page':
      if (typeof arg === 'string' && s.blocks[arg]) navigate(arg);
      return;
    case 'new-tab':
      return navigate('home', { newTab: true });
    case 'close-tab':
      if (s.modal) return useStore.setState({ modal: null });
      if (s.peek) return useStore.setState({ peek: null });
      if (s.tabs.length > 1) return closeTab(s.activeTab);
      return window.close();
    case 'search':
      return openModal({ type: 'search' });
    case 'find':
      return openModal({ type: 'search' });
    case 'import':
      return openModal({ type: 'import', parent: null });
    case 'settings':
      return openModal({ type: 'settings' });
    case 'shortcuts':
      return openModal({ type: 'shortcuts' });
    case 'toggle-sidebar':
      return useStore.setState({ sidebarOpen: !s.sidebarOpen });
    case 'toggle-theme':
      return setSettings({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' });
    case 'comments':
      return useStore.setState({ panel: s.panel === 'comments' ? null : 'comments' });
    case 'back':
      return goBack();
    case 'forward':
      return goForward();
    case 'next-tab':
    case 'prev-tab': {
      const i = s.tabs.findIndex((t) => t.id === s.activeTab);
      const n = (i + (cmd === 'prev-tab' ? -1 : 1) + s.tabs.length) % s.tabs.length;
      return setActiveTab(s.tabs[n].id);
    }
    case 'select-tab': {
      const n = arg === 9 ? s.tabs.length - 1 : Number(arg) - 1;
      if (s.tabs[n]) setActiveTab(s.tabs[n].id);
      return;
    }
    case 'undo':
      return inField ? document.execCommand('undo') : undo();
    case 'redo':
      return inField ? document.execCommand('redo') : redo();
  }
  void currentRoute;
}

/** Start listening to native menu commands; on first run, load the Notion snapshot if one is available. */
export async function startDesktop() {
  if (!desktop) return;
  desktop.onCommand(handle);
  startSpotlight();
  // AI assistants (MCP) read and edit pages through this window
  desktop.onAgentRequest?.(async (tool, args) => (await import('./agent')).runAgentTool(tool, args));
  const info = await desktop.info().catch(() => null);
  const imported = useStore.getState().workspaces.some((w) => w.id.startsWith('notion-'));
  if (info?.snapshot && !imported && !localStorage.getItem('desktop-snapshot-imported')) {
    localStorage.setItem('desktop-snapshot-imported', '1');
    const { importNotionSnapshot } = await import('./notionSnapshot');
    const { toast } = await import('./store');
    toast('Loading your Notion workspace…');
    try {
      const r = await importNotionSnapshot('/__snapshot/');
      toast(`Loaded your Notion workspace (${r.blocks.toLocaleString()} blocks)`);
    } catch (e) {
      localStorage.removeItem('desktop-snapshot-imported');
      toast('Could not load the Notion snapshot: ' + (e instanceof Error ? e.message : String(e)));
    }
  }
}

// ---------------------------------------------------------------- Spotlight
/** Plain text of a page's own content (not its sub-pages), capped for the index. */
function pageText(blocks: Record<string, Block>, page: Block, max = 4000): string {
  const out: string[] = [];
  let n = 0;
  const walk = (ids: string[]) => {
    for (const id of ids) {
      if (n > max) return;
      const b = blocks[id];
      if (!b || b.type === 'page' || b.type === 'database') continue;
      const t = plainText(b.text || '').trim();
      if (t) {
        out.push(t);
        n += t.length + 1;
      }
      if (b.children.length) walk(b.children);
    }
  };
  walk(page.children);
  return out.join(' ').slice(0, max);
}

function spotlightItems(): SpotlightItem[] {
  const { blocks } = useStore.getState();
  const items: SpotlightItem[] = [];
  const dead = (b: Block): boolean => {
    for (let x: Block | undefined = b, i = 0; x && i < 64; x = x.parent ? blocks[x.parent] : undefined, i++) if (x.trashed) return true;
    return false;
  };
  for (const b of Object.values(blocks)) {
    if ((b.type !== 'page' && b.type !== 'database') || dead(b)) continue;
    const crumbs: string[] = [];
    for (let p = b.parent ? blocks[b.parent] : undefined, i = 0; p && i < 8; p = p.parent ? blocks[p.parent] : undefined, i++)
      if (p.type === 'page' || p.type === 'database') crumbs.unshift(pageTitle(p));
    const icon = b.props.icon;
    items.push({
      id: b.id,
      title: pageTitle(b),
      icon: typeof icon === 'string' && icon && !icon.includes(':') && icon.length <= 8 ? icon : undefined,
      path: crumbs.join(' / ') || undefined,
      text: pageText(blocks, b),
    });
  }
  return items;
}

/** Keep the macOS Spotlight index in step with the workspace (debounced; the main process sends only changes). */
function startSpotlight() {
  if (!desktop?.spotlight || desktop.platform !== 'darwin') return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const push = () => {
    timer = undefined;
    const run = () => desktop!.spotlight!(spotlightItems());
    if ('requestIdleCallback' in window) (window as any).requestIdleCallback(run, { timeout: 5000 });
    else run();
  };
  let last = useStore.getState().blocks;
  useStore.subscribe((st) => {
    if (st.blocks === last) return;
    last = st.blocks;
    if (!timer) timer = setTimeout(push, 4000);
  });
  setTimeout(push, 1500);
}
