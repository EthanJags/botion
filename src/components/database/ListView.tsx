import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, GripVertical, Plus } from 'lucide-react';
import { PageIcon } from '../ui/PageIcon';
import { openPage, toast, useStore } from '../../lib/store';
import type { Block, ID } from '../../lib/types';
import { cx, plainText } from '../../lib/utils';
import { getGroups, NO_GROUP, rowGroupIds, valueForGroup, valueForGroupMove, type Group } from '../../lib/dbquery';
import { CardProps, RowMenu, TitleInput, getRowDrag, hasRowDrag, setRowDrag } from './common';
import { moveRowToGroup } from './actions';
import { OptionTag } from './editors';
import { useDbUi, type ViewProps } from './context';

export function ListView({ db, view, rows, ctx }: ViewProps) {
  const ui = useDbUi()!;
  const groups = useMemo(() => getGroups(db, view, rows, ctx), [db, view, rows, ctx]);
  const groupProp = view.groupBy ? db.props.schema?.[view.groupBy] : undefined;
  const [editing, setEditing] = useState<ID | null>(null);
  const [menu, setMenu] = useState<{ row: Block; at: { x: number; y: number } } | null>(null);
  const [drop, setDrop] = useState<{ id: ID; pos: 'before' | 'after' } | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const onDrop = (e: React.DragEvent, target: Block, pos: 'before' | 'after', group?: string) => {
    e.preventDefault();
    setDrop(null);
    const d = getRowDrag(e);
    if (!d || d.dbId !== db.id || d.rowId === target.id) return;
    const row = useStore.getState().blocks[d.rowId];
    if (!row) return;
    let propId: ID | undefined;
    let value: any;
    if (groupProp && group) {
      const from = rowGroupIds(row, groupProp, ctx);
      if (!from.includes(group)) {
        propId = groupProp.id;
        value = valueForGroupMove(row, groupProp, from[0], group, ctx);
      }
    }
    if (view.sorts.length && !propId) return toast('Remove sorts to reorder manually');
    const ch = db.children.filter((c) => c !== d.rowId);
    const beforeId = pos === 'before' ? target.id : ch[ch.indexOf(target.id) + 1] ?? null;
    moveRowToGroup(db.id, d.rowId, propId, value, view.sorts.length ? undefined : beforeId);
  };

  const renderRow = (r: Block, group?: string) => (
    <div
      key={r.id}
      className={cx('db-list-row', drop?.id === r.id && 'drop-' + drop.pos)}
      draggable={editing !== r.id}
      onDragStart={(e) => setRowDrag(e, r.id, db.id)}
      onDragOver={(e) => {
        if (!hasRowDrag(e)) return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        setDrop({ id: r.id, pos: e.clientY < rect.top + rect.height / 2 ? 'before' : 'after' });
      }}
      onDragLeave={() => setDrop((d) => (d?.id === r.id ? null : d))}
      onDrop={(e) => {
        if (!hasRowDrag(e)) return;
        const rect = e.currentTarget.getBoundingClientRect();
        onDrop(e, r, e.clientY < rect.top + rect.height / 2 ? 'before' : 'after', group);
      }}
      onClick={(e) => editing !== r.id && openPage(r.id, e, true)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ row: r, at: { x: e.clientX, y: e.clientY } });
      }}
    >
      <span className="db-list-grip">
        <GripVertical size={14} />
      </span>
      <span className="db-list-icon">
        <PageIcon page={r} size={18} />
      </span>
      <span className="db-list-title">
        {editing === r.id ? (
          <TitleInput row={r} onDone={() => setEditing(null)} />
        ) : (
          <span className={cx('db-row-title', !plainText(r.text).trim() && 'untitled')}>{plainText(r.text).trim() || 'Untitled'}</span>
        )}
      </span>
      <CardProps db={db} view={view} row={r} ctx={ctx} inline />
    </div>
  );

  const newButton = (g?: Group) => (
    <button
      className="db-list-new"
      onClick={() => {
        const last = g ? g.rows[g.rows.length - 1] : rows[rows.length - 1];
        const id = ui.newRow({ values: groupProp && g ? { [groupProp.id]: valueForGroup(groupProp, g.id) } : undefined, afterId: last?.id });
        setEditing(id);
      }}
    >
      <Plus size={16} /> New page
    </button>
  );

  const visibleGroups = groups?.filter((g) => !(view.hiddenGroups || []).includes(g.id) && !(g.id === NO_GROUP && !g.rows.length));

  return (
    <div className="db-list">
      {visibleGroups
        ? visibleGroups.map((g) => (
            <div key={g.id} className="db-group">
              <div className="db-group-head">
                <button
                  className="icon-btn sm"
                  onClick={() => {
                    const n = new Set(collapsed);
                    if (n.has(g.id)) n.delete(g.id);
                    else n.add(g.id);
                    setCollapsed(n);
                  }}
                >
                  {collapsed.has(g.id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                </button>
                {g.option ? <OptionTag option={g.option} status={groupProp?.type === 'status'} /> : <span className="db-group-label">{g.label}</span>}
                <span className="db-group-count">{g.rows.length}</span>
              </div>
              {!collapsed.has(g.id) && (
                <>
                  {g.rows.map((r) => renderRow(r, g.id))}
                  {newButton(g)}
                </>
              )}
            </div>
          ))
        : (
            <>
              {rows.map((r) => renderRow(r))}
              {newButton()}
            </>
          )}
      {menu && <RowMenu row={menu.row} anchor={menu.at} onClose={() => setMenu(null)} onRename={() => setEditing(menu.row.id)} />}
    </div>
  );
}
