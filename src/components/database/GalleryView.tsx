import { useState } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { openPage, toast } from '../../lib/store';
import type { Block, ID } from '../../lib/types';
import { cx } from '../../lib/utils';
import { CardPreview, CardProps, RowMenu, RowTitle, TitleInput, getRowDrag, hasRowDrag, setRowDrag } from './common';
import { reorderRows } from './actions';
import { useDbUi, type ViewProps } from './context';

const MIN_W = { small: 180, medium: 260, large: 340 };
const PREVIEW_H = { small: 110, medium: 160, large: 220 };

export function GalleryView({ db, view, rows, ctx }: ViewProps) {
  const ui = useDbUi()!;
  const size = view.cardSize || 'medium';
  const [editing, setEditing] = useState<ID | null>(null);
  const [menu, setMenu] = useState<{ row: Block; at: HTMLElement | { x: number; y: number } } | null>(null);
  const [drop, setDrop] = useState<{ id: ID; pos: 'before' | 'after' } | null>(null);
  const cover = view.cardCover ?? 'content';

  return (
    <div className={cx('db-gallery', 'size-' + size)} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${MIN_W[size]}px, 1fr))`, ['--preview-h' as any]: PREVIEW_H[size] + 'px' }}>
      {rows.map((r) => (
        <div
          key={r.id}
          className={cx('db-gallery-card', drop?.id === r.id && 'drop-' + drop.pos)}
          draggable={editing !== r.id}
          onDragStart={(e) => setRowDrag(e, r.id, db.id)}
          onDragOver={(e) => {
            if (!hasRowDrag(e)) return;
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            setDrop({ id: r.id, pos: e.clientX < rect.left + rect.width / 2 ? 'before' : 'after' });
          }}
          onDragLeave={() => setDrop((d) => (d?.id === r.id ? null : d))}
          onDrop={(e) => {
            if (!hasRowDrag(e)) return;
            e.preventDefault();
            const pos = drop?.pos || 'before';
            setDrop(null);
            const d = getRowDrag(e);
            if (!d || d.dbId !== db.id || d.rowId === r.id) return;
            if (view.sorts.length) return toast('Remove sorts to reorder manually');
            const ch = db.children.filter((c) => c !== d.rowId);
            reorderRows(db.id, [d.rowId], pos === 'before' ? r.id : ch[ch.indexOf(r.id) + 1] ?? null);
          }}
          onClick={(e) => editing !== r.id && openPage(r.id, e, true)}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ row: r, at: { x: e.clientX, y: e.clientY } });
          }}
        >
          {cover !== 'none' && <CardPreview row={r} mode={cover} />}
          <div className="db-card-body">
            <div className="db-card-title">{editing === r.id ? <TitleInput row={r} onDone={() => setEditing(null)} /> : <RowTitle row={r} iconSize={16} />}</div>
            <CardProps db={db} view={view} row={r} ctx={ctx} />
          </div>
          <div className="db-card-actions">
            <button
              className="db-card-action"
              onClick={(e) => {
                e.stopPropagation();
                setMenu({ row: r, at: e.currentTarget });
              }}
            >
              <MoreHorizontal size={14} />
            </button>
          </div>
        </div>
      ))}
      <button
        className="db-gallery-new"
        onClick={() => {
          const id = ui.newRow({ afterId: rows[rows.length - 1]?.id });
          setEditing(id);
        }}
      >
        <Plus size={16} /> New page
      </button>
      {menu && <RowMenu row={menu.row} anchor={menu.at} onClose={() => setMenu(null)} onRename={() => setEditing(menu.row.id)} />}
    </div>
  );
}
