export type ID = string;

export type BlockType =
  | 'page'
  | 'database'
  | 'text'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'todo'
  | 'bulleted'
  | 'numbered'
  | 'toggle'
  | 'quote'
  | 'callout'
  | 'divider'
  | 'code'
  | 'image'
  | 'video'
  | 'audio'
  | 'file'
  | 'pdf'
  | 'bookmark'
  | 'embed'
  | 'equation'
  | 'table'
  | 'column_list'
  | 'column'
  | 'toc'
  | 'breadcrumb'
  | 'link_to_page';

/**
 * Everything is a block (like Notion). A page is a block of type "page" whose
 * children are its content blocks. Sub-pages are "page" blocks inside a page's
 * content. Database rows are "page" blocks whose parent is a "database" block.
 */
export interface Block {
  id: ID;
  type: BlockType;
  /** parent block id, or null when the block is a top-level page of a workspace */
  parent: ID | null;
  children: ID[];
  /** sanitized rich-text HTML (page title for pages) */
  text: string;
  props: BlockProps;
  createdAt: number;
  updatedAt: number;
  /** pages/databases only: soft-deleted (in Trash) */
  trashed?: boolean;
  trashedAt?: number;
}

export interface BlockProps {
  // page
  notionId?: string; // source page id when imported from Notion
  icon?: string; // emoji, or "file:<fileId>" / url
  cover?: string; // "color:<css>" | "file:<fileId>" | url
  coverY?: number; // 0..100 reposition
  fullWidth?: boolean;
  smallText?: boolean;
  font?: 'default' | 'serif' | 'mono';
  locked?: boolean;
  published?: boolean;
  workspaceId?: ID;
  /** database row values: propId -> value */
  values?: Record<ID, any>;
  // text-ish
  checked?: boolean;
  color?: string; // 'red' (text) | 'red_bg' (background)
  open?: boolean; // toggle + toggle headings
  toggleable?: boolean; // headings
  // code
  language?: string;
  wrap?: boolean;
  caption?: string;
  // media
  url?: string;
  fileId?: string;
  name?: string;
  size?: number;
  mime?: string;
  width?: number; // percentage width for media
  align?: 'left' | 'center' | 'right';
  // equation
  expression?: string;
  // table
  rows?: string[][];
  headerRow?: boolean;
  headerCol?: boolean;
  colWidths?: number[];
  // columns
  ratio?: number;
  // link_to_page
  pageId?: ID;
  // database
  schema?: Record<ID, PropDef>;
  propOrder?: ID[];
  views?: DbView[];
  activeView?: ID;
  inline?: boolean;
  [k: string]: any;
}

export type PropType =
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'multi_select'
  | 'status'
  | 'date'
  | 'person'
  | 'files'
  | 'checkbox'
  | 'url'
  | 'email'
  | 'phone'
  | 'formula'
  | 'relation'
  | 'created_time'
  | 'last_edited_time'
  | 'created_by'
  | 'unique_id';

export interface SelectOption {
  id: ID;
  name: string;
  color: string; // default|gray|brown|orange|yellow|green|blue|purple|pink|red
  group?: 'todo' | 'in_progress' | 'complete'; // status only
}

export interface PropDef {
  id: ID;
  name: string;
  type: PropType;
  options?: SelectOption[];
  numberFormat?: 'number' | 'comma' | 'percent' | 'dollar' | 'euro' | 'pound' | 'yen';
  formula?: string;
  relationDb?: ID;
  prefix?: string; // unique id prefix
  dateFormat?: 'relative' | 'full' | 'short' | 'iso';
  includeTime?: boolean;
}

export type ViewType = 'table' | 'board' | 'list' | 'gallery' | 'calendar' | 'timeline';

export interface DbFilter {
  id: ID;
  prop: ID;
  op: string;
  value?: any;
}

export interface DbSort {
  id: ID;
  prop: ID;
  dir: 'asc' | 'desc';
}

export interface DbView {
  id: ID;
  name: string;
  type: ViewType;
  filters: DbFilter[];
  sorts: DbSort[];
  groupBy?: ID;
  dateProp?: ID;
  /** props hidden in this view */
  hidden: ID[];
  /** per-view property order override */
  order?: ID[];
  widths?: Record<ID, number>;
  calcs?: Record<ID, string>;
  cardCover?: 'none' | 'cover' | 'content';
  cardSize?: 'small' | 'medium' | 'large';
  wrap?: boolean;
  hiddenGroups?: string[];
  search?: string;
}

/** Date value stored in a date property */
export interface DateValue {
  start: string; // ISO date (yyyy-mm-dd) or datetime
  end?: string;
}

export interface Workspace {
  id: ID;
  name: string;
  icon: string;
  /** ordered top-level ("Private") pages */
  rootIds: ID[];
  favorites: ID[];
  recent: ID[];
  createdAt: number;
  /** Notion sidebar grouping (imported workspaces): which top-level pages are private / shared / in each teamspace */
  sections?: WorkspaceSections;
}

export interface Teamspace {
  id: ID;
  name: string;
  /** emoji, or `notion:<static icon name>` such as notion:home_orange */
  icon: string;
  pageIds: ID[];
}

export interface WorkspaceSections {
  private: ID[];
  shared: ID[];
  teamspaces: Teamspace[];
}

export interface Comment {
  id: ID;
  pageId: ID;
  blockId?: ID;
  /** id of the first comment in the thread (discussion); undefined for the root */
  threadId?: ID;
  /** quoted text for inline comments */
  quote?: string;
  text: string;
  author: string;
  createdAt: number;
  editedAt?: number;
  resolved?: boolean;
  reactions?: Record<string, number>;
}

export interface UserProfile {
  name: string;
  avatar: string; // emoji
  email: string;
}

export interface Settings {
  theme: 'light' | 'dark' | 'system';
  startPage: 'last' | 'home';
  openPagesIn: 'side' | 'center' | 'full';
  spellcheck: boolean;
  firstDayOfWeek: 0 | 1;
}

export interface Tab {
  id: ID;
  /** page id or a special route: "home" */
  history: string[];
  index: number;
}

export interface FileMeta {
  id: ID;
  name: string;
  size: number;
  type: string;
  createdAt: number;
}
