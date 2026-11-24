import { memo, useLayoutEffect, useRef, type KeyboardEvent, type ClipboardEvent } from 'react';
import { useStore, pageTitle } from '../../lib/store';
import { sanitizeHtml } from '../../lib/utils';
import { getCaretOffset, setCaret } from './caret';

interface Props {
  id: string;
  html: string;
  className?: string;
  placeholder?: string;
  /** show placeholder even when not focused */
  alwaysPlaceholder?: boolean;
  readOnly?: boolean;
  plain?: boolean;
  onChange: (html: string) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  onPaste?: (e: ClipboardEvent<HTMLDivElement>) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  onAfterInput?: (el: HTMLDivElement, e: InputEvent) => void;
  spellCheck?: boolean;
  tag?: 'div' | 'h1' | 'h2' | 'h3' | 'pre';
}

/** Refresh mention chips to show current page titles */
function refreshMentions(el: HTMLElement) {
  const blocks = useStore.getState().blocks;
  el.querySelectorAll<HTMLElement>('.mention-page[data-page]').forEach((m) => {
    const b = blocks[m.dataset.page!];
    const t = b ? pageTitle(b) : 'Deleted page';
    if (m.textContent !== t) m.textContent = t;
    m.classList.toggle('mention-missing', !b || !!b.trashed);
  });
}

/**
 * Uncontrolled contentEditable that syncs with the store. While focused, the DOM is the source
 * of truth (so the caret never jumps); external changes (undo/redo, other windows) are applied
 * when syncVersion changes.
 */
export const EditableText = memo(function EditableText({
  id,
  html,
  className = '',
  placeholder,
  alwaysPlaceholder,
  readOnly,
  plain,
  onChange,
  onKeyDown,
  onPaste,
  onFocus,
  onBlur,
  onAfterInput,
  spellCheck = true,
  tag = 'div',
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const syncVersion = useStore((s) => s.syncVersion);
  const lastSync = useRef(syncVersion);
  const composing = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const current = plain ? el.textContent || '' : el.innerHTML;
    const forced = lastSync.current !== syncVersion;
    lastSync.current = syncVersion;
    if (current !== html && (document.activeElement !== el || forced)) {
      const focused = document.activeElement === el;
      const off = focused ? getCaretOffset(el) : 0;
      if (plain) el.textContent = html;
      else el.innerHTML = html;
      if (focused) setCaret(el, Math.min(off, (el.textContent || '').length));
    }
    if (!plain) refreshMentions(el);
  }, [html, syncVersion, plain]);

  const Tag = tag as any;
  return (
    <Tag
      ref={ref}
      className={'editable ' + className + (alwaysPlaceholder ? ' always-ph' : '')}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      spellCheck={spellCheck}
      data-editable-for={id}
      data-placeholder={placeholder}
      onCompositionStart={() => (composing.current = true)}
      onCompositionEnd={(e: any) => {
        composing.current = false;
        const el = e.currentTarget as HTMLDivElement;
        onChange(plain ? el.textContent || '' : el.innerHTML);
      }}
      onInput={(e: any) => {
        const el = e.currentTarget as HTMLDivElement;
        if (!plain) {
          if (el.innerHTML === '<br>' || el.innerHTML === '<div><br></div>') el.innerHTML = '';
          onAfterInput?.(el, e.nativeEvent as InputEvent);
          // browsers sometimes inject divs/font/style when merging; clean those up
          if (/<(div|p|font)\b|style=/.test(el.innerHTML)) {
            const off = getCaretOffset(el);
            el.innerHTML = sanitizeHtml(el.innerHTML);
            setCaret(el, off);
          }
        }
        if (composing.current) return;
        onChange(plain ? el.textContent || '' : el.innerHTML);
      }}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  );
});
