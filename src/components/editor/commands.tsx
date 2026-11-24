import type { ReactNode } from 'react';
import {
  Type, FileText, CheckSquare, Heading1, Heading2, Heading3, List, ListOrdered, ChevronRightSquare, Quote, Minus,
  Link2, MessageSquareText, Image, Video, Music, Code2, Paperclip, FileType, Bookmark, Globe, Table2, KanbanSquare,
  LayoutGrid, Rows3, Calendar, GanttChart, Database, ListTree, Sigma, Navigation, Columns2, Columns3, Columns4, AtSign,
  CalendarDays, Smile, Table, Palette, SquareStack,
} from 'lucide-react';
import type { BlockType, BlockProps, ID, ViewType } from '../../lib/types';
import {
  getBlock, transact, makeBlock, insertAfter, navigate, createPage, indexInParent, setType,
} from '../../lib/store';
import { newDatabaseProps } from '../../lib/db';
import { plainText, COLORS, COLOR_LABEL } from '../../lib/utils';
import { focusBlock } from './caret';

export interface Command {
  id: string;
  label: string;
  section: string;
  icon: ReactNode;
  keywords?: string;
  hint?: string;
  /** special handling by the slash menu */
  special?: 'link_to_page' | 'mention_page' | 'mention_date' | 'emoji';
  run?: (blockId: ID) => void;
  /** whether it can appear in "Turn into" */
  turnInto?: BlockType;
  turnProps?: Partial<BlockProps>;
}

/** Blocks waiting to auto-open their placeholder popover (image upload etc.) */
export const autoOpen = new Set<ID>();

const sz = 18;

/** Convert current (empty) block into `type`, or insert a new block after it. Returns the affected id. */
export function placeBlock(blockId: ID, type: BlockType, props: BlockProps = {}, text = ''): ID {
  const b = getBlock(blockId);
  if (!b) return blockId;
  const empty = !plainText(b.text).trim() && b.children.length === 0 && ['text', 'h1', 'h2', 'h3', 'bulleted', 'numbered', 'todo', 'quote', 'toggle', 'callout'].includes(b.type);
  if (empty) {
    transact((tx) => tx.set(blockId, { type, props: { ...props, color: b.props.color }, text }));
    return blockId;
  }
  return insertAfter(blockId, { type, props, text });
}

function turnInto(type: BlockType, extra: Partial<BlockProps> = {}) {
  return (id: ID) => {
    const nid = placeBlock(id, type, extra, getBlock(id) && !plainText(getBlock(id)!.text).trim() ? '' : '');
    if (nid === id) setType(id, type, extra);
    if (['text', 'h1', 'h2', 'h3', 'todo', 'bulleted', 'numbered', 'toggle', 'quote', 'callout', 'code'].includes(type)) focusBlock(nid, 'end');
  };
}

function media(type: BlockType) {
  return (id: ID) => {
    const nid = placeBlock(id, type, {});
    autoOpen.add(nid);
    // add an empty text block after, like Notion
    const after = insertAfter(nid, { type: 'text' });
    void after;
  };
}

function database(view: ViewType, inline: boolean) {
  return (id: ID) => {
    const b = getBlock(id);
    if (!b) return;
    if (!inline) {
      // full-page database child
      const parentPage = b.parent;
      const empty = !plainText(b.text).trim() && b.type === 'text' && b.children.length === 0;
      const idx = indexInParent(id) + (empty ? 0 : 1);
      if (empty) transact((tx) => { tx.detach(id); tx.deleteTree(id); });
      const dbId = createPage({ parent: parentPage, index: idx, type: 'database', props: newDatabaseProps(view, false) });
      seedRows(dbId, view);
      navigate(dbId);
      return;
    }
    const nid = placeBlock(id, 'database', newDatabaseProps(view, true));
    seedRows(nid, view);
    insertAfter(nid, { type: 'text' });
  };
}

function seedRows(dbId: ID, view: ViewType) {
  if (view !== 'table' && view !== 'list') return;
  transact((tx) => {
    for (let i = 0; i < 3; i++) {
      const row = makeBlock('page', { parent: dbId, props: { values: {} } });
      tx.put(row);
      tx.attach(row.id, dbId);
    }
  });
}

