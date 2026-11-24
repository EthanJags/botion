import { create } from 'zustand';
import type { Block, BlockType, Comment, ID, Settings, Tab, UserProfile, Workspace, BlockProps } from './types';
import { plainText, uid } from './utils';

export type Modal =
  | { type: 'search'; scope?: ID }
  | { type: 'settings'; tab?: string }
  | { type: 'templates'; parent?: ID | null }
  | { type: 'history'; pageId: ID }
  | { type: 'import'; parent?: ID | null }
  | { type: 'move'; ids: ID[] }
  | { type: 'trash' }
  | { type: 'shortcuts' }
  | { type: 'lightbox'; src: string; caption?: string };

export interface AppState {
  loaded: boolean;
  blocks: Record<ID, Block>;
  workspaces: Workspace[];
  wsId: ID;
  comments: Record<ID, Comment>;
  user: UserProfile;
  settings: Settings;
  // ---- window-local UI state (not synced) ----
  tabs: Tab[];
  activeTab: ID;
  sidebarOpen: boolean;
  sidebarWidth: number;
  /** page whose "Add comment" box under the title is open */
  pageComposer: ID | null;
  selected: ID[];
  modal: Modal | null;
  panel: 'comments' | 'updates' | null;
  peek: ID | null;
  /** bumped whenever block content changes from outside the editor (undo/redo/remote) */
  syncVersion: number;
  toasts: { id: ID; text: string; action?: { label: string; run: () => void } }[];
  /** "typing" flag hides chrome like Notion does while you write */
  typing: boolean;
  /** phones: sidebar drawer open */
  drawerOpen: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  startPage: 'last',
  openPagesIn: 'side',
  spellcheck: true,
  firstDayOfWeek: 0,
};

const firstTab: Tab = { id: uid(), history: ['home'], index: 0 };

export const useStore = create<AppState>(() => ({
  loaded: false,
  blocks: {},
  workspaces: [],
  wsId: '',
  comments: {},
  user: { name: 'You', avatar: '😀', email: '' },
  settings: DEFAULT_SETTINGS,
  tabs: [firstTab],
  activeTab: firstTab.id,
  sidebarOpen: true,
  sidebarWidth: 270,
  pageComposer: null,
  selected: [],
  modal: null,
  panel: null,
  peek: null,
  syncVersion: 0,
  toasts: [],
  typing: false,
  drawerOpen: false,
}));

const get = useStore.getState;
const set = useStore.setState;

// ---------------------------------------------------------------------------
// Selectors / queries
// ---------------------------------------------------------------------------

export const getBlock = (id: ID | null | undefined): Block | undefined => (id ? get().blocks[id] : undefined);

export const isPageLike = (b?: Block) => !!b && (b.type === 'page' || b.type === 'database');

export function pageTitle(b?: Block): string {
  if (!b) return 'Untitled';
  return plainText(b.text).trim() || (b.type === 'database' ? 'Untitled' : 'Untitled');
}

export function currentWorkspace(): Workspace {
  const s = get();
  return s.workspaces.find((w) => w.id === s.wsId) || s.workspaces[0];
}

/** The page (or database) that contains a block (the block itself if it is a page). */
export function pageOf(id: ID, blocks = get().blocks): Block | undefined {
  let b: Block | undefined = blocks[id];
  while (b && !isPageLike(b)) b = b.parent ? blocks[b.parent] : undefined;
  return b;
}

/** containing page excluding the block itself */
export function parentPageOf(id: ID, blocks = get().blocks): Block | undefined {
  const b = blocks[id];
  if (!b || !b.parent) return undefined;
  return pageOf(b.parent, blocks);
}

/** chain of page ancestors from root to the page itself */
export function pageAncestors(id: ID, blocks = get().blocks): Block[] {
  const out: Block[] = [];
  let b: Block | undefined = blocks[id];
  let guard = 0;
  while (b && guard++ < 200) {
    if (isPageLike(b)) out.unshift(b);
    b = b.parent ? blocks[b.parent] : undefined;
  }
  return out;
}

