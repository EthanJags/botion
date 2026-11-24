/** Database mutations. Everything goes through store transactions (undo/redo + sync). */
import { createPage, getBlock, moveBlocks, setText, transact, useStore } from '../../lib/store';
import type { Block, DbView, ID, PropDef, PropType, SelectOption, ViewType } from '../../lib/types';
import { makeProp, makeView, opt, randomColor, TITLE_PROP, VIEW_LABEL } from '../../lib/db';
import { defaultsFromFilters, displayText, makeCtx, optionById } from '../../lib/dbquery';
import { escapeHtml, uid } from '../../lib/utils';

const dbOf = (id: ID) => getBlock(id);

export function updateView(dbId: ID, viewId: ID, patch: Partial<DbView> & Record<string, any>, coalesce?: string) {
  transact(
    (tx) => {
      const db = tx.get(dbId);
      if (!db) return;
      const views = (db.props.views || []).map((v) => (v.id === viewId ? { ...v, ...patch } : v));
      tx.setProps(dbId, { views });
    },
    coalesce ? { coalesce } : {},
  );
}

export function setActiveView(dbId: ID, viewId: ID) {
  transact((tx) => tx.setProps(dbId, { activeView: viewId }), { history: false });
}

export function addView(dbId: ID, type: ViewType, name?: string): ID {
  const db = dbOf(dbId)!;
  const v = makeView(type, db.props.schema || {}, name || VIEW_LABEL[type]);
  transact((tx) => {
    const d = tx.get(dbId)!;
    tx.setProps(dbId, { views: [...(d.props.views || []), v], activeView: v.id });
  });
  return v.id;
}

export function duplicateView(dbId: ID, viewId: ID): ID {
  const nid = uid();
  transact((tx) => {
    const d = tx.get(dbId)!;
    const views = [...(d.props.views || [])];
    const i = views.findIndex((v) => v.id === viewId);
    if (i < 0) return;
    const copy: DbView = { ...structuredClone(views[i]), id: nid, name: views[i].name + ' (1)' };
    views.splice(i + 1, 0, copy);
    tx.setProps(dbId, { views, activeView: nid });
  });
  return nid;
}

export function deleteView(dbId: ID, viewId: ID) {
  transact((tx) => {
    const d = tx.get(dbId)!;
    const views = (d.props.views || []).filter((v) => v.id !== viewId);
    if (!views.length) return;
    tx.setProps(dbId, { views, activeView: d.props.activeView === viewId ? views[0].id : d.props.activeView });
  });
}

export function moveView(dbId: ID, viewId: ID, toIndex: number) {
  transact((tx) => {
    const d = tx.get(dbId)!;
    const views = [...(d.props.views || [])];
    const i = views.findIndex((v) => v.id === viewId);
    if (i < 0) return;
    const [v] = views.splice(i, 1);
    views.splice(Math.max(0, Math.min(toIndex, views.length)), 0, v);
    tx.setProps(dbId, { views });
  });
}

/** Change a view's layout, filling in sensible settings for the new type. */
export function changeViewType(dbId: ID, viewId: ID, type: ViewType) {
  const db = dbOf(dbId)!;
  const view = db.props.views?.find((v) => v.id === viewId);
  if (!view) return;
  const tpl = makeView(type, db.props.schema || {});
  const patch: Partial<DbView> = { type };
  if (type === 'board' && !view.groupBy) patch.groupBy = tpl.groupBy;
  if ((type === 'calendar' || type === 'timeline') && !view.dateProp) patch.dateProp = tpl.dateProp;
  if (type === 'gallery' && !view.cardCover) {
    patch.cardCover = 'content';
    patch.cardSize = 'medium';
  }
  if (view.name === VIEW_LABEL[view.type]) patch.name = VIEW_LABEL[type];
  updateView(dbId, viewId, patch);
}

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

export function schemaNeedsRepair(db: Block): boolean {
  const schema = db.props.schema;
  if (!schema) return false;
  return Object.entries(schema).some(([k, p]) => !p || p.id !== k);
}

