import { useMemo, useRef, useState } from 'react';
import { ChevronRight, EyeOff, MoreHorizontal, Pencil, Plus } from 'lucide-react';
import { Menu } from '../ui/Menu';
import { openPage, toast, useStore } from '../../lib/store';
import type { Block, ID, PropDef } from '../../lib/types';
import { cx } from '../../lib/utils';
import { getGroups, GROUPABLE, NO_GROUP, rowGroupIds, valueForGroup, valueForGroupMove, type Group } from '../../lib/dbquery';
import { PropIcon } from './icons';
import { CardPreview, CardProps, RowMenu, RowTitle, TitleInput, getRowDrag, hasRowDrag, setRowDrag } from './common';
import { addOption, addProp, deleteOption, moveRowToGroup, updateView } from './actions';
import { OptionMenu, OptionTag, UserChip } from './editors';
import { useDbUi, type ViewProps } from './context';
import { AutoFocusInput, useAutoFocus } from './hooks';

const COL_W = { small: 220, medium: 260, large: 320 };

export function GroupByPrompt({ db, viewId, label }: { db: Block; viewId: ID; label: string }) {
  const candidates = Object.values(db.props.schema || {}).filter((p) => GROUPABLE.includes(p.type));
  return (
    <div className="db-prompt">
      <div className="db-prompt-title">{label}</div>
      <div className="db-prompt-actions">
        {candidates.map((p) => (
          <button key={p.id} className="btn btn-sm" onClick={() => updateView(db.id, viewId, { groupBy: p.id })}>
            <PropIcon type={p.type} /> {p.name}
          </button>
        ))}
        <button
          className="btn btn-sm"
          onClick={() => {
            const id = addProp(db.id, 'status', { name: 'Status', viewId });
            updateView(db.id, viewId, { groupBy: id });
          }}
        >
          <Plus size={14} /> New Status property
        </button>
      </div>
    </div>
  );
}

function GroupLabel({ g, prop }: { g: Group; prop: PropDef }) {
  if (g.option) return <OptionTag option={g.option} status={prop.type === 'status'} />;
  if (g.id === 'me') return <UserChip />;
  return <span className="db-group-label">{g.label}</span>;
}

