import { memo, useRef, useState } from 'react';
import { Check, Table2 } from 'lucide-react';
import { Popover } from '../ui/Popover';
import { PageIcon } from '../ui/PageIcon';
import { pageTitle, useStore } from '../../lib/store';
import type { Block, DateValue, ID, PropDef } from '../../lib/types';
import { cx } from '../../lib/utils';
import { toText } from '../../lib/formula';
import {
  formatDateValue,
  formatNumber,
  formatTimestamp,
  isEmptyValue,
  optionById,
  rawValue,
  uniqueIdText,
  type QueryCtx,
} from '../../lib/dbquery';
import {
  DatePicker,
  FilesEditor,
  FileThumb,
  OptionPicker,
  OptionTag,
  PersonPicker,
  RelationChip,
  RelationPicker,
  TextPopover,
  UserChip,
  type FileValue,
} from './editors';
import { setValue, updateProp } from './actions';

export const READONLY_TYPES = new Set(['formula', 'created_time', 'last_edited_time', 'created_by', 'unique_id']);

export function valueIsEmpty(row: Block, prop: PropDef, ctx: QueryCtx) {
  const v = rawValue(row, prop, ctx);
  if (prop.type === 'formula') return toText(v) === '';
  if (prop.type === 'created_time' || prop.type === 'last_edited_time' || prop.type === 'created_by' || prop.type === 'unique_id') return false;
  return isEmptyValue(v, prop);
}

function hrefFor(prop: PropDef, v: string) {
  if (prop.type === 'email') return 'mailto:' + v;
  if (prop.type === 'phone') return 'tel:' + v.replace(/[^\d+]/g, '');
  return /^[a-z]+:/i.test(v) ? v : 'https://' + v;
}

/** Read-only rendering of a property value. */
export const PropValue = memo(function PropValue({ row, prop, ctx, compact }: { row: Block; prop: PropDef; ctx: QueryCtx; compact?: boolean }) {
  const v = rawValue(row, prop, ctx);
  switch (prop.type) {
    case 'title':
      return <span className="db-title-text">{pageTitle(row)}</span>;
    case 'text':
      return v ? <span className="db-text-value">{String(v)}</span> : null;
    case 'number':
      return v === undefined || v === null || v === '' ? null : <span className="db-number">{formatNumber(v, prop.numberFormat)}</span>;
    case 'select':
    case 'status': {
      const o = optionById(prop, v);
      return o ? <OptionTag option={o} status={prop.type === 'status'} /> : null;
    }
    case 'multi_select': {
      const ids: ID[] = Array.isArray(v) ? v : [];
      const opts = ids.map((id) => optionById(prop, id)).filter(Boolean);
      if (!opts.length) return null;
      return (
        <span className="db-tags">
          {opts.map((o) => (
            <OptionTag key={o!.id} option={o!} />
          ))}
        </span>
      );
    }
    case 'date':
      return (v as DateValue)?.start ? <span className="db-date">{formatDateValue(v, prop)}</span> : null;
    case 'created_time':
    case 'last_edited_time':
      return <span className="db-date">{formatTimestamp(v, prop)}</span>;
    case 'person':
    case 'created_by':
      return Array.isArray(v) && v.includes('me') ? <UserChip /> : null;
    case 'checkbox':
      return <span className={cx('db-checkbox', v && 'checked')}>{v && <Check size={12} strokeWidth={3} />}</span>;
    case 'url':
    case 'email':
    case 'phone':
      return v ? (
        <a className="db-link" href={hrefFor(prop, String(v))} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
          {String(v)}
        </a>
      ) : null;
    case 'files': {
      const files: FileValue[] = Array.isArray(v) ? v : [];
      if (!files.length) return null;
      return (
        <span className="db-files">
          {files.map((f, i) => (
            <span key={i} className="db-file-chip">
              <FileThumb file={f} />
              {!compact || files.length === 1 ? <span className="ellipsis">{f.name}</span> : null}
            </span>
          ))}
        </span>
      );
    }
    case 'relation': {
      const ids: ID[] = Array.isArray(v) ? v : [];
      if (!ids.length) return null;
      return (
        <span className="db-relations">
          {ids.map((id) => (
            <RelationChip key={id} id={id} />
          ))}
        </span>
      );
    }
    case 'formula': {
      if (v === null || v === undefined || v === '') return null;
      if (typeof v === 'boolean') return <span className={cx('db-checkbox', v && 'checked', 'readonly')}>{v && <Check size={12} strokeWidth={3} />}</span>;
      if (typeof v === 'number') return <span className="db-number">{toText(v)}</span>;
      return <span className="db-text-value">{toText(v)}</span>;
    }
    case 'unique_id':
      return <span className="db-text-value">{uniqueIdText(v, prop)}</span>;
  }
  return null;
});

