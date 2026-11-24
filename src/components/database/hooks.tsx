import { useEffect, useRef } from 'react';
import type { Block } from '../../lib/types';
import { repairSchema, schemaNeedsRepair } from './actions';

/**
 * Focus an element once it is visible. Popovers render hidden on their first commit
 * (while they measure), so plain autoFocus / focus() in an effect would be ignored.
 */
export function useAutoFocus<T extends HTMLInputElement | HTMLTextAreaElement | HTMLElement>(opts: { select?: boolean; end?: boolean } = {}) {
  const ref = useRef<T>(null);
  useEffect(() => {
    let tries = 0;
    let id = 0;
    const run = () => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      if (document.activeElement !== el && tries++ < 5) {
        id = requestAnimationFrame(run);
        return;
      }
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        if (opts.select) el.select();
        else if (opts.end) el.setSelectionRange(el.value.length, el.value.length);
      }
    };
    id = requestAnimationFrame(run);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return ref;
}

/** Input that focuses itself after mount (works inside popovers). */
export function AutoFocusInput({ select, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { select?: boolean }) {
  const ref = useAutoFocus<HTMLInputElement>({ select, end: !select });
  return <input ref={ref} {...props} />;
}

/** Self-heal databases whose schema keys don't match their PropDef ids (e.g. hand-written seed data). */
export function useSchemaRepair(db: Block | undefined) {
  const broken = !!db && schemaNeedsRepair(db);
  useEffect(() => {
    if (broken && db) repairSchema(db.id);
  }, [broken, db?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * The shared Menu focuses its search box while its popover is still hidden (so focus is lost).
 * Re-focus the newest menu's search input once it is visible.
 */
export function useFocusMenuSearch() {
  useEffect(() => {
    let tries = 0;
    let id = 0;
    const run = () => {
      const layers = document.querySelectorAll('.popover-layer');
      const input = layers[layers.length - 1]?.querySelector<HTMLInputElement>('.menu-search input');
      if (input && document.activeElement !== input) input.focus();
      if ((!input || document.activeElement !== input) && tries++ < 5) id = requestAnimationFrame(run);
    };
    id = requestAnimationFrame(run);
    return () => cancelAnimationFrame(id);
  }, []);
}
