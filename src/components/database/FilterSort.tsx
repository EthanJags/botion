import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, GripVertical, MoreHorizontal, Plus, Trash2, X } from 'lucide-react';
import { Popover, type Anchor } from '../ui/Popover';
import { Menu } from '../ui/Menu';
import type { Block, DbFilter, DbSort, DbView, ID, PropDef } from '../../lib/types';
import { cx, fuzzyMatch, parseISODate } from '../../lib/utils';
import { defaultFilter, filterActive, filterLabel, filterOps, viewPropOrder } from '../../lib/dbquery';
import { uid } from '../../lib/utils';
import { PropIcon } from './icons';
import { MonthGrid, OptionTag, UserChip } from './editors';
import { updateView } from './actions';
import { AutoFocusInput, useFocusMenuSearch } from './hooks';

export function PropertyPicker({
  db,
  anchor,
  onClose,
  onPick,
  exclude = [],
  placeholder = 'Filter by…',
  view,
}: {
  db: Block;
  anchor: Anchor;
  onClose: () => void;
  onPick: (p: PropDef) => void;
  exclude?: ID[];
  placeholder?: string;
  view?: DbView;
}) {
  useFocusMenuSearch();
  const schema = db.props.schema || {};
  const order = view ? viewPropOrder(db, view) : db.props.propOrder || Object.keys(schema);
  const props = order.map((id) => schema[id]).filter((p) => p && !exclude.includes(p.id));
  return (
    <Menu
      anchor={anchor}
      onClose={onClose}
      search
      placeholder={placeholder}
      items={props.map((p) => ({ label: p.name, icon: <PropIcon type={p.type} size={16} className="" />, onClick: () => onPick(p) }))}
    />
  );
}

export function newFilter(prop: PropDef): DbFilter {
  return { id: uid(), prop: prop.id, ...defaultFilter(prop) };
}

// ---------------------------------------------------------------------------

function OptionChecklist({ prop, value, onChange }: { prop: PropDef; value: ID[]; onChange: (v: ID[]) => void }) {
  const [q, setQ] = useState('');
  const opts = (prop.options || []).filter((o) => fuzzyMatch(q, o.name));
  return (
    <div className="db-filter-options">
      <AutoFocusInput className="input"  placeholder="Search for an option…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="db-filter-option-list">
        {opts.map((o) => {
          const on = value.includes(o.id);
          return (
            <div key={o.id} className="db-opt-row" onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])}>
              <span className={cx('db-checkbox', on && 'checked')}>{on && <Check size={12} strokeWidth={3} />}</span>
              <OptionTag option={o} status={prop.type === 'status'} />
            </div>
          );
        })}
        {!opts.length && <div className="db-empty-note">No options</div>}
      </div>
    </div>
  );
}