/** Re-key the schema by PropDef.id (row values are stored under the PropDef id). */
export function repairSchema(dbId: ID) {
  transact(
    (tx) => {
      const d = tx.get(dbId);
      if (!d?.props.schema) return;
      const keyToId: Record<string, ID> = {};
      const schema: Record<ID, PropDef> = {};
      for (const [k, p] of Object.entries(d.props.schema)) {
        if (!p) continue;
        const id = p.id || k;
        keyToId[k] = id;
        schema[id] = { ...p, id };
      }
      const fix = (id: ID) => (schema[id] ? id : keyToId[id] ?? id);
      const order = (d.props.propOrder || Object.keys(schema)).map(fix).filter((id, i, a) => schema[id] && a.indexOf(id) === i);
      const views = (d.props.views || []).map((v) => ({
        ...v,
        hidden: v.hidden.map(fix),
        order: v.order?.map(fix),
        groupBy: v.groupBy && fix(v.groupBy),
        dateProp: v.dateProp && fix(v.dateProp),
        filters: v.filters.map((f) => ({ ...f, prop: fix(f.prop) })),
        sorts: v.sorts.map((x) => ({ ...x, prop: fix(x.prop) })),
      }));
      tx.setProps(dbId, { schema, propOrder: order, views });
    },
    { history: false },
  );
}

export function updateProp(dbId: ID, propId: ID, patch: Partial<PropDef>, coalesce?: string) {
  transact(
    (tx) => {
      const d = tx.get(dbId);
      const p = d?.props.schema?.[propId];
      if (!d || !p) return;
      tx.setProps(dbId, { schema: { ...d.props.schema, [propId]: { ...p, ...patch } } });
    },
    coalesce ? { coalesce } : {},
  );
}

/**
 * Add a property. `after`/`before` positions it relative to another property
 * (in schema order and in the given view's order).
 */
export function addProp(dbId: ID, type: PropType, opts: { name?: string; viewId?: ID; after?: ID; before?: ID } = {}): ID {
  const db = dbOf(dbId)!;
  const schema = db.props.schema || {};
  let name = opts.name || makeProp(type).name;
  const names = new Set(Object.values(schema).map((p) => p.name));
  if (names.has(name)) {
    let i = 1;
    while (names.has(`${name} ${i}`)) i++;
    name = `${name} ${i}`;
  }
  const p = makeProp(type, name);
  const insert = (list: ID[]) => {
    const out = list.filter((x) => x !== p.id);
    const ref = opts.after ?? opts.before;
    const i = ref ? out.indexOf(ref) : -1;
    if (i < 0) out.push(p.id);
    else out.splice(opts.after ? i + 1 : i, 0, p.id);
    return out;
  };
  transact((tx) => {
    const d = tx.get(dbId)!;
    const order = insert(d.props.propOrder || Object.keys(d.props.schema || {}));
    const views = (d.props.views || []).map((v) => {
      let nv = v;
      if (v.order?.length) nv = { ...nv, order: insert(v.order) };
      // new props are visible in the view where they were created, hidden on cards elsewhere
      if (v.id !== opts.viewId && v.type !== 'table') nv = { ...nv, hidden: [...nv.hidden, p.id] };
      return nv;
    });
    tx.setProps(dbId, { schema: { ...d.props.schema, [p.id]: p }, propOrder: order, views });
  });
  return p.id;
}

export function deleteProp(dbId: ID, propId: ID) {
  if (propId === TITLE_PROP) return;
  transact((tx) => {
    const d = tx.get(dbId)!;
    const schema = { ...d.props.schema };
    delete schema[propId];
    const views = (d.props.views || []).map((v) => ({
      ...v,
      filters: v.filters.filter((f) => f.prop !== propId),
      sorts: v.sorts.filter((s) => s.prop !== propId),
      hidden: v.hidden.filter((h) => h !== propId),
      order: v.order?.filter((o) => o !== propId),
      groupBy: v.groupBy === propId ? undefined : v.groupBy,
      dateProp: v.dateProp === propId ? undefined : v.dateProp,
    }));
    tx.setProps(dbId, { schema, propOrder: (d.props.propOrder || []).filter((x) => x !== propId), views });
  });
}

export function duplicateProp(dbId: ID, propId: ID, viewId?: ID): ID {
  const db = dbOf(dbId)!;
  const src = db.props.schema?.[propId];
  if (!src) return propId;
  const nid = addProp(dbId, src.type === 'title' ? 'text' : src.type, { name: src.name, after: propId, viewId });
  transact((tx) => {
    const d = tx.get(dbId)!;
    const p = d.props.schema![nid];
    const copy: PropDef = { ...structuredClone(src), id: nid, name: p.name, type: src.type === 'title' ? 'text' : src.type };
    tx.setProps(dbId, { schema: { ...d.props.schema, [nid]: copy } });
    for (const rid of d.children) {
      const r = tx.get(rid);
      if (!r) continue;
      const v = src.type === 'title' ? r.text.replace(/<[^>]+>/g, '') : r.props.values?.[propId];
      if (v === undefined) continue;
      tx.setProps(rid, { values: { ...r.props.values, [nid]: structuredClone(v) } });
    }
  });
  return nid;
}

