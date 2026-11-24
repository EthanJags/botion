import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react';
import { Menu } from '../ui/Menu';
import { PageIcon } from '../ui/PageIcon';
import { openPage } from '../../lib/store';
import type { Block, DateValue, ID } from '../../lib/types';
import { cx, parseISODate, plainText, toISODate } from '../../lib/utils';
import { CardProps, RowMenu, RowTitle } from './common';
import { setValue, updateView } from './actions';
import { DatePropPrompt, rowRange } from './CalendarView';
import { useDbUi, type ViewProps } from './context';

type Zoom = 'week' | 'month' | 'quarter';
const DAY_W: Record<Zoom, number> = { week: 96, month: 36, quarter: 12 };
const ZOOM_LABEL: Record<Zoom, string> = { week: 'Week', month: 'Month', quarter: 'Quarter' };
const DAY = 86400000;
const ROW_H = 36;

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
function diffDays(a: Date, b: Date) {
  return Math.round((a.getTime() - b.getTime()) / DAY);
}

interface Drag {
  rowId: ID;
  mode: 'move' | 'start' | 'end';
  startX: number;
  delta: number;
  moved: boolean;
}

export function TimelineView({ db, view, rows, ctx }: ViewProps) {
  const ui = useDbUi()!;
  const zoom: Zoom = (view as any).timelineZoom || 'month';
  const dayW = DAY_W[zoom];
  const [showTable, setShowTable] = useState(true);
  const [zoomMenu, setZoomMenu] = useState<HTMLElement | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<{ rowId: ID; day: number } | null>(null);
  const [menu, setMenu] = useState<{ row: Block; at: { x: number; y: number } } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const prop = view.dateProp ? db.props.schema?.[view.dateProp] : undefined;

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const ranges = useMemo(() => {
    const m = new Map<ID, { s: Date; e: Date } | null>();
    if (prop) for (const r of rows) m.set(r.id, rowRange(r, prop, ctx));
    return m;
  }, [rows, prop, ctx]);

  const { origin, totalDays } = useMemo(() => {
    let lo = addDays(today, zoom === 'quarter' ? -120 : zoom === 'month' ? -45 : -14);
    let hi = addDays(today, zoom === 'quarter' ? 300 : zoom === 'month' ? 120 : 45);
    for (const rg of ranges.values()) {
      if (!rg) continue;
      if (rg.s < lo) lo = addDays(rg.s, -14);
      if (rg.e > hi) hi = addDays(rg.e, 30);
    }
    lo = new Date(lo.getFullYear(), lo.getMonth(), 1);
    return { origin: lo, totalDays: diffDays(hi, lo) + 1 };
  }, [ranges, today, zoom]);

  const scrollToToday = (smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    const x = diffDays(today, origin) * dayW;
    el.scrollTo({ left: Math.max(0, x - el.clientWidth / 3), behavior: smooth ? 'smooth' : 'auto' });
  };
  useLayoutEffect(() => scrollToToday(), [zoom, prop?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!drag) return;
    const move = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const delta = Math.round((e.clientX - d.startX) / dayW);
      const moved = d.moved || Math.abs(e.clientX - d.startX) > 3;
      if (delta !== d.delta || moved !== d.moved) {
        dragRef.current = { ...d, delta, moved };
        setDrag(dragRef.current);
      }
    };
    const up = (e: MouseEvent) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d || !prop) return;
      if (!d.moved) {
        openPage(d.rowId, e, true);
        return;
      }
      if (!d.delta) return;
      const row = rows.find((r) => r.id === d.rowId);
      const v = row?.props.values?.[prop.id] as DateValue | undefined;
      if (!row || !v?.start) return;
      const shift = (s: string, n: number) => toISODate(addDays(parseISODate(s.slice(0, 10)), n)) + s.slice(10);
      const start = v.start;
      const end = v.end || v.start;
      let next: DateValue;
      if (d.mode === 'move') next = { start: shift(start, d.delta), ...(v.end ? { end: shift(end, d.delta) } : {}) };
      else if (d.mode === 'start') {
        let ns = shift(start, d.delta);
        if (ns.slice(0, 10) > end.slice(0, 10)) ns = end.slice(0, 10) + ns.slice(10);
        next = { start: ns, end };
      } else {
        let ne = shift(end, d.delta);
        if (ne.slice(0, 10) < start.slice(0, 10)) ne = start.slice(0, 10) + ne.slice(10);
        next = { start, end: ne };
      }
      if (next.end && next.end.slice(0, 10) === next.start.slice(0, 10) && !v.end) delete next.end;
      setValue(row.id, prop.id, next);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    document.body.style.cursor = drag.mode === 'move' ? 'grabbing' : 'ew-resize';
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [drag !== null, dayW, prop, rows]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!prop) return <DatePropPrompt db={db} viewId={view.id} label="Timeline views need a date property. Choose one:" />;
  const editable = prop.type === 'date';

  // header segments
  const months: { label: string; left: number; width: number }[] = [];
  const dayCells: { label: string; left: number; today: boolean; weekend: boolean; major: boolean }[] = [];
  for (let i = 0; i < totalDays; i++) {
    const d = addDays(origin, i);
    if (i === 0 || d.getDate() === 1) {
      const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      const w = Math.min(daysInMonth - d.getDate() + 1, totalDays - i) * dayW;
      months.push({ label: d.toLocaleDateString(undefined, { month: zoom === 'quarter' ? 'short' : 'long', year: 'numeric' }), left: i * dayW, width: w });
    }
    const showLabel = zoom !== 'quarter' || d.getDay() === 1;
    if (showLabel)
      dayCells.push({
        label: zoom === 'week' ? d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }) : String(d.getDate()),
        left: i * dayW,
        today: d.getTime() === today.getTime(),
        weekend: d.getDay() === 0 || d.getDay() === 6,
        major: d.getDay() === 1,
      });
  }
  const width = totalDays * dayW;
  const todayX = diffDays(today, origin) * dayW;

  const barGeom = (r: Block) => {
    const rg = ranges.get(r.id);
    if (!rg) return null;
    let s = diffDays(rg.s, origin);
    let e = diffDays(rg.e, origin);
    if (drag && drag.rowId === r.id && drag.moved) {
      if (drag.mode === 'move') {
        s += drag.delta;
        e += drag.delta;
      } else if (drag.mode === 'start') s = Math.min(e, s + drag.delta);
      else e = Math.max(s, e + drag.delta);
    }
    return { left: s * dayW, width: (e - s + 1) * dayW };
  };

  const startDrag = (e: React.MouseEvent, rowId: ID, mode: Drag['mode']) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (!editable && mode !== 'move') return;
    dragRef.current = { rowId, mode, startX: e.clientX, delta: 0, moved: false };
    if (!editable) dragRef.current.moved = false;
    setDrag(dragRef.current);
  };

  return (
    <div className="db-tl">
      <div className="db-tl-toolbar">
        <button className="icon-btn sm" title={showTable ? 'Hide table' : 'Show table'} onClick={() => setShowTable(!showTable)}>
          {showTable ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
        </button>
        <span className="grow" />
        <button className="btn btn-ghost btn-sm" onClick={(e) => setZoomMenu(e.currentTarget)}>
          {ZOOM_LABEL[zoom]} <ChevronDown size={12} />
        </button>
        <button className="btn btn-ghost btn-sm" onClick={() => scrollToToday(true)}>
          Today
        </button>
      </div>
      <div className="db-tl-body">
        {showTable && (
          <div className="db-tl-left">
            <div className="db-tl-left-head">{db.props.schema?.title?.name || 'Name'}</div>
            {rows.map((r) => (
              <div key={r.id} className={cx('db-tl-left-row', hover?.rowId === r.id && 'hover')} onClick={(e) => openPage(r.id, e, true)}>
                <RowTitle row={r} iconSize={16} />
              </div>
            ))}
            <button className="db-tl-new" onClick={() => ui.newRow({ values: { [prop.id]: editable ? { start: toISODate(today) } : undefined }, open: true })}>
              <Plus size={14} /> New page
            </button>
          </div>
        )}
        <div className="db-tl-right" ref={scrollRef}>
          <div className="db-tl-canvas" style={{ width }}>
            <div className="db-tl-header">
              <div className="db-tl-months">
                {months.map((m) => (
                  <div key={m.left} className="db-tl-month" style={{ left: m.left, width: m.width }}>
                    <span>{m.label}</span>
                  </div>
                ))}
              </div>
              <div className="db-tl-days">
                {dayCells.map((d) => (
                  <div key={d.left} className={cx('db-tl-day', d.today && 'today', d.weekend && zoom !== 'quarter' && 'weekend')} style={{ left: d.left, width: zoom === 'quarter' ? dayW * 7 : dayW }}>
                    {d.label}
                  </div>
                ))}
              </div>
            </div>
            <div className="db-tl-rows" style={{ height: rows.length * ROW_H + ROW_H }}>
              {zoom !== 'quarter' &&
                dayCells
                  .filter((d) => d.weekend)
                  .map((d) => <div key={d.left} className="db-tl-weekend" style={{ left: d.left, width: dayW }} />)}
              <div className="db-tl-today" style={{ left: todayX + dayW / 2 }} />
              {rows.map((r, i) => {
                const g = barGeom(r);
                return (
                  <div
                    key={r.id}
                    className="db-tl-row"
                    style={{ top: i * ROW_H }}
                    onMouseMove={(e) => {
                      if (g || !editable) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const day = Math.floor((e.clientX - rect.left) / dayW);
                      if (hover?.rowId !== r.id || hover.day !== day) setHover({ rowId: r.id, day });
                    }}
                    onMouseEnter={() => g && setHover({ rowId: r.id, day: -1 })}
                    onMouseLeave={() => setHover(null)}
                  >
                    {g ? (
                      <div
                        className={cx('db-tl-bar', drag?.rowId === r.id && drag.moved && 'dragging')}
                        style={{ left: g.left, width: Math.max(g.width, 8) }}
                        onMouseDown={(e) => startDrag(e, r.id, 'move')}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setMenu({ row: r, at: { x: e.clientX, y: e.clientY } });
                        }}
                      >
                        {editable && <div className="db-tl-handle left" onMouseDown={(e) => startDrag(e, r.id, 'start')} />}
                        <span className="db-tl-bar-title">
                          {r.props.icon && <PageIcon page={r} size={14} />}
                          {g.width >= 110 && <span className="ellipsis">{plainText(r.text).trim() || 'Untitled'}</span>}
                        </span>
                        {editable && <div className="db-tl-handle right" onMouseDown={(e) => startDrag(e, r.id, 'end')} />}
                        <div className="db-tl-bar-props">
                          {g.width < 110 && <span className="db-tl-outside-title">{plainText(r.text).trim() || 'Untitled'}</span>}
                          <CardProps db={db} view={view} row={r} ctx={ctx} inline />
                        </div>
                      </div>
                    ) : (
                      hover?.rowId === r.id &&
                      hover.day >= 0 && (
                        <div
                          className="db-tl-ghost"
                          style={{ left: hover.day * dayW, width: Math.max(dayW, 24) }}
                          onClick={() => setValue(r.id, prop.id, { start: toISODate(addDays(origin, hover.day)) })}
                          title="Set date"
                        >
                          <Plus size={12} />
                        </div>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {zoomMenu && (
        <Menu
          anchor={zoomMenu}
          onClose={() => setZoomMenu(null)}
          width={160}
          items={(['week', 'month', 'quarter'] as Zoom[]).map((z) => ({
            label: ZOOM_LABEL[z],
            checked: zoom === z,
            onClick: () => updateView(db.id, view.id, { timelineZoom: z }),
          }))}
        />
      )}
      {menu && <RowMenu row={menu.row} anchor={menu.at} onClose={() => setMenu(null)} />}
    </div>
  );
}
