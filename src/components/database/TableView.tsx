import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, GripVertical, MoreHorizontal, PanelRight, Plus, Trash2, X, Check } from 'lucide-react';
import { Menu, type MenuItem } from '../ui/Menu';
import { deleteBlocks, duplicateBlocks, openPage, toast, useStore } from '../../lib/store';
import type { Block, DbView, ID, PropDef } from '../../lib/types';
import { TITLE_PROP } from '../../lib/db';
import { cx } from '../../lib/utils';
import { calcDef, calcsFor, calculate, getGroups, NO_GROUP, rowGroupIds, valueForGroup, valueForGroupMove, viewPropOrder, visibleProps, type Group, type QueryCtx } from '../../lib/dbquery';
import { PropIcon } from './icons';
import { PropertyCell } from './PropertyValue';
import { PropertyMenu, AddPropertyMenu } from './PropertyMenu';
import { RowMenu, RowTitle, TitleInput, getRowDrag, hasRowDrag, setRowDrag } from './common';
import { moveRowToGroup, updateView } from './actions';
import { useDbUi, type ViewProps } from './context';
import { OptionTag } from './editors';

const DEFAULT_W = 200;
const TITLE_W = 280;
const NO_WRAP: Record<ID, boolean> = {};

export function colWidth(view: DbView, p: PropDef, live?: Record<ID, number>) {
  return live?.[p.id] ?? view.widths?.[p.id] ?? (p.id === TITLE_PROP ? TITLE_W : p.type === 'checkbox' ? 120 : DEFAULT_W);
}

// ---------------------------------------------------------------------------

function CalcCell({ db, view, prop, rows, ctx, width }: { db: Block; view: DbView; prop: PropDef; rows: Block[]; ctx: QueryCtx; width: number }) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const calc = view.calcs?.[prop.id];
  const def = calc ? calcDef(calc, prop.type) : undefined;
  const value = def ? calculate(def.id, prop, rows, ctx) : '';
  const items: MenuItem[] = [{ label: 'None', checked: !calc, onClick: () => setCalc(undefined) }];
  let section = '';
  for (const c of calcsFor(prop.type)) {
    if (c.section && c.section !== section) {
      section = c.section;
      items.push({ section: true, label: section });
    }
    items.push({ label: c.label, checked: calc === c.id, onClick: () => setCalc(c.id) });
  }
  function setCalc(id?: string) {
    const calcs = { ...(view.calcs || {}) };
    if (id) calcs[prop.id] = id;
    else delete calcs[prop.id];
    updateView(db.id, view.id, { calcs });
  }
  return (
    <>
      <div className={cx('db-calc', def && 'set')} style={{ width }} onClick={(e) => setMenu(e.currentTarget)}>
        {def ? (
          <>
            <span className="db-calc-label">{def.short}</span>
            <span className="db-calc-value">{value || '—'}</span>
          </>
        ) : (
          <span className="db-calc-placeholder">
            Calculate <ChevronDown size={12} />
          </span>
        )}
      </div>
      {menu && <Menu anchor={menu} onClose={() => setMenu(null)} items={items} width={220} placement="top-start" />}
    </>
  );
}

// ---------------------------------------------------------------------------

interface RowCtx {
  db: Block;
  view: DbView;
  props: PropDef[];
  ctx: QueryCtx;
  live: Record<ID, number>;
  wrap: boolean;
  wrapCols: Record<ID, boolean>;
}

