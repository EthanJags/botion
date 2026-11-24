import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, File as FileIcon, GripVertical, MoreHorizontal, Plus, Trash2, Upload, X, ArrowUpRight } from 'lucide-react';
import { Popover, type Anchor } from '../ui/Popover';
import { MenuList } from '../ui/Menu';
import { PageIcon } from '../ui/PageIcon';
import { getBlock, openPage, pageTitle, useStore } from '../../lib/store';
import type { Block, DateValue, ID, PropDef, SelectOption } from '../../lib/types';
import { COLOR_LABEL, cx, formatDate, fuzzyMatch, parseISODate, toISODate } from '../../lib/utils';
import { OPTION_COLORS } from '../../lib/db';
import { pickFiles, saveFile, useResolvedSrc } from '../../lib/files';
import { addOption, createRow, deleteOption, moveOption, updateOption, updateProp } from './actions';
import { AutoFocusInput, useAutoFocus } from './hooks';
import { UserAvatar, isImageAvatar } from '../ui/UserAvatar';

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export function OptionTag({ option, status, onRemove }: { option: SelectOption; status?: boolean; onRemove?: () => void }) {
  return (
    <span className={cx('tag', 'tag-' + (option.color || 'default'), status && 'status')}>
      <span className="db-tag-text">{option.name}</span>
      {onRemove && (
        <button
          className="db-tag-x"
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X size={12} />
        </button>
      )}
    </span>
  );
}

export const STATUS_GROUPS: { id: NonNullable<SelectOption['group']>; label: string }[] = [
  { id: 'todo', label: 'To-do' },
  { id: 'in_progress', label: 'In progress' },
  { id: 'complete', label: 'Complete' },
];

// ---------------------------------------------------------------------------
// Option edit menu (rename / delete / color)
// ---------------------------------------------------------------------------

export function OptionMenu({ dbId, prop, option, anchor, onClose }: { dbId: ID; prop: PropDef; option: SelectOption; anchor: Anchor; onClose: () => void }) {
  const [name, setName] = useState(option.name);
  const inputRef = useAutoFocus<HTMLInputElement>({ select: true });
  const commit = () => {
    const n = name.trim();
    if (n && n !== option.name) updateOption(dbId, prop.id, option.id, { name: n });
  };
  const items = [
    {
      label: 'Delete',
      icon: <Trash2 />,
      onClick: () => deleteOption(dbId, prop.id, option.id),
    },
    { divider: true, label: '' },
    { section: true, label: 'Colors' },
    ...OPTION_COLORS.map((c) => ({
      label: COLOR_LABEL[c],
      icon: <span className={cx('db-swatch', 'tag-' + c)} />,
      checked: option.color === c,
      onClick: () => updateOption(dbId, prop.id, option.id, { color: c }),
    })),
  ];
  return (
    <Popover
      anchor={anchor}
      placement="right-start"
      onClose={() => {
        commit();
        onClose();
      }}
    >
      <MenuList
        width={220}
        autoFocus={false}
        onClose={() => {
          commit();
          onClose();
        }}
        header={
          <div className="db-menu-input">
            <input
              ref={inputRef}
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  commit();
                  onClose();
                }
              }}
            />
          </div>
        }
        items={items}
      />
    </Popover>
  );
}

// ---------------------------------------------------------------------------
// Option picker (select / multi-select / status)
// ---------------------------------------------------------------------------