function RelationSetup({ dbId, prop }: { dbId: ID; prop: PropDef }) {
  const blocks = useStore((s) => s.blocks);
  const dbs = Object.values(blocks).filter((b) => b.type === 'database' && !b.trashed);
  return (
    <div className="db-opt-picker">
      <div className="db-opt-hint">Select a database to relate to</div>
      <div className="db-opt-list">
        {dbs.map((d) => (
          <div key={d.id} className="db-opt-row" onClick={() => updateProp(dbId, prop.id, { relationDb: d.id })}>
            {d.props.icon ? <PageIcon page={d} size={16} /> : <Table2 size={16} className="faint" />}
            <span className="grow ellipsis">{pageTitle(d)}</span>
            {d.id === dbId && <span className="faint">This database</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * The editor UI for a property (popover anchored to `anchor`). Returns null for read-only types.
 */
export function PropEditor({ db, row, prop, ctx, anchor, onClose }: { db: Block; row: Block; prop: PropDef; ctx: QueryCtx; anchor: HTMLElement; onClose: () => void }) {
  const v = rawValue(row, prop, ctx);
  const set = (val: any, coalesce = false) => setValue(row.id, prop.id, val, coalesce);
  switch (prop.type) {
    case 'title':
      return <TextPopover anchor={anchor} value={pageTitle(row) === 'Untitled' && !row.text ? '' : String(v || '')} onChange={(t) => set(t, true)} onClose={onClose} multiline={false} />;
    case 'text':
    case 'url':
    case 'email':
    case 'phone':
      return (
        <TextPopover
          anchor={anchor}
          value={String(v || '')}
          multiline={prop.type === 'text'}
          inputMode={prop.type === 'url' ? 'url' : prop.type === 'email' ? 'email' : prop.type === 'phone' ? 'tel' : 'text'}
          placeholder={prop.type === 'url' ? 'Type or paste a link' : prop.type === 'email' ? 'Type an email' : prop.type === 'phone' ? 'Type a phone number' : ''}
          onChange={(t) => set(t ? t : undefined, true)}
          onClose={onClose}
        />
      );
    case 'number':
      return (
        <TextPopover
          anchor={anchor}
          value={v === undefined || v === null ? '' : String(v)}
          multiline={false}
          inputMode="decimal"
          onChange={(t) => {
            const s = t.replace(/[^0-9.eE+-]/g, '');
            if (!s.trim()) return set(undefined, true);
            const n = parseFloat(s);
            if (!isNaN(n)) set(n, true);
          }}
          onClose={onClose}
        />
      );
    case 'select':
    case 'status':
    case 'multi_select': {
      const ids: ID[] = prop.type === 'multi_select' ? (Array.isArray(v) ? v : []) : v ? [v] : [];
      return (
        <Popover anchor={anchor} onClose={onClose} placement="bottom-start" offset={-anchor.getBoundingClientRect().height}>
          <OptionPicker
            dbId={db.id}
            prop={prop}
            value={ids}
            onClose={onClose}
            onChange={(next) => set(prop.type === 'multi_select' ? next : next[0])}
          />
        </Popover>
      );
    }
    case 'date':
      return (
        <Popover anchor={anchor} onClose={onClose} placement="bottom-start">
          <DatePicker value={v} onChange={(d) => set(d)} dbId={db.id} prop={prop} onClose={onClose} />
        </Popover>
      );
    case 'person':
      return (
        <Popover anchor={anchor} onClose={onClose} placement="bottom-start" offset={-anchor.getBoundingClientRect().height}>
          <PersonPicker value={Array.isArray(v) ? v : []} onChange={(p) => set(p.length ? p : undefined)} />
        </Popover>
      );
    case 'files':
      return (
        <Popover anchor={anchor} onClose={onClose} placement="bottom-start">
          <FilesEditor value={Array.isArray(v) ? v : []} onChange={(f) => set(f.length ? f : undefined)} />
        </Popover>
      );
    case 'relation':
      return (
        <Popover anchor={anchor} onClose={onClose} placement="bottom-start">
          {prop.relationDb ? (
            <RelationPicker targetDb={prop.relationDb} value={Array.isArray(v) ? v : []} onChange={(ids) => set(ids.length ? ids : undefined)} />
          ) : (
            <RelationSetup dbId={db.id} prop={prop} />
          )}
        </Popover>
      );
  }
  return null;
}

/**
 * An interactive property value: displays the value and opens the right editor on click.
 * `variant="table"` is used for table cells, `"page"` for the page property list.
 */
export function PropertyCell({
  db,
  row,
  prop,
  ctx,
  variant,
  wrap,
  className,
  style,
}: {
  db: Block;
  row: Block;
  prop: PropDef;
  ctx: QueryCtx;
  variant: 'table' | 'page';
  wrap?: boolean;
  className?: string;
  style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const readOnly = READONLY_TYPES.has(prop.type);
  const empty = valueIsEmpty(row, prop, ctx);

  const onClick = (e: React.MouseEvent) => {
    if (prop.type === 'checkbox') {
      setValue(row.id, prop.id, !rawValue(row, prop, ctx));
      return;
    }
    if (readOnly) return;
    e.stopPropagation();
    setOpen(true);
  };

  return (
    <>
      <div
        ref={ref}
        className={cx(
          variant === 'table' ? 'db-cell' : 'db-page-value',
          'db-type-' + prop.type,
          open && 'editing',
          readOnly && 'readonly',
          wrap && 'wrap',
          className,
        )}
        style={style}
        onClick={onClick}
      >
        {empty && variant === 'page' ? (
          <span className="db-empty">{prop.type === 'checkbox' ? <PropValue row={row} prop={prop} ctx={ctx} /> : 'Empty'}</span>
        ) : (
          <PropValue row={row} prop={prop} ctx={ctx} />
        )}
      </div>
      {open && ref.current && <PropEditor db={db} row={row} prop={prop} ctx={ctx} anchor={ref.current} onClose={() => setOpen(false)} />}
    </>
  );
}
