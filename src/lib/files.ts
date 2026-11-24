import { createStore, get as idbGet, set as idbSet, del as idbDel, keys as idbKeys } from 'idb-keyval';
import { useEffect, useState } from 'react';
import type { FileMeta } from './types';
import { uid } from './utils';

/** Uploaded files live in IndexedDB as Blobs; blocks reference them by id ("file:<id>"). */
const fileStore = createStore('notion-clone-files', 'files');
const urlCache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

export async function saveFile(file: File | Blob, name?: string): Promise<FileMeta> {
  const meta: FileMeta = {
    id: uid(),
    name: name || (file as File).name || 'file',
    size: file.size,
    type: file.type || 'application/octet-stream',
    createdAt: Date.now(),
  };
  await idbSet(meta.id, { meta, blob: file }, fileStore);
  return meta;
}

export async function getFile(id: string): Promise<{ meta: FileMeta; blob: Blob } | undefined> {
  return idbGet(id, fileStore);
}

export async function deleteFile(id: string) {
  const u = urlCache.get(id);
  if (u) URL.revokeObjectURL(u);
  urlCache.delete(id);
  await idbDel(id, fileStore);
}

export async function listFiles(): Promise<string[]> {
  return (await idbKeys(fileStore)) as string[];
}

export function getFileUrl(id: string): Promise<string | null> {
  if (urlCache.has(id)) return Promise.resolve(urlCache.get(id)!);
  if (pending.has(id)) return pending.get(id)!;
  const p = getFile(id).then((f) => {
    pending.delete(id);
    if (!f) return null;
    const u = URL.createObjectURL(f.blob);
    urlCache.set(id, u);
    return u;
  });
  pending.set(id, p);
  return p;
}

/** Resolve a src that can be "file:<id>", a plain URL, or empty. */
export function useResolvedSrc(src?: string): string | undefined {
  const fileId = src?.startsWith('file:') ? src.slice(5) : undefined;
  const [url, setUrl] = useState<string | undefined>(fileId ? urlCache.get(fileId) : src);
  useEffect(() => {
    if (!src) return setUrl(undefined);
    if (!fileId) return setUrl(src);
    let alive = true;
    getFileUrl(fileId).then((u) => alive && setUrl(u || undefined));
    return () => {
      alive = false;
    };
  }, [src, fileId]);
  return url;
}

export function pickFiles(accept = '*/*', multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.onchange = () => resolve(Array.from(input.files || []));
    input.click();
  });
}

export function blockTypeForFile(f: { type: string; name: string }): 'image' | 'video' | 'audio' | 'pdf' | 'file' {
  if (f.type.startsWith('image/')) return 'image';
  if (f.type.startsWith('video/')) return 'video';
  if (f.type.startsWith('audio/')) return 'audio';
  if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) return 'pdf';
  return 'file';
}