export function OptionPicker({
  dbId,
  prop,
  value,
  onChange,
  onClose,
}: {
  dbId: ID;
  prop: PropDef;
  value: ID[];
  onChange: (ids: ID[]) => void;
  onClose: () => void;
}) {
  // re-read prop from the store so new / renamed options show up immediately
  const live = useStore((s) => s.blocks[dbId]?.props.schema?.[prop.id]) || prop;
  const multi = live.type === 'multi_select';
  const status = live.type === 'status';
  const options = live.options || [];
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState<{ opt: SelectOption; el: HTMLElement } | null>(null);
  const [drag, setDrag] = useState<{ id: ID; over?: ID; group?: SelectOption['group'] } | null>(null);
  const inputRef = useAutoFocus<HTMLInputElement>();
  const listRef = useRef<HTMLDivElement>(null);

  const selected = value.map((id) => options.find((o) => o.id === id)).filter(Boolean) as SelectOption[];
  const filtered = options.filter((o) => fuzzyMatch(q, o.name));
  const exact = options.some((o) => o.name.toLowerCase() === q.trim().toLowerCase());
  const canCreate = !!q.trim() && !exact;
  const flat: (SelectOption | 'create')[] = [];
  if (status) {
    for (const g of STATUS_GROUPS) flat.push(...filtered.filter((o) => (o.group || 'todo') === g.id));
  } else flat.push(...filtered);
  if (canCreate) flat.push('create');

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('.db-opt-row.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (o: SelectOption) => {
    if (multi) {
      onChange(value.includes(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id]);
      setQ('');
      inputRef.current?.focus();
    } else {
      onChange(value[0] === o.id ? [] : [o.id]);
      onClose();
    }
  };
  const create = () => {
    const o = addOption(dbId, live.id, q.trim());
    if (multi) {
      onChange([...value, o.id]);
      setQ('');
    } else {
      onChange([o.id]);
      onClose();
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(flat.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const t = flat[active];
      if (t === 'create') create();
      else if (t) choose(t);
    } else if (e.key === 'Backspace' && !q && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const row = (o: SelectOption, idx: number) => (
    <div
      key={o.id}
      className={cx('db-opt-row', idx === active && 'active', drag?.over === o.id && 'drop-target')}
      onMouseEnter={() => setActive(idx)}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => choose(o)}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/x-db-option', o.id);
        setDrag({ id: o.id });
      }}
      onDragOver={(e) => {
        if (!drag) return;
        e.preventDefault();
        e.stopPropagation();
        if (drag.over !== o.id) setDrag({ ...drag, over: o.id });
      }}
      onDrop={(e) => {
        if (!drag) return;
        e.preventDefault();
        e.stopPropagation();
        const to = options.findIndex((x) => x.id === o.id);
        if (drag.id !== o.id) moveOption(dbId, live.id, drag.id, to, status ? o.group || 'todo' : undefined);
        setDrag(null);
      }}
      onDragEnd={() => setDrag(null)}
    >
      <GripVertical size={14} className="db-opt-grip" />
      <div className="db-opt-tag">
        <OptionTag option={o} status={status} />
      </div>
      {!multi && value[0] === o.id && <Check size={14} className="db-opt-check" />}
      <button
        className="icon-btn sm db-opt-more"
        onClick={(e) => {
          e.stopPropagation();
          setMenu({ opt: o, el: e.currentTarget });
        }}
      >
        <MoreHorizontal size={14} />
      </button>
    </div>
  );

  let idx = 0;
  return (
    <div className="db-opt-picker" onKeyDown={onKey}>
      <div className="db-opt-input" onClick={() => inputRef.current?.focus()}>
        {selected.map((o) => (
          <OptionTag key={o.id} option={o} status={status} onRemove={() => onChange(value.filter((x) => x !== o.id))} />
        ))}
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={selected.length ? '' : 'Search for an option…'} />
      </div>
      <div className="db-opt-list" ref={listRef}>
        <div className="db-opt-hint">{options.length || q ? 'Select an option or create one' : 'Type to create an option'}</div>
        {status
          ? STATUS_GROUPS.map((g) => {
              const opts = filtered.filter((o) => (o.group || 'todo') === g.id);
              if (!opts.length && q) return null;
              return (
                <div
                  key={g.id}
                  onDragOver={(e) => drag && e.preventDefault()}
                  onDrop={(e) => {
                    if (!drag) return;
                    e.preventDefault();
                    const lastOfGroup = options.map((o, i) => ({ o, i })).filter(({ o }) => (o.group || 'todo') === g.id).pop();
                    moveOption(dbId, live.id, drag.id, lastOfGroup ? lastOfGroup.i + 1 : options.length, g.id);
                    setDrag(null);
                  }}
                >
                  <div className="db-opt-section">{g.label}</div>
                  {opts.map((o) => row(o, idx++))}
                </div>
              );
            })
          : filtered.map((o) => row(o, idx++))}
        {canCreate && (
          <div className={cx('db-opt-row', idx === active && 'active')} onMouseEnter={() => setActive(flat.length - 1)} onMouseDown={(e) => e.preventDefault()} onClick={create}>
            <span className="db-opt-create">Create</span>
            <OptionTag option={{ id: '', name: q.trim(), color: 'default' }} status={status} />
          </div>
        )}
      </div>
      {menu && <OptionMenu dbId={dbId} prop={live} option={menu.opt} anchor={menu.el} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Editable list of options for the property config menu. */
export function OptionsEditor({ dbId, propId }: { dbId: ID; propId: ID }) {
  const prop = useStore((s) => s.blocks[dbId]?.props.schema?.[propId]);
  const [menu, setMenu] = useState<{ opt: SelectOption; el: HTMLElement } | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [drag, setDrag] = useState<ID | null>(null);
  if (!prop) return null;
  const status = prop.type === 'status';
  const options = prop.options || [];
  const groups = status ? STATUS_GROUPS : [{ id: 'all' as const, label: 'Options' }];
  const commitAdd = (g: string) => {
    if (name.trim()) addOption(dbId, propId, name.trim(), undefined, status ? (g as SelectOption['group']) : undefined);
    setName('');
    setAdding(null);
  };
  return (
    <div className="db-options-editor">
      {groups.map((g) => (
        <div key={g.id}>
          <div className="db-opt-section row">
            <span className="grow">{g.label}</span>
            <button className="icon-btn sm" onClick={() => setAdding(g.id)} title="Add an option">
              <Plus size={14} />
            </button>
          </div>
          {adding === g.id && (
            <div className="db-menu-input">
              <AutoFocusInput
                
                className="input"
                placeholder="Option name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => commitAdd(g.id)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') commitAdd(g.id);
                  if (e.key === 'Escape') setAdding(null);
                }}
              />
            </div>
          )}
          {options
            .filter((o) => !status || (o.group || 'todo') === g.id)
            .map((o) => (
              <div
                key={o.id}
                className="db-opt-row"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/x-db-option', o.id);
                  setDrag(o.id);
                }}
                onDragOver={(e) => drag && e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (drag && drag !== o.id)
                    moveOption(
                      dbId,
                      propId,
                      drag,
                      options.findIndex((x) => x.id === o.id),
                      status ? o.group || 'todo' : undefined,
                    );
                  setDrag(null);
                }}
                onClick={(e) => setMenu({ opt: o, el: e.currentTarget })}
              >
                <GripVertical size={14} className="db-opt-grip" />
                <div className="db-opt-tag">
                  <OptionTag option={o} status={status} />
                </div>
                <ChevronRight size={14} className="faint" />
              </div>
            ))}
        </div>
      ))}
      {menu && <OptionMenu dbId={dbId} prop={prop} option={menu.opt} anchor={menu.el} onClose={() => setMenu(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Date picker
// ---------------------------------------------------------------------------

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export function monthMatrix(month: Date, firstDay: number): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() - firstDay + 7) % 7;
  const start = new Date(first);
  start.setDate(1 - offset);
  const days: Date[] = [];
  const weeks = Math.ceil((offset + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7);
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push(d);
  }
  return days;
}

export function MonthGrid({
  month,
  setMonth,
  start,
  end,
  onPick,
}: {
  month: Date;
  setMonth: (d: Date) => void;
  start?: string;
  end?: string;
  onPick: (iso: string) => void;
}) {
  const firstDay = useStore((s) => s.settings.firstDayOfWeek);
  const days = monthMatrix(month, firstDay);
  const today = toISODate(new Date());
  const s = start?.slice(0, 10);
  const e = end?.slice(0, 10);
  const wd = [...WEEKDAYS.slice(firstDay), ...WEEKDAYS.slice(0, firstDay)];
  return (
    <div className="db-month">
      <div className="db-month-head">
        <span className="db-month-title">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        <button className="btn btn-ghost btn-sm" onClick={() => setMonth(new Date())}>
          Today
        </button>
        <button className="icon-btn sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
          <ChevronLeft size={16} />
        </button>
        <button className="icon-btn sm" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="db-month-grid">
        {wd.map((w) => (
          <div key={w} className="db-month-wd">
            {w}
          </div>
        ))}
        {days.map((d) => {
          const iso = toISODate(d);
          const inRange = !!s && !!e && iso > s && iso < e;
          return (
            <button
              key={iso}
              className={cx(
                'db-month-day',
                d.getMonth() !== month.getMonth() && 'other',
                iso === today && 'today',
                (iso === s || iso === e) && 'selected',
                inRange && 'in-range',
              )}
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => onPick(iso)}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function timeOf(s?: string) {
  return s && s.includes('T') ? s.slice(11, 16) : '';
}

function DateField({ value, active, onFocus, onCommit, withTime }: { value?: string; active: boolean; onFocus: () => void; onCommit: (iso: string) => void; withTime: boolean }) {
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const shown = value ? formatDate(value.slice(0, 10), 'full') : '';
  const commit = () => {
    setEditing(false);
    if (!text.trim()) return;
    const d = new Date(text);
    if (!isNaN(d.getTime())) onCommit(toISODate(d) + (withTime && value?.includes('T') ? value.slice(10) : ''));
  };
  return (
    <div className={cx('db-date-field', active && 'active')}>
      <input
        value={editing ? text : shown}
        placeholder="Date"
        onFocus={() => {
          onFocus();
          setText(shown);
          setEditing(true);
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
      {withTime && value && (
        <input
          type="time"
          className="db-date-time"
          value={timeOf(value)}
          onChange={(e) => onCommit(value.slice(0, 10) + (e.target.value ? 'T' + e.target.value : ''))}
        />
      )}
    </div>
  );
}

export const DATE_FORMATS: { id: NonNullable<PropDef['dateFormat']>; label: string }[] = [
  { id: 'full', label: 'Full date' },
  { id: 'short', label: 'Month/Day/Year' },
  { id: 'relative', label: 'Relative' },
  { id: 'iso', label: 'Year/Month/Day' },
];

export function DatePicker({
  value,
  onChange,
  dbId,
  prop,
  allowRange = true,
  onClose,
}: {
  value?: DateValue;
  onChange: (v: DateValue | undefined) => void;
  dbId?: ID;
  prop?: PropDef;
  allowRange?: boolean;
  onClose?: () => void;
}) {
  const [month, setMonth] = useState(() => (value?.start ? parseISODate(value.start.slice(0, 10)) : new Date()));
  const [editing, setEditing] = useState<'start' | 'end'>('start');
  const [fmtAnchor, setFmtAnchor] = useState<HTMLElement | null>(null);
  const hasEnd = value?.end !== undefined;
  const withTime = !!value?.start?.includes('T');
  const today = toISODate(new Date());

  const pick = (iso: string) => {
    const t = withTime ? (editing === 'start' ? timeOf(value?.start) : timeOf(value?.end)) || '09:00' : '';
    const full = iso + (t ? 'T' + t : '');
    if (!hasEnd) {
      onChange({ start: full });
      return;
    }
    if (editing === 'start') {
      const end = value?.end && value.end < full ? full : value?.end;
      onChange({ start: full, end: end || full });
      setEditing('end');
    } else {
      if (value?.start && full < value.start) onChange({ start: full, end: value.start });
      else onChange({ start: value?.start || full, end: full });
      setEditing('start');
    }
  };

  const toggleEnd = () => {
    if (hasEnd) onChange(value?.start ? { start: value.start } : undefined);
    else {
      const s = value?.start || today;
      onChange({ start: s, end: s });
      setEditing('end');
    }
  };
  const toggleTime = () => {
    const s = value?.start || today;
    if (withTime) onChange({ start: s.slice(0, 10), ...(hasEnd ? { end: (value?.end || s).slice(0, 10) } : {}) });
    else onChange({ start: s.slice(0, 10) + 'T09:00', ...(hasEnd ? { end: (value?.end || s).slice(0, 10) + 'T10:00' } : {}) });
  };

  return (
    <div className="db-datepicker">
      <div className="db-date-fields">
        <DateField value={value?.start} active={editing === 'start'} onFocus={() => setEditing('start')} withTime={withTime} onCommit={(iso) => onChange({ ...(value || {}), start: iso })} />
        {hasEnd && (
          <DateField
            value={value?.end}
            active={editing === 'end'}
            onFocus={() => setEditing('end')}
            withTime={withTime}
            onCommit={(iso) => onChange({ start: value?.start || iso, end: iso })}
          />
        )}
      </div>
      <MonthGrid month={month} setMonth={setMonth} start={value?.start} end={value?.end} onPick={pick} />
      <div className="db-date-options">
        {allowRange && (
          <div className="db-date-opt" onClick={toggleEnd}>
            <span className="grow">End date</span>
            <span className={cx('toggle-switch', hasEnd && 'on')} />
          </div>
        )}
        <div className="db-date-opt" onClick={toggleTime}>
          <span className="grow">Include time</span>
          <span className={cx('toggle-switch', withTime && 'on')} />
        </div>
        {prop && dbId && (
          <div className="db-date-opt" onClick={(e) => setFmtAnchor(e.currentTarget)}>
            <span className="grow">Date format</span>
            <span className="faint">{DATE_FORMATS.find((f) => f.id === (prop.dateFormat || 'full'))?.label}</span>
            <ChevronRight size={14} className="faint" />
          </div>
        )}
        <div className="menu-divider" />
        <div
          className="db-date-opt"
          onClick={() => {
            onChange(undefined);
            onClose?.();
          }}
        >
          Clear
        </div>
      </div>
      {fmtAnchor && prop && dbId && (
        <Popover anchor={fmtAnchor} placement="right-start" onClose={() => setFmtAnchor(null)}>
          <MenuList
            width={200}
            onClose={() => setFmtAnchor(null)}
            items={DATE_FORMATS.map((f) => ({
              label: f.label,
              checked: (prop.dateFormat || 'full') === f.id,
              onClick: () => updateProp(dbId, prop.id, { dateFormat: f.id }),
            }))}
          />
        </Popover>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Person
// ---------------------------------------------------------------------------

export function UserChip({ showName = true, size = 20 }: { showName?: boolean; size?: number }) {
  const user = useStore((s) => s.user);
  return (
    <span className="db-person">
      {isImageAvatar(user.avatar) ? (
        <UserAvatar size={size} />
      ) : (
        <span className="db-avatar" style={{ width: size, height: size, fontSize: size * 0.62 }}>
          {user.avatar && !/^[a-z]/i.test(user.avatar) ? user.avatar : (user.name || 'U').charAt(0).toUpperCase()}
        </span>
      )}
      {showName && <span className="db-person-name">{user.name || 'You'}</span>}
    </span>
  );
}

export function PersonPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const user = useStore((s) => s.user);
  const has = value.includes('me');
  return (
    <div className="db-opt-picker">
      <div className="db-opt-input">
        {has && (
          <span className="db-person-tag">
            <UserChip />
            <button className="db-tag-x" onClick={() => onChange([])}>
              <X size={12} />
            </button>
          </span>
        )}
        <input placeholder={has ? '' : 'Search for a person…'} readOnly />
      </div>
      <div className="db-opt-list">
        <div className="db-opt-hint">Select a person</div>
        <div className="db-opt-row" onClick={() => onChange(has ? [] : ['me'])}>
          <UserChip />
          <span className="grow faint" style={{ fontSize: 12, marginLeft: 6 }}>
            {user.email}
          </span>
          {has && <Check size={14} className="db-opt-check" />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export interface FileValue {
  fileId?: string;
  url?: string;
  name: string;
  type?: string;
}

export const isImageName = (f: FileValue) => (f.type ? f.type.startsWith('image/') : /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(f.name || f.url || ''));

export function FileThumb({ file, size = 20 }: { file: FileValue; size?: number }) {
  const src = useResolvedSrc(file.fileId ? 'file:' + file.fileId : file.url);
  if (isImageName(file) && src) return <img className="db-file-thumb" src={src} alt="" style={{ height: size }} />;
  return <FileIcon size={14} className="faint" />;
}

function FileOpenLink({ file, children }: { file: FileValue; children: React.ReactNode }) {
  const src = useResolvedSrc(file.fileId ? 'file:' + file.fileId : file.url);
  return (
    <a href={src} target="_blank" rel="noreferrer" download={file.fileId ? file.name : undefined} onClick={(e) => e.stopPropagation()} className="db-file-link">
      {children}
    </a>
  );
}

export function FilesEditor({ value, onChange }: { value: FileValue[]; onChange: (v: FileValue[]) => void }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const upload = async () => {
    const files = await pickFiles('*/*', true);
    if (!files.length) return;
    setBusy(true);
    const metas = await Promise.all(files.map((f) => saveFile(f)));
    setBusy(false);
    onChange([...value, ...metas.map((m) => ({ fileId: m.id, name: m.name, type: m.type }))]);
  };
  return (
    <div className="db-files-editor">
      {value.length > 0 && (
        <div className="db-files-list">
          {value.map((f, i) => (
            <div key={i} className="db-files-item">
              <FileThumb file={f} size={28} />
              <FileOpenLink file={f}>
                <span className="ellipsis">{f.name || f.url}</span>
              </FileOpenLink>
              <button className="icon-btn sm" onClick={() => onChange(value.filter((_, j) => j !== i))} title="Remove">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <div className="menu-divider" />
        </div>
      )}
      <div className="db-files-actions">
        <button className="btn btn-primary" style={{ width: '100%' }} onClick={upload} disabled={busy}>
          <Upload size={14} /> {busy ? 'Uploading…' : 'Upload a file'}
        </button>
        <div className="db-files-or">or paste a link</div>
        <div className="row">
          <input
            className="input"
            placeholder="Paste in https://…"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && link.trim()) {
                const u = /^[a-z]+:/i.test(link.trim()) ? link.trim() : 'https://' + link.trim();
                onChange([...value, { url: u, name: u.split('/').pop() || u }]);
                setLink('');
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Relation
// ---------------------------------------------------------------------------

export function RelationChip({ id, onRemove }: { id: ID; onRemove?: () => void }) {
  const b = useStore((s) => s.blocks[id]);
  if (!b || b.trashed) return null;
  return (
    <span
      className="db-relation-chip"
      onClick={(e) => {
        e.stopPropagation();
        openPage(id, e, true);
      }}
    >
      <PageIcon page={b} size={16} />
      <span className="db-relation-title">{pageTitle(b)}</span>
      {onRemove && (
        <button
          className="db-tag-x"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <X size={12} />
        </button>
      )}
    </span>
  );
}

export function RelationPicker({ targetDb, value, onChange }: { targetDb: ID; value: ID[]; onChange: (v: ID[]) => void }) {
  const db = useStore((s) => s.blocks[targetDb]);
  const blocks = useStore((s) => s.blocks);
  const [q, setQ] = useState('');
  const rows = useMemo(() => (db ? (db.children.map((id) => blocks[id]).filter((b) => b && !b.trashed) as Block[]) : []), [db, blocks]);
  if (!db) return <div className="db-empty-note">The related database no longer exists.</div>;
  const linked = value.map((id) => blocks[id]).filter((b) => b && !b.trashed) as Block[];
  const others = rows.filter((r) => !value.includes(r.id) && fuzzyMatch(q, pageTitle(r)));
  return (
    <div className="db-opt-picker db-relation-picker">
      <div className="db-opt-input">
        <AutoFocusInput  value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Link or create a page in ${pageTitle(db)}…`} />
      </div>
      <div className="db-opt-list">
        {linked.length > 0 && <div className="db-opt-section">Linked pages</div>}
        {linked.map((r) => (
          <div key={r.id} className="db-opt-row" onClick={() => onChange(value.filter((x) => x !== r.id))}>
            <PageIcon page={r} size={16} />
            <span className="grow ellipsis">{pageTitle(r)}</span>
            <X size={14} className="faint" />
          </div>
        ))}
        <div className="db-opt-section">{q ? 'Results' : 'Select more'}</div>
        {others.map((r) => (
          <div key={r.id} className="db-opt-row" onClick={() => onChange([...value, r.id])}>
            <PageIcon page={r} size={16} />
            <span className="grow ellipsis">{pageTitle(r)}</span>
            <Plus size={14} className="faint" />
          </div>
        ))}
        {others.length === 0 && !q && <div className="db-empty-note">No more pages</div>}
        {q.trim() && (
          <div
            className="db-opt-row"
            onClick={() => {
              const id = createRow(targetDb, { title: q.trim() });
              onChange([...value, id]);
              setQ('');
            }}
          >
            <Plus size={14} />
            <span className="grow ellipsis">
              New page "<b>{q.trim()}</b>"
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Text editor popover (text / number / url / email / phone)
// ---------------------------------------------------------------------------

export function TextPopover({
  anchor,
  value,
  onChange,
  onClose,
  multiline = true,
  placeholder,
  minWidth = 240,
  inputMode,
}: {
  anchor: HTMLElement;
  value: string;
  onChange: (v: string) => void;
  onClose: () => void;
  multiline?: boolean;
  placeholder?: string;
  minWidth?: number;
  inputMode?: 'decimal' | 'url' | 'email' | 'tel' | 'text';
}) {
  const [text, setText] = useState(value);
  const ref = useAutoFocus<HTMLTextAreaElement>({ end: true });
  const rect = anchor.getBoundingClientRect();
  const width = Math.max(minWidth, rect.width);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(320, el.scrollHeight) + 'px';
  }, [text]);
  return (
    <Popover anchor={new DOMRect(rect.left, rect.top, 0, 0)} placement="right-start" offset={0} onClose={onClose} className="db-text-pop">
      <textarea
        ref={ref}
        className="db-text-editor"
        style={{ width, minHeight: rect.height }}
        value={text}
        rows={1}
        placeholder={placeholder}
        inputMode={inputMode}
        onChange={(e) => {
          const v = multiline ? e.target.value : e.target.value.replace(/\n/g, '');
          setText(v);
          onChange(v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (!multiline || !e.shiftKey)) {
            e.preventDefault();
            onClose();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      />
    </Popover>
  );
}
