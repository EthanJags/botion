import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

export type Anchor = HTMLElement | DOMRect | { x: number; y: number } | null | undefined;
export type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'right-start' | 'left-start' | 'bottom' | 'center';

function rectOf(a: Anchor): DOMRect {
  if (!a) return new DOMRect(window.innerWidth / 2, window.innerHeight / 3, 0, 0);
  if (a instanceof HTMLElement) return a.getBoundingClientRect();
  if (a instanceof DOMRect) return a;
  return new DOMRect(a.x, a.y, 0, 0);
}

let openCount = 0;
export const anyPopoverOpen = () => openCount > 0;

/**
 * Floating layer anchored to an element / rect / point. Closes on outside click and Escape.
 * Rendered into a portal so it escapes overflow containers.
 */
export function Popover({
  anchor,
  onClose,
  children,
  placement = 'bottom-start',
  offset = 4,
  className = '',
  style,
  closeOnOutside = true,
  backdrop = false,
  focusTrap = false,
}: {
  anchor: Anchor;
  onClose: () => void;
  children: ReactNode;
  placement?: Placement;
  offset?: number;
  className?: string;
  style?: CSSProperties;
  closeOnOutside?: boolean;
  backdrop?: boolean;
  focusTrap?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    openCount++;
    return () => {
      openCount--;
    };
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const r = rectOf(anchor);
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = r.left;
      let top = r.bottom + offset;
      switch (placement) {
        case 'bottom-end':
          left = r.right - w;
          break;
        case 'bottom':
          left = r.left + r.width / 2 - w / 2;
          break;
        case 'top-start':
          top = r.top - h - offset;
          break;
        case 'right-start':
          left = r.right + offset;
          top = r.top;
          break;
        case 'left-start':
          left = r.left - w - offset;
          top = r.top;
          break;
        case 'center':
          left = vw / 2 - w / 2;
          top = Math.max(60, vh / 2 - h / 2 - 80);
          break;
      }
      // flip / clamp
      if (placement.startsWith('bottom') && top + h > vh - 8 && r.top - h - offset > 8) top = r.top - h - offset;
      if (placement === 'top-start' && top < 8) top = r.bottom + offset;
      if (placement === 'right-start' && left + w > vw - 8) left = r.left - w - offset;
      left = Math.max(8, Math.min(left, vw - w - 8));
      top = Math.max(8, Math.min(top, vh - h - 8));
      const below = top >= r.bottom - 1;
      const origin = placement.startsWith('right') ? 'left top' : placement.startsWith('left') ? 'right top' : placement === 'center' ? 'center top' : `${placement.endsWith('end') ? 'right' : placement === 'bottom' ? 'center' : 'left'} ${below ? 'top' : 'bottom'}`;
      setPos({ left, top, origin });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, placement, offset]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!closeOnOutside) return;
      const t = e.target as Node;
      if (ref.current?.contains(t)) return;
      // clicks inside a nested popover (rendered later in DOM) shouldn't close parents
      const layers = Array.from(document.querySelectorAll('.popover-layer'));
      const mine = ref.current?.closest('.popover-layer');
      const idx = mine ? layers.indexOf(mine) : -1;
      for (let i = idx + 1; i < layers.length; i++) if (layers[i].contains(t)) return;
      // clicking the anchor itself: let the anchor's own onClick toggle the popover
      if (anchor instanceof HTMLElement && anchor.contains(t)) return;
      onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const layers = Array.from(document.querySelectorAll('.popover-layer'));
        if (layers[layers.length - 1] === ref.current?.closest('.popover-layer')) {
          e.stopPropagation();
          e.preventDefault();
          onCloseRef.current();
        }
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, closeOnOutside]);

  useEffect(() => {
    if (!focusTrap) return;
    const el = ref.current?.querySelector<HTMLElement>('input,textarea,[contenteditable=true],button');
    el?.focus();
  }, [focusTrap]);

  return createPortal(
    <div className="popover-layer">
      {backdrop && <div className="popover-backdrop" />}
      <div
        ref={ref}
        className={'popover ' + (pos ? 'placed ' : '') + className}
        style={{ ...style, left: pos?.left ?? -9999, top: pos?.top ?? -9999, transformOrigin: pos?.origin, visibility: pos ? undefined : 'hidden', pointerEvents: pos ? undefined : 'none' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Modal({
  onClose,
  children,
  className = '',
  width,
}: {
  onClose: () => void;
  children: ReactNode;
  className?: string;
  width?: number | string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.popover-layer')) {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal ' + className} style={{ width }} onMouseDown={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
