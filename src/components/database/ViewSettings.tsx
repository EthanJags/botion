import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Layers,
  Maximize2,
  PanelRight,
  Calendar,
  Trash2,
  WrapText,
  Search,
  Columns2,
  Square,
} from 'lucide-react';
import { Popover, type Anchor } from '../ui/Popover';
import { setSettings, useStore } from '../../lib/store';
import type { Block, DbView, ID, ViewType } from '../../lib/types';
import { TITLE_PROP, VIEW_LABEL } from '../../lib/db';
import { cx, fuzzyMatch } from '../../lib/utils';
import { getGroups, GROUPABLE, makeCtx, viewPropOrder } from '../../lib/dbquery';
import { PropIcon, ViewIcon } from './icons';
import { changeViewType, deleteView, duplicateView, updateView } from './actions';
import { useDbUi } from './context';
import { AutoFocusInput, useAutoFocus } from './hooks';

type Page = 'main' | 'layout' | 'properties' | 'group' | 'date' | 'open' | 'cover' | 'size';

const LAYOUTS: ViewType[] = ['table', 'board', 'timeline', 'calendar', 'list', 'gallery'];

function Row({ icon, label, hint, onClick, chevron = true, right }: { icon?: React.ReactNode; label: string; hint?: string; onClick?: () => void; chevron?: boolean; right?: React.ReactNode }) {
  return (
    <div className="menu-item" onClick={onClick}>
      {icon && <span className="menu-icon">{icon}</span>}
      <span className="menu-label">{label}</span>
      {hint && <span className="menu-hint">{hint}</span>}
      {right}
      {chevron && !right && <ChevronRight size={14} className="menu-chevron" />}
    </div>
  );
}