export function FilterEditor({ db, view, filter, anchor, onClose }: { db: Block; view: DbView; filter: DbFilter; anchor: Anchor; onClose: () => void }) {
  const prop = db.props.schema?.[filter.prop];
  const [opMenu, setOpMenu] = useState<HTMLElement | null>(null);
  const [more, setMore] = useState<HTMLElement | null>(null);
  const [month, setMonth] = useState(() => (filter.value && typeof filter.value === 'string' ? parseISODate(filter.value) : new Date()));
  if (!prop) return null;
  const ops = filterOps(prop.type);
  const op = ops.find((o) => o.op === filter.op) || ops[0];
  const patch = (p: Partial<DbFilter>, coalesce?: boolean) =>
    updateView(db.id, view.id, { filters: view.filters.map((f) => (f.id === filter.id ? { ...f, ...p } : f)) }, coalesce ? 'filter:' + filter.id : undefined);
  const remove = () => {
    updateView(db.id, view.id, { filters: view.filters.filter((f) => f.id !== filter.id) });
    onClose();
  };

  let input: React.ReactNode = null;
  switch (op.input) {
    case 'text':
      input = <AutoFocusInput className="input"  placeholder="Type a value…" value={filter.value ?? ''} onChange={(e) => patch({ value: e.target.value }, true)} onKeyDown={(e) => e.key === 'Enter' && onClose()} />;
      break;
    case 'number':
      input = <AutoFocusInput className="input"  type="number" placeholder="Type a value…" value={filter.value ?? ''} onChange={(e) => patch({ value: e.target.value }, true)} onKeyDown={(e) => e.key === 'Enter' && onClose()} />;
      break;
    case 'options':
      input = <OptionChecklist prop={prop} value={Array.isArray(filter.value) ? filter.value : []} onChange={(v) => patch({ value: v })} />;
      break;
    case 'checkbox':
      input = (
        <div className="db-filter-seg">
          <button className={cx('btn btn-sm', filter.value && 'active')} onClick={() => patch({ value: true })}>
            Checked
          </button>
          <button className={cx('btn btn-sm', !filter.value && 'active')} onClick={() => patch({ value: false })}>
            Unchecked
          </button>
        </div>
      );
      break;
    case 'person': {
      const on = Array.isArray(filter.value) && filter.value.includes('me');
      input = (
        <div className="db-opt-row" onClick={() => patch({ value: on ? [] : ['me'] })}>
          <span className={cx('db-checkbox', on && 'checked')}>{on && <Check size={12} strokeWidth={3} />}</span>
          <UserChip />
        </div>
      );
      break;
    }
    case 'date':
      input = (
        <div>
          <input
            className="input"
            type="date"
            value={filter.value || ''}
            onChange={(e) => {
              patch({ value: e.target.value });
              if (e.target.value) setMonth(parseISODate(e.target.value));
            }}
          />
          <MonthGrid month={month} setMonth={setMonth} start={filter.value} onPick={(iso) => patch({ value: iso })} />
        </div>
      );
      break;
  }

  return (
    <Popover anchor={anchor} onClose={onClose} placement="bottom-start">
      <div className="db-filter-editor">
        <div className="db-filter-head">
          <span className="db-filter-prop">{prop.name}</span>
          <button className="db-filter-op" onClick={(e) => setOpMenu(e.currentTarget)}>
            {op.label} <ChevronDown size={12} />
          </button>
          <span className="grow" />
          <button className="icon-btn sm" onClick={(e) => setMore(e.currentTarget)}>
            <MoreHorizontal size={14} />
          </button>
        </div>
        {input && <div className="db-filter-body">{input}</div>}
      </div>
      {opMenu && (
        <Menu
          anchor={opMenu}
          onClose={() => setOpMenu(null)}
          width={200}
          items={ops.map((o) => ({
            label: o.label,
            checked: o.op === filter.op,
            onClick: () => {
              const keep = o.input === op.input;
              patch({ op: o.op, value: keep ? filter.value : o.input === 'options' || o.input === 'person' ? [] : o.input === 'checkbox' ? true : undefined });
            },
          }))}
        />
      )}
      {more && <Menu anchor={more} onClose={() => setMore(null)} width={200} items={[{ label: 'Delete filter', icon: <Trash2 />, danger: true, onClick: remove }]} />}
    </Popover>
  );
}

// ---------------------------------------------------------------------------

export function SortEditor({ db, view, anchor, onClose }: { db: Block; view: DbView; anchor: Anchor; onClose: () => void }) {
  const schema = db.props.schema || {};
  const [pick, setPick] = useState<{ el: HTMLElement; sortId?: ID } | null>(null);
  const [dirMenu, setDirMenu] = useState<{ el: HTMLElement; sortId: ID } | null>(null);
  const [drag, setDrag] = useState<ID | null>(null);
  const setSorts = (sorts: DbSort[]) => updateView(db.id, view.id, { sorts });
  const sorts = view.sorts.filter((s) => schema[s.prop]);
  return (
    <Popover anchor={anchor} onClose={onClose} placement="bottom-start">
      <div className="db-sort-editor">
        {sorts.map((s) => (
          <div
            key={s.id}
            className={cx('db-sort-row', drag === s.id && 'dragging')}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('text/x-db-sort', s.id);
              setDrag(s.id);
            }}
            onDragOver={(e) => drag && e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!drag || drag === s.id) return;
              const fromIdx = sorts.findIndex((x) => x.id === drag);
              const toIdx = sorts.findIndex((x) => x.id === s.id);
              const list = sorts.filter((x) => x.id !== drag);
              const ti = list.findIndex((x) => x.id === s.id);
              list.splice(fromIdx < toIdx ? ti + 1 : ti, 0, sorts[fromIdx]);
              setSorts(list);
              setDrag(null);
            }}
            onDragEnd={() => setDrag(null)}
          >
            <GripVertical size={14} className="db-opt-grip" />
            <button className="btn btn-sm" onClick={(e) => setPick({ el: e.currentTarget, sortId: s.id })}>
              <PropIcon type={schema[s.prop].type} />
              <span className="ellipsis" style={{ maxWidth: 120 }}>
                {schema[s.prop].name}
              </span>
              <ChevronDown size={12} />
            </button>
            <button className="btn btn-sm" onClick={(e) => setDirMenu({ el: e.currentTarget, sortId: s.id })}>
              {s.dir === 'asc' ? 'Ascending' : 'Descending'} <ChevronDown size={12} />
            </button>
            <span className="grow" />
            <button className="icon-btn sm" onClick={() => setSorts(sorts.filter((x) => x.id !== s.id))}>
              <X size={14} />
            </button>
          </div>
        ))}
        <div className="db-sort-actions">
          <button className="db-menu-btn" onClick={(e) => setPick({ el: e.currentTarget })}>
            <Plus size={14} /> Add sort
          </button>
          {sorts.length > 0 && (
            <button
              className="db-menu-btn"
              onClick={() => {
                setSorts([]);
                onClose();
              }}
            >
              <Trash2 size={14} /> Delete sort
            </button>
          )}
        </div>
      </div>
      {pick && (
        <PropertyPicker
          db={db}
          view={view}
          anchor={pick.el}
          placeholder="Sort by…"
          exclude={sorts.filter((s) => s.id !== pick.sortId).map((s) => s.prop)}
          onClose={() => setPick(null)}
          onPick={(p) => {
            if (pick.sortId) setSorts(sorts.map((s) => (s.id === pick.sortId ? { ...s, prop: p.id } : s)));
            else setSorts([...sorts, { id: uid(), prop: p.id, dir: 'asc' }]);
          }}
        />
      )}
      {dirMenu && (
        <Menu
          anchor={dirMenu.el}
          onClose={() => setDirMenu(null)}
          width={160}
          items={(['asc', 'desc'] as const).map((d) => ({
            label: d === 'asc' ? 'Ascending' : 'Descending',
            icon: d === 'asc' ? <ArrowUp /> : <ArrowDown />,
            checked: sorts.find((s) => s.id === dirMenu.sortId)?.dir === d,
            onClick: () => setSorts(sorts.map((s) => (s.id === dirMenu.sortId ? { ...s, dir: d } : s))),
          }))}
        />
      )}
    </Popover>
  );
}

