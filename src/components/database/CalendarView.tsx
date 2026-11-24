import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Popover } from '../ui/Popover';
import { PageIcon } from '../ui/PageIcon';
import { openPage, useStore } from '../../lib/store';
import type { Block, DateValue, ID, PropDef } from '../../lib/types';
import { cx, parseISODate, plainText, toISODate } from '../../lib/utils';
import { rawValue, type QueryCtx } from '../../lib/dbquery';
import { monthMatrix } from './editors';
import { CardProps, RowMenu, RowTitle, getRowDrag, hasRowDrag, setRowDrag } from './common';
import { addProp, setValue, updateView } from './actions';
import { PropIcon } from './icons';
import { useDbUi, type ViewProps } from './context';

const DAY = 86400000;
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function rowRange(row: Block, prop: PropDef, ctx: QueryCtx): { s: Date; e: Date } | null {
  const v = rawValue(row, prop, ctx);
  if (prop.type === 'created_time' || prop.type === 'last_edited_time') {
    const d = new Date(v);
    d.setHours(0, 0, 0, 0);
    return { s: d, e: d };
  }
  const dv = v as DateValue | undefined;
  if (!dv?.start) return null;
  const s = parseISODate(dv.start.slice(0, 10));
  const e = dv.end ? parseISODate(dv.end.slice(0, 10)) : s;
  return e < s ? { s: e, e: s } : { s, e };
}

/** Shift a date value so that it starts on `day` (yyyy-mm-dd), keeping duration and times. */
export function shiftDate(v: DateValue | undefined, day: string): DateValue {
  if (!v?.start) return { start: day };
  const oldStart = parseISODate(v.start.slice(0, 10));
  const delta = Math.round((parseISODate(day).getTime() - oldStart.getTime()) / DAY);
  const move = (s: string) => {
    const d = parseISODate(s.slice(0, 10));
    d.setDate(d.getDate() + delta);
    return toISODate(d) + s.slice(10);
  };
  return { start: move(v.start), ...(v.end ? { end: move(v.end) } : {}) };
}

export function DatePropPrompt({ db, viewId, label }: { db: Block; viewId: ID; label: string }) {
  const dates = Object.values(db.props.schema || {}).filter((p) => p.type === 'date');
  return (
    <div className="db-prompt">
      <div className="db-prompt-title">{label}</div>
      <div className="db-prompt-actions">
        {dates.map((p) => (
          <button key={p.id} className="btn btn-sm" onClick={() => updateView(db.id, viewId, { dateProp: p.id })}>
            <PropIcon type="date" /> {p.name}
          </button>
        ))}
        <button
          className="btn btn-sm"
          onClick={() => {
            const id = addProp(db.id, 'date', { name: 'Date', viewId });
            updateView(db.id, viewId, { dateProp: id });
          }}
        >
          <Plus size={14} /> New Date property
        </button>
      </div>
    </div>
  );
}

