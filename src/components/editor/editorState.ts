import { create } from 'zustand';
import type { ID } from '../../lib/types';

export type InlineMenuMode = 'slash' | 'mention' | 'link' | 'emoji' | 'linkblock';

export interface InlineMenu {
  mode: InlineMenuMode;
  blockId: ID;
  /** text offset where the trigger character starts */
  start: number;
  /** length of trigger ('/' = 1, '@' = 1, '[[' = 2) */
  triggerLen: number;
  query: string;
  rect: DOMRect;
}

interface EditorUI {
  menu: InlineMenu | null;
  blockMenu: { blockId: ID; anchor: HTMLElement | DOMRect } | null;
  commentFor: { blockId: ID; pageId: ID; quote?: string; rect: DOMRect } | null;
  linkEdit: { rect: DOMRect; href: string } | null;
  dragging: ID[] | null;
  lastColor: string | null;
}

export const useEditorUI = create<EditorUI>(() => ({
  menu: null,
  blockMenu: null,
  commentFor: null,
  linkEdit: null,
  dragging: null,
  lastColor: null,
}));

export const closeInlineMenu = () => useEditorUI.setState({ menu: null });
