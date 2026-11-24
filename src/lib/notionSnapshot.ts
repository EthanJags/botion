import { useStore, switchWorkspace } from './store';
import { fetchSections } from './sidebarSections';
import { saveFile, deleteFile } from './files';
import type { Block, Comment, ID, Workspace } from './types';

/**
 * Import a full Notion workspace snapshot produced by notion-snapshot/tools/to_clone.py.
 * The dev server serves the snapshot folder at /__snapshot/. Media is uploaded into the
 * local file store and "filekey:<path>" references are swapped for "file:<id>".
 * Re-running replaces the previously imported copy of the same workspace.
 */
export async function importNotionSnapshot(
  base = '/__snapshot/',
  onProgress?: (msg: string, done?: number, total?: number) => void,
): Promise<{ blocks: number; files: number; failedFiles: string[] }> {
  const res = await fetch(base + 'clone-import.json');
  if (!res.ok) throw new Error('Snapshot not found (' + res.status + ')');
  const data = (await res.json()) as {
    workspace: Workspace;
    blocks: Record<ID, Block>;
    comments: Record<ID, Comment>;
    files: string[];
    user?: { name: string; email: string };
  };

  // 1. upload files (a few at a time)
  const fileIds = new Map<string, string>();
  const failed: string[] = [];
  let done = 0;
  const queue = [...data.files];
  const worker = async () => {
    while (queue.length) {
      const key = queue.shift()!;
      try {
        const r = await fetch(base + key.split('/').map(encodeURIComponent).join('/'));
        if (!r.ok) throw new Error(String(r.status));
        const blob = await r.blob();
        const name = key.split('/').pop()!.replace(/^[0-9a-f]{16}_/, '');
        const meta = await saveFile(blob, name);
        fileIds.set(key, meta.id);
      } catch {
        failed.push(key);
      }
      done++;
      if (done % 10 === 0 || done === data.files.length) onProgress?.('Uploading files', done, data.files.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));

  // 2. rewrite file references
  const swap = (v?: string) => (v && v.startsWith('filekey:') ? (fileIds.has(v.slice(8)) ? 'file:' + fileIds.get(v.slice(8)) : undefined) : v);
  for (const b of Object.values(data.blocks)) {
    const p = b.props;
    if (p.icon) p.icon = swap(p.icon);
    if (p.cover) p.cover = swap(p.cover);
    if (p.fileKey) {
      const id = fileIds.get(p.fileKey);
      if (id) p.fileId = id;
      delete p.fileKey;
    }
    if (p.values) {
      for (const k of Object.keys(p.values)) {
        const v = p.values[k];
        if (Array.isArray(v) && v.length && typeof v[0] === 'object' && v[0] && ('fileKey' in v[0] || 'url' in v[0])) {
          p.values[k] = v.map((f: any) => {
            if (!f.fileKey) return f;
            const id = fileIds.get(f.fileKey);
            const { fileKey, ...rest } = f;
            return id ? { ...rest, fileId: id } : rest;
          });
        }
      }
    }
  }

  // 3. merge into the store, replacing any earlier import of this workspace
  onProgress?.('Saving pages');
  const s = useStore.getState();
  const blocks = { ...s.blocks };
  const prevWs = s.workspaces.find((w) => w.id === data.workspace.id);
  if (prevWs) {
    const owned = new Set<ID>();
    const collect = (id: ID) => {
      if (owned.has(id) || !blocks[id]) return;
      owned.add(id);
      blocks[id].children.forEach(collect);
    };
    Object.values(blocks).forEach((b) => !b.parent && b.props.workspaceId === prevWs.id && collect(b.id));
    const oldFiles = new Set<string>();
    const fid = (v?: string) => v?.startsWith('file:') && oldFiles.add(v.slice(5));
    owned.forEach((id) => {
      const p = blocks[id].props;
      if (p.fileId) oldFiles.add(p.fileId);
      fid(p.icon);
      fid(p.cover);
      for (const v of Object.values(p.values || {})) if (Array.isArray(v)) v.forEach((f: any) => f?.fileId && oldFiles.add(f.fileId));
      delete blocks[id];
    });
    await Promise.all([...oldFiles].map((id) => deleteFile(id).catch(() => {})));
  }
  Object.assign(blocks, data.blocks);
  const comments = { ...s.comments };
  for (const [id, c] of Object.entries(comments)) if (data.blocks[c.pageId] || (prevWs && !blocks[c.pageId])) delete comments[id];
  Object.assign(comments, data.comments);
  const sections = (await fetchSections(base)) ?? undefined;
  const newWs = { ...data.workspace, sections };
  const workspaces = prevWs ? s.workspaces.map((w) => (w.id === prevWs.id ? newWs : w)) : [...s.workspaces, newWs];
  useStore.setState({
    blocks,
    comments,
    workspaces,
    user: data.user ? { ...s.user, name: data.user.name, email: data.user.email } : s.user,
    syncVersion: s.syncVersion + 1,
  });
  switchWorkspace(data.workspace.id);
  return { blocks: Object.keys(data.blocks).length, files: fileIds.size, failedFiles: failed };
}
