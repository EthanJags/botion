// Tools an AI assistant can call through Botion's local MCP server (desktop app only).
// The main process receives the MCP request and asks this window to run the tool against the live workspace,
// so changes show up immediately and can be undone with ⌘Z like any other edit.
import type { Block, ID } from './types';
import {
  useStore, getBlock, pageTitle, pageAncestors, isTrashed, createPage, insertTree, updateBlock, updateProps,
  deleteBlocks, trashPage, restorePage, currentWorkspace,
} from './store';
import { plainText } from './utils';
import { pageToMarkdown } from './export';
import { parseMarkdown } from './importers';
import { materializeList } from './spec';

type Args = Record<string, unknown>;

const isPage = (b?: Block) => !!b && (b.type === 'page' || b.type === 'database');

function str(a: Args, key: string, required = false): string | undefined {
  const v = a[key];
  if (v === undefined || v === null || v === '') {
    if (required) throw new Error(`Missing "${key}"`);
    return undefined;
  }
  if (typeof v !== 'string') throw new Error(`"${key}" must be a string`);
  return v;
}

function page(a: Args, key = 'page_id'): Block {
  const id = str(a, key, true)!;
  const b = getBlock(id);
  if (!isPage(b) || isTrashed(id)) throw new Error(`No page with id ${id}. Use search_pages to find page ids.`);
  return b!;
}

const pathOf = (id: ID) => pageAncestors(id).filter((p) => isPage(p) && p.id !== id).map((p) => pageTitle(p)).join(' / ');

/** Markdown → blocks under `parent`. A leading "# Heading" stays as content (not taken as a title). */
function contentBlocks(md: string, parent: ID) {
  const { blocks } = parseMarkdown('---\ntitle: _\n---\n' + md);
  return materializeList(blocks, parent);
}

/** Every searchable page with its own text (not sub-pages'). */
function pageText(p: Block, blocks: Record<ID, Block>) {
  const parts: string[] = [];
  const visit = (id: ID, depth: number) => {
    const b = blocks[id];
    if (!b || b.trashed || depth > 6) return;
    if (b.text) parts.push(plainText(b.text));
    for (const c of b.children) if (!isPage(blocks[c])) visit(c, depth + 1);
  };
  for (const c of p.children) if (!isPage(blocks[c])) visit(c, 0);
  return parts.join(' ');
}

function summary(p: Block) {
  return { id: p.id, title: pageTitle(p), icon: p.props.icon && !String(p.props.icon).includes(':') ? p.props.icon : undefined, type: p.type, path: pathOf(p.id), updated: new Date(p.updatedAt).toISOString() };
}

const TOOLS: Record<string, (a: Args) => unknown> = {
  search_pages(a) {
    const q = (str(a, 'query') || '').toLowerCase().trim();
    const limit = Math.min(Math.max(Number(a.limit) || 20, 1), 100);
    const blocks = useStore.getState().blocks;
    const words = q.split(/\s+/).filter(Boolean);
    const hits: { p: Block; score: number; snippet?: string }[] = [];
    for (const p of Object.values(blocks)) {
      if (!isPage(p) || isTrashed(p.id, blocks)) continue;
      if (!words.length) {
        hits.push({ p, score: p.updatedAt });
        continue;
      }
      const title = pageTitle(p).toLowerCase();
      const text = pageText(p, blocks);
      const lower = text.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (title.includes(w)) score += 10;
        else if (lower.includes(w)) score += 1;
        else {
          score = 0;
          break;
        }
      }
      if (!score) continue;
      if (title === q) score += 50;
      const i = lower.indexOf(words[0]);
      hits.push({ p, score: score * 1e13 + p.updatedAt, snippet: i >= 0 ? text.slice(Math.max(0, i - 60), i + 140).trim() : undefined });
    }
    hits.sort((x, y) => y.score - x.score);
    return { pages: hits.slice(0, limit).map((h) => ({ ...summary(h.p), snippet: h.snippet })), total: hits.length };
  },

  get_page(a) {
    const p = page(a);
    const blocks = useStore.getState().blocks;
    const subpages = p.children.map((c) => blocks[c]).filter((c) => isPage(c) && !c!.trashed).map((c) => summary(c!));
    return { ...summary(p), markdown: pageToMarkdown(p.id), subpages };
  },

  create_page(a) {
    const title = str(a, 'title') || 'Untitled';
    const parentId = str(a, 'parent_page_id');
    if (parentId) page(a, 'parent_page_id');
    const id = createPage({ parent: parentId || null, title, icon: str(a, 'icon'), wsId: parentId ? undefined : currentWorkspace().id });
    const md = str(a, 'content_markdown');
    if (md) {
      const { blocks, rootIds } = contentBlocks(md, id);
      insertTree(blocks, rootIds, id);
    }
    return { ...summary(getBlock(id)!), link: `botion://page/${id}` };
  },

  append_to_page(a) {
    const p = page(a);
    const { blocks, rootIds } = contentBlocks(str(a, 'content_markdown', true)!, p.id);
    insertTree(blocks, rootIds, p.id);
    return { ok: true, page: summary(getBlock(p.id)!), blocks_added: rootIds.length };
  },

  replace_page_content(a) {
    const p = page(a);
    const md = str(a, 'content_markdown') || '';
    const blocks = useStore.getState().blocks;
    // sub-pages and databases stay; everything else is replaced
    const old = p.children.filter((c) => blocks[c] && !isPage(blocks[c]));
    if (old.length) deleteBlocks(old);
    if (md.trim()) {
      const { blocks: nb, rootIds } = contentBlocks(md, p.id);
      insertTree(nb, rootIds, p.id, 0);
    }
    return { ok: true, page: summary(getBlock(p.id)!) };
  },

  update_page(a) {
    const p = page(a);
    const title = str(a, 'title');
    const icon = a.icon === null ? null : str(a, 'icon');
    if (title !== undefined) updateBlock(p.id, { text: title });
    if (icon !== undefined) updateProps(p.id, { icon: icon || undefined });
    return { ok: true, page: summary(getBlock(p.id)!) };
  },

  trash_page(a) {
    const p = page(a);
    trashPage(p.id);
    return { ok: true, note: 'Moved to Trash. It can be restored from Trash in Botion (or with restore_page).' };
  },

  restore_page(a) {
    const id = str(a, 'page_id', true)!;
    if (!getBlock(id)) throw new Error(`No page with id ${id}`);
    restorePage(id);
    return { ok: true, page: summary(getBlock(id)!) };
  },
};

export function runAgentTool(name: string, args: Args): unknown {
  const fn = TOOLS[name];
  if (!fn) throw new Error(`Unknown tool ${name}`);
  return fn(args || {});
}