export function changePropType(dbId: ID, propId: ID, type: PropType) {
  const db = dbOf(dbId)!;
  const p = db.props.schema?.[propId];
  if (!p || p.type === type || p.type === 'title') return;
  const rows = db.children.map((id) => getBlock(id)).filter(Boolean) as Block[];
  const ctx = makeCtx(db, rows, useStore.getState().blocks, useStore.getState().user.name);
  const selectLike = (t: PropType) => t === 'select' || t === 'multi_select' || t === 'status';
  const np: PropDef = { ...makeProp(type, p.name), id: p.id };
  if (selectLike(type) && selectLike(p.type) && p.options) {
    np.options = p.options.map((o) => {
      const { group, ...rest } = o;
      return type === 'status' ? { ...rest, group: group || 'todo' } : rest;
    });
  }
  // text -> select: create options from the distinct values
  const created = new Map<string, ID>();
  if (selectLike(type) && !selectLike(p.type)) {
    np.options = type === 'status' ? np.options || [] : [];
    for (const r of rows) {
      const parts = type === 'multi_select' ? displayText(r, p, ctx).split(',') : [displayText(r, p, ctx)];
      for (const raw of parts) {
        const name = raw.trim();
        if (!name || created.has(name)) continue;
        const existing = np.options!.find((o) => o.name === name);
        if (existing) created.set(name, existing.id);
        else {
          const o = opt(name, randomColor(), type === 'status' ? 'todo' : undefined);
          np.options!.push(o);
          created.set(name, o.id);
        }
      }
    }
  }
  transact((tx) => {
    const d = tx.get(dbId)!;
    const views = (d.props.views || []).map((v) => ({ ...v, filters: v.filters.filter((f) => f.prop !== propId) }));
    tx.setProps(dbId, { schema: { ...d.props.schema, [propId]: { ...np, formula: p.formula ?? np.formula } }, views });
    for (const r of rows) {
      const old = r.props.values?.[propId];
      let nv: any = undefined;
      if (selectLike(type) && selectLike(p.type)) {
        const ids: ID[] = Array.isArray(old) ? old : old ? [old] : [];
        nv = type === 'multi_select' ? ids : ids[0];
      } else if (selectLike(type)) {
        const text = displayText(r, p, ctx);
        const parts = type === 'multi_select' ? text.split(',').map((s) => s.trim()) : [text.trim()];
        const ids = parts.map((s) => created.get(s)).filter(Boolean) as ID[];
        nv = type === 'multi_select' ? ids : ids[0];
      } else if (type === 'text' || type === 'url' || type === 'email' || type === 'phone') {
        nv = displayText(r, p, ctx) || undefined;
      } else if (type === 'number') {
        const n = parseFloat(displayText(r, p, ctx).replace(/[^0-9.-]/g, ''));
        nv = isNaN(n) ? undefined : n;
      } else if (type === 'checkbox') {
        const t = displayText(r, p, ctx).toLowerCase();
        nv = !!old && t !== 'no' && t !== 'false' && t !== '0';
      } else if (type === 'person' && (p.type === 'created_by' || (Array.isArray(old) && old.includes('me')))) {
        nv = ['me'];
      } else if (type === 'date' && p.type !== 'date') {
        if (p.type === 'created_time' || p.type === 'last_edited_time') {
          const ts = p.type === 'created_time' ? r.createdAt : r.updatedAt;
          const dd = new Date(ts);
          nv = { start: `${dd.getFullYear()}-${String(dd.getMonth() + 1).padStart(2, '0')}-${String(dd.getDate()).padStart(2, '0')}` };
        }
      }
      const values = { ...(tx.get(r.id)!.props.values || {}) };
      if (nv === undefined) delete values[propId];
      else values[propId] = nv;
      tx.setProps(r.id, { values });
    }
  });
}

