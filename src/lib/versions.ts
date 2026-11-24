import { createStore, get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval';
import type { Block, ID } from './types';
import { pageOf, pageTitle, transact, useStore } from './store';
import { uid } from './utils';

/**
 * Page history. Snapshots of a page's own subtree (the page block plus its content blocks; child
 * pages / databases are included as shallow references but never descended into) are stored in
 * IndexedDB keyed by page id.
 */
export interface PageVersion {
  id: ID;
  ts: number;
  title: string;
  blocks: Record<ID, Block>;
  /** content signature used to skip duplicate snapshots */
  sig?: string;
}

const store = createStore('notion-clone-versions', 'versions');
const MAX_VERSIONS = 50;
const INTERVAL = 2 * 60 * 1000;
const SETTLE = 3000;

const isPageLike = (b?: Block) => !!b && (b.type === 'page' || b.type === 'database');

/** Collect the page + descendant content blocks (not descending into child pages/databases). */
export function snapshotBlocks(pageId: ID, blocks: Record<ID, Block>): Record<ID, Block> | null {
  const root = blocks[pageId];
  if (!root) return null;
  const out: Record<ID, Block> = {};
  const visit = (id: ID, isRoot: boolean) => {
    const b = blocks[id];
    if (!b) return;
    out[id] = b;
    if (!isRoot && isPageLike(b)) return;
    for (const c of b.children) visit(c, false);
  };
  visit(pageId, true);
  return out;
}

function signature(pageId: ID, blocks: Record<ID, Block>): string {
  const parts: string[] = [];
  const visit = (id: ID, isRoot: boolean) => {
    const b = blocks[id];
    if (!b) return;
    if (!isRoot && isPageLike(b)) {
      parts.push('@' + id);
      return;
    }
    const { workspaceId, ...props } = b.props;
    parts.push(JSON.stringify([id, b.type, b.text, props, b.children]));
    for (const c of b.children) visit(c, false);
  };
  visit(pageId, true);
  return parts.join('\n');
}

// serialize all IndexedDB writes so concurrent snapshots don't clobber each other
let chain: Promise<unknown> = Promise.resolve();
function queue<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
}

async function readVersions(pageId: ID): Promise<PageVersion[]> {
  try {
    return ((await idbGet(pageId, store)) as PageVersion[] | undefined) || [];
  } catch {
    return [];
  }
}

/** Record a snapshot of the page (skipped if identical to the latest stored version). */
export function recordVersion(pageId: ID, blocks = useStore.getState().blocks, ts = Date.now()): Promise<PageVersion | null> {
  const snap = snapshotBlocks(pageId, blocks);
  if (!snap) return Promise.resolve(null);
  const sig = signature(pageId, snap);
  const version: PageVersion = { id: uid(), ts, title: pageTitle(snap[pageId]), blocks: snap, sig };
  return queue(async () => {
    const list = await readVersions(pageId);
    const latest = list.reduce<PageVersion | undefined>((a, v) => (!a || v.ts > a.ts ? v : a), undefined);
    if (latest && (latest.sig ?? signature(pageId, latest.blocks)) === sig) return null;
    const next = [...list, version].sort((a, b) => a.ts - b.ts).slice(-MAX_VERSIONS);
    try {
      await idbSet(pageId, next, store);
    } catch {
      return null;
    }
    return version;
  });
}

/** Versions of a page, newest first. */
export async function listVersions(pageId: ID): Promise<PageVersion[]> {
  await chain;
  const list = await readVersions(pageId);
  return [...list].sort((a, b) => b.ts - a.ts);
}

export async function clearVersions(pageId: ID) {
  await queue(() => idbDel(pageId, store));
}

// ---------------------------------------------------------------------------
// Automatic versioning
// ---------------------------------------------------------------------------

let started = false;
let baseline: Record<ID, Block> | null = null;
let checkTimer: ReturnType<typeof setTimeout> | null = null;
const seen = new Set<ID>();
const lastSnap = new Map<ID, number>();
const timers = new Map<ID, ReturnType<typeof setTimeout>>();

function scheduleSnapshot(pageId: ID) {
  if (timers.has(pageId)) return;
  const last = lastSnap.get(pageId) ?? 0;
  const delay = Math.max(SETTLE, last + INTERVAL - Date.now());
  timers.set(
    pageId,
    setTimeout(() => {
      timers.delete(pageId);
      lastSnap.set(pageId, Date.now());
      recordVersion(pageId);
    }, delay),
  );
}