export function workspaceOf(id: ID, blocks = get().blocks): ID | undefined {
  let b: Block | undefined = blocks[id];
  let guard = 0;
  while (b && b.parent && guard++ < 500) b = blocks[b.parent];
  return b?.props.workspaceId;
}

/** Child pages/databases of a page, found anywhere in its content (inside columns, toggles…). */
export function childPages(id: ID, blocks = get().blocks, includeTrashed = false): Block[] {
  const root = blocks[id];
  if (!root) return [];
  const out: Block[] = [];
  const visit = (ids: ID[]) => {
    for (const cid of ids) {
      const c = blocks[cid];
      if (!c) continue;
      if (isPageLike(c)) {
        if (includeTrashed || !c.trashed) out.push(c);
      } else if (c.type === 'link_to_page') {
        continue;
      } else visit(c.children);
    }
  };
  visit(root.children);
  return out;
}

export function isTrashed(id: ID, blocks = get().blocks): boolean {
  let b: Block | undefined = blocks[id];
  let guard = 0;
  while (b && guard++ < 500) {
    if (b.trashed) return true;
    b = b.parent ? blocks[b.parent] : undefined;
  }
  return false;
}

export function visibleChildren(b: Block, blocks = get().blocks): Block[] {
  const out: Block[] = [];
  for (const id of b.children) {
    const c = blocks[id];
    if (c && !c.trashed) out.push(c);
  }
  return out;
}

export function isDescendant(id: ID, ancestor: ID, blocks = get().blocks) {
  let b = blocks[id];
  let guard = 0;
  while (b && b.parent && guard++ < 500) {
    if (b.parent === ancestor) return true;
    b = blocks[b.parent];
  }
  return false;
}

// ---------------------------------------------------------------------------
// Undo / redo history
// ---------------------------------------------------------------------------

interface Snap {
  blocks: Record<ID, Block>;
  workspaces: Workspace[];
  comments: Record<ID, Comment>;
}
const past: Snap[] = [];
let future: Snap[] = [];
let lastKey = '';
let lastTime = 0;

function pushHistory(s: AppState, key?: string) {
  const now = Date.now();
  if (key && key === lastKey && now - lastTime < 1500) {
    lastTime = now;
    return;
  }
  past.push({ blocks: s.blocks, workspaces: s.workspaces, comments: s.comments });
  if (past.length > 300) past.shift();
  future = [];
  lastKey = key || '';
  lastTime = now;
}

export function undo() {
  const snap = past.pop();
  if (!snap) return false;
  const s = get();
  future.push({ blocks: s.blocks, workspaces: s.workspaces, comments: s.comments });
  set({ ...snap, syncVersion: s.syncVersion + 1, selected: [] });
  lastKey = '';
  return true;
}

export function redo() {
  const snap = future.pop();
  if (!snap) return false;
  const s = get();
  past.push({ blocks: s.blocks, workspaces: s.workspaces, comments: s.comments });
  set({ ...snap, syncVersion: s.syncVersion + 1, selected: [] });
  lastKey = '';
  return true;
}

