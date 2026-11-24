import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronRight, Search } from 'lucide-react';
import { Popover, type Anchor, type Placement } from './Popover';
import { fuzzyMatch } from '../../lib/utils';

export interface MenuItem {
  id?: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  hint?: string;
  onClick?: () => void;
  danger?: boolean;
  checked?: boolean;
  /** render an on/off switch; clicking toggles without closing the menu */
  toggle?: boolean;
  disabled?: boolean;
  keywords?: string;
  /** nested menu items, shown on hover */
  submenu?: MenuItem[];
  /** render custom content in a submenu */
  render?: () => ReactNode;
  /** if true, the item is a section header */
  section?: boolean;
  divider?: boolean;
}

export function MenuList({
  items,
  onClose,
  search,
  placeholder = 'Search…',
  header,
  footer,
  width = 265,
  autoFocus = true,
}: {
  items: MenuItem[];
  onClose: () => void;
  search?: boolean;
  placeholder?: string;
  header?: ReactNode;
  footer?: ReactNode;
  width?: number;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  // like Notion: nothing is highlighted until the pointer or keyboard picks an item
  const [active, setActive] = useState(-1);
  const [sub, setSub] = useState<{ item: MenuItem; el: HTMLElement } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const visible = useMemo(() => {
    if (!q) return items;
    return items.filter((i) => !i.section && !i.divider && fuzzyMatch(q, i.label + ' ' + (i.keywords || '')));
  }, [items, q]);
  const actionable = visible.map((it, i) => ({ it, i })).filter(({ it }) => !it.section && !it.divider && !it.disabled);

  useEffect(() => setActive(q ? 0 : -1), [q]);
  useEffect(() => {
    if (autoFocus) (inputRef.current || rootRef.current)?.focus();
  }, [autoFocus]);

  const run = (it: MenuItem, el?: HTMLElement | null) => {
    if (it.disabled) return;
    if ((it.submenu || it.render) && el) {
      setSub({ item: it, el });
      return;
    }
    it.onClick?.();
    if (it.toggle === undefined) onClose();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(actionable.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = actionable[active];
      if (target) run(target.it, listRef.current?.querySelector<HTMLElement>(`[data-idx="${target.i}"]`));
    } else if (e.key === 'ArrowRight') {
      const target = actionable[active];
      if (target && (target.it.submenu || target.it.render)) {
        e.preventDefault();
        run(target.it, listRef.current?.querySelector<HTMLElement>(`[data-idx="${target.i}"]`));
      }
    }
  };

  useEffect(() => {
    const el = listRef.current?.querySelector('.menu-item.active');
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const activeIdx = actionable[active]?.i;

  return (
    <div className="menu" style={{ width }} onKeyDown={onKey} tabIndex={-1} ref={rootRef}>
      {header}
      {search && (
        <div className="menu-search">
          <Search size={14} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} />
        </div>
      )}
      <div className="menu-items" ref={listRef}>
        {visible.map((it, i) =>
          it.divider ? (
            <div key={'d' + i} className="menu-divider" />
          ) : it.section ? (
            <div key={'s' + i} className="menu-section">
              {it.label}
            </div>
          ) : (
            <div
              key={(it.id || it.label) + i}
              data-idx={i}
              className={'menu-item' + (i === activeIdx ? ' active' : '') + (it.danger ? ' danger' : '') + (it.disabled ? ' disabled' : '')}
              onMouseEnter={(e) => {
                const ai = actionable.findIndex((a) => a.i === i);
                if (ai >= 0) setActive(ai);
                if (it.submenu || it.render) setSub({ item: it, el: e.currentTarget });
                else setSub(null);
              }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => run(it, e.currentTarget)}
            >
              {it.icon !== undefined && <span className="menu-icon">{it.icon}</span>}
              <span className="menu-label">{it.label}</span>
              {it.hint && <span className="menu-hint">{it.hint}</span>}
              {it.shortcut && <span className="menu-shortcut">{it.shortcut}</span>}
              {it.checked && <Check size={14} className="menu-check" />}
              {it.toggle !== undefined && <span className={'toggle-switch' + (it.toggle ? ' on' : '')} />}
              {(it.submenu || it.render) && <ChevronRight size={14} className="menu-chevron" />}
            </div>
          ),
        )}
        {visible.length === 0 && <div className="menu-empty">No results</div>}
      </div>
      {footer}
      {sub && (
        <Popover anchor={sub.el} placement="right-start" offset={2} onClose={() => setSub(null)}>
          {sub.item.render ? sub.item.render() : <MenuList items={sub.item.submenu || []} onClose={onClose} autoFocus={false} width={220} />}
        </Popover>
      )}
    </div>
  );
}

export function Menu({
  anchor,
  onClose,
  placement,
  ...rest
}: {
  anchor: Anchor;
  onClose: () => void;
  placement?: Placement;
} & Omit<Parameters<typeof MenuList>[0], 'onClose'>) {
  return (
    <Popover anchor={anchor} onClose={onClose} placement={placement}>
      <MenuList {...rest} onClose={onClose} />
    </Popover>
  );
}