const TableRow = memo(function TableRow({
  row,
  rc,
  selected,
  onSelect,
  editingTitle,
  setEditingTitle,
  group,
  drop,
  setDrop,
  onDropRow,
}: {
  row: Block;
  rc: RowCtx;
  selected: boolean;
  onSelect: (id: ID, shift: boolean) => void;
  editingTitle: boolean;
  setEditingTitle: (id: ID | null) => void;
  group?: string;
  drop: 'before' | 'after' | null;
  setDrop: (d: { rowId: ID; pos: 'before' | 'after'; group?: string } | null) => void;
  onDropRow: (e: React.DragEvent, target: ID, pos: 'before' | 'after', group?: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const { db, view, props, ctx, live, wrap, wrapCols } = rc;
  return (
    <div
      ref={ref}
      className={cx('db-tr', selected && 'selected', drop === 'before' && 'drop-before', drop === 'after' && 'drop-after')}
      onDragOver={(e) => {
        if (!hasRowDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const r = ref.current!.getBoundingClientRect();
        setDrop({ rowId: row.id, pos: e.clientY < r.top + r.height / 2 ? 'before' : 'after', group });
      }}
      onDrop={(e) => {
        if (!hasRowDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const r = ref.current!.getBoundingClientRect();
        onDropRow(e, row.id, e.clientY < r.top + r.height / 2 ? 'before' : 'after', group);
      }}
    >
      <div className="db-row-gutter">
        <div
          className="db-row-handle"
          draggable
          title="Drag to move · Click to open menu"
          onDragStart={(e) => {
            setRowDrag(e, row.id, db.id);
            if (ref.current) e.dataTransfer.setDragImage(ref.current, 20, 16);
          }}
          onDragEnd={() => setDrop(null)}
          onClick={(e) => setMenu(e.currentTarget)}
        >
          <GripVertical size={14} />
        </div>
        <div className="db-row-check" onClick={(e) => onSelect(row.id, e.shiftKey)}>
          <span className={cx('db-checkbox', selected && 'checked')}>{selected && <Check size={12} strokeWidth={3} />}</span>
        </div>
      </div>
      {props.map((p) =>
        p.id === TITLE_PROP ? (
          <div
            key={p.id}
            className={cx('db-cell db-title-cell', editingTitle && 'editing', (wrap || wrapCols[p.id]) && 'wrap')}
            style={{ width: colWidth(view, p, live) }}
            onClick={() => setEditingTitle(row.id)}
          >
            {editingTitle ? (
              <TitleInput row={row} onDone={() => setEditingTitle(null)} />
            ) : (
              <>
                <RowTitle row={row} />
                <button
                  className="db-open-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    openPage(row.id, e, true);
                  }}
                >
                  <PanelRight size={12} /> Open
                </button>
              </>
            )}
          </div>
        ) : (
          <PropertyCell key={p.id} db={db} row={row} prop={p} ctx={ctx} variant="table" wrap={wrap || wrapCols[p.id]} style={{ width: colWidth(view, p, live) }} />
        ),
      )}
      <div className="db-cell-filler" />
      {menu && <RowMenu row={row} anchor={menu} onClose={() => setMenu(null)} onRename={() => setEditingTitle(row.id)} />}
    </div>
  );
});

// ---------------------------------------------------------------------------

export function TableView({ db, view, rows, ctx }: ViewProps) {
  const ui = useDbUi();
  const props = useMemo(() => visibleProps(db, view), [db, view]);
  const groups = useMemo(() => getGroups(db, view, rows, ctx), [db, view, rows, ctx]);
  const groupProp = view.groupBy ? db.props.schema?.[view.groupBy] : undefined;
  const [selected, setSelected] = useState<Set<ID>>(() => new Set());
  const lastSel = useRef<ID | null>(null);
  const [editingTitle, setEditingTitle] = useState<ID | null>(null);
  const [live, setLive] = useState<Record<ID, number>>({});
  const [resizing, setResizing] = useState<ID | null>(null);
  const [headerMenu, setHeaderMenu] = useState<{ propId: ID; el: HTMLElement } | null>(null);
  const [addPropEl, setAddPropEl] = useState<HTMLElement | null>(null);
  const [colDrag, setColDrag] = useState<{ id: ID; over?: ID; side?: 'left' | 'right' } | null>(null);
  const [drop, setDrop] = useState<{ rowId: ID; pos: 'before' | 'after'; group?: string } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [bulkMenu, setBulkMenu] = useState<HTMLElement | null>(null);
  const headRefs = useRef<Record<ID, HTMLDivElement | null>>({});
  const wrapCols = ((view as any).wrapCols || NO_WRAP) as Record<ID, boolean>;
  const rc: RowCtx = useMemo(() => ({ db, view, props, ctx, live, wrap: !!view.wrap, wrapCols }), [db, view, props, ctx, live, wrapCols]);

  // drop selection of rows that disappeared
  useEffect(() => {
    if (!selected.size) return;
    const ids = new Set(rows.map((r) => r.id));
    const next = new Set([...selected].filter((id) => ids.has(id)));
    if (next.size !== selected.size) setSelected(next);
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selected.size) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelected(new Set());
      if ((e.key === 'Backspace' || e.key === 'Delete') && !(e.target as HTMLElement).closest('input,textarea,[contenteditable=true]')) {
        e.preventDefault();
        deleteSelected();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const deleteSelected = () => {
    const ids = [...selected];
    deleteBlocks(ids);
    toast(`Moved ${ids.length} page${ids.length === 1 ? '' : 's'} to Trash`);
    setSelected(new Set());
  };

  const onSelect = (id: ID, shift: boolean) => {
    const next = new Set(selected);
    if (shift && lastSel.current) {
      const a = rows.findIndex((r) => r.id === lastSel.current);
      const b = rows.findIndex((r) => r.id === id);
      if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) next.add(rows[i].id);
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    lastSel.current = id;
    setSelected(next);
  };

  const startResize = (e: React.MouseEvent, p: PropDef) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = colWidth(view, p);
    let w = startW;
    setResizing(p.id);
    const move = (ev: MouseEvent) => {
      w = Math.max(p.id === TITLE_PROP ? 100 : 60, startW + ev.clientX - startX);
      setLive((l) => ({ ...l, [p.id]: w }));
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.style.cursor = '';
      setResizing(null);
      if (w !== startW) updateView(db.id, view.id, { widths: { ...(view.widths || {}), [p.id]: Math.round(w) } });
      setLive((l) => {
        const n = { ...l };
        delete n[p.id];
        return n;
      });
    };
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const dropColumn = () => {
    if (!colDrag?.over || colDrag.over === colDrag.id) return setColDrag(null);
    const order = viewPropOrder(db, view).filter((id) => id !== colDrag.id);
    const i = order.indexOf(colDrag.over);
    order.splice(colDrag.side === 'right' ? i + 1 : i, 0, colDrag.id);
    updateView(db.id, view.id, { order });
    setColDrag(null);
  };

  const onDropRow = (e: React.DragEvent, targetId: ID | null, pos: 'before' | 'after', group?: string) => {
    setDrop(null);
    const d = getRowDrag(e);
    if (!d || d.dbId !== db.id || d.rowId === targetId) return;
    const row = rows.find((r) => r.id === d.rowId) || useStore.getState().blocks[d.rowId];
    if (!row) return;
    let beforeId: ID | null = null;
    if (targetId) {
      if (pos === 'before') beforeId = targetId;
      else {
        const ch = db.children.filter((c) => c !== d.rowId);
        beforeId = ch[ch.indexOf(targetId) + 1] ?? null;
      }
    }
    let value: any = undefined;
    let propId: ID | undefined;
    if (groupProp && group !== undefined) {
      const from = rowGroupIds(row, groupProp, ctx);
      if (!from.includes(group)) {
        propId = groupProp.id;
        value = valueForGroupMove(row, groupProp, from[0] ?? null, group, ctx);
      }
    }
    if (view.sorts.length && !propId) {
      toast('Remove sorts to reorder rows manually');
      return;
    }
    moveRowToGroup(db.id, d.rowId, propId, value, view.sorts.length ? undefined : beforeId);
  };

  const totalWidth = props.reduce((s, p) => s + colWidth(view, p, live), 0);
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const renderRows = (list: Block[], group?: string) =>
    list.map((r) => (
      <TableRow
        key={r.id}
        row={r}
        rc={rc}
        selected={selected.has(r.id)}
        onSelect={onSelect}
        editingTitle={editingTitle === r.id}
        setEditingTitle={setEditingTitle}
        group={group}
        drop={drop && drop.rowId === r.id && drop.group === group ? drop.pos : null}
        setDrop={setDrop}
        onDropRow={onDropRow}
      />
    ));

  const newRowButton = (group?: Group) => (
    <div
      className="db-new-row"
      onClick={() => {
        const values = groupProp && group ? { [groupProp.id]: valueForGroup(groupProp, group.id) } : undefined;
        const last = group ? group.rows[group.rows.length - 1] : rows[rows.length - 1];
        const id = ui!.newRow({ values, afterId: view.sorts.length ? undefined : last?.id });
        setEditingTitle(id);
      }}
      onDragOver={(e) => {
        if (!hasRowDrag(e)) return;
        e.preventDefault();
      }}
      onDrop={(e) => {
        if (!hasRowDrag(e)) return;
        e.preventDefault();
        const last = group ? group.rows[group.rows.length - 1] : rows[rows.length - 1];
        onDropRow(e, last?.id ?? null, 'after', group?.id);
      }}
    >
      <Plus size={16} /> New page
    </div>
  );

  const calcRow = (list: Block[]) => (
    <div className="db-tfoot">
      <div className="db-row-gutter" />
      {props.map((p) => (
        <CalcCell key={p.id} db={db} view={view} prop={p} rows={list} ctx={ctx} width={colWidth(view, p, live)} />
      ))}
      <div className="db-cell-filler" />
    </div>
  );

  const visibleGroups = groups ? groups.filter((g) => !(view.hiddenGroups || []).includes(g.id) && !(g.id === NO_GROUP && g.rows.length === 0)) : null;

  return (
    <div className="db-table-wrap">
      {selected.size > 0 && (
        <div className="db-selection-bar">
          <span className="db-sel-count">{selected.size} selected</span>
          <button
            className="db-sel-btn"
            onClick={() => {
              duplicateBlocks([...selected]);
              setSelected(new Set());
            }}
          >
            <Copy size={14} /> Duplicate
          </button>
          <button className="db-sel-btn danger" onClick={deleteSelected}>
            <Trash2 size={14} /> Delete
          </button>
          <button className="db-sel-btn" onClick={(e) => setBulkMenu(e.currentTarget)}>
            <MoreHorizontal size={14} />
          </button>
          <button className="db-sel-btn" onClick={() => setSelected(new Set())} title="Clear selection">
            <X size={14} />
          </button>
        </div>
      )}
      <div className="db-table-scroll">
        <div className="db-table" style={{ minWidth: totalWidth + 32 }}>
          <div className="db-thead">
            <div className="db-row-gutter">
              <div className="db-row-check head" onClick={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}>
                <span className={cx('db-checkbox', allSelected && 'checked')}>{allSelected && <Check size={12} strokeWidth={3} />}</span>
              </div>
            </div>
            {props.map((p) => (
              <div
                key={p.id}
                ref={(el) => {
                  headRefs.current[p.id] = el;
                }}
                className={cx(
                  'db-th',
                  colDrag?.over === p.id && colDrag.id !== p.id && 'drop-' + colDrag.side,
                  colDrag?.id === p.id && 'dragging',
                  resizing === p.id && 'resizing',
                )}
                style={{ width: colWidth(view, p, live) }}
                draggable={!resizing}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/x-db-col', p.id);
                  setColDrag({ id: p.id });
                }}
                onDragOver={(e) => {
                  if (!colDrag) return;
                  e.preventDefault();
                  const r = e.currentTarget.getBoundingClientRect();
                  const side = e.clientX < r.left + r.width / 2 ? 'left' : 'right';
                  if (colDrag.over !== p.id || colDrag.side !== side) setColDrag({ ...colDrag, over: p.id, side });
                }}
                onDrop={(e) => {
                  if (!colDrag) return;
                  e.preventDefault();
                  dropColumn();
                }}
                onDragEnd={() => setColDrag(null)}
                onClick={(e) => setHeaderMenu({ propId: p.id, el: e.currentTarget })}
              >
                <PropIcon type={p.type} />
                <span className="db-th-name">{p.name}</span>
                <div className="db-resize" onMouseDown={(e) => startResize(e, p)} onClick={(e) => e.stopPropagation()} />
              </div>
            ))}
            <div className="db-th db-th-add" onClick={(e) => setAddPropEl(e.currentTarget)} title="Add a property">
              <Plus size={16} />
            </div>
            <div className="db-cell-filler" />
          </div>

          {visibleGroups ? (
            visibleGroups.map((g) => {
              const isCollapsed = collapsed.has(g.id);
              return (
                <div key={g.id} className="db-group">
                  <div
                    className="db-group-head"
                    onDragOver={(e) => hasRowDrag(e) && e.preventDefault()}
                    onDrop={(e) => {
                      if (!hasRowDrag(e)) return;
                      e.preventDefault();
                      onDropRow(e, g.rows[0]?.id ?? null, 'before', g.id);
                    }}
                  >
                    <button
                      className="icon-btn sm"
                      onClick={() => {
                        const n = new Set(collapsed);
                        if (n.has(g.id)) n.delete(g.id);
                        else n.add(g.id);
                        setCollapsed(n);
                      }}
                    >
                      {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {g.option ? <OptionTag option={g.option} status={groupProp?.type === 'status'} /> : <span className="db-group-label">{g.label}</span>}
                    <span className="db-group-count">{g.rows.length}</span>
                    <button
                      className="icon-btn sm db-group-add"
                      onClick={() => {
                        const id = ui!.newRow({ values: groupProp ? { [groupProp.id]: valueForGroup(groupProp, g.id) } : undefined });
                        setEditingTitle(id);
                        if (isCollapsed) {
                          const n = new Set(collapsed);
                          n.delete(g.id);
                          setCollapsed(n);
                        }
                      }}
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  {!isCollapsed && (
                    <>
                      {renderRows(g.rows, g.id)}
                      {newRowButton(g)}
                      {calcRow(g.rows)}
                    </>
                  )}
                </div>
              );
            })
          ) : (
            <>
              <div className="db-tbody">{renderRows(rows)}</div>
              {newRowButton()}
              {calcRow(rows)}
            </>
          )}
        </div>
      </div>

      {headerMenu && (
        <PropertyMenu
          db={db}
          propId={headerMenu.propId}
          view={view}
          anchor={headerMenu.el}
          context="table"
          sampleRowId={rows[0]?.id}
          onClose={() => setHeaderMenu(null)}
        />
      )}
      {addPropEl && (
        <AddPropertyMenu
          dbId={db.id}
          viewId={view.id}
          anchor={addPropEl}
          placement="bottom-end"
          onClose={() => setAddPropEl(null)}
          onCreated={(id) => {
            // open the new column's menu so it can be renamed right away
            setTimeout(() => {
              const el = headRefs.current[id];
              if (el) setHeaderMenu({ propId: id, el });
            }, 30);
          }}
        />
      )}
      {bulkMenu && (
        <Menu
          anchor={bulkMenu}
          onClose={() => setBulkMenu(null)}
          width={220}
          items={[
            {
              label: 'Open selected',
              icon: <PanelRight />,
              disabled: selected.size !== 1,
              onClick: () => openPage([...selected][0], undefined, true),
            },
            { label: 'Duplicate', icon: <Copy />, onClick: () => duplicateBlocks([...selected]) },
            { label: 'Delete', icon: <Trash2 />, danger: true, onClick: deleteSelected },
          ]}
        />
      )}
    </div>
  );
}
