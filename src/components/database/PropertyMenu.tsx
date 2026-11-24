import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  ListFilter,
  Sigma,
  Trash2,
  WrapText,
  Table2,
} from 'lucide-react';
import { Popover, type Anchor } from '../ui/Popover';
import { Menu, MenuList, type MenuItem } from '../ui/Menu';
import { PageIcon } from '../ui/PageIcon';
import { getBlock, pageTitle, transact, useStore } from '../../lib/store';
import type { Block, DbView, ID, PropDef, PropType } from '../../lib/types';
import { PROP_LABEL, TITLE_PROP } from '../../lib/db';
import { FORMULA_FUNCTIONS, toText, tryFormula } from '../../lib/formula';
import { formulaInput, makeCtx, NUMBER_FORMAT_LABEL } from '../../lib/dbquery';
import { PROP_TYPE_GROUPS, PropIcon } from './icons';
import { DATE_FORMATS, OptionsEditor } from './editors';
import { addProp, changePropType, deleteProp, duplicateProp, updateProp, updateView } from './actions';
import { useDbUi } from './context';
import { AutoFocusInput, useAutoFocus, useFocusMenuSearch } from './hooks';

export function typeMenuItems(onPick: (t: PropType) => void, current?: PropType): MenuItem[] {
  const out: MenuItem[] = [];
  for (const g of PROP_TYPE_GROUPS) {
    out.push({ section: true, label: g.label });
    for (const t of g.types)
      out.push({ label: PROP_LABEL[t], icon: <PropIcon type={t} size={16} className="" />, checked: current === t, keywords: t, onClick: () => onPick(t) });
  }
  return out;
}

/** "+" / "Add a property" menu: pick a type, creates the property and reports its id. */
export function AddPropertyMenu({
  dbId,
  anchor,
  onClose,
  onCreated,
  viewId,
  after,
  before,
  placement,
}: {
  dbId: ID;
  anchor: Anchor;
  onClose: () => void;
  onCreated?: (id: ID) => void;
  viewId?: ID;
  after?: ID;
  before?: ID;
  placement?: 'bottom-start' | 'bottom-end' | 'right-start';
}) {
  useFocusMenuSearch();
  return (
    <Menu
      anchor={anchor}
      placement={placement}
      onClose={onClose}
      search
      placeholder="Search for a property type…"
      items={typeMenuItems((t) => {
        const id = addProp(dbId, t, { viewId, after, before });
        onCreated?.(id);
      })}
    />
  );
}

// ---------------------------------------------------------------------------

