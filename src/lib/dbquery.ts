/**
 * Pure query helpers for databases: value extraction, filtering, sorting,
 * grouping and footer calculations.
 */
import type { Block, DateValue, DbFilter, DbView, ID, PropDef, PropType, SelectOption } from './types';
import { TITLE_PROP } from './db';
import { evaluateFormula, toText, type FValue } from './formula';
import { formatDate, parseISODate, plainText, toISODate } from './utils';

export interface QueryCtx {
  db: Block;
  schema: Record<ID, PropDef>;
  /** row id -> 1-based index by creation order (unique_id) */
  uniq: Map<ID, number>;
  /** all blocks (for relation titles); optional */
  blocks?: Record<ID, Block>;
  userName: string;
}

export function makeCtx(db: Block, rows: Block[], blocks?: Record<ID, Block>, userName = 'You'): QueryCtx {
  const sorted = [...rows].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const uniq = new Map<ID, number>();
  sorted.forEach((r, i) => uniq.set(r.id, i + 1));
  return { db, schema: db.props.schema || {}, uniq, blocks, userName };
}

/** Raw stored value for a property (computed for formula / system props). */
export function rawValue(row: Block, prop: PropDef, ctx: QueryCtx, depth = 0): any {
  switch (prop.type) {
    case 'title':
      return plainText(row.text);
    case 'created_time':
      return row.createdAt;
    case 'last_edited_time':
      return row.updatedAt;
    case 'created_by':
      return ['me'];
    case 'unique_id':
      return ctx.uniq.get(row.id) ?? null;
    case 'formula':
      return formulaValue(row, prop, ctx, depth);
    default:
      return row.props.values?.[prop.id];
  }
}

export function formulaValue(row: Block, prop: PropDef, ctx: QueryCtx, depth = 0): FValue {
  if (depth > 8) throw new Error('Circular formula');
  try {
    return evaluateFormula(prop.formula || '', {
      prop: (name) => {
        const p = Object.values(ctx.schema).find((x) => x.name === name) || Object.values(ctx.schema).find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!p) throw new Error(`Property "${name}" not found`);
        return formulaInput(row, p, ctx, depth + 1);
      },
    });
  } catch {
    return null;
  }
}

/** Convert a property value into the formula language's value types. */
export function formulaInput(row: Block, p: PropDef, ctx: QueryCtx, depth = 0): FValue {
  const v = rawValue(row, p, ctx, depth);
  switch (p.type) {
    case 'number':
      return typeof v === 'number' ? v : null;
    case 'checkbox':
      return !!v;
    case 'select':
    case 'status':
      return optionById(p, v)?.name ?? '';
    case 'multi_select':
      return (Array.isArray(v) ? v : []).map((id: ID) => optionById(p, id)?.name).filter(Boolean) as string[];
    case 'date': {
      const d = v as DateValue | undefined;
      return d?.start ? parseISODate(d.start) : null;
    }
    case 'created_time':
    case 'last_edited_time':
      return new Date(v);
    case 'person':
    case 'created_by':
      return Array.isArray(v) && v.length ? ctx.userName : '';
    case 'files':
      return (Array.isArray(v) ? v : []).map((f: any) => f.name || '');
    case 'relation':
      return (Array.isArray(v) ? v : []).map((id: ID) => plainText(ctx.blocks?.[id]?.text || '') || 'Untitled');
    case 'unique_id':
      return p.prefix ? `${p.prefix}-${v}` : v;
    case 'formula':
      return v as FValue;
    default:
      return v == null ? '' : String(v);
  }
}

export function optionById(p: PropDef, id: ID | undefined | null): SelectOption | undefined {
  if (!id) return undefined;
  return p.options?.find((o) => o.id === id);
}

export function isEmptyValue(v: any, prop: PropDef): boolean {
  if (v === null || v === undefined || v === '') return true;
  if (Array.isArray(v)) return v.length === 0;
  if (prop.type === 'checkbox') return !v;
  if (prop.type === 'select' || prop.type === 'status') return !optionById(prop, v);
  if (prop.type === 'date') return !(v as DateValue).start;
  return false;
}