function columns(n: number) {
  return (id: ID) => {
    const b = getBlock(id);
    if (!b) return;
    const empty = !plainText(b.text).trim() && b.type === 'text' && b.children.length === 0;
    let firstText: ID = '';
    transact((tx) => {
      const list = makeBlock('column_list', { parent: b.parent });
      tx.put(list);
      const parentList = b.parent ? tx.get(b.parent)!.children : [];
      const idx = parentList.indexOf(id) + (empty ? 0 : 1);
      for (let i = 0; i < n; i++) {
        const col = makeBlock('column', { parent: list.id, props: { ratio: 1 / n } });
        const t = makeBlock('text', { parent: col.id });
        if (!firstText) firstText = t.id;
        col.children = [t.id];
        tx.put(col);
        tx.put(t);
        list.children.push(col.id);
      }
      tx.b[list.id] = { ...list };
      if (empty) {
        tx.detach(id);
        tx.deleteTree(id);
      }
      tx.attach(list.id, b.parent, idx);
    });
    focusBlock(firstText, 'start');
  };
}

export const COMMANDS: Command[] = [
  // ---- Basic blocks
  { id: 'text', label: 'Text', section: 'Basic blocks', icon: <Type size={sz} />, keywords: 'plain paragraph', turnInto: 'text', run: turnInto('text') },
  {
    id: 'page', label: 'Page', section: 'Basic blocks', icon: <FileText size={sz} />, keywords: 'subpage new', turnInto: 'page',
    run: (id) => {
      const b = getBlock(id)!;
      const empty = !plainText(b.text).trim() && b.type === 'text' && b.children.length === 0;
      if (empty) {
        transact((tx) => tx.set(id, { type: 'page', text: '', props: {} }));
        navigate(id);
      } else {
        const pid = createPage({ parent: b.parent, index: indexInParent(id) + 1 });
        navigate(pid);
      }
    },
  },
  { id: 'todo', label: 'To-do list', section: 'Basic blocks', icon: <CheckSquare size={sz} />, keywords: 'checkbox task todo', hint: '[]', turnInto: 'todo', run: turnInto('todo') },
  { id: 'h1', label: 'Heading 1', section: 'Basic blocks', icon: <Heading1 size={sz} />, keywords: 'title big h1', hint: '#', turnInto: 'h1', run: turnInto('h1') },
  { id: 'h2', label: 'Heading 2', section: 'Basic blocks', icon: <Heading2 size={sz} />, keywords: 'subtitle h2', hint: '##', turnInto: 'h2', run: turnInto('h2') },
  { id: 'h3', label: 'Heading 3', section: 'Basic blocks', icon: <Heading3 size={sz} />, keywords: 'h3', hint: '###', turnInto: 'h3', run: turnInto('h3') },
  {
    id: 'table', label: 'Table', section: 'Basic blocks', icon: <Table size={sz} />, keywords: 'simple grid spreadsheet',
    run: (id) => {
      const nid = placeBlock(id, 'table', { rows: [['', '', ''], ['', '', ''], ['', '', '']], headerRow: true });
      insertAfter(nid, { type: 'text' });
    },
  },
  { id: 'bulleted', label: 'Bulleted list', section: 'Basic blocks', icon: <List size={sz} />, keywords: 'unordered bullet ul', hint: '-', turnInto: 'bulleted', run: turnInto('bulleted') },
  { id: 'numbered', label: 'Numbered list', section: 'Basic blocks', icon: <ListOrdered size={sz} />, keywords: 'ordered ol', hint: '1.', turnInto: 'numbered', run: turnInto('numbered') },
  { id: 'toggle', label: 'Toggle list', section: 'Basic blocks', icon: <ChevronRightSquare size={sz} />, keywords: 'collapse expand', hint: '>', turnInto: 'toggle', run: turnInto('toggle', { open: true }) },
  { id: 'quote', label: 'Quote', section: 'Basic blocks', icon: <Quote size={sz} />, keywords: 'blockquote citation', hint: '"', turnInto: 'quote', run: turnInto('quote') },
  {
    id: 'divider', label: 'Divider', section: 'Basic blocks', icon: <Minus size={sz} />, keywords: 'hr line separator', hint: '---',
    run: (id) => {
      const nid = placeBlock(id, 'divider');
      const next = insertAfter(nid, { type: 'text' });
      focusBlock(next, 'start');
    },
  },
  { id: 'link_to_page', label: 'Link to page', section: 'Basic blocks', icon: <Link2 size={sz} />, keywords: 'reference', special: 'link_to_page' },
  { id: 'callout', label: 'Callout', section: 'Basic blocks', icon: <MessageSquareText size={sz} />, keywords: 'note info tip warning', turnInto: 'callout', run: turnInto('callout', { icon: '💡', color: 'gray_bg' }) },
  // ---- Media
  { id: 'image', label: 'Image', section: 'Media', icon: <Image size={sz} />, keywords: 'picture photo upload', run: media('image') },
  { id: 'video', label: 'Video', section: 'Media', icon: <Video size={sz} />, keywords: 'youtube vimeo movie', run: media('video') },
  { id: 'audio', label: 'Audio', section: 'Media', icon: <Music size={sz} />, keywords: 'sound mp3 music', run: media('audio') },
  {
    id: 'code', label: 'Code', section: 'Media', icon: <Code2 size={sz} />, keywords: 'snippet pre program', hint: '```', turnInto: 'code',
    run: (id) => {
      const nid = placeBlock(id, 'code', { language: 'plain text' });
      if (nid === id) setType(id, 'code', { language: 'plain text' });
      focusBlock(nid, 'end');
    },
  },
  { id: 'file', label: 'File', section: 'Media', icon: <Paperclip size={sz} />, keywords: 'attachment upload document', run: media('file') },
  { id: 'pdf', label: 'PDF', section: 'Media', icon: <FileType size={sz} />, keywords: 'document embed', run: media('pdf') },
  { id: 'bookmark', label: 'Web bookmark', section: 'Media', icon: <Bookmark size={sz} />, keywords: 'link url preview', run: media('bookmark') },
  { id: 'embed', label: 'Embed', section: 'Media', icon: <Globe size={sz} />, keywords: 'iframe website figma youtube maps', run: media('embed') },
  // ---- Database
  { id: 'db_table', label: 'Table view', section: 'Database', icon: <Table2 size={sz} />, keywords: 'database inline table', run: database('table', true) },
  { id: 'db_board', label: 'Board view', section: 'Database', icon: <KanbanSquare size={sz} />, keywords: 'database kanban', run: database('board', true) },
  { id: 'db_gallery', label: 'Gallery view', section: 'Database', icon: <LayoutGrid size={sz} />, keywords: 'database cards grid', run: database('gallery', true) },
  { id: 'db_list', label: 'List view', section: 'Database', icon: <Rows3 size={sz} />, keywords: 'database', run: database('list', true) },
  { id: 'db_calendar', label: 'Calendar view', section: 'Database', icon: <Calendar size={sz} />, keywords: 'database dates month', run: database('calendar', true) },
  { id: 'db_timeline', label: 'Timeline view', section: 'Database', icon: <GanttChart size={sz} />, keywords: 'database gantt roadmap', run: database('timeline', true) },
  { id: 'db_inline', label: 'Database - Inline', section: 'Database', icon: <Database size={sz} />, keywords: 'database', run: database('table', true) },
  { id: 'db_full', label: 'Database - Full page', section: 'Database', icon: <SquareStack size={sz} />, keywords: 'database page', run: database('table', false) },
  // ---- Advanced
  { id: 'toc', label: 'Table of contents', section: 'Advanced blocks', icon: <ListTree size={sz} />, keywords: 'toc outline headings', run: (id) => { const n = placeBlock(id, 'toc'); insertAfter(n, { type: 'text' }); } },
  { id: 'equation', label: 'Block equation', section: 'Advanced blocks', icon: <Sigma size={sz} />, keywords: 'math latex katex formula tex', run: (id) => { const n = placeBlock(id, 'equation', { expression: '' }); autoOpen.add(n); } },
  { id: 'breadcrumb', label: 'Breadcrumb', section: 'Advanced blocks', icon: <Navigation size={sz} />, keywords: 'path navigation', run: (id) => { const n = placeBlock(id, 'breadcrumb'); insertAfter(n, { type: 'text' }); } },
  { id: 'th1', label: 'Toggle heading 1', section: 'Advanced blocks', icon: <Heading1 size={sz} />, keywords: 'collapsible', turnInto: 'h1', turnProps: { toggleable: true, open: true }, run: turnInto('h1', { toggleable: true, open: true }) },
  { id: 'th2', label: 'Toggle heading 2', section: 'Advanced blocks', icon: <Heading2 size={sz} />, keywords: 'collapsible', turnInto: 'h2', turnProps: { toggleable: true, open: true }, run: turnInto('h2', { toggleable: true, open: true }) },
  { id: 'th3', label: 'Toggle heading 3', section: 'Advanced blocks', icon: <Heading3 size={sz} />, keywords: 'collapsible', turnInto: 'h3', turnProps: { toggleable: true, open: true }, run: turnInto('h3', { toggleable: true, open: true }) },
  { id: 'col2', label: '2 columns', section: 'Advanced blocks', icon: <Columns2 size={sz} />, keywords: 'layout side by side', run: columns(2) },
  { id: 'col3', label: '3 columns', section: 'Advanced blocks', icon: <Columns3 size={sz} />, keywords: 'layout', run: columns(3) },
  { id: 'col4', label: '4 columns', section: 'Advanced blocks', icon: <Columns4 size={sz} />, keywords: 'layout', run: columns(4) },
  // ---- Inline
  { id: 'mention_page', label: 'Mention a page', section: 'Inline', icon: <AtSign size={sz} />, keywords: 'link reference @', special: 'mention_page' },
  { id: 'mention_date', label: 'Date or reminder', section: 'Inline', icon: <CalendarDays size={sz} />, keywords: 'today tomorrow time @', special: 'mention_date' },
  { id: 'emoji', label: 'Emoji', section: 'Inline', icon: <Smile size={sz} />, keywords: 'emoticon smiley', special: 'emoji' },
  // ---- Colors
  ...COLORS.filter((c) => c !== 'default').flatMap((c) => [
    {
      id: 'color_' + c, label: COLOR_LABEL[c], section: 'Color', keywords: 'text color ' + c,
      icon: <span className={'color-chip c-' + c}>A</span>,
      run: (id: ID) => transact((tx) => tx.setProps(id, { color: c })),
    } as Command,
    {
      id: 'bgcolor_' + c, label: COLOR_LABEL[c] + ' background', section: 'Color', keywords: 'highlight background ' + c,
      icon: <span className={'color-chip bg-' + c}>A</span>,
      run: (id: ID) => transact((tx) => tx.setProps(id, { color: c + '_bg' })),
    } as Command,
  ]),
  { id: 'color_default', label: 'Default color', section: 'Color', icon: <Palette size={sz} />, keywords: 'reset color', run: (id) => transact((tx) => tx.setProps(id, { color: undefined })) },
];

export const TURN_INTO = COMMANDS.filter((c) => c.turnInto);

export function turnIntoCommand(blockId: ID, cmd: Command) {
  if (!cmd.turnInto) return;
  const b = getBlock(blockId);
  if (!b) return;
  if (cmd.turnInto === 'page') {
    transact((tx) => tx.set(blockId, { type: 'page', props: {} }));
    return;
  }
  setType(blockId, cmd.turnInto, { toggleable: undefined, ...(cmd.turnProps || {}) });
}

/** Keyboard ⌘⌥+digit turn-into mapping like Notion */
export const DIGIT_TURN_INTO: Record<string, BlockType> = {
  '0': 'text', '1': 'h1', '2': 'h2', '3': 'h3', '4': 'todo', '5': 'bulleted', '6': 'numbered', '7': 'toggle', '8': 'code', '9': 'page',
};