export function setPropOrder(dbId: ID, order: ID[]) {
  transact((tx) => tx.setProps(dbId, { propOrder: order }));
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export function addOption(dbId: ID, propId: ID, name: string, color?: string, group?: SelectOption['group']): SelectOption {
  const db = dbOf(dbId)!;
  const p = db.props.schema![propId];
  const o = opt(name, color || randomColor(), p.type === 'status' ? group || 'todo' : undefined);
  updateProp(dbId, propId, { options: [...(p.options || []), o] });
  return o;
}

export function updateOption(dbId: ID, propId: ID, optId: ID, patch: Partial<SelectOption>) {
  const p = dbOf(dbId)?.props.schema?.[propId];
  if (!p) return;
  updateProp(dbId, propId, { options: (p.options || []).map((o) => (o.id === optId ? { ...o, ...patch } : o)) }, patch.name !== undefined ? 'opt:' + optId : undefined);
}

export function deleteOption(dbId: ID, propId: ID, optId: ID) {
  transact((tx) => {
    const d = tx.get(dbId)!;
    const p = d.props.schema![propId];
    tx.setProps(dbId, { schema: { ...d.props.schema, [propId]: { ...p, options: (p.options || []).filter((o) => o.id !== optId) } } });
    for (const rid of d.children) {
      const r = tx.get(rid);
      const v = r?.props.values?.[propId];
      if (!r || v === undefined) continue;
      if (Array.isArray(v) && v.includes(optId)) tx.setProps(rid, { values: { ...r.props.values, [propId]: v.filter((x: ID) => x !== optId) } });
      else if (v === optId) {
        const values = { ...r.props.values };
        delete values[propId];
        tx.setProps(rid, { values });
      }
    }
  });
}

export function moveOption(dbId: ID, propId: ID, optId: ID, toIndex: number, group?: SelectOption['group']) {
  const p = dbOf(dbId)?.props.schema?.[propId];
  if (!p?.options) return;
  const opts = [...p.options];
  const i = opts.findIndex((o) => o.id === optId);
  if (i < 0) return;
  const [o] = opts.splice(i, 1);
  opts.splice(Math.max(0, Math.min(toIndex, opts.length)), 0, group ? { ...o, group } : o);
  updateProp(dbId, propId, { options: opts });
}

export { optionById };

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

export function setValue(rowId: ID, propId: ID, value: any, coalesce = false) {
  if (propId === TITLE_PROP) {
    setText(rowId, escapeHtml(String(value ?? '')));
    return;
  }
  transact(
    (tx) => {
      const r = tx.get(rowId);
      if (!r) return;
      const values = { ...(r.props.values || {}) };
      if (value === undefined || value === null) delete values[propId];
      else values[propId] = value;
      tx.setProps(rowId, { values });
    },
    coalesce ? { coalesce: `val:${rowId}:${propId}` } : {},
  );
}

export function createRow(dbId: ID, opts: { values?: Record<ID, any>; index?: number; title?: string; view?: DbView; afterId?: ID } = {}): ID {
  const db = dbOf(dbId)!;
  const values = { ...(opts.view ? defaultsFromFilters(opts.view, db.props.schema || {}) : {}), ...(opts.values || {}) };
  for (const k of Object.keys(values)) if (values[k] === undefined) delete values[k];
  let index = opts.index;
  if (opts.afterId) {
    const i = db.children.indexOf(opts.afterId);
    if (i >= 0) index = i + 1;
  }
  return createPage({ parent: dbId, index, title: opts.title ? escapeHtml(opts.title) : '', props: { values } });
}

/** Reorder rows: move `ids` so they sit before `beforeId` (or at the end if null). */
export function reorderRows(dbId: ID, ids: ID[], beforeId: ID | null) {
  const db = dbOf(dbId);
  if (!db) return;
  if (beforeId && ids.includes(beforeId)) return;
  const index = beforeId ? db.children.indexOf(beforeId) : db.children.length;
  moveBlocks(ids, dbId, index < 0 ? undefined : index);
}

/** Move a row to a new group (and position) in one undo step. */
export function moveRowToGroup(dbId: ID, rowId: ID, propId: ID | undefined, value: any, beforeId: ID | null | undefined) {
  transact((tx) => {
    if (propId) {
      const r = tx.get(rowId);
      if (r) {
        const values = { ...(r.props.values || {}) };
        if (value === undefined || value === null) delete values[propId];
        else values[propId] = value;
        tx.setProps(rowId, { values });
      }
    }
    if (beforeId !== undefined && beforeId !== rowId) {
      const d = tx.get(dbId)!;
      const ch = d.children.filter((c) => c !== rowId);
      const i = beforeId ? ch.indexOf(beforeId) : ch.length;
      ch.splice(i < 0 ? ch.length : i, 0, rowId);
      tx.set(dbId, { children: ch });
    }
  });
}
