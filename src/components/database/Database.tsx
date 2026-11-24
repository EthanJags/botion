import { useCallback, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { ArrowUpDown, ArrowUpRight, ChevronDown, Copy, ListFilter, MoreHorizontal, Pencil, Plus, Search, Settings2, Trash2, X } from 'lucide-react';
import { Menu, MenuList, type MenuItem } from '../ui/Menu';
import { Popover } from '../ui/Popover';
import { navigate, openPage, setText, useStore } from '../../lib/store';
import type { Block, DbView, ID, ViewType } from '../../lib/types';
import { VIEW_LABEL } from '../../lib/db';
import { cx, escapeHtml, plainText, uid } from '../../lib/utils';
import { getRows, makeCtx } from '../../lib/dbquery';
import { ViewIcon } from './icons';
import { useSchemaRepair } from './hooks';
import { addView, changeViewType, createRow, deleteView, duplicateView, moveView, setActiveView, updateView } from './actions';
import { DbUiContext, type DbUi, type ViewProps } from './context';
import { FilterBar, newFilter, PropertyPicker, SortEditor } from './FilterSort';
import { ViewSettings } from './ViewSettings';
import { TableView } from './TableView';
import { BoardView } from './BoardView';
import { ListView } from './ListView';
import { GalleryView } from './GalleryView';
import { CalendarView } from './CalendarView';
import { TimelineView } from './TimelineView';
import './database.css';
import { AutoFocusInput, useAutoFocus } from './hooks';

const EMPTY: Block[] = [];
const VIEW_TYPES: ViewType[] = ['table', 'board', 'list', 'gallery', 'calendar', 'timeline'];

function DbTitle({ db }: { db: Block }) {
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? plainText(db.text);
  return (
    <input
      className="db-title-input"
      value={value}
      placeholder="Untitled"
      onFocus={() => setDraft(plainText(db.text))}
      onChange={(e) => {
        setDraft(e.target.value);
        setText(db.id, escapeHtml(e.target.value));
      }}
      onBlur={() => setDraft(null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

function ViewTab({ db, view, active, onDragStart, onDrop }: { db: Block; view: DbView; active: boolean; onDragStart: () => void; onDrop: () => void }) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [settings, setSettingsOpen] = useState<HTMLElement | null>(null);
  const [name, setName] = useState(view.name);
  const ref = useRef<HTMLButtonElement>(null);
  const items: MenuItem[] = [
    { label: 'Edit view', icon: <Settings2 />, onClick: () => setSettingsOpen(ref.current) },
    {
      label: 'Layout',
      icon: <ViewIcon type={view.type} />,
      hint: VIEW_LABEL[view.type],
      submenu: VIEW_TYPES.map((t) => ({ label: VIEW_LABEL[t], icon: <ViewIcon type={t} />, checked: view.type === t, onClick: () => changeViewType(db.id, view.id, t) })),
    },
    { label: 'Duplicate view', icon: <Copy />, onClick: () => duplicateView(db.id, view.id) },
  ];
  if ((db.props.views?.length || 0) > 1) items.push({ label: 'Delete view', icon: <Trash2 />, danger: true, onClick: () => deleteView(db.id, view.id) });
  return (
    <>
      <button
        ref={ref}
        className={cx('db-tab', active && 'active')}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/x-db-view', view.id);
          onDragStart();
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onDrop();
        }}
        onClick={(e) => {
          if (active) {
            setName(view.name);
            setMenu(e.currentTarget);
          } else setActiveView(db.id, view.id);
        }}
      >
        <ViewIcon type={view.type} />
        <span className="db-tab-name">{view.name}</span>
      </button>
      {menu && (
        <Popover anchor={menu} onClose={() => setMenu(null)}>
          <MenuList
            autoFocus={false}
            width={240}
            onClose={() => setMenu(null)}
            header={
              <div className="db-menu-input row">
                <span className="db-menu-type-icon">
                  <Pencil size={14} />
                </span>
                <AutoFocusInput
                  className="input"
                  
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (e.target.value.trim()) updateView(db.id, view.id, { name: e.target.value }, 'viewname:' + view.id);
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') setMenu(null);
                  }}
                />
              </div>
            }
            items={items}
          />
        </Popover>
      )}
      {settings && <ViewSettings db={db} view={view} anchor={settings} onClose={() => setSettingsOpen(null)} />}
    </>
  );
}