function BoardCard({
  row,
  editing,
  setEditing,
  dragging,
  onDragStart,
  onDragEnd,
}: {
  row: Block;
  editing: boolean;
  setEditing: (id: ID | null) => void;
  dragging: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const ui = useDbUi()!;
  const { db, view, ctx } = ui;
  const [menu, setMenu] = useState<{ x: number; y: number } | HTMLElement | null>(null);
  return (
    <div
      className={cx('db-card', dragging && 'dragging')}
      data-row={row.id}
      draggable={!editing}
      onDragStart={(e) => {
        setRowDrag(e, row.id, db.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onClick={(e) => !editing && openPage(row.id, e, true)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <CardPreview row={row} mode={view.cardCover} />
      <div className="db-card-body">
        <div className="db-card-title">
          {editing ? (
            <TitleInput row={row} onDone={() => setEditing(null)} />
          ) : (
            <RowTitle row={row} iconSize={16} />
          )}
        </div>
        <CardProps db={db} view={view} row={row} ctx={ctx} />
      </div>
      {!editing && (
        <div className="db-card-actions">
          <button
            className="db-card-action"
            title="Edit title"
            onClick={(e) => {
              e.stopPropagation();
              setEditing(row.id);
            }}
          >
            <Pencil size={13} />
          </button>
          <button
            className="db-card-action"
            title="More"
            onClick={(e) => {
              e.stopPropagation();
              setMenu(e.currentTarget);
            }}
          >
            <MoreHorizontal size={14} />
          </button>
        </div>
      )}
      {menu && <RowMenu row={row} anchor={menu} onClose={() => setMenu(null)} onRename={() => setEditing(row.id)} />}
    </div>
  );
}

export function BoardView({ db, view, rows, ctx }: ViewProps) {
  const ui = useDbUi()!;
  const schema = db.props.schema || {};
  const prop = view.groupBy ? schema[view.groupBy] : undefined;
  const groups = useMemo(() => (prop ? getGroups(db, view, rows, ctx) : null), [db, view, rows, ctx, prop]);
  const [editing, setEditing] = useState<ID | null>(null);
  const [dragId, setDragId] = useState<ID | null>(null);
  const [drop, setDrop] = useState<{ group: string; beforeId: ID | null } | null>(null);
  const [colMenu, setColMenu] = useState<{ g: Group; el: HTMLElement } | null>(null);
  const [optMenu, setOptMenu] = useState<{ g: Group; el: HTMLElement } | null>(null);
  const [adding, setAdding] = useState(false);
  const [newGroup, setNewGroup] = useState('');
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const colRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragFrom = useRef<string | null>(null);

  if (!prop || !groups) return <GroupByPrompt db={db} viewId={view.id} label="Board views group pages by a property. Choose one:" />;

  const hidden = view.hiddenGroups || [];
  const visible = groups.filter((g) => !hidden.includes(g.id));
  const hiddenGroups = groups.filter((g) => hidden.includes(g.id));
  const width = COL_W[view.cardSize || 'medium'];
  const canAddGroup = prop.type === 'select' || prop.type === 'status' || prop.type === 'multi_select';

  const computeDrop = (e: React.DragEvent, g: Group) => {
    const col = colRefs.current[g.id];
    if (!col) return;
    const cards = Array.from(col.querySelectorAll<HTMLElement>('.db-card[data-row]'));
    let beforeId: ID | null = null;
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        beforeId = c.dataset.row!;
        break;
      }
    }
    if (!drop || drop.group !== g.id || drop.beforeId !== beforeId) setDrop({ group: g.id, beforeId });
  };

  const onDrop = (e: React.DragEvent, g: Group) => {
    e.preventDefault();
    const d = getRowDrag(e);
    const target = drop;
    setDrop(null);
    setDragId(null);
    if (!d || d.dbId !== db.id) return;
    const row = useStore.getState().blocks[d.rowId];
    if (!row) return;
    const from = rowGroupIds(row, prop, ctx);
    const changeGroup = !from.includes(g.id);
    const value = changeGroup ? valueForGroupMove(row, prop, dragFrom.current ?? from[0] ?? null, g.id, ctx) : undefined;
    // translate the view position to a position in the database's children
    let beforeId: ID | null | undefined = undefined;
    if (!view.sorts.length && target && target.group === g.id) {
      if (target.beforeId) beforeId = target.beforeId === d.rowId ? undefined : target.beforeId;
      else {
        const last = g.rows.filter((r) => r.id !== d.rowId).pop();
        if (last) {
          const ch = db.children.filter((c) => c !== d.rowId);
          beforeId = ch[ch.indexOf(last.id) + 1] ?? null;
        }
      }
    } else if (view.sorts.length && !changeGroup) toast('Remove sorts to reorder cards manually');
    moveRowToGroup(db.id, d.rowId, changeGroup ? prop.id : undefined, value, beforeId);
  };

  return (
    <div className="db-board-scroll">
      <div className="db-board">
        {visible.map((g) => (
          <div
            key={g.id}
            className={cx('db-board-col', g.option && 'color-' + g.color, drop?.group === g.id && 'drop-target')}
            style={{ width }}
            onDragOver={(e) => {
              if (!hasRowDrag(e)) return;
              e.preventDefault();
              computeDrop(e, g);
            }}
            onDragLeave={(e) => {
              if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDrop((d) => (d?.group === g.id ? null : d));
            }}
            onDrop={(e) => hasRowDrag(e) && onDrop(e, g)}
          >
            <div className="db-board-head">
              <GroupLabel g={g} prop={prop} />
              <span className="db-group-count">{g.rows.length}</span>
              <span className="grow" />
              <button className="icon-btn sm db-board-head-btn" onClick={(e) => setColMenu({ g, el: e.currentTarget })}>
                <MoreHorizontal size={14} />
              </button>
              <button
                className="icon-btn sm db-board-head-btn"
                onClick={() => {
                  const id = ui.newRow({ values: { [prop.id]: valueForGroup(prop, g.id) }, index: 0 });
                  setEditing(id);
                }}
              >
                <Plus size={14} />
              </button>
            </div>
            <div
              className="db-board-cards"
              ref={(el) => {
                colRefs.current[g.id] = el;
              }}
            >
              {g.rows.map((r) => (
                <div key={r.id} className="db-card-slot">
                  {drop?.group === g.id && drop.beforeId === r.id && dragId !== r.id && <div className="db-card-drop" />}
                  <BoardCard
                    row={r}
                    editing={editing === r.id}
                    setEditing={setEditing}
                    dragging={dragId === r.id}
                    onDragStart={() => {
                      setDragId(r.id);
                      dragFrom.current = g.id;
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDrop(null);
                    }}
                  />
                </div>
              ))}
              {drop?.group === g.id && drop.beforeId === null && <div className="db-card-drop" />}
              <button
                className="db-board-new"
                onClick={() => {
                  const last = g.rows[g.rows.length - 1];
                  const id = ui.newRow({ values: { [prop.id]: valueForGroup(prop, g.id) }, afterId: last?.id });
                  setEditing(id);
                }}
              >
                <Plus size={14} /> New page
              </button>
            </div>
          </div>
        ))}

        {hiddenGroups.length > 0 && (
          <div className="db-board-hidden">
            <button className="db-board-hidden-head" onClick={() => setHiddenOpen(!hiddenOpen)}>
              <ChevronRight size={14} style={{ transform: hiddenOpen ? 'rotate(90deg)' : undefined }} /> Hidden groups
            </button>
            {hiddenOpen &&
              hiddenGroups.map((g) => (
                <div
                  key={g.id}
                  className="db-board-hidden-row"
                  title="Show group"
                  onClick={() => updateView(db.id, view.id, { hiddenGroups: hidden.filter((h) => h !== g.id) })}
                  onDragOver={(e) => hasRowDrag(e) && e.preventDefault()}
                  onDrop={(e) => hasRowDrag(e) && onDrop(e, g)}
                >
                  <GroupLabel g={g} prop={prop} />
                  <span className="grow" />
                  <span className="db-group-count">{g.rows.length}</span>
                </div>
              ))}
          </div>
        )}

        {canAddGroup && (
          <div className="db-board-addgroup" style={{ width: Math.min(width, 240) }}>
            {adding ? (
              <AutoFocusInput
                className="input"
                
                placeholder="Group name"
                value={newGroup}
                onChange={(e) => setNewGroup(e.target.value)}
                onBlur={() => {
                  if (newGroup.trim()) addOption(db.id, prop.id, newGroup.trim());
                  setNewGroup('');
                  setAdding(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') {
                    setNewGroup('');
                    setAdding(false);
                  }
                }}
              />
            ) : (
              <button className="db-board-new" onClick={() => setAdding(true)}>
                <Plus size={14} /> Add group
              </button>
            )}
          </div>
        )}
      </div>

      {colMenu && (
        <Menu
          anchor={colMenu.el}
          onClose={() => setColMenu(null)}
          width={220}
          items={[
            ...(colMenu.g.option
              ? [
                  {
                    label: 'Edit group',
                    icon: <Pencil />,
                    onClick: () => setOptMenu({ g: colMenu.g, el: colMenu.el }),
                  },
                ]
              : []),
            {
              label: 'Hide group',
              icon: <EyeOff />,
              onClick: () => updateView(db.id, view.id, { hiddenGroups: [...hidden, colMenu.g.id] }),
            },
            ...(colMenu.g.option && colMenu.g.id !== NO_GROUP
              ? [{ divider: true, label: '' }, { label: 'Delete group', danger: true, onClick: () => deleteOption(db.id, prop.id, colMenu.g.id) }]
              : []),
          ]}
        />
      )}
      {optMenu && optMenu.g.option && <OptionMenu dbId={db.id} prop={prop} option={optMenu.g.option} anchor={optMenu.el} onClose={() => setOptMenu(null)} />}
    </div>
  );
}
