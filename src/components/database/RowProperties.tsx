import { useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ChevronDown, ChevronUp, GripVertical, Plus } from 'lucide-react';
import { useStore } from '../../lib/store';
import type { Block, ID } from '../../lib/types';
import { TITLE_PROP } from '../../lib/db';
import { cx } from '../../lib/utils';
import { makeCtx } from '../../lib/dbquery';
import { PropIcon } from './icons';
import { PropertyCell, valueIsEmpty } from './PropertyValue';
import { AddPropertyMenu, PropertyMenu, pageVisibility } from './PropertyMenu';
import { setPropOrder } from './actions';
import { useSchemaRepair } from './hooks';
import './database.css';

const EMPTY: Block[] = [];

/**
 * Notion-style property list shown under the title of a page that is a database row.
 */
export function RowProperties({ pageId }: { pageId: string }) {
  const row = useStore((s) => s.blocks[pageId]);
  const db = useStore((s) => {
    const r = s.blocks[pageId];
    const d = r?.parent ? s.blocks[r.parent] : undefined;
    return d?.type === 'database' ? d : undefined;
  });
  // all rows are needed for unique ids; only re-render when they change
  const siblings = useStore(
    useShallow((s) => {
      const r = s.blocks[pageId];
      const d = r?.parent ? s.blocks[r.parent] : undefined;
      if (!d || d.type !== 'database') return EMPTY;
      return d.children.map((id) => s.blocks[id]).filter((b) => b && !b.trashed);
    }),
  );
  const userName = useStore((s) => s.user.name);
  useSchemaRepair(db);
  const ctx = useMemo(() => (db ? makeCtx(db, siblings, useStore.getState().blocks, userName) : null), [db, siblings, userName]);
  const [menu, setMenu] = useState<{ propId: ID; el: HTMLElement } | null>(null);
  const [addEl, setAddEl] = useState<HTMLElement | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [drag, setDrag] = useState<{ id: ID; over?: ID } | null>(null);
  const nameRefs = useRef<Record<ID, HTMLDivElement | null>>({});

  if (!row || !db || !ctx) return null;
  const schema = db.props.schema || {};
  const order = (db.props.propOrder || Object.keys(schema)).filter((id) => schema[id] && id !== TITLE_PROP);
  for (const id of Object.keys(schema)) if (id !== TITLE_PROP && !order.includes(id)) order.push(id);

  const shown: ID[] = [];
  const hidden: ID[] = [];
  for (const id of order) {
    const vis = pageVisibility(db, id);
    if (vis === 'hide' || (vis === 'empty' && valueIsEmpty(row, schema[id], ctx))) hidden.push(id);
    else shown.push(id);
  }
  const list = showHidden ? [...shown, ...hidden] : shown;

  const reorder = (from: ID, to: ID) => {
    const full = (db.props.propOrder || Object.keys(schema)).filter((id) => schema[id]);
    const next = full.filter((x) => x !== from);
    const fi = full.indexOf(from);
    const ti = full.indexOf(to);
    next.splice(next.indexOf(to) + (fi < ti ? 1 : 0), 0, from);
    setPropOrder(db.id, next);
  };

  return (
    <div className="db-row-props">
      {list.map((id) => {
        const p = schema[id];
        return (
          <div
            key={id}
            className={cx('db-row-prop', drag?.over === id && drag.id !== id && 'drop-target', hidden.includes(id) && 'is-hidden')}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              if (drag.over !== id) setDrag({ ...drag, over: id });
            }}
            onDrop={(e) => {
              if (!drag) return;
              e.preventDefault();
              if (drag.id !== id) reorder(drag.id, id);
              setDrag(null);
            }}
          >
            <div
              className="db-row-prop-name"
              ref={(el) => {
                nameRefs.current[id] = el;
              }}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/x-db-prop', id);
                setDrag({ id });
              }}
              onDragEnd={() => setDrag(null)}
              onClick={(e) => setMenu({ propId: id, el: e.currentTarget })}
            >
              <span className="db-row-prop-grip">
                <GripVertical size={14} />
              </span>
              <PropIcon type={p.type} size={16} />
              <span className="ellipsis">{p.name}</span>
            </div>
            <PropertyCell db={db} row={row} prop={p} ctx={ctx} variant="page" />
          </div>
        );
      })}
      {hidden.length > 0 && (
        <button className="db-row-props-more" onClick={() => setShowHidden(!showHidden)}>
          {showHidden ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          {showHidden ? `Hide ${hidden.length} ${hidden.length === 1 ? 'property' : 'properties'}` : `${hidden.length} more ${hidden.length === 1 ? 'property' : 'properties'}`}
        </button>
      )}
      <button className="db-row-props-add" onClick={(e) => setAddEl(e.currentTarget)}>
        <Plus size={16} /> Add a property
      </button>
      {menu && <PropertyMenu db={db} propId={menu.propId} anchor={menu.el} context="page" sampleRowId={row.id} onClose={() => setMenu(null)} />}
      {addEl && (
        <AddPropertyMenu
          dbId={db.id}
          anchor={addEl}
          onClose={() => setAddEl(null)}
          onCreated={(id) =>
            setTimeout(() => {
              const el = nameRefs.current[id];
              if (el) setMenu({ propId: id, el });
            }, 30)
          }
        />
      )}
    </div>
  );
}

export default RowProperties;