function processChanges() {
  checkTimer = null;
  const before = baseline;
  baseline = null;
  if (!before) return;
  const after = useStore.getState().blocks;
  if (before === after) return;
  const pages = new Set<ID>();
  const consider = (id: ID) => {
    const p = pageOf(id, after) || pageOf(id, before);
    if (p && p.type === 'page') pages.add(p.id);
  };
  for (const id in after) if (after[id] !== before[id]) consider(id);
  for (const id in before) if (!(id in after)) consider(id);

  for (const pid of pages) {
    if (!seen.has(pid)) {
      seen.add(pid);
      // keep the original ("before") state restorable
      if (before[pid]) recordVersion(pid, before, Math.min(before[pid].updatedAt || Date.now(), Date.now() - 1));
    }
    scheduleSnapshot(pid);
  }
}

/** Start recording page versions as the store changes. Safe to call more than once. */
export function startVersioning(): () => void {
  if (started) return () => undefined;
  started = true;
  const unsub = useStore.subscribe((s, prev) => {
    if (!s.loaded || !prev.loaded) return;
    if (s.blocks === prev.blocks) return;
    if (!baseline) baseline = prev.blocks;
    if (checkTimer) clearTimeout(checkTimer);
    checkTimer = setTimeout(processChanges, 800);
  });
  const flush = () => {
    if (checkTimer) {
      clearTimeout(checkTimer);
      processChanges();
    }
    for (const [pid, t] of timers) {
      clearTimeout(t);
      timers.delete(pid);
      recordVersion(pid);
    }
  };
  window.addEventListener('pagehide', flush);
  return () => {
    unsub();
    window.removeEventListener('pagehide', flush);
    started = false;
  };
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

/** Replace a page's content with a stored version. Child pages that still exist are kept. */
export async function restoreVersion(pageId: ID, versionId: ID): Promise<boolean> {
  const list = await listVersions(pageId);
  const v = list.find((x) => x.id === versionId);
  if (!v || !v.blocks[pageId]) return false;
  const state = useStore.getState();
  if (!state.blocks[pageId]) return false;
  // keep the current state restorable too
  await recordVersion(pageId);

  transact((tx) => {
    const page = tx.get(pageId)!;
    // 1. collect current content (excluding child pages, which we keep)
    const currentChildPages: ID[] = [];
    const toDelete: ID[] = [];
    const visit = (id: ID) => {
      const b = tx.b[id];
      if (!b) return;
      if (isPageLike(b)) {
        currentChildPages.push(id);
        return;
      }
      toDelete.push(id);
      b.children.forEach(visit);
    };
    page.children.forEach(visit);
    for (const id of toDelete) {
      delete tx.b[id];
      tx.touched.add(id);
    }

    // 2. re-insert snapshot content
    const now = Date.now();
    const placed = new Set<ID>();
    const current = new Set(currentChildPages);
    const exists = (id: ID) => {
      const snapB = v.blocks[id];
      if (!snapB) return false;
      // only keep child pages that still live inside this page (not moved elsewhere / deleted)
      if (isPageLike(snapB)) return current.has(id) && !!tx.b[id];
      return true;
    };
    for (const [id, b] of Object.entries(v.blocks)) {
      if (id === pageId) continue;
      if (isPageLike(b)) {
        const cur = tx.b[id];
        if (!cur || !current.has(id)) continue;
        placed.add(id);
        if (cur.parent !== b.parent) tx.b[id] = { ...cur, parent: b.parent };
        tx.touched.add(id);
        continue;
      }
      tx.put({ ...b, props: structuredClone(b.props), children: b.children.filter(exists), updatedAt: now });
    }

    // 3. restore the page block itself (title, icon, cover…) while keeping placement props
    const snapPage = v.blocks[pageId];
    const children = snapPage.children.filter(exists);
    // child pages created after the snapshot stay at the end of the page
    for (const cp of currentChildPages) if (!placed.has(cp) && tx.b[cp]) {
      children.push(cp);
      tx.b[cp] = { ...tx.b[cp], parent: pageId };
    }
    const { workspaceId, ...snapProps } = snapPage.props;
    tx.set(pageId, {
      text: snapPage.text,
      props: { ...snapProps, ...(page.props.workspaceId ? { workspaceId: page.props.workspaceId } : {}) },
      children,
    });
  });
  useStore.setState((s) => ({ syncVersion: s.syncVersion + 1 }));
  lastSnap.set(pageId, Date.now());
  return true;
}