/** break typing coalescing so the next change starts a new undo step */
export function breakUndoGroup() {
  lastKey = '';
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

export class Tx {
  b: Record<ID, Block>;
  ws: Workspace[];
  c: Record<ID, Comment>;
  touched = new Set<ID>();
  wsId: ID;
  constructor(s: AppState) {
    this.b = { ...s.blocks };
    this.ws = s.workspaces;
    this.c = s.comments;
    this.wsId = s.wsId;
  }
  get(id: ID | null | undefined) {
    return id ? this.b[id] : undefined;
  }
  put(block: Block) {
    this.b[block.id] = block;
    this.touched.add(block.id);
  }
  set(id: ID, patch: Partial<Block>) {
    const old = this.b[id];
    if (!old) return;
    this.b[id] = { ...old, ...patch, updatedAt: Date.now() };
    this.touched.add(id);
  }
  setProps(id: ID, p: Partial<BlockProps>) {
    const old = this.b[id];
    if (!old) return;
    this.set(id, { props: { ...old.props, ...p } });
  }
  updateWs(id: ID, fn: (w: Workspace) => Workspace) {
    this.ws = this.ws.map((w) => (w.id === id ? fn({ ...w }) : w));
  }
  wsFor(block: Block): ID {
    return block.props.workspaceId || this.wsId;
  }
  /** remove from parent's children (or workspace root list) without deleting */
  detach(id: ID) {
    const b = this.b[id];
    if (!b) return;
    if (b.parent) {
      const p = this.b[b.parent];
      if (p) this.set(p.id, { children: p.children.filter((c) => c !== id) });
    } else {
      const w = this.wsFor(b);
      this.updateWs(w, (ws) => ({ ...ws, rootIds: ws.rootIds.filter((r) => r !== id) }));
    }
  }
  /** insert into parent at index (null parent = workspace root) */
  attach(id: ID, parent: ID | null, index?: number, wsId?: ID) {
    const b = this.b[id];
    if (!b) return;
    if (parent) {
      const p = this.b[parent];
      if (!p) return;
      const ch = p.children.filter((c) => c !== id);
      const i = index === undefined || index < 0 || index > ch.length ? ch.length : index;
      ch.splice(i, 0, id);
      this.set(parent, { children: ch });
      const { workspaceId, ...rest } = b.props;
      this.set(id, { parent, props: workspaceId ? rest : b.props });
    } else {
      const w = wsId || this.wsFor(b);
      this.updateWs(w, (ws) => {
        const r = ws.rootIds.filter((x) => x !== id);
        const i = index === undefined || index < 0 || index > r.length ? r.length : index;
        r.splice(i, 0, id);
        return { ...ws, rootIds: r };
      });
      this.set(id, { parent: null, props: { ...b.props, workspaceId: w } });
    }
  }
  deleteTree(id: ID) {
    const b = this.b[id];
    if (!b) return;
    for (const c of b.children) this.deleteTree(c);
    delete this.b[id];
    this.touched.add(id);
    // remove from favourites
    this.ws = this.ws.map((w) =>
      w.favorites.includes(id) || w.recent.includes(id)
        ? { ...w, favorites: w.favorites.filter((f) => f !== id), recent: w.recent.filter((r) => r !== id) }
        : w,
    );
  }
}

export function transact<T>(fn: (tx: Tx) => T, opts: { coalesce?: string; history?: boolean } = {}): T {
  const s = get();
  const tx = new Tx(s);
  const result = fn(tx);
  // bump last-edited time on containing pages
  const now = Date.now();
  const bumped = new Set<ID>();
  for (const id of tx.touched) {
    let b = tx.b[id];
    if (!b) continue;
    let p = b.parent ? tx.b[b.parent] : undefined;
    let guard = 0;
    while (p && !isPageLike(p) && guard++ < 200) p = p.parent ? tx.b[p.parent] : undefined;
    if (p && !bumped.has(p.id) && !tx.touched.has(p.id)) {
      tx.b[p.id] = { ...p, updatedAt: now };
      bumped.add(p.id);
    }
  }
  if (opts.history !== false) pushHistory(s, opts.coalesce);
  set({ blocks: tx.b, workspaces: tx.ws, comments: tx.c });
  return result;
}

// ---------------------------------------------------------------------------
// Block factories & CRUD
// ---------------------------------------------------------------------------

export function makeBlock(type: BlockType, partial: Partial<Block> = {}): Block {
  const now = Date.now();
  return {
    id: uid(),
    type,
    parent: null,
    children: [],
    text: '',
    createdAt: now,
    updatedAt: now,
    ...partial,
    props: { ...(partial.props || {}) },
  };
}

export function createBlock(
  partial: Partial<Block> & { type: BlockType },
  parent: ID | null,
  index?: number,
  opts: { history?: boolean } = {},
): ID {
  const b = makeBlock(partial.type, partial);
  transact((tx) => {
    tx.put({ ...b, parent });
    tx.attach(b.id, parent, index);
  }, opts);
  return b.id;
}

export function indexInParent(id: ID): number {
  const b = getBlock(id);
  if (!b) return -1;
  if (b.parent) return getBlock(b.parent)?.children.indexOf(id) ?? -1;
  const ws = get().workspaces.find((w) => w.id === (b.props.workspaceId || get().wsId));
  return ws ? ws.rootIds.indexOf(id) : -1;
}

export function insertAfter(refId: ID, partial: Partial<Block> & { type: BlockType }): ID {
  const ref = getBlock(refId)!;
  return createBlock(partial, ref.parent, indexInParent(refId) + 1);
}

export function insertBefore(refId: ID, partial: Partial<Block> & { type: BlockType }): ID {
  const ref = getBlock(refId)!;
  return createBlock(partial, ref.parent, indexInParent(refId));
}

export function updateBlock(id: ID, patch: Partial<Block>, opts: { coalesce?: string; history?: boolean } = {}) {
  transact((tx) => tx.set(id, patch), opts);
}

export function updateProps(id: ID, props: Partial<BlockProps>, opts: { coalesce?: string; history?: boolean } = {}) {
  transact((tx) => tx.setProps(id, props), opts);
}

export function setText(id: ID, html: string) {
  const b = getBlock(id);
  if (!b || b.text === html) return;
  transact((tx) => tx.set(id, { text: html }), { coalesce: 'text:' + id });
}

/** Change the type of a block, preserving its content where sensible. */
export function setType(id: ID, type: BlockType, extraProps: Partial<BlockProps> = {}) {
  transact((tx) => {
    const b = tx.get(id);
    if (!b) return;
    const props: BlockProps = { ...b.props, ...extraProps };
    if (type !== 'todo') delete props.checked;
    if (type === 'toggle' && props.open === undefined) props.open = true;
    if (type === 'callout' && !props.icon) props.icon = '💡';
    let text = b.text;
    if (type === 'code' || b.type === 'code') text = type === 'code' ? plainTextToCode(b.text) : b.text;
    tx.set(id, { type, props, text });
  });
}

function plainTextToCode(html: string) {
  return plainText(html);
}

export function createPage(
  opts: {
    parent?: ID | null;
    index?: number;
    title?: string;
    icon?: string;
    props?: Partial<BlockProps>;
    children?: Block[];
    type?: 'page' | 'database';
    wsId?: ID;
    history?: boolean;
  } = {},
): ID {
  const page = makeBlock(opts.type || 'page', {
    text: opts.title || '',
    props: { ...(opts.icon ? { icon: opts.icon } : {}), ...(opts.props || {}) },
  });
  transact(
    (tx) => {
      tx.put({ ...page, parent: opts.parent ?? null });
      const kids = opts.children || [];
      for (const k of kids) tx.put({ ...k, parent: k.parent ?? page.id });
      if (kids.length) tx.b[page.id] = { ...tx.b[page.id], children: kids.filter((k) => !k.parent || k.parent === page.id).map((k) => k.id) };
      tx.attach(page.id, opts.parent ?? null, opts.index, opts.wsId);
    },
    { history: opts.history },
  );
  return page.id;
}

/** Insert a pre-built tree of blocks (from templates, paste, import). Blocks must have parent set within the tree. */
export function insertTree(blocks: Block[], rootIds: ID[], parent: ID | null, index?: number) {
  transact((tx) => {
    for (const b of blocks) tx.put(b);
    let i = index;
    for (const r of rootIds) {
      tx.b[r] = { ...tx.b[r], parent };
      tx.attach(r, parent, i);
      if (i !== undefined) i++;
    }
  });
}

/** Delete blocks: content blocks are removed, pages/databases go to Trash. */
export function deleteBlocks(ids: ID[], opts: { history?: boolean } = {}) {
  transact((tx) => {
    for (const id of ids) {
      const b = tx.get(id);
      if (!b) continue;
      if (isPageLike(b)) {
        tx.set(id, { trashed: true, trashedAt: Date.now() });
      } else {
        // trash any pages nested inside, so they can be restored
        const nested = collectPages(tx, id);
        for (const p of nested) {
          tx.detach(p);
          tx.set(p, { trashed: true, trashedAt: Date.now() });
          const pageParent = parentPageOfTx(tx, id);
          tx.attach(p, pageParent ? pageParent.id : null);
          tx.set(p, { trashed: true, trashedAt: Date.now() });
        }
        tx.detach(id);
        tx.deleteTree(id);
      }
    }
  }, opts);
  const s = get();
  if (s.selected.length) set({ selected: s.selected.filter((x) => !ids.includes(x)) });
}

function collectPages(tx: Tx, id: ID): ID[] {
  const out: ID[] = [];
  const b = tx.get(id);
  if (!b) return out;
  for (const c of b.children) {
    const cb = tx.get(c);
    if (!cb) continue;
    if (isPageLike(cb)) out.push(c);
    else out.push(...collectPages(tx, c));
  }
  return out;
}

function parentPageOfTx(tx: Tx, id: ID) {
  let b = tx.get(tx.get(id)?.parent);
  while (b && !isPageLike(b)) b = tx.get(b.parent);
  return b;
}

export function trashPage(id: ID) {
  deleteBlocks([id]);
  const s = get();
  const title = pageTitle(getBlock(id));
  toast(`Moved "${title}" to Trash`, { label: 'Undo', run: () => restorePage(id) });
  // navigate away if current
  const tab = activeTab();
  if (tab && (tab.history[tab.index] === id || isDescendant(tab.history[tab.index], id))) {
    const parent = parentPageOf(id);
    navigate(parent ? parent.id : 'home', { replace: true });
  }
  if (s.peek === id) set({ peek: null });
}

export function restorePage(id: ID) {
  transact((tx) => {
    const b = tx.get(id);
    if (!b) return;
    tx.set(id, { trashed: false, trashedAt: undefined });
    // if parent no longer exists, move to root
    if (b.parent && !tx.get(b.parent)) {
      tx.b[id] = { ...tx.b[id], parent: null };
      tx.attach(id, null);
    }
  });
}

export function deletePermanently(id: ID) {
  transact((tx) => {
    tx.detach(id);
    tx.deleteTree(id);
  });
}

/** Move blocks to a new parent, inserting before the child currently at `index` (pre-removal indices). */
export function moveBlocks(ids: ID[], parent: ID | null, index?: number, wsId?: ID) {
  if (parent && ids.some((id) => id === parent || isDescendant(parent, id))) return; // can't move into itself
  transact((tx) => {
    const list = parent ? tx.get(parent)?.children || [] : tx.ws.find((w) => w.id === (wsId || tx.wsId))?.rootIds || [];
    let anchor: ID | undefined;
    if (index !== undefined) {
      for (let i = index; i < list.length; i++) {
        if (!ids.includes(list[i])) {
          anchor = list[i];
          break;
        }
      }
    }
    for (const id of ids) tx.detach(id);
    const list2 = parent ? tx.get(parent)?.children || [] : tx.ws.find((w) => w.id === (wsId || tx.wsId))?.rootIds || [];
    let at = anchor ? list2.indexOf(anchor) : index === undefined ? undefined : list2.length;
    for (const id of ids) {
      tx.attach(id, parent, at, wsId);
      if (at !== undefined) at++;
    }
    cleanupColumns(tx);
  });
}

/** Remove empty columns and unwrap single-column lists. */
export function cleanupColumns(tx: Tx) {
  for (const id of Object.keys(tx.b)) {
    const b = tx.b[id];
    if (!b) continue;
    if (b.type === 'column' && b.children.length === 0) {
      tx.detach(id);
      delete tx.b[id];
      tx.touched.add(id);
    }
  }
  for (const id of Object.keys(tx.b)) {
    const b = tx.b[id];
    if (!b || b.type !== 'column_list') continue;
    if (b.children.length === 0) {
      tx.detach(id);
      delete tx.b[id];
      tx.touched.add(id);
    } else if (b.children.length === 1) {
      const col = tx.b[b.children[0]];
      const parent = b.parent;
      const idx = parent ? tx.b[parent]?.children.indexOf(id) ?? 0 : 0;
      const kids = col ? [...col.children] : [];
      tx.detach(id);
      let i = idx;
      for (const k of kids) {
        tx.attach(k, parent, i++);
      }
      delete tx.b[id];
      if (col) delete tx.b[col.id];
      tx.touched.add(id);
    }
  }
}

/** Deep clone a block tree. Returns new blocks (root first) — not inserted. */
export function cloneTree(id: ID, blocks = get().blocks, parent: ID | null = null): Block[] {
  const out: Block[] = [];
  const idMap = new Map<ID, ID>();
  const visit = (bid: ID, par: ID | null): ID | null => {
    const b = blocks[bid];
    if (!b || b.trashed) return null;
    const nid = uid();
    idMap.set(bid, nid);
    const nb: Block = { ...b, id: nid, parent: par, children: [], createdAt: Date.now(), updatedAt: Date.now(), props: structuredClone(b.props) };
    out.push(nb);
    nb.children = b.children.map((c) => visit(c, nid)).filter(Boolean) as ID[];
    return nid;
  };
  visit(id, parent);
  // remap database views/activeView ids are fine; remap link_to_page inside the tree
  for (const b of out) {
    if (b.type === 'link_to_page' && b.props.pageId && idMap.has(b.props.pageId)) b.props.pageId = idMap.get(b.props.pageId);
  }
  return out;
}

export function duplicateBlocks(ids: ID[]): ID[] {
  const newIds: ID[] = [];
  transact((tx) => {
    for (const id of [...ids].reverse()) {
      const b = tx.get(id);
      if (!b) continue;
      const clones = cloneTree(id, tx.b, b.parent);
      if (!clones.length) continue;
      if (isPageLike(clones[0]) && !b.parent) clones[0].text = (b.text || 'Untitled') + ' (1)';
      for (const c of clones) tx.put(c);
      const list = b.parent ? tx.get(b.parent)!.children : tx.ws.find((w) => w.id === tx.wsFor(b))!.rootIds;
      tx.attach(clones[0].id, b.parent, list.indexOf(id) + 1, b.parent ? undefined : tx.wsFor(b));
      newIds.unshift(clones[0].id);
    }
  });
  return newIds;
}

/** Indent: make block the last child of its previous sibling. */
export function indentBlocks(ids: ID[]) {
  const first = getBlock(ids[0]);
  if (!first) return;
  const parent = first.parent ? getBlock(first.parent) : undefined;
  if (!parent) return;
  const siblings = parent.children.filter((c) => !getBlock(c)?.trashed);
  const idx = siblings.indexOf(ids[0]);
  if (idx <= 0) return;
  const prev = getBlock(siblings[idx - 1]);
  if (!prev || !canHaveChildren(prev)) return;
  transact((tx) => {
    for (const id of ids) {
      tx.detach(id);
      tx.attach(id, prev.id);
    }
    if (prev.type === 'toggle' || prev.props.toggleable) tx.setProps(prev.id, { open: true });
  });
}

/** Outdent: move after its parent; following siblings become its children (like Notion). */
export function outdentBlocks(ids: ID[]) {
  const first = getBlock(ids[0]);
  if (!first || !first.parent) return;
  const parent = getBlock(first.parent);
  if (!parent || isPageLike(parent) || parent.type === 'column' || parent.type === 'column_list' || !parent.parent && !isPageLike(parent)) return;
  const grand = parent.parent;
  if (grand === undefined) return;
  transact((tx) => {
    const p = tx.get(parent.id)!;
    const lastIdx = p.children.indexOf(ids[ids.length - 1]);
    const following = p.children.slice(lastIdx + 1).filter((c) => !ids.includes(c));
    const gp = grand ? tx.get(grand) : undefined;
    let at = gp ? gp.children.indexOf(parent.id) + 1 : 0;
    for (const id of ids) {
      tx.detach(id);
      tx.attach(id, grand, at++);
    }
    const last = ids[ids.length - 1];
    for (const f of following) {
      tx.detach(f);
      tx.attach(f, last);
    }
  });
}

export function canHaveChildren(b: Block) {
  if (['h1', 'h2', 'h3'].includes(b.type)) return !!b.props.toggleable;
  return ['text', 'todo', 'bulleted', 'numbered', 'toggle', 'quote', 'callout'].includes(b.type);
}

export function toggleFavorite(id: ID) {
  const ws = currentWorkspace();
  transact(
    (tx) =>
      tx.updateWs(ws.id, (w) => ({
        ...w,
        favorites: w.favorites.includes(id) ? w.favorites.filter((f) => f !== id) : [...w.favorites, id],
      })),
    { history: false },
  );
}

export function reorderFavorites(ids: ID[]) {
  const ws = currentWorkspace();
  transact((tx) => tx.updateWs(ws.id, (w) => ({ ...w, favorites: ids })), { history: false });
}

export function setWorkspaceSections(wsId: ID, sections: import('./types').WorkspaceSections) {
  transact((tx) => tx.updateWs(wsId, (w) => ({ ...w, sections })), { history: false });
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

export function addComment(c: Omit<Comment, 'id' | 'createdAt' | 'author'>): ID {
  const id = uid();
  transact((tx) => {
    tx.c = { ...tx.c, [id]: { ...c, id, createdAt: Date.now(), author: get().user.name } };
  });
  return id;
}
export function updateComment(id: ID, patch: Partial<Comment>) {
  transact((tx) => {
    if (!tx.c[id]) return;
    tx.c = { ...tx.c, [id]: { ...tx.c[id], ...patch } };
  });
}
export function deleteComment(id: ID) {
  transact((tx) => {
    const next = { ...tx.c };
    delete next[id];
    for (const k of Object.keys(next)) if (next[k].threadId === id) delete next[k];
    tx.c = next;
  });
}

// ---------------------------------------------------------------------------
// Workspaces
// ---------------------------------------------------------------------------

export function createWorkspace(name: string, icon = '🏠'): ID {
  const ws: Workspace = { id: uid(), name, icon, rootIds: [], favorites: [], recent: [], createdAt: Date.now() };
  set({ workspaces: [...get().workspaces, ws] });
  switchWorkspace(ws.id);
  return ws.id;
}

export function switchWorkspace(id: ID) {
  const tab: Tab = { id: uid(), history: ['home'], index: 0 };
  set({ wsId: id, tabs: [tab], activeTab: tab.id, peek: null, selected: [] });
}

export function updateWorkspace(id: ID, patch: Partial<Workspace>) {
  transact((tx) => tx.updateWs(id, (w) => ({ ...w, ...patch })), { history: false });
}

// ---------------------------------------------------------------------------
// Tabs / navigation (window-local)
// ---------------------------------------------------------------------------

export function activeTab(): Tab | undefined {
  const s = get();
  return s.tabs.find((t) => t.id === s.activeTab);
}

export function currentRoute(): string {
  const t = activeTab();
  return t ? t.history[t.index] : 'home';
}

function recordRecent(route: string) {
  if (!getBlock(route)) return;
  const ws = workspaceOf(route) || get().wsId;
  set({
    workspaces: get().workspaces.map((w) =>
      w.id === ws ? { ...w, recent: [route, ...w.recent.filter((r) => r !== route)].slice(0, 30) } : w,
    ),
  });
}

export function navigate(route: string, opts: { newTab?: boolean; background?: boolean; replace?: boolean } = {}) {
  const s = get();
  if (opts.newTab) {
    const tab: Tab = { id: uid(), history: [route], index: 0 };
    const idx = s.tabs.findIndex((t) => t.id === s.activeTab);
    const tabs = [...s.tabs];
    tabs.splice(idx + 1, 0, tab);
    set({ tabs, activeTab: opts.background ? s.activeTab : tab.id });
    if (!opts.background) {
      set({ selected: [], peek: null });
      recordRecent(route);
    }
    return;
  }
  const tabs = s.tabs.map((t) => {
    if (t.id !== s.activeTab) return t;
    if (t.history[t.index] === route) return t;
    if (opts.replace) {
      const h = [...t.history];
      h[t.index] = route;
      return { ...t, history: h };
    }
    const h = t.history.slice(0, t.index + 1);
    h.push(route);
    return { ...t, history: h.slice(-100), index: Math.min(h.length - 1, 99) };
  });
  set({ tabs, selected: [], peek: null });
  recordRecent(route);
  document.querySelector('.page-scroller')?.scrollTo({ top: 0 });
}

export function goBack() {
  const s = get();
  set({ tabs: s.tabs.map((t) => (t.id === s.activeTab && t.index > 0 ? { ...t, index: t.index - 1 } : t)), selected: [], peek: null });
}
export function goForward() {
  const s = get();
  set({
    tabs: s.tabs.map((t) => (t.id === s.activeTab && t.index < t.history.length - 1 ? { ...t, index: t.index + 1 } : t)),
    selected: [],
    peek: null,
  });
}

export function closeTab(id: ID) {
  const s = get();
  if (s.tabs.length === 1) {
    const tab: Tab = { id: uid(), history: ['home'], index: 0 };
    set({ tabs: [tab], activeTab: tab.id });
    return;
  }
  const idx = s.tabs.findIndex((t) => t.id === id);
  const tabs = s.tabs.filter((t) => t.id !== id);
  const activeTab = s.activeTab === id ? tabs[Math.min(idx, tabs.length - 1)].id : s.activeTab;
  set({ tabs, activeTab, selected: [], peek: null });
}

export function setActiveTab(id: ID) {
  set({ activeTab: id, selected: [], peek: null });
}

export function moveTab(from: number, to: number) {
  const tabs = [...get().tabs];
  const [t] = tabs.splice(from, 1);
  tabs.splice(to, 0, t);
  set({ tabs });
}

export function openInNewWindow(route: string) {
  const d = (window as any).desktop;
  if (d) return d.newWindow(route);
  const url = `${location.origin}${location.pathname}?newwindow=1#/${route}`;
  window.open(url, '_blank', 'popup=yes,width=1280,height=860');
}

// ---------------------------------------------------------------------------
// UI helpers
// ---------------------------------------------------------------------------

export function openModal(m: Modal) {
  set({ modal: m });
}
export function closeModal() {
  set({ modal: null });
}

export function setSelected(ids: ID[]) {
  set({ selected: ids });
}

export function openPage(id: ID, e?: { metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }, fromDb = false) {
  if (e && (e.metaKey || e.ctrlKey)) return navigate(id, { newTab: true, background: !e.shiftKey });
  if (e && e.shiftKey && e.altKey) return openInNewWindow(id);
  if (fromDb) {
    const mode = get().settings.openPagesIn;
    if (mode === 'side' || mode === 'center') {
      set({ peek: id });
      return;
    }
  }
  navigate(id);
}

export function toast(text: string, action?: { label: string; run: () => void }) {
  // the same message twice in a row replaces the old one instead of stacking
  const id = uid();
  set({ toasts: [...get().toasts.filter((t) => t.text !== text), { id, text, action }] });
  setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 4500);
}

export function setSettings(patch: Partial<Settings>) {
  set({ settings: { ...get().settings, ...patch } });
}
export function setUser(patch: Partial<UserProfile>) {
  set({ user: { ...get().user, ...patch } });
}