// ---------------------------------------------------------------------------

/** Row of sort + filter pills under the toolbar (like Notion). */
export function FilterBar({ db, view, openFilter, setOpenFilter }: { db: Block; view: DbView; openFilter: ID | null; setOpenFilter: (id: ID | null) => void }) {
  const schema = db.props.schema || {};
  const [sortAnchor, setSortAnchor] = useState<HTMLElement | null>(null);
  const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);
  const pillRefs = useRef<Record<ID, HTMLElement | null>>({});
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  // the pill for a newly added filter mounts in the same render; anchor the editor once it exists
  useLayoutEffect(() => {
    setAnchorEl(openFilter ? pillRefs.current[openFilter] ?? null : null);
  }, [openFilter, view.filters.length]);
  const sorts = view.sorts.filter((s) => schema[s.prop]);
  const filters = view.filters.filter((f) => schema[f.prop]);
  const openF = filters.find((f) => f.id === openFilter);
  return (
    <div className="db-filterbar">
      {sorts.length > 0 && (
        <button className="db-pill active" onClick={(e) => setSortAnchor(e.currentTarget)}>
          <ArrowUpDown size={13} />
          {sorts.length === 1 ? schema[sorts[0].prop].name : `${sorts.length} sorts`}
          <ChevronDown size={12} />
        </button>
      )}
      {sorts.length > 0 && filters.length > 0 && <span className="db-filterbar-sep" />}
      {filters.map((f) => {
        const p = schema[f.prop];
        return (
          <button
            key={f.id}
            ref={(el) => {
              pillRefs.current[f.id] = el;
            }}
            className={cx('db-pill', filterActive(f, p) && 'active')}
            onClick={() => setOpenFilter(f.id)}
          >
            <PropIcon type={p.type} size={13} className="" />
            <span className="ellipsis">{filterLabel(f, p)}</span>
            <ChevronDown size={12} />
          </button>
        );
      })}
      <button className="db-pill ghost" onClick={(e) => setAddAnchor(e.currentTarget)}>
        <Plus size={13} /> Add filter
      </button>
      {sortAnchor && <SortEditor db={db} view={view} anchor={sortAnchor} onClose={() => setSortAnchor(null)} />}
      {openF && anchorEl && <FilterEditor db={db} view={view} filter={openF} anchor={anchorEl} onClose={() => setOpenFilter(null)} />}
      {addAnchor && (
        <PropertyPicker
          db={db}
          view={view}
          anchor={addAnchor}
          onClose={() => setAddAnchor(null)}
          onPick={(p) => {
            const f = newFilter(p);
            updateView(db.id, view.id, { filters: [...view.filters, f] });
            setOpenFilter(f.id);
          }}
        />
      )}
    </div>
  );
}