export function Database({ blockId, inline }: { blockId: string; inline: boolean }) {
  const db = useStore((s) => s.blocks[blockId]);
  const rowBlocks = useStore(
    useShallow((s) => {
      const b = s.blocks[blockId];
      if (!b || !b.children.length) return EMPTY;
      const out: Block[] = [];
      for (const id of b.children) {
        const r = s.blocks[id];
        if (r && !r.trashed) out.push(r);
      }
      return out;
    }),
  );
  const userName = useStore((s) => s.user.name);
  useSchemaRepair(db);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [openFilter, setOpenFilter] = useState<ID | null>(null);
  const [addViewAnchor, setAddViewAnchor] = useState<HTMLElement | null>(null);
  const [filterPick, setFilterPick] = useState<HTMLElement | null>(null);
  const [sortAnchor, setSortAnchor] = useState<{ el: HTMLElement; edit: boolean } | null>(null);
  const [settingsAnchor, setSettingsAnchor] = useState<HTMLElement | null>(null);
  const dragView = useRef<ID | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const views = db?.props.views || [];
  const view = views.find((v) => v.id === db?.props.activeView) || views[0];

  const ctx = useMemo(() => (db ? makeCtx(db, rowBlocks, useStore.getState().blocks, userName) : null), [db, rowBlocks, userName]);
  const rowsById = useMemo(() => {
    const m: Record<ID, Block> = {};
    for (const r of rowBlocks) m[r.id] = r;
    return m;
  }, [rowBlocks]);
  const rows = useMemo(() => (db && view && ctx ? getRows(db, view, rowsById, search, ctx) : EMPTY), [db, view, rowsById, search, ctx]);

  const addFilter = useCallback(
    (propId: ID) => {
      if (!db || !view) return;
      const p = db.props.schema?.[propId];
      if (!p) return;
      const f = newFilter(p);
      updateView(db.id, view.id, { filters: [...view.filters, f] });
      setOpenFilter(f.id);
    },
    [db, view],
  );
  const addSort = useCallback(
    (propId: ID, dir: 'asc' | 'desc') => {
      if (!db || !view) return;
      const rest = view.sorts.filter((s) => s.prop !== propId);
      updateView(db.id, view.id, { sorts: [{ id: uid(), prop: propId, dir }, ...rest] });
    },
    [db, view],
  );
  const newRow = useCallback<DbUi['newRow']>(
    (opts = {}) => {
      const id = createRow(blockId, { values: opts.values, view, afterId: opts.afterId, index: opts.index });
      if (opts.open) openPage(id, undefined, true);
      return id;
    },
    [blockId, view],
  );
  const ui = useMemo<DbUi | null>(() => (db && view && ctx ? { db, view, ctx, addFilter, addSort, newRow } : null), [db, view, ctx, addFilter, addSort, newRow]);

  if (!db) return null;

  if (!view || !ui || !ctx) {
    return (
      <div className={cx('db', inline ? 'db-inline' : 'db-full')}>
        {inline && <DbTitle db={db} />}
        <div className="db-empty-note">
          <button className="btn" onClick={() => addView(db.id, 'table')}>
            <Plus size={14} /> Add a view
          </button>
        </div>
      </div>
    );
  }

  const viewProps: ViewProps = { db, view, rows, ctx, inline };
  const hasBar = view.filters.length > 0 || view.sorts.length > 0;
  const activeFilters = view.filters.length > 0;

  let content: React.ReactNode;
  switch (view.type) {
    case 'board':
      content = <BoardView {...viewProps} />;
      break;
    case 'list':
      content = <ListView {...viewProps} />;
      break;
    case 'gallery':
      content = <GalleryView {...viewProps} />;
      break;
    case 'calendar':
      content = <CalendarView {...viewProps} />;
      break;
    case 'timeline':
      content = <TimelineView {...viewProps} />;
      break;
    default:
      content = <TableView {...viewProps} />;
  }

  return (
    <DbUiContext.Provider value={ui}>
      <div className={cx('db', inline ? 'db-inline' : 'db-full')} data-db={db.id}>
        {inline && (
          <div className="db-title-row">
            <DbTitle db={db} />
            <button className="icon-btn sm db-open-full" title="Open as full page" onClick={() => navigate(db.id)}>
              <ArrowUpRight size={16} />
            </button>
          </div>
        )}
        <div className="db-header">
          <div className="db-tabs">
            {views.map((v) => (
              <ViewTab
                key={v.id}
                db={db}
                view={v}
                active={v.id === view.id}
                onDragStart={() => (dragView.current = v.id)}
                onDrop={() => {
                  if (dragView.current && dragView.current !== v.id) moveView(db.id, dragView.current, views.findIndex((x) => x.id === v.id));
                  dragView.current = null;
                }}
              />
            ))}
            <button className="icon-btn sm db-add-view" title="Add a view" onClick={(e) => setAddViewAnchor(e.currentTarget)}>
              <Plus size={16} />
            </button>
          </div>
          <div className="db-toolbar">
            <button
              className={cx('icon-btn sm', activeFilters && 'db-tool-active')}
              title="Filter"
              onClick={(e) => setFilterPick(e.currentTarget)}
            >
              <ListFilter size={16} />
            </button>
            <button
              className={cx('icon-btn sm', view.sorts.length > 0 && 'db-tool-active')}
              title="Sort"
              onClick={(e) => setSortAnchor({ el: e.currentTarget, edit: view.sorts.length > 0 })}
            >
              <ArrowUpDown size={16} />
            </button>
            <div className={cx('db-search', (searchOpen || search) && 'open')}>
              <button
                className="icon-btn sm"
                title="Search"
                onClick={() => {
                  setSearchOpen(true);
                  requestAnimationFrame(() => searchRef.current?.focus());
                }}
              >
                <Search size={16} />
              </button>
              {(searchOpen || search) && (
                <>
                  <input
                    ref={searchRef}
                    value={search}
                    placeholder="Type to search…"
                    onChange={(e) => setSearch(e.target.value)}
                    onBlur={() => !search && setSearchOpen(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setSearch('');
                        setSearchOpen(false);
                      }
                    }}
                  />
                  {search && (
                    <button
                      className="icon-btn sm"
                      onClick={() => {
                        setSearch('');
                        setSearchOpen(false);
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </>
              )}
            </div>
            <button className="icon-btn sm" title="View settings" onClick={(e) => setSettingsAnchor(e.currentTarget)}>
              <MoreHorizontal size={16} />
            </button>
            <button className="btn btn-primary btn-sm db-new-btn" onClick={() => newRow({ open: true })}>
              New
            </button>
          </div>
        </div>
        {hasBar && <FilterBar db={db} view={view} openFilter={openFilter} setOpenFilter={setOpenFilter} />}
        <div className="db-view">{content}</div>

        {addViewAnchor && (
          <Menu
            anchor={addViewAnchor}
            onClose={() => setAddViewAnchor(null)}
            width={220}
            items={[
              { section: true, label: 'Add a view' },
              ...VIEW_TYPES.map((t) => ({ label: VIEW_LABEL[t], icon: <ViewIcon type={t} />, onClick: () => addView(db.id, t) })),
            ]}
          />
        )}
        {filterPick && <PropertyPicker db={db} view={view} anchor={filterPick} onClose={() => setFilterPick(null)} onPick={(p) => addFilter(p.id)} />}
        {sortAnchor &&
          (sortAnchor.edit ? (
            <SortEditor db={db} view={view} anchor={sortAnchor.el} onClose={() => setSortAnchor(null)} />
          ) : (
            <PropertyPicker db={db} view={view} anchor={sortAnchor.el} placeholder="Sort by…" onClose={() => setSortAnchor(null)} onPick={(p) => addSort(p.id, 'asc')} />
          ))}
        {settingsAnchor && <ViewSettings db={db} view={view} anchor={settingsAnchor} onClose={() => setSettingsAnchor(null)} />}
      </div>
    </DbUiContext.Provider>
  );
}

export default Database;