function CalEvent({ row, continued, editable }: { row: Block; continued?: boolean; editable: boolean }) {
  const ui = useDbUi()!;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div
      className={cx('db-cal-event', continued && 'continued')}
      draggable={editable}
      onDragStart={(e) => setRowDrag(e, row.id, ui.db.id)}
      onClick={(e) => {
        e.stopPropagation();
        openPage(row.id, e, true);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <div className="db-cal-event-title">
        <RowTitle row={row} iconSize={14} />
      </div>
      {!continued && <CardProps db={ui.db} view={ui.view} row={row} ctx={ui.ctx} />}
      {menu && <RowMenu row={row} anchor={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

export function CalendarView({ db, view, rows, ctx }: ViewProps) {
  const ui = useDbUi()!;
  const firstDay = useStore((s) => s.settings.firstDayOfWeek);
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [over, setOver] = useState<string | null>(null);
  const [noDate, setNoDate] = useState<HTMLElement | null>(null);
  const prop = view.dateProp ? db.props.schema?.[view.dateProp] : undefined;

  const days = useMemo(() => monthMatrix(month, firstDay), [month, firstDay]);
  const { byDay, undated } = useMemo(() => {
    const byDay = new Map<string, { row: Block; continued: boolean }[]>();
    const undated: Block[] = [];
    if (!prop) return { byDay, undated };
    const first = days[0].getTime();
    const last = days[days.length - 1].getTime();
    for (const r of rows) {
      const rg = rowRange(r, prop, ctx);
      if (!rg) {
        undated.push(r);
        continue;
      }
      const s = Math.max(rg.s.getTime(), first);
      const e = Math.min(rg.e.getTime(), last);
      for (let t = s, i = 0; t <= e && i < 62; i++) {
        const d = new Date(t);
        const iso = toISODate(d);
        if (!byDay.has(iso)) byDay.set(iso, []);
        byDay.get(iso)!.push({ row: r, continued: d.getTime() !== rg.s.getTime() && d.getDay() !== firstDay });
        d.setDate(d.getDate() + 1);
        t = d.getTime();
      }
    }
    return { byDay, undated };
  }, [rows, prop, ctx, days, firstDay]);

  if (!prop) return <DatePropPrompt db={db} viewId={view.id} label="Calendar views need a date property. Choose one:" />;
  const editable = prop.type === 'date';
  const today = toISODate(new Date());
  const wd = [...WD.slice(firstDay), ...WD.slice(0, firstDay)];

  const dropOn = (e: React.DragEvent, iso: string) => {
    e.preventDefault();
    setOver(null);
    const d = getRowDrag(e);
    if (!d || d.dbId !== db.id || !editable) return;
    const row = useStore.getState().blocks[d.rowId];
    if (!row) return;
    setValue(row.id, prop.id, shiftDate(row.props.values?.[prop.id], iso));
  };

  return (
    <div className="db-cal">
      <div className="db-cal-head">
        <span className="db-cal-title">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        <span className="grow" />
        {undated.length > 0 && (
          <button className="btn btn-ghost btn-sm" onClick={(e) => setNoDate(e.currentTarget)}>
            No date ({undated.length})
          </button>
        )}
        <button className="icon-btn sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
          <ChevronLeft size={16} />
        </button>
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => {
            const d = new Date();
            setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
          }}
        >
          Today
        </button>
        <button className="icon-btn sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="db-cal-weekdays">
        {wd.map((w, i) => (
          <div key={w} className={cx('db-cal-wd', (w === 'Sat' || w === 'Sun') && 'weekend')} data-i={i}>
            {w}
          </div>
        ))}
      </div>
      <div className="db-cal-grid">
        {days.map((d) => {
          const iso = toISODate(d);
          const events = byDay.get(iso) || [];
          const other = d.getMonth() !== month.getMonth();
          const weekend = d.getDay() === 0 || d.getDay() === 6;
          return (
            <div
              key={iso}
              className={cx('db-cal-day', other && 'other', weekend && 'weekend', over === iso && 'drop-target')}
              onDragOver={(e) => {
                if (!hasRowDrag(e) || !editable) return;
                e.preventDefault();
                if (over !== iso) setOver(iso);
              }}
              onDragLeave={(e) => {
                if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setOver((o) => (o === iso ? null : o));
              }}
              onDrop={(e) => hasRowDrag(e) && dropOn(e, iso)}
            >
              <div className="db-cal-day-head">
                {editable && (
                  <button
                    className="db-cal-add"
                    title="New page"
                    onClick={() => ui.newRow({ values: { [prop.id]: { start: iso } }, open: true })}
                  >
                    <Plus size={14} />
                  </button>
                )}
                <span className={cx('db-cal-num', iso === today && 'today')}>
                  {d.getDate() === 1 ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : d.getDate()}
                </span>
              </div>
              <div className="db-cal-events">
                {events.map(({ row, continued }) => (
                  <CalEvent key={row.id} row={row} continued={continued} editable={editable} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {noDate && (
        <Popover anchor={noDate} onClose={() => setNoDate(null)} placement="bottom-end">
          <div className="db-nodate">
            <div className="db-opt-section">No date · drag onto the calendar to schedule</div>
            {undated.map((r) => (
              <div key={r.id} className="db-opt-row" draggable onDragStart={(e) => setRowDrag(e, r.id, db.id)} onClick={(e) => openPage(r.id, e, true)}>
                <PageIcon page={r} size={16} />
                <span className="grow ellipsis">{plainText(r.text).trim() || 'Untitled'}</span>
              </div>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}