const NUMBER_FORMATS: Record<string, Intl.NumberFormatOptions & { suffix?: string }> = {
  number: { maximumFractionDigits: 8, useGrouping: false },
  comma: { maximumFractionDigits: 8 },
  percent: { style: 'percent', maximumFractionDigits: 6 },
  dollar: { style: 'currency', currency: 'USD' },
  euro: { style: 'currency', currency: 'EUR' },
  pound: { style: 'currency', currency: 'GBP' },
  yen: { style: 'currency', currency: 'JPY' },
};

export const NUMBER_FORMAT_LABEL: Record<string, string> = {
  number: 'Number',
  comma: 'Number with commas',
  percent: 'Percent',
  dollar: 'US dollar',
  euro: 'Euro',
  pound: 'Pound',
  yen: 'Yen',
};

export function formatNumber(n: number | null | undefined, fmt: PropDef['numberFormat'] = 'number'): string {
  if (n === null || n === undefined || (typeof n === 'number' && isNaN(n))) return '';
  try {
    return new Intl.NumberFormat(undefined, NUMBER_FORMATS[fmt || 'number']).format(fmt === 'percent' ? n / 100 : n);
  } catch {
    return String(n);
  }
}

export function formatDateValue(d: DateValue | undefined, prop?: PropDef): string {
  if (!d?.start) return '';
  const style = prop?.dateFormat || 'full';
  const s = formatDate(d.start, style);
  return d.end ? `${s} → ${formatDate(d.end, style)}` : s;
}

export function formatTimestamp(ts: number, prop?: PropDef): string {
  const d = new Date(ts);
  const iso = toISODate(d) + 'T' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  return formatDate(iso, prop?.dateFormat || 'full');
}

export function uniqueIdText(n: number | null, prop: PropDef) {
  if (n == null) return '';
  return prop.prefix ? `${prop.prefix}-${n}` : String(n);
}