export function FormulaEditor({ dbId, propId, anchor, onClose, sampleRowId }: { dbId: ID; propId: ID; anchor: Anchor; onClose: () => void; sampleRowId?: ID }) {
  const db = useStore((s) => s.blocks[dbId]);
  const prop = db?.props.schema?.[propId];
  const [src, setSrc] = useState(prop?.formula || '');
  const ref = useAutoFocus<HTMLTextAreaElement>({ end: true });
  const rows = useMemo(() => (db ? (db.children.map((id) => getBlock(id)).filter((b) => b && !b.trashed) as Block[]) : []), [db]);
  const sample = (sampleRowId && getBlock(sampleRowId)) || rows[0];
  const props = Object.values(db?.props.schema || {}).filter((p) => p.id !== propId);
  const result = useMemo(() => {
    if (!db) return { value: null, error: undefined as string | undefined };
    const ctx = makeCtx(db, rows, useStore.getState().blocks, useStore.getState().user.name);
    return tryFormula(src, {
      prop: (name) => {
        const p = props.find((x) => x.name === name) || props.find((x) => x.name.toLowerCase() === name.toLowerCase());
        if (!p) throw new Error(`Property "${name}" not found`);
        if (!sample) return null;
        return formulaInput(sample, p, ctx);
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, db, sample]);
  if (!db || !prop) return null;
  const insert = (text: string) => {
    const el = ref.current;
    if (!el) return setSrc(src + text);
    const s = el.selectionStart;
    const e = el.selectionEnd;
    const next = src.slice(0, s) + text + src.slice(e);
    setSrc(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + text.length, s + text.length);
    });
  };
  const save = () => {
    updateProp(dbId, propId, { formula: src });
    onClose();
  };
  return (
    <Popover anchor={anchor} onClose={save} placement="bottom-start">
      <div className="db-formula">
        <div className="db-formula-head">
          <Sigma size={14} /> <span className="grow">Edit formula</span>
          <button className="btn btn-primary btn-sm" onClick={save}>
            Done
          </button>
        </div>
        <textarea
          ref={ref}
          className="db-formula-input"
          value={src}
          spellCheck={false}
          placeholder='Type a formula, e.g. prop("Price") * 2'
          onChange={(e) => setSrc(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              save();
            }
          }}
        />
        <div className={result.error ? 'db-formula-preview error' : 'db-formula-preview'}>
          {result.error ? result.error : src.trim() ? <>= {toText(result.value) || <span className="faint">Empty</span>}</> : <span className="faint">Preview appears here</span>}
          {sample && !result.error && src.trim() && <span className="faint"> · for “{pageTitle(sample)}”</span>}
        </div>
        <div className="db-formula-ref">
          <div className="db-formula-col">
            <div className="db-opt-section">Properties</div>
            {props.map((p) => (
              <div key={p.id} className="db-formula-item" onClick={() => insert(`prop("${p.name}")`)}>
                <PropIcon type={p.type} />
                <span className="ellipsis">{p.name}</span>
              </div>
            ))}
            <div className="db-opt-section">Built-ins</div>
            {['true', 'false', 'and', 'or', 'not'].map((k) => (
              <div key={k} className="db-formula-item" onClick={() => insert(k === 'not' ? 'not ' : ` ${k} `)}>
                <code>{k}</code>
              </div>
            ))}
          </div>
          <div className="db-formula-col">
            <div className="db-opt-section">Functions</div>
            {FORMULA_FUNCTIONS.map((f) => (
              <div key={f.name} className="db-formula-item" title={f.desc} onClick={() => insert(f.name + '(')}>
                <code>{f.name}</code>
                <span className="faint ellipsis">{f.desc}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Popover>
  );
}

// ---------------------------------------------------------------------------

type PageVisibility = 'show' | 'empty' | 'hide';

export function pageVisibility(db: Block, propId: ID): PageVisibility {
  return (db.props.pageVisibility as Record<ID, PageVisibility> | undefined)?.[propId] || 'show';
}

function setPageVisibility(dbId: ID, propId: ID, v: PageVisibility) {
  transact((tx) => {
    const d = tx.get(dbId);
    if (!d) return;
    tx.setProps(dbId, { pageVisibility: { ...(d.props.pageVisibility || {}), [propId]: v } });
  });
}

/**
 * Property header menu: rename, change type, type-specific config, sort/filter/hide,
 * insert left/right, duplicate, delete.
 */
export function PropertyMenu({
  db,
  propId,
  view,
  anchor,
  onClose,
  context,
  sampleRowId,
}: {
  db: Block;
  propId: ID;
  view?: DbView;
  anchor: Anchor;
  onClose: () => void;
  context: 'table' | 'page' | 'other';
  sampleRowId?: ID;
}) {
  const live = useStore((s) => s.blocks[db.id]) || db;
  const prop = live.props.schema?.[propId];
  const ui = useDbUi();
  const [name, setName] = useState(prop?.name || '');
  const [sub, setSub] = useState<'formula' | 'add-left' | 'add-right' | null>(null);
  const keep = useRef(false);
  const inputRef = useAutoFocus<HTMLInputElement>({ select: true });
  if (!prop) return null;

  const close = () => {
    if (keep.current) {
      keep.current = false;
      return;
    }
    onClose();
  };
  const isTitle = prop.id === TITLE_PROP;
  const selectLike = prop.type === 'select' || prop.type === 'multi_select' || prop.type === 'status';

  const items: MenuItem[] = [];
  if (!isTitle)
    items.push({
      label: 'Type',
      icon: <PropIcon type={prop.type} size={16} className="" />,
      hint: PROP_LABEL[prop.type],
      submenu: typeMenuItems((t) => changePropType(db.id, prop.id, t), prop.type),
    });
  if (prop.type === 'number')
    items.push({
      label: 'Number format',
      hint: NUMBER_FORMAT_LABEL[prop.numberFormat || 'number'],
      icon: <PropIcon type="number" size={16} className="" />,
      submenu: Object.entries(NUMBER_FORMAT_LABEL).map(([id, label]) => ({
        label,
        checked: (prop.numberFormat || 'number') === id,
        onClick: () => updateProp(db.id, prop.id, { numberFormat: id as PropDef['numberFormat'] }),
      })),
    });
  if (prop.type === 'date' || prop.type === 'created_time' || prop.type === 'last_edited_time')
    items.push({
      label: 'Date format',
      hint: DATE_FORMATS.find((f) => f.id === (prop.dateFormat || 'full'))?.label,
      icon: <PropIcon type="date" size={16} className="" />,
      submenu: DATE_FORMATS.map((f) => ({ label: f.label, checked: (prop.dateFormat || 'full') === f.id, onClick: () => updateProp(db.id, prop.id, { dateFormat: f.id }) })),
    });
  if (prop.type === 'formula')
    items.push({
      label: 'Edit formula',
      icon: <Sigma />,
      hint: prop.formula ? prop.formula.slice(0, 24) : undefined,
      onClick: () => {
        keep.current = true;
        setSub('formula');
      },
    });
  if (prop.type === 'relation') {
    const dbs = Object.values(useStore.getState().blocks).filter((b) => b.type === 'database' && !b.trashed);
    items.push({
      label: 'Related to',
      icon: <Table2 />,
      hint: prop.relationDb ? pageTitle(getBlock(prop.relationDb)) : 'Choose…',
      submenu: dbs.map((d) => ({
        label: pageTitle(d) + (d.id === db.id ? ' (this database)' : ''),
        icon: <PageIcon page={d} size={16} />,
        checked: prop.relationDb === d.id,
        onClick: () => updateProp(db.id, prop.id, { relationDb: d.id }),
      })),
    });
  }
  if (prop.type === 'unique_id')
    items.push({
      label: 'Prefix',
      icon: <PropIcon type="unique_id" size={16} className="" />,
      hint: prop.prefix || 'None',
      render: () => <PrefixEditor dbId={db.id} prop={prop} />,
    });
  if (items.length) items.push({ divider: true, label: '' });

  if (view && context === 'table') {
    items.push(
      {
        label: 'Filter',
        icon: <ListFilter />,
        onClick: () => ui?.addFilter(prop.id),
      },
      { label: 'Sort ascending', icon: <ArrowUp />, onClick: () => ui?.addSort(prop.id, 'asc') },
      { label: 'Sort descending', icon: <ArrowDown />, onClick: () => ui?.addSort(prop.id, 'desc') },
    );
    if (!isTitle) items.push({ label: 'Hide in view', icon: <EyeOff />, onClick: () => updateView(db.id, view.id, { hidden: [...view.hidden, prop.id] }) });
    items.push({
      label: 'Wrap column',
      icon: <WrapText />,
      checked: !!(view as any).wrapCols?.[prop.id],
      onClick: () => updateView(db.id, view.id, { wrapCols: { ...((view as any).wrapCols || {}), [prop.id]: !(view as any).wrapCols?.[prop.id] } }),
    });
    items.push({ divider: true, label: '' });
    items.push(
      {
        label: 'Insert left',
        icon: <ArrowLeftToLine />,
        onClick: () => {
          keep.current = true;
          setSub('add-left');
        },
      },
      {
        label: 'Insert right',
        icon: <ArrowRightToLine />,
        onClick: () => {
          keep.current = true;
          setSub('add-right');
        },
      },
    );
  }
  if (context === 'page' && !isTitle) {
    const vis = pageVisibility(live, prop.id);
    items.push({
      label: 'Property visibility',
      icon: <Eye />,
      hint: vis === 'show' ? 'Always show' : vis === 'empty' ? 'Hide when empty' : 'Always hide',
      submenu: [
        { label: 'Always show', checked: vis === 'show', onClick: () => setPageVisibility(db.id, prop.id, 'show') },
        { label: 'Hide when empty', checked: vis === 'empty', onClick: () => setPageVisibility(db.id, prop.id, 'empty') },
        { label: 'Always hide', checked: vis === 'hide', onClick: () => setPageVisibility(db.id, prop.id, 'hide') },
      ],
    });
  }
  if (!isTitle) {
    items.push({ label: 'Duplicate property', icon: <Copy />, onClick: () => duplicateProp(db.id, prop.id, view?.id) });
    items.push({ label: 'Delete property', icon: <Trash2 />, danger: true, onClick: () => deleteProp(db.id, prop.id) });
  }

  if (sub === 'formula') return <FormulaEditor dbId={db.id} propId={prop.id} anchor={anchor} onClose={onClose} sampleRowId={sampleRowId} />;
  if (sub === 'add-left' || sub === 'add-right')
    return (
      <AddPropertyMenu
        dbId={db.id}
        anchor={anchor}
        onClose={onClose}
        viewId={view?.id}
        {...(sub === 'add-left' ? { before: prop.id } : { after: prop.id })}
        onCreated={(id) => {
          if (view?.order?.length) {
            const order = view.order.filter((x) => x !== id);
            const i = order.indexOf(prop.id);
            order.splice(sub === 'add-left' ? i : i + 1, 0, id);
            updateView(db.id, view.id, { order });
          }
        }}
      />
    );

  return (
    <Popover anchor={anchor} onClose={onClose} placement="bottom-start">
      <MenuList
        width={selectLike ? 280 : 260}
        autoFocus={false}
        onClose={close}
        header={
          <>
            <div className="db-menu-input row">
              <span className="db-menu-type-icon">
                <PropIcon type={prop.type} size={16} className="" />
              </span>
              <input
                ref={inputRef}
                className="input"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (e.target.value.trim()) updateProp(db.id, prop.id, { name: e.target.value }, 'propname:' + prop.id);
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') onClose();
                }}
              />
            </div>
            {selectLike && <OptionsEditor dbId={db.id} propId={prop.id} />}
            {selectLike && <div className="menu-divider" />}
          </>
        }
        items={items}
      />
    </Popover>
  );
}

function PrefixEditor({ dbId, prop }: { dbId: ID; prop: PropDef }) {
  const [v, setV] = useState(prop.prefix || '');
  return (
    <div className="db-menu-input" style={{ width: 220, padding: 8 }}>
      <AutoFocusInput
        
        className="input"
        placeholder="e.g. TASK"
        value={v}
        onChange={(e) => {
          const s = e.target.value.replace(/[^A-Za-z0-9_]/g, '').toUpperCase();
          setV(s);
          updateProp(dbId, prop.id, { prefix: s }, 'prefix:' + prop.id);
        }}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>
        IDs look like {v ? `${v}-1` : '1'}
      </div>
    </div>
  );
}
