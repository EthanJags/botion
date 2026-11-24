import { useEffect, useState } from 'react';
import {
  Home, Search, Menu as MenuIcon, SquarePen, Plus, IndentIncrease, IndentDecrease, CheckSquare, List, Undo2, Redo2,
  ChevronDown, MoreHorizontal, Type, Heading1,
} from 'lucide-react';
import { useStore, navigate, createPage, openModal, indentBlocks, outdentBlocks, setType, getBlock, undo, redo } from '../lib/store';
import { useEditorUI } from './editor/editorState';
import { useKeyboardInset } from '../lib/useMobile';
import { cx } from '../lib/utils';

/** Bottom navigation bar shown on phones (like the Notion mobile app). */
export function MobileNav() {
  const route = useStore((s) => {
    const t = s.tabs.find((x) => x.id === s.activeTab);
    return t ? t.history[t.index] : 'home';
  });
  const editing = useEditing();
  if (editing) return null;
  return (
    <nav className="mobile-nav">
      <button className={cx(route === 'home' && 'active')} onClick={() => navigate('home', { replace: true })} aria-label="Home">
        <Home size={22} />
      </button>
      <button onClick={() => openModal({ type: 'search' })} aria-label="Search">
        <Search size={22} />
      </button>
      <button onClick={() => useStore.setState({ drawerOpen: true })} aria-label="Pages">
        <MenuIcon size={22} />
      </button>
      <button onClick={() => navigate(createPage({ parent: null }))} aria-label="New page">
        <SquarePen size={22} />
      </button>
    </nav>
  );
}

/** id of the block whose text has focus, if any */
function focusedBlockId(): string | null {
  const el = document.activeElement as HTMLElement | null;
  if (!el || !el.isContentEditable) return null;
  return el.closest<HTMLElement>('[data-block-id]')?.dataset.blockId || null;
}

function useEditing() {
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const on = () => setEditing(!!(document.activeElement as HTMLElement | null)?.isContentEditable);
    const off = () => setTimeout(on, 0);
    document.addEventListener('focusin', on);
    document.addEventListener('focusout', off);
    return () => {
      document.removeEventListener('focusin', on);
      document.removeEventListener('focusout', off);
    };
  }, []);
  return editing;
}

/** Formatting toolbar that sits on top of the on-screen keyboard while editing. */
export function MobileEditToolbar() {
  const editing = useEditing();
  const inset = useKeyboardInset();
  if (!editing) return null;
  // keep focus in the editor when tapping toolbar buttons
  const keep = (e: React.PointerEvent | React.MouseEvent) => e.preventDefault();
  const withBlock = (fn: (id: string) => void) => () => {
    const id = focusedBlockId();
    if (id) fn(id);
  };
  const toggleType = (t: 'todo' | 'bulleted' | 'h1' | 'text') =>
    withBlock((id) => {
      const b = getBlock(id);
      if (b) setType(id, b.type === t ? 'text' : t);
    });
  return (
    <div className="mobile-toolbar" style={{ bottom: inset }} onPointerDown={keep} onMouseDown={keep}>
      <button aria-label="Insert block" onClick={() => document.execCommand('insertText', false, '/')}>
        <Plus size={20} />
      </button>
      <button aria-label="Text" onClick={toggleType('text')}>
        <Type size={19} />
      </button>
      <button aria-label="Heading" onClick={toggleType('h1')}>
        <Heading1 size={19} />
      </button>
      <button aria-label="To-do" onClick={toggleType('todo')}>
        <CheckSquare size={19} />
      </button>
      <button aria-label="Bulleted list" onClick={toggleType('bulleted')}>
        <List size={19} />
      </button>
      <button aria-label="Indent" onClick={withBlock((id) => indentBlocks([id]))}>
        <IndentIncrease size={19} />
      </button>
      <button aria-label="Outdent" onClick={withBlock((id) => outdentBlocks([id]))}>
        <IndentDecrease size={19} />
      </button>
      <button aria-label="Undo" onClick={() => undo()}>
        <Undo2 size={19} />
      </button>
      <button aria-label="Redo" onClick={() => redo()}>
        <Redo2 size={19} />
      </button>
      <button
        aria-label="Block actions"
        onClick={withBlock((id) => {
          const el = document.querySelector(`[data-block-id="${id}"]`);
          if (el) useEditorUI.setState({ blockMenu: { blockId: id, anchor: el.getBoundingClientRect() } });
        })}
      >
        <MoreHorizontal size={19} />
      </button>
      <div className="grow" />
      <button aria-label="Done" onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>
        <ChevronDown size={20} />
      </button>
    </div>
  );
}