/** Human readable text for a value (search, sort fallback, unique calc, CSV). */
export function displayText(row: Block, prop: PropDef, ctx: QueryCtx): string {
  const v = rawValue(row, prop, ctx);
  switch (prop.type) {
    case 'number':
      return formatNumber(v, prop.numberFormat);
    case 'select':
    case 'status':
      return optionById(prop, v)?.name ?? '';
    case 'multi_select':
      return (Array.isArray(v) ? v : []).map((id: ID) => optionById(prop, id)?.name).filter(Boolean).join(', ');
    case 'date':
      return formatDateValue(v, prop);
    case 'created_time':
    case 'last_edited_time':
      return formatTimestamp(v, prop);
    case 'checkbox':
      return v ? 'Yes' : 'No';
    case 'person':
    case 'created_by':
      return Array.isArray(v) && v.length ? ctx.userName : '';
    case 'files':
      return (Array.isArray(v) ? v : []).map((f: any) => f.name).join(', ');
    case 'relation':
      return (Array.isArray(v) ? v : []).map((id: ID) => plainText(ctx.blocks?.[id]?.text || '') || 'Untitled').join(', ');
    case 'unique_id':
      return uniqueIdText(v, prop);
    case 'formula':
      return toText(v);
    default:
      return v == null ? '' : String(v);
  }
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export interface FilterOp {
  op: string;
  label: string;
  /** what kind of value input the op needs */
  input: 'none' | 'text' | 'number' | 'options' | 'date' | 'checkbox' | 'person';
}

const TEXT_OPS: FilterOp[] = [
  { op: 'is', label: 'Is', input: 'text' },
  { op: 'is_not', label: 'Is not', input: 'text' },
  { op: 'contains', label: 'Contains', input: 'text' },
  { op: 'not_contains', label: 'Does not contain', input: 'text' },
  { op: 'starts_with', label: 'Starts with', input: 'text' },
  { op: 'ends_with', label: 'Ends with', input: 'text' },
  { op: 'empty', label: 'Is empty', input: 'none' },
  { op: 'not_empty', label: 'Is not empty', input: 'none' },
];
const NUMBER_OPS: FilterOp[] = [
  { op: 'eq', label: '=', input: 'number' },
  { op: 'neq', label: '≠', input: 'number' },
  { op: 'gt', label: '>', input: 'number' },
  { op: 'lt', label: '<', input: 'number' },
  { op: 'gte', label: '≥', input: 'number' },
  { op: 'lte', label: '≤', input: 'number' },
  { op: 'empty', label: 'Is empty', input: 'none' },
  { op: 'not_empty', label: 'Is not empty', input: 'none' },
];
const SELECT_OPS: FilterOp[] = [
  { op: 'is', label: 'Is', input: 'options' },
  { op: 'is_not', label: 'Is not', input: 'options' },
  { op: 'empty', label: 'Is empty', input: 'none' },
  { op: 'not_empty', label: 'Is not empty', input: 'none' },
];
const MULTI_OPS: FilterOp[] = [
  { op: 'contains', label: 'Contains', input: 'options' },
  { op: 'not_contains', label: 'Does not contain', input: 'options' },
  { op: 'empty', label: 'Is empty', input: 'none' },
  { op: 'not_empty', label: 'Is not empty', input: 'none' },
];
const DATE_OPS: FilterOp[] = [
  { op: 'is', label: 'Is', input: 'date' },
  { op: 'before', label: 'Is before', input: 'date' },
  { op: 'after', label: 'Is after', input: 'date' },
  { op: 'on_or_before', label: 'Is on or before', input: 'date' },
  { op: 'on_or_after', label: 'Is on or after', input: 'date' },
  { op: 'past_week', label: 'Is within past week', input: 'none' },
  { op: 'next_week', label: 'Is within next week', input: 'none' },
  { op: 'past_month', label: 'Is within past month', input: 'none' },
  { op: 'next_month', label: 'Is within next month', input: 'none' },
  { op: 'empty', label: 'Is empty', input: 'none' },
  { op: 'not_empty', label: 'Is not empty', input: 'none' },
];
const CHECKBOX_OPS: FilterOp[] = [
  { op: 'is', label: 'Is', input: 'checkbox' },
  { op: 'is_not', label: 'Is not', input: 'checkbox' },
];
const PERSON_OPS: FilterOp[] = [
  { op: 'contains', label: 'Contains', input: 'person' },
  { op: 'not_contains', label: 'Does not contain', input: 'person' },
  { op: 'empty', label: 'Is empty', input: 'none' },
  { op: 'not_empty', label: 'Is not empty', input: 'none' },
];
const EMPTY_OPS: FilterOp[] = [
  { op: 'empty', label: 'Is empty', input: 'none' },
  { op: 'not_empty', label: 'Is not empty', input: 'none' },
];

export function filterOps(type: PropType): FilterOp[] {
  switch (type) {
    case 'number':
    case 'unique_id':
      return NUMBER_OPS;
    case 'select':
    case 'status':
      return SELECT_OPS;
    case 'multi_select':
      return MULTI_OPS;
    case 'date':
    case 'created_time':
    case 'last_edited_time':
      return DATE_OPS;
    case 'checkbox':
      return CHECKBOX_OPS;
    case 'person':
    case 'created_by':
      return PERSON_OPS;
    case 'files':
    case 'relation':
      return EMPTY_OPS;
    default:
      return TEXT_OPS;
  }
}

export function defaultFilter(prop: PropDef): { op: string; value?: any } {
  const ops = filterOps(prop.type);
  if (prop.type === 'checkbox') return { op: 'is', value: true };
  return { op: ops[0].op, value: ops[0].input === 'options' || ops[0].input === 'person' ? [] : undefined };
}

export function filterLabel(f: DbFilter, prop: PropDef): string {
  const op = filterOps(prop.type).find((o) => o.op === f.op);
  if (!op) return prop.name;
  if (op.input === 'none') return `${prop.name}: ${op.label}`;
  const v = f.value;
  let vs = '';
  if (op.input === 'options') vs = (Array.isArray(v) ? v : []).map((id: ID) => optionById(prop, id)?.name).filter(Boolean).join(', ');
  else if (op.input === 'checkbox') vs = v ? 'Checked' : 'Unchecked';
  else if (op.input === 'person') vs = Array.isArray(v) && v.length ? 'Me' : '';
  else if (op.input === 'date') vs = v ? formatDate(v, 'full') : '';
  else vs = v == null ? '' : String(v);
  if (!vs) return prop.name;
  const prefix = op.op === 'is' || op.op === 'contains' ? '' : op.label.toLowerCase() + ' ';
  return `${prop.name}: ${prefix}${vs}`;
}

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x.getTime();
}

