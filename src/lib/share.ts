// Share a page with friends: the page (and its sub-pages) is uploaded to the share service on the
// website; the link opens it in the browser version, where it lands in the friend's "Shared" section.
import type { Block, ID } from './types';
import { useStore, insertTree, setWorkspaceSections, navigate, pageTitle, toast } from './store';
import { getFile } from './files';
import { isDesktop } from './desktop';

/** Where the share service lives: the site itself in the browser, the deployed site in the desktop app. */
export const SHARE_ORIGIN: string =
  !isDesktop && /^https?:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname)
    ? location.origin
    : (import.meta.env.VITE_SHARE_ORIGIN as string) || 'https://notion-clone-friends.vercel.app';

interface SharePayload {
  v: 1;
  rootId: ID;
  title: string;
  from: string;
  blocks: Block[];
}

const MAX_INLINE_FILE = 3 * 1024 * 1024;

async function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = rej;
    r.readAsDataURL(b);
  });
}

/** The page and everything under it, with locally stored images/files inlined when small enough. */
async function collect(pageId: ID): Promise<Block[]> {
  const all = useStore.getState().blocks;
  const out: Block[] = [];
  const visit = (id: ID) => {
    const b = all[id];
    if (!b || b.trashed) return;
    out.push(structuredClone(b));
    b.children.forEach(visit);
  };
  visit(pageId);
  for (const b of out) {
    for (const key of ['src', 'cover', 'icon'] as const) {
      const v = (b.props as Record<string, unknown>)[key];
      if (typeof v === 'string' && v.startsWith('file:')) {
        const f = await getFile(v.slice(5)).catch(() => undefined);
        (b.props as Record<string, unknown>)[key] = f && f.blob.size <= MAX_INLINE_FILE ? await blobToDataUrl(f.blob) : undefined;
      }
    }
  }
  out[0] = { ...out[0], parent: null };
  return out;
}

/** Upload the page and return a link anyone can open. */
export async function createShareLink(pageId: ID): Promise<string> {
  const blocks = await collect(pageId);
  const payload: SharePayload = {
    v: 1,
    rootId: pageId,
    title: pageTitle(useStore.getState().blocks[pageId]),
    from: useStore.getState().user.name || 'A friend',
    blocks,
  };
  const r = await fetch(`${SHARE_ORIGIN}/api/share`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!r.ok) throw new Error((await r.text().catch(() => '')) || `Share failed (${r.status})`);
  const { id } = (await r.json()) as { id: string };
  return `${SHARE_ORIGIN}/s/${id}`;
}

/** Open an email draft to the people you're sharing with. */
export function emailShareLink(to: string[], title: string, link: string) {
  const from = useStore.getState().user.name || 'I';
  const subject = `${from} shared "${title}" with you`;
  const body = `${from} shared a page with you:\n\n${title}\n${link}\n\nOpen the link to view it and save a copy to your workspace.`;
  const url = `mailto:${to.map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  if (isDesktop) window.open(url, '_blank');
  else location.href = url;
}

/** In the browser: if the URL is /s/<id>, fetch that shared page and put it in this workspace's Shared section. */
export async function receiveSharedPage(): Promise<boolean> {
  const m = location.pathname.match(/^\/s\/([A-Za-z0-9_-]{6,64})\/?$/);
  if (!m) return false;
  const id = m[1];
  history.replaceState(null, '', '/app/' + location.hash);
  const done = JSON.parse(localStorage.getItem('received-shares') || '{}') as Record<string, ID>;
  if (done[id] && useStore.getState().blocks[done[id]]) {
    navigate(done[id]);
    return true;
  }
  try {
    const r = await fetch(`/api/share?id=${encodeURIComponent(id)}`);
    if (!r.ok) throw new Error(r.status === 404 ? 'This share link has expired or was removed' : `Could not open the shared page (${r.status})`);
    const p = (await r.json()) as SharePayload;
    // new ids so the same page can be received twice (or by its own author) without clashing
    const map = new Map<ID, ID>();
    const fresh = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    for (const b of p.blocks) map.set(b.id, fresh());
    const blocks = p.blocks.map((b) => ({
      ...b,
      id: map.get(b.id)!,
      parent: b.parent ? map.get(b.parent) ?? null : null,
      children: b.children.map((c) => map.get(c)).filter(Boolean) as ID[],
      props: b.type === 'link_to_page' && b.props.pageId && map.has(b.props.pageId) ? { ...b.props, pageId: map.get(b.props.pageId) } : b.props,
    }));
    const root = map.get(p.rootId) || blocks[0].id;
    insertTree(blocks, [root], null);
    const st = useStore.getState();
    const ws = st.workspaces.find((w) => w.id === st.wsId)!;
    const sec = ws.sections || { private: ws.rootIds.filter((x) => x !== root), shared: [], teamspaces: [] };
    setWorkspaceSections(ws.id, { ...sec, shared: [root, ...sec.shared.filter((x) => x !== root)] });
    localStorage.setItem('received-shares', JSON.stringify({ ...done, [id]: root }));
    navigate(root);
    toast(`${p.from} shared "${p.title}" with you`);
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
  return true;
}
