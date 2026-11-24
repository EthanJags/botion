import { get as idbGet, set as idbSet } from 'idb-keyval';
import { useStore, DEFAULT_SETTINGS, navigate, getBlock } from './store';
import type { Block, ID } from './types';
import { buildSeed } from './seed';
import { uid } from './utils';

const KEY = 'notion-clone-state-v1';
const TABS_KEY = 'notion-clone-tabs';
const UI_KEY = 'notion-clone-ui';
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('notion-clone-sync') : null;
const WINDOW_ID = uid();
let applyingRemote = false;
let saveTimer: number | undefined;

interface Persisted {
  blocks: Record<ID, Block>;
  workspaces: any[];
  wsId: ID;
  comments: Record<ID, any>;
  user: any;
  settings: any;
}

export async function loadState() {
  let data = (await idbGet(KEY)) as Persisted | undefined;
  if (!data || !data.workspaces?.length) {
    data = buildSeed() as Persisted;
    await idbSet(KEY, data);
  }
  const ui = JSON.parse(localStorage.getItem(UI_KEY) || '{}');
  const params = new URLSearchParams(location.search);
  const isNewWindow = params.has('newwindow');
  if (isNewWindow) {
    params.delete('newwindow');
    const qs = params.toString();
    history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash);
  }
  let tabs = null;
  try {
    tabs = isNewWindow ? null : JSON.parse(sessionStorage.getItem(TABS_KEY) || 'null');
  } catch {}
  const wsId = ui.wsId && data.workspaces.some((w) => w.id === ui.wsId) ? ui.wsId : data.wsId || data.workspaces[0].id;
  const settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
  const ws = data.workspaces.find((w) => w.id === wsId);
  let initialRoute = 'home';
  if (settings.startPage === 'last' && ws?.recent?.length) {
    const r = ws.recent.find((id: ID) => data!.blocks[id] && !data!.blocks[id].trashed);
    if (r) initialRoute = r;
  }
  if (!tabs || !tabs.tabs?.length) {
    const t = { id: uid(), history: [initialRoute], index: 0 };
    tabs = { tabs: [t], activeTab: t.id };
  }
  useStore.setState({
    loaded: true,
    blocks: data.blocks,
    workspaces: data.workspaces,
    wsId,
    comments: data.comments || {},
    user: data.user || useStore.getState().user,
    settings,
    tabs: tabs.tabs,
    activeTab: tabs.activeTab,
    sidebarOpen: ui.sidebarOpen ?? true,
    sidebarWidth: !ui.sidebarWidth || ui.sidebarWidth === 248 ? 270 : ui.sidebarWidth,
  });
  // deep-link from hash
  const fromHash = routeFromHash();
  if (fromHash && fromHash !== currentRouteOf()) navigate(fromHash, { replace: isNewWindow });
  startSync();
}

function currentRouteOf() {
  const s = useStore.getState();
  const t = s.tabs.find((x) => x.id === s.activeTab);
  return t ? t.history[t.index] : 'home';
}

export function routeFromHash(): string | null {
  const h = location.hash.replace(/^#\/?/, '');
  if (!h) return null;
  const id = h.split(/[?#]/)[0];
  if (id === 'home' || getBlock(id)) return id;
  return null;
}

function save() {
  const s = useStore.getState();
  const data: Persisted = {
    blocks: s.blocks,
    workspaces: s.workspaces,
    wsId: s.wsId,
    comments: s.comments,
    user: s.user,
    settings: s.settings,
  };
  idbSet(KEY, data).catch((e) => console.error('save failed', e));
}

export function flushSave() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    save();
  }
}

function startSync() {
  useStore.subscribe((s, prev) => {
    // window-local UI persistence
    if (s.tabs !== prev.tabs || s.activeTab !== prev.activeTab) {
      sessionStorage.setItem(TABS_KEY, JSON.stringify({ tabs: s.tabs, activeTab: s.activeTab }));
      const route = currentRouteOf();
      const want = '#/' + route;
      if (location.hash !== want) history.replaceState(null, '', location.pathname + location.search + want);
    }
    if (s.sidebarOpen !== prev.sidebarOpen || s.sidebarWidth !== prev.sidebarWidth || s.wsId !== prev.wsId) {
      localStorage.setItem(UI_KEY, JSON.stringify({ sidebarOpen: s.sidebarOpen, sidebarWidth: s.sidebarWidth, wsId: s.wsId }));
    }
    const dataChanged =
      s.blocks !== prev.blocks ||
      s.workspaces !== prev.workspaces ||
      s.comments !== prev.comments ||
      s.user !== prev.user ||
      s.settings !== prev.settings;
    if (!dataChanged) return;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      saveTimer = undefined;
      save();
    }, 350);
    if (applyingRemote || !channel) return;
    // broadcast a diff to other windows/tabs of the app
    const patch: Record<ID, Block | null> = {};
    let n = 0;
    if (s.blocks !== prev.blocks) {
      for (const k in s.blocks) if (s.blocks[k] !== prev.blocks[k]) (patch[k] = s.blocks[k]), n++;
      for (const k in prev.blocks) if (!(k in s.blocks)) (patch[k] = null), n++;
    }
    channel.postMessage({
      from: WINDOW_ID,
      type: 'patch',
      blocks: n ? patch : undefined,
      workspaces: s.workspaces !== prev.workspaces ? s.workspaces : undefined,
      comments: s.comments !== prev.comments ? s.comments : undefined,
      user: s.user !== prev.user ? s.user : undefined,
      settings: s.settings !== prev.settings ? s.settings : undefined,
    });
  });

  channel?.addEventListener('message', (ev) => {
    const m = ev.data;
    if (!m || m.from === WINDOW_ID || m.type !== 'patch') return;
    applyingRemote = true;
    try {
      const s = useStore.getState();
      const next: any = { syncVersion: s.syncVersion + 1 };
      if (m.blocks) {
        const blocks = { ...s.blocks };
        for (const k in m.blocks) {
          if (m.blocks[k] === null) delete blocks[k];
          else blocks[k] = m.blocks[k];
        }
        next.blocks = blocks;
      }
      if (m.workspaces) {
        // keep this window's own "recent" order is fine to share
        next.workspaces = m.workspaces;
      }
      if (m.comments) next.comments = m.comments;
      if (m.user) next.user = m.user;
      if (m.settings) next.settings = m.settings;
      useStore.setState(next);
    } finally {
      applyingRemote = false;
    }
  });

  window.addEventListener('hashchange', () => {
    const r = routeFromHash();
    if (r && r !== currentRouteOf()) navigate(r);
  });
  window.addEventListener('beforeunload', flushSave);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushSave());
}

/** Full JSON backup of the workspace data */
export function exportBackup(): string {
  const s = useStore.getState();
  return JSON.stringify(
    { version: 1, blocks: s.blocks, workspaces: s.workspaces, wsId: s.wsId, comments: s.comments, user: s.user, settings: s.settings },
    null,
    1,
  );
}

export async function importBackup(json: string) {
  const data = JSON.parse(json);
  if (!data.blocks || !data.workspaces) throw new Error('Not a valid backup file');
  useStore.setState({
    blocks: data.blocks,
    workspaces: data.workspaces,
    wsId: data.wsId || data.workspaces[0].id,
    comments: data.comments || {},
    user: data.user || useStore.getState().user,
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    syncVersion: useStore.getState().syncVersion + 1,
  });
}

export async function resetAll() {
  const seed = buildSeed() as Persisted;
  await idbSet(KEY, seed);
  sessionStorage.removeItem(TABS_KEY);
  location.hash = '';
  location.reload();
}