function dateOf(row: Block, prop: PropDef, ctx: QueryCtx): { s: number; e: number } | null {
  const v = rawValue(row, prop, ctx);
  if (prop.type === 'created_time' || prop.type === 'last_edited_time') return { s: startOfDay(new Date(v)), e: startOfDay(new Date(v)) };
  if (prop.type === 'formula') {
    if (v instanceof Date) return { s: startOfDay(v), e: startOfDay(v) };
    return null;
  }
  const d = v as DateValue | undefined;
  if (!d?.start) return null;
  const s = startOfDay(parseISODate(d.start));
  return { s, e: d.end ? startOfDay(parseISODate(d.end)) : s };
}

/** Is a filter fully specified (otherwise it is ignored, like Notion)? */
export function filterActive(f: DbFilter, prop: PropDef): boolean {
  const op = filterOps(prop.type).find((o) => o.op === f.op);
  if (!op) return false;
  if (op.input === 'none' || op.input === 'checkbox') return true;
  if (op.input === 'options' || op.input === 'person') return Array.isArray(f.value) && f.value.length > 0;
  return f.value !== undefined && f.value !== null && f.value !== '';
}

export function matchFilter(row: Block, f: DbFilter, ctx: QueryCtx): boolean {
  const prop = ctx.schema[f.prop];
  if (!prop || !filterActive(f, prop)) return true;
  const raw = rawValue(row, prop, ctx);
  const empty = prop.type === 'formula' ? toText(raw) === '' : isEmptyValue(raw, prop);
  if (f.op === 'empty') return empty;
  if (f.op === 'not_empty') return !empty;
  const ops = filterOps(prop.type);
  const input = ops.find((o) => o.op === f.op)?.input;

  if (input === 'number') {
    const n = typeof raw === 'number' ? raw : parseFloat(String(raw ?? ''));
    const x = parseFloat(f.value);
    if (isNaN(n)) return f.op === 'neq';
    switch (f.op) {
      case 'eq':
        return n === x;
      case 'neq':
        return n !== x;
      case 'gt':
        return n > x;
      case 'lt':
        return n < x;
      case 'gte':
        return n >= x;
      case 'lte':
        return n <= x;
    }
    return true;
  }
  if (input === 'checkbox') {
    const want = !!f.value;
    return f.op === 'is' ? !!raw === want : !!raw !== want;
  }
  if (input === 'options') {
    const want: ID[] = f.value || [];
    const have: ID[] = prop.type === 'multi_select' ? (Array.isArray(raw) ? raw : []) : raw ? [raw] : [];
    const any = want.some((w) => have.includes(w));
    if (f.op === 'is' || f.op === 'contains') return any;
    return !any;
  }
  if (input === 'person') {
    const has = Array.isArray(raw) && raw.length > 0;
    return f.op === 'contains' ? has : !has;
  }
  if (input === 'date' || prop.type === 'date' || prop.type === 'created_time' || prop.type === 'last_edited_time') {
    const d = dateOf(row, prop, ctx);
    const today = startOfDay(new Date());
    const DAY = 86400000;
    if (f.op === 'past_week') return !!d && d.e >= today - 7 * DAY && d.s <= today;
    if (f.op === 'next_week') return !!d && d.s <= today + 7 * DAY && d.e >= today;
    if (f.op === 'past_month') return !!d && d.e >= today - 30 * DAY && d.s <= today;
    if (f.op === 'next_month') return !!d && d.s <= today + 30 * DAY && d.e >= today;
    if (!d) return false;
    const x = startOfDay(parseISODate(String(f.value)));
    switch (f.op) {
      case 'is':
        return d.s <= x && x <= d.e;
      case 'before':
        return d.s < x;
      case 'after':
        return d.s > x;
      case 'on_or_before':
        return d.s <= x;
      case 'on_or_after':
        return d.s >= x;
    }
    return true;
  }
  // text
  const t = displayText(row, prop, ctx).toLowerCase();
  const q = String(f.value ?? '').toLowerCase();
  switch (f.op) {
    case 'is':
      return t === q;
    case 'is_not':
      return t !== q;
    case 'contains':
      return t.includes(q);
    case 'not_contains':
      return !t.includes(q);
    case 'starts_with':
      return t.startsWith(q);
    case 'ends_with':
      return t.endsWith(q);
  }
  return true;
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

function sortValue(row: Block, prop: PropDef, ctx: QueryCtx): number | string | null {
  const v = rawValue(row, prop, ctx);
  switch (prop.type) {
    case 'number':
    case 'unique_id':
      return typeof v === 'number' ? v : null;
    case 'checkbox':
      return v ? 1 : 0;
    case 'select':
    case 'status': {
      const i = prop.options?.findIndex((o) => o.id === v) ?? -1;
      return i < 0 ? null : i;
    }
    case 'multi_select': {
      const first = Array.isArray(v) ? v[0] : undefined;
      const i = prop.options?.findIndex((o) => o.id === first) ?? -1;
      return i < 0 ? null : i;
    }
    case 'date': {
      const d = v as DateValue | undefined;
      return d?.start ? parseISODate(d.start).getTime() : null;
    }
    case 'created_time':
    case 'last_edited_time':
      return v;
    case 'formula':
      if (typeof v === 'number') return v;
      if (v instanceof Date) return v.getTime();
      if (typeof v === 'boolean') return v ? 1 : 0;
      return toText(v) || null;
    default: {
      const s = displayText(row, prop, ctx);
      return s ? s.toLowerCase() : null;
    }
  }
}

export function sortRows(rows: Block[], view: DbView, ctx: QueryCtx): Block[] {
  const sorts = view.sorts.filter((s) => ctx.schema[s.prop]);
  if (!sorts.length) return rows;
  const keyed = rows.map((r, i) => ({ r, i, k: sorts.map((s) => sortValue(r, ctx.schema[s.prop], ctx)) }));
  keyed.sort((a, b) => {
    for (let j = 0; j < sorts.length; j++) {
      const x = a.k[j];
      const y = b.k[j];
      if (x === y) continue;
      // empties always last
      if (x === null) return 1;
      if (y === null) return -1;
      let c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      if (sorts[j].dir === 'desc') c = -c;
      if (c) return c;
    }
    return a.i - b.i;
  });
  return keyed.map((k) => k.r);
}

// ---------------------------------------------------------------------------
// getRows
// ---------------------------------------------------------------------------

/**
 * Rows of a database for a view: filtered (view.filters, AND), searched (title + text values),
 * and sorted (view.sorts, defaulting to the manual `children` order).
 */
export function getRows(db: Block, view: DbView, blocks: Record<ID, Block>, search = '', ctx?: QueryCtx): Block[] {
  const all: Block[] = [];
  for (const id of db.children) {
    const b = blocks[id];
    if (b && !b.trashed && b.type === 'page') all.push(b);
  }
  const c = ctx || makeCtx(db, all, blocks);
  let rows = all;
  if (view.filters.length) rows = rows.filter((r) => view.filters.every((f) => matchFilter(r, f, c)));
  const q = search.trim().toLowerCase();
  if (q) {
    const props = Object.values(c.schema).filter((p) => p.type !== 'title');
    rows = rows.filter((r) => {
      if (plainText(r.text).toLowerCase().includes(q)) return true;
      return props.some((p) => displayText(r, p, c).toLowerCase().includes(q));
    });
  }
  return sortRows(rows, view, c);
}

/** Values a new row created in a view should get so that it matches the view's filters. */
export function defaultsFromFilters(view: DbView, schema: Record<ID, PropDef>): Record<ID, any> {
  const out: Record<ID, any> = {};
  for (const f of view.filters) {
    const p = schema[f.prop];
    if (!p || !filterActive(f, p)) continue;
    if ((p.type === 'select' || p.type === 'status') && f.op === 'is') out[p.id] = f.value[0];
    else if (p.type === 'multi_select' && f.op === 'contains') out[p.id] = [...f.value];
    else if (p.type === 'checkbox') out[p.id] = f.op === 'is' ? !!f.value : !f.value;
    else if (p.type === 'person' && f.op === 'contains') out[p.id] = ['me'];
    else if ((p.type === 'text' || p.type === 'url' || p.type === 'email' || p.type === 'phone') && (f.op === 'is' || f.op === 'contains' || f.op === 'starts_with'))
      out[p.id] = String(f.value);
    else if (p.type === 'number' && (f.op === 'eq' || f.op === 'gte' || f.op === 'lte')) out[p.id] = parseFloat(f.value);
    else if (p.type === 'date' && (f.op === 'is' || f.op === 'on_or_after' || f.op === 'on_or_before')) out[p.id] = { start: f.value };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

export const GROUPABLE: PropType[] = ['status', 'select', 'multi_select', 'person', 'checkbox', 'created_by'];

export interface Group {
  /** option id, 'none' for empty, 'true'/'false' for checkbox, 'me' for person */
  id: string;
  label: string;
  color: string;
  option?: SelectOption;
  rows: Block[];
}

export const NO_GROUP = '__none__';

/** Which group ids a row belongs to (multi-select rows can be in several). */
export function rowGroupIds(row: Block, prop: PropDef, ctx: QueryCtx): string[] {
  const v = rawValue(row, prop, ctx);
  switch (prop.type) {
    case 'select':
    case 'status':
      return optionById(prop, v) ? [v] : [NO_GROUP];
    case 'multi_select': {
      const ids = (Array.isArray(v) ? v : []).filter((id: ID) => optionById(prop, id));
      return ids.length ? ids : [NO_GROUP];
    }
    case 'checkbox':
      return [v ? 'true' : 'false'];
    case 'person':
    case 'created_by':
      return Array.isArray(v) && v.length ? ['me'] : [NO_GROUP];
  }
  return [NO_GROUP];
}

export function getGroups(db: Block, view: DbView, rows: Block[], ctx: QueryCtx): Group[] | null {
  const prop = view.groupBy ? ctx.schema[view.groupBy] : undefined;
  if (!prop || !GROUPABLE.includes(prop.type)) return null;
  const groups: Group[] = [];
  if (prop.type === 'checkbox') {
    groups.push({ id: 'true', label: 'Checked', color: 'default', rows: [] }, { id: 'false', label: 'Unchecked', color: 'default', rows: [] });
  } else if (prop.type === 'person' || prop.type === 'created_by') {
    groups.push({ id: NO_GROUP, label: `No ${prop.name}`, color: 'default', rows: [] }, { id: 'me', label: ctx.userName, color: 'default', rows: [] });
  } else {
    groups.push({ id: NO_GROUP, label: `No ${prop.name}`, color: 'default', rows: [] });
    for (const o of prop.options || []) groups.push({ id: o.id, label: o.name, color: o.color, option: o, rows: [] });
  }
  const byId = new Map(groups.map((g) => [g.id, g]));
  for (const r of rows) for (const gid of rowGroupIds(r, prop, ctx)) byId.get(gid)?.rows.push(r);
  return groups;
}

/** New value for a row moved from one group to another. */
export function valueForGroupMove(row: Block, prop: PropDef, fromGroup: string | null, toGroup: string, ctx: QueryCtx): any {
  const v = rawValue(row, prop, ctx);
  switch (prop.type) {
    case 'select':
    case 'status':
      return toGroup === NO_GROUP ? null : toGroup;
    case 'multi_select': {
      let ids: ID[] = Array.isArray(v) ? [...v] : [];
      if (fromGroup && fromGroup !== NO_GROUP) ids = ids.filter((x) => x !== fromGroup);
      if (toGroup === NO_GROUP) return fromGroup ? ids : [];
      if (!ids.includes(toGroup)) ids.push(toGroup);
      return ids;
    }
    case 'checkbox':
      return toGroup === 'true';
    case 'person':
      return toGroup === 'me' ? ['me'] : [];
  }
  return v;
}

/** Initial value for a row created inside a group. */
export function valueForGroup(prop: PropDef, group: string): any {
  switch (prop.type) {
    case 'select':
    case 'status':
      return group === NO_GROUP ? undefined : group;
    case 'multi_select':
      return group === NO_GROUP ? [] : [group];
    case 'checkbox':
      return group === 'true';
    case 'person':
      return group === 'me' ? ['me'] : [];
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Calculations
// ---------------------------------------------------------------------------

export interface CalcDef {
  id: string;
  label: string;
  short: string;
  section?: string;
}

const C = (id: string, label: string, short: string, section: string): CalcDef => ({ id, label, short, section });

const BASE_CALCS: CalcDef[] = [
  C('count_all', 'Count all', 'Count', 'Count'),
  C('count_values', 'Count values', 'Values', 'Count'),
  C('count_unique', 'Count unique values', 'Unique', 'Count'),
  C('count_empty', 'Count empty', 'Empty', 'Count'),
  C('count_not_empty', 'Count not empty', 'Not empty', 'Count'),
  C('percent_empty', 'Percent empty', 'Empty', 'Percent'),
  C('percent_not_empty', 'Percent not empty', 'Not empty', 'Percent'),
];
const NUMBER_CALCS: CalcDef[] = [
  C('sum', 'Sum', 'Sum', 'More options'),
  C('average', 'Average', 'Average', 'More options'),
  C('median', 'Median', 'Median', 'More options'),
  C('min', 'Min', 'Min', 'More options'),
  C('max', 'Max', 'Max', 'More options'),
  C('range', 'Range', 'Range', 'More options'),
];
const DATE_CALCS: CalcDef[] = [
  C('earliest', 'Earliest date', 'Earliest', 'Date'),
  C('latest', 'Latest date', 'Latest', 'Date'),
  C('date_range', 'Date range', 'Range', 'Date'),
];
const CHECK_CALCS: CalcDef[] = [
  C('count_all', 'Count all', 'Count', 'Count'),
  C('checked', 'Checked', 'Checked', 'Count'),
  C('unchecked', 'Unchecked', 'Unchecked', 'Count'),
  C('percent_checked', 'Percent checked', 'Checked', 'Percent'),
  C('percent_unchecked', 'Percent unchecked', 'Unchecked', 'Percent'),
];

export function calcsFor(type: PropType): CalcDef[] {
  if (type === 'checkbox') return CHECK_CALCS;
  if (type === 'number' || type === 'formula' || type === 'unique_id') return [...BASE_CALCS, ...NUMBER_CALCS];
  if (type === 'date' || type === 'created_time' || type === 'last_edited_time') return [...BASE_CALCS, ...DATE_CALCS];
  return BASE_CALCS;
}

export function calcDef(id: string, type: PropType): CalcDef | undefined {
  return calcsFor(type).find((c) => c.id === id);
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 1000) / 10}%` : '0%');

export function calculate(calc: string, prop: PropDef, rows: Block[], ctx: QueryCtx): string {
  const raws = rows.map((r) => rawValue(r, prop, ctx));
  const emptyFlags = raws.map((v) => (prop.type === 'formula' ? toText(v) === '' : isEmptyValue(v, prop)));
  const nEmpty = emptyFlags.filter(Boolean).length;
  const total = rows.length;
  switch (calc) {
    case 'count_all':
      return String(total);
    case 'count_values':
      return String(
        raws.reduce((s, v, i) => s + (emptyFlags[i] ? 0 : Array.isArray(v) && prop.type !== 'date' ? v.length : 1), 0),
      );
    case 'count_unique': {
      const set = new Set<string>();
      raws.forEach((v, i) => {
        if (emptyFlags[i]) return;
        if (Array.isArray(v) && prop.type !== 'files') v.forEach((x) => set.add(String(x)));
        else set.add(displayText(rows[i], prop, ctx));
      });
      return String(set.size);
    }
    case 'count_empty':
      return String(nEmpty);
    case 'count_not_empty':
      return String(total - nEmpty);
    case 'percent_empty':
      return pct(nEmpty, total);
    case 'percent_not_empty':
      return pct(total - nEmpty, total);
    case 'checked':
      return String(raws.filter(Boolean).length);
    case 'unchecked':
      return String(raws.filter((v) => !v).length);
    case 'percent_checked':
      return pct(raws.filter(Boolean).length, total);
    case 'percent_unchecked':
      return pct(raws.filter((v) => !v).length, total);
  }
  if (['sum', 'average', 'median', 'min', 'max', 'range'].includes(calc)) {
    const nums = raws.map((v) => (typeof v === 'number' ? v : parseFloat(v))).filter((n) => typeof n === 'number' && !isNaN(n));
    if (!nums.length) return '';
    let r = 0;
    if (calc === 'sum') r = nums.reduce((s, n) => s + n, 0);
    if (calc === 'average') r = nums.reduce((s, n) => s + n, 0) / nums.length;
    if (calc === 'median') r = median(nums);
    if (calc === 'min') r = Math.min(...nums);
    if (calc === 'max') r = Math.max(...nums);
    if (calc === 'range') r = Math.max(...nums) - Math.min(...nums);
    r = Math.round(r * 100) / 100;
    return prop.type === 'number' ? formatNumber(r, prop.numberFormat) : String(r);
  }
  if (calc === 'earliest' || calc === 'latest' || calc === 'date_range') {
    const ts = rows
      .map((r) => dateOf(r, prop, ctx))
      .filter(Boolean)
      .flatMap((d) => [d!.s, d!.e]);
    if (!ts.length) return '';
    const lo = Math.min(...ts);
    const hi = Math.max(...ts);
    if (calc === 'earliest') return formatDate(toISODate(new Date(lo)), 'full');
    if (calc === 'latest') return formatDate(toISODate(new Date(hi)), 'full');
    const days = Math.round((hi - lo) / 86400000);
    return days >= 60 ? `${Math.round(days / 30)} months` : `${days} day${days === 1 ? '' : 's'}`;
  }
  return '';
}

// ---------------------------------------------------------------------------
// View helpers
// ---------------------------------------------------------------------------

/** Property ids in display order for a view (view.order override, then schema propOrder). */
export function viewPropOrder(db: Block, view: DbView): ID[] {
  const schema = db.props.schema || {};
  const base = (db.props.propOrder || Object.keys(schema)).filter((id) => schema[id]);
  for (const id of Object.keys(schema)) if (!base.includes(id)) base.push(id);
  if (!view.order?.length) {
    // title first
    return [TITLE_PROP, ...base.filter((id) => id !== TITLE_PROP)].filter((id) => schema[id]);
  }
  const out = view.order.filter((id) => schema[id]);
  for (const id of base) if (!out.includes(id)) out.push(id);
  return out;
}

export function visibleProps(db: Block, view: DbView): PropDef[] {
  const schema = db.props.schema || {};
  return viewPropOrder(db, view)
    .filter((id) => !view.hidden.includes(id) || (view.type === 'table' && id === TITLE_PROP))
    .map((id) => schema[id]);
}
