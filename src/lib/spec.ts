import type { Block, BlockProps, BlockType, ID } from './types';
import { uid } from './utils';

/** Compact tree spec used by the seed data, templates and importers. */
export interface Spec {
  t: BlockType;
  x?: string; // text html
  p?: BlockProps;
  c?: Spec[]; // children (content blocks, or rows for databases)
  id?: ID;
}

export const S = (t: BlockType, x = '', p: BlockProps = {}, c: Spec[] = []): Spec => ({ t, x, p, c });

/** Turn a spec tree into blocks. Returns root id; blocks are added to `out`. */
export function materialize(spec: Spec, parent: ID | null, out: Record<ID, Block>, now = Date.now()): ID {
  const id = spec.id || uid();
  const block: Block = {
    id,
    type: spec.t,
    parent,
    children: [],
    text: spec.x || '',
    props: { ...(spec.p || {}) },
    createdAt: now,
    updatedAt: now,
  };
  out[id] = block;
  block.children = (spec.c || []).map((c) => materialize(c, id, out, now));
  return id;
}

export function materializeList(specs: Spec[], parent: ID | null): { blocks: Block[]; rootIds: ID[] } {
  const out: Record<ID, Block> = {};
  const rootIds = specs.map((s) => materialize(s, parent, out));
  return { blocks: Object.values(out), rootIds };
}