export function ViewSettings({ db, view, anchor, onClose, initialPage = 'main' }: { db: Block; view: DbView; anchor: Anchor; onClose: () => void; initialPage?: Page }) {
  const [page, setPage] = useState<Page>(initialPage);
  const [name, setName] = useState(view.name);
  const [q, setQ] = useState('');
  const [drag, setDrag] = useState<ID | null>(null);
  const openIn = useStore((s) => s.settings.openPagesIn);
  const ui = useDbUi();
  const schema = db.props.schema || {};
  const order = viewPropOrder(db, view);
  const groupProp = view.groupBy ? schema[view.groupBy] : undefined;
  const dateProp = view.dateProp ? schema[view.dateProp] : undefined;
  const patch = (p: Partial<DbView> & Record<string, any>) => updateView(db.id, view.id, p);
  const shownCount = order.filter((id) => !view.hidden.includes(id)).length;

  const back = (title: string) => (
    <div className="db-vs-head">
      <button className="icon-btn sm" onClick={() => setPage('main')}>
        <ChevronLeft size={16} />
      </button>
      <span className="db-vs-title">{title}</span>
    </div>
  );

  let body: React.ReactNode;
  if (page === 'main') {
    body = (
      <>
        <div className="db-vs-section">View options</div>
        <div className="db-menu-input row">
          <span className="db-menu-type-icon">
            <ViewIcon type={view.type} size={16} />
          </span>
          <input
            className="input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (e.target.value.trim()) updateView(db.id, view.id, { name: e.target.value }, 'viewname:' + view.id);
            }}
            onKeyDown={(e) => e.key === 'Enter' && onClose()}
          />
        </div>
        <Row icon={<ViewIcon type={view.type} />} label="Layout" hint={VIEW_LABEL[view.type]} onClick={() => setPage('layout')} />
        <Row icon={<Eye size={16} />} label="Properties" hint={`${shownCount} shown`} onClick={() => setPage('properties')} />
        {(view.type === 'board' || view.type === 'table' || view.type === 'list') && (
          <Row icon={<Layers size={16} />} label="Group" hint={groupProp?.name || 'None'} onClick={() => setPage('group')} />
        )}
        {(view.type === 'calendar' || view.type === 'timeline') && (
          <Row icon={<Calendar size={16} />} label={view.type === 'calendar' ? 'Show calendar by' : 'Show timeline by'} hint={dateProp?.name || 'None'} onClick={() => setPage('date')} />
        )}
        {(view.type === 'gallery' || view.type === 'board') && (
          <>
            <Row
              icon={<ImageIcon size={16} />}
              label="Card preview"
              hint={view.cardCover === 'cover' ? 'Page cover' : view.cardCover === 'content' ? 'Page content' : 'None'}
              onClick={() => setPage('cover')}
            />
            <Row icon={<Square size={16} />} label="Card size" hint={(view.cardSize || 'medium').replace(/^./, (c) => c.toUpperCase())} onClick={() => setPage('size')} />
          </>
        )}
        {view.type === 'table' && (
          <Row
            icon={<WrapText size={16} />}
            label="Wrap all content"
            chevron={false}
            onClick={() => patch({ wrap: !view.wrap })}
            right={<span className={cx('toggle-switch', view.wrap && 'on')} />}
          />
        )}
        <Row
          icon={openIn === 'side' ? <PanelRight size={16} /> : openIn === 'center' ? <Columns2 size={16} /> : <Maximize2 size={16} />}
          label="Open pages in"
          hint={openIn === 'side' ? 'Side peek' : openIn === 'center' ? 'Center peek' : 'Full page'}
          onClick={() => setPage('open')}
        />
        <div className="menu-divider" />
        <Row
          icon={<Copy size={16} />}
          label="Duplicate view"
          chevron={false}
          onClick={() => {
            duplicateView(db.id, view.id);
            onClose();
          }}
        />
        {(db.props.views?.length || 0) > 1 && (
          <div
            className="menu-item danger"
            onClick={() => {
              deleteView(db.id, view.id);
              onClose();
            }}
          >
            <span className="menu-icon">
              <Trash2 size={16} />
            </span>
            <span className="menu-label">Delete view</span>
          </div>
        )}
      </>
    );
  } else if (page === 'layout') {
    body = (
      <>
        {back('Layout')}
        <div className="db-vs-layouts">
          {LAYOUTS.map((t) => (
            <button key={t} className={cx('db-vs-layout', view.type === t && 'active')} onClick={() => changeViewType(db.id, view.id, t)}>
              <ViewIcon type={t} size={20} />
              <span>{VIEW_LABEL[t]}</span>
            </button>
          ))}
        </div>
        {view.type === 'table' && (
          <Row label="Wrap all content" chevron={false} onClick={() => patch({ wrap: !view.wrap })} right={<span className={cx('toggle-switch', view.wrap && 'on')} />} />
        )}
        {(view.type === 'board' || view.type === 'table' || view.type === 'list') && <Row label="Group by" hint={groupProp?.name || 'None'} onClick={() => setPage('group')} />}
        {(view.type === 'calendar' || view.type === 'timeline') && <Row label="Show by" hint={dateProp?.name || 'None'} onClick={() => setPage('date')} />}
        {(view.type === 'gallery' || view.type === 'board') && (
          <>
            <Row label="Card preview" hint={view.cardCover || 'none'} onClick={() => setPage('cover')} />
            <Row label="Card size" hint={view.cardSize || 'medium'} onClick={() => setPage('size')} />
          </>
        )}
      </>
    );
  } else if (page === 'properties') {
    const list = order.filter((id) => fuzzyMatch(q, schema[id].name));
    const titleLocked = view.type === 'table';
    const nonTitle = order.filter((id) => !(titleLocked && id === TITLE_PROP));
    const allShown = nonTitle.every((id) => !view.hidden.includes(id));
    body = (
      <>
        {back('Properties')}
        <div className="db-menu-input">
          <div className="menu-search" style={{ margin: 0 }}>
            <Search size={14} />
            <AutoFocusInput  placeholder="Search for a property…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        <div className="db-vs-subhead">
          <span className="grow">Shown in {view.type}</span>
          <button className="db-link-btn" onClick={() => patch({ hidden: allShown ? nonTitle : [] })}>
            {allShown ? 'Hide all' : 'Show all'}
          </button>
        </div>
        <div className="menu-items">
          {list.map((id) => {
            const p = schema[id];
            const hidden = view.hidden.includes(id) && !(titleLocked && id === TITLE_PROP);
            return (
              <div
                key={id}
                className={cx('menu-item db-vs-prop', drag === id && 'dragging')}
                draggable={!q}
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/x-db-prop', id);
                  setDrag(id);
                }}
                onDragOver={(e) => drag && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!drag || drag === id) return;
                  const from = order.indexOf(drag);
                  const to = order.indexOf(id);
                  const next = order.filter((x) => x !== drag);
                  next.splice(next.indexOf(id) + (from < to ? 1 : 0), 0, drag);
                  patch({ order: next });
                  setDrag(null);
                }}
                onDragEnd={() => setDrag(null)}
              >
                <GripVertical size={14} className="db-opt-grip" />
                <span className="menu-icon">
                  <PropIcon type={p.type} size={16} className="" />
                </span>
                <span className={cx('menu-label', hidden && 'faint')}>{p.name}</span>
                {!(titleLocked && id === TITLE_PROP) && (
                  <button
                    className="icon-btn sm"
                    onClick={() => patch({ hidden: hidden ? view.hidden.filter((h) => h !== id) : [...view.hidden, id] })}
                    title={hidden ? 'Show' : 'Hide'}
                  >
                    {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </>
    );
  } else if (page === 'group') {
    const candidates = Object.values(schema).filter((p) => GROUPABLE.includes(p.type));
    const groups = groupProp ? getGroups(db, view, [], ui?.ctx || makeCtx(db, [])) || [] : [];
    const hiddenGroups = view.hiddenGroups || [];
    body = (
      <>
        {back('Group')}
        <div className="db-vs-subhead">Group by</div>
        <div className="menu-items">
          {view.type !== 'board' && (
            <div className="menu-item" onClick={() => patch({ groupBy: undefined })}>
              <span className="menu-label">None</span>
              {!view.groupBy && <span className="menu-check">✓</span>}
            </div>
          )}
          {candidates.map((p) => (
            <div key={p.id} className="menu-item" onClick={() => patch({ groupBy: p.id, hiddenGroups: [] })}>
              <span className="menu-icon">
                <PropIcon type={p.type} size={16} className="" />
              </span>
              <span className="menu-label">{p.name}</span>
              {view.groupBy === p.id && <span className="menu-check">✓</span>}
            </div>
          ))}
          {!candidates.length && <div className="menu-empty">Add a Select, Status or Checkbox property to group by.</div>}
        </div>
        {groups.length > 0 && (
          <>
            <div className="menu-divider" />
            <div className="db-vs-subhead">
              <span className="grow">Groups</span>
              <button className="db-link-btn" onClick={() => patch({ hiddenGroups: hiddenGroups.length ? [] : groups.map((g) => g.id) })}>
                {hiddenGroups.length ? 'Show all' : 'Hide all'}
              </button>
            </div>
            <div className="menu-items">
              {groups.map((g) => {
                const hidden = hiddenGroups.includes(g.id);
                return (
                  <div key={g.id} className="menu-item">
                    <span className="menu-label">
                      {g.option ? <span className={cx('tag', 'tag-' + g.color, groupProp?.type === 'status' && 'status')}>{g.label}</span> : g.label}
                    </span>
                    <button
                      className="icon-btn sm"
                      onClick={() => patch({ hiddenGroups: hidden ? hiddenGroups.filter((x) => x !== g.id) : [...hiddenGroups, g.id] })}
                    >
                      {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </>
    );
  } else if (page === 'date') {
    const dates = Object.values(schema).filter((p) => p.type === 'date' || p.type === 'created_time' || p.type === 'last_edited_time');
    body = (
      <>
        {back(view.type === 'calendar' ? 'Show calendar by' : 'Show timeline by')}
        <div className="menu-items">
          {dates.map((p) => (
            <div key={p.id} className="menu-item" onClick={() => patch({ dateProp: p.id })}>
              <span className="menu-icon">
                <PropIcon type={p.type} size={16} className="" />
              </span>
              <span className="menu-label">{p.name}</span>
              {view.dateProp === p.id && <span className="menu-check">✓</span>}
            </div>
          ))}
          {!dates.length && <div className="menu-empty">No date properties</div>}
        </div>
      </>
    );
  } else if (page === 'open') {
    const opts: { id: 'side' | 'center' | 'full'; label: string; desc: string; icon: React.ReactNode }[] = [
      { id: 'side', label: 'Side peek', desc: 'Open pages on the side. Keeps the view behind interactive.', icon: <PanelRight size={16} /> },
      { id: 'center', label: 'Center peek', desc: 'Open pages in a focused, centered modal.', icon: <Columns2 size={16} /> },
      { id: 'full', label: 'Full page', desc: 'Open pages in full page.', icon: <Maximize2 size={16} /> },
    ];
    body = (
      <>
        {back('Open pages in')}
        <div className="menu-items">
          {opts.map((o) => (
            <div key={o.id} className="menu-item db-vs-open" onClick={() => setSettings({ openPagesIn: o.id })}>
              <span className="menu-icon">{o.icon}</span>
              <span className="menu-label">
                <div>{o.label}</div>
                <div className="db-vs-desc">{o.desc}</div>
              </span>
              {openIn === o.id && <span className="menu-check">✓</span>}
            </div>
          ))}
        </div>
      </>
    );
  } else if (page === 'cover') {
    const opts: { id: DbView['cardCover']; label: string }[] = [
      { id: 'none', label: 'None' },
      { id: 'cover', label: 'Page cover' },
      { id: 'content', label: 'Page content' },
    ];
    body = (
      <>
        {back('Card preview')}
        <div className="menu-items">
          {opts.map((o) => (
            <div key={o.id} className="menu-item" onClick={() => patch({ cardCover: o.id })}>
              <span className="menu-label">{o.label}</span>
              {(view.cardCover || 'none') === o.id && <span className="menu-check">✓</span>}
            </div>
          ))}
        </div>
      </>
    );
  } else if (page === 'size') {
    body = (
      <>
        {back('Card size')}
        <div className="menu-items">
          {(['small', 'medium', 'large'] as const).map((s) => (
            <div key={s} className="menu-item" onClick={() => patch({ cardSize: s })}>
              <span className="menu-label">{s[0].toUpperCase() + s.slice(1)}</span>
              {(view.cardSize || 'medium') === s && <span className="menu-check">✓</span>}
            </div>
          ))}
        </div>
      </>
    );
  }

  return (
    <Popover anchor={anchor} onClose={onClose} placement="bottom-end">
      <div className="menu db-view-settings" style={{ width: 290 }}>
        <div className="menu-items">{body}</div>
      </div>
    </Popover>
  );
}
