import type { BlockProps, DbView, PropDef, PropType, SelectOption, ViewType } from './types';
import { uid } from './utils';

export const TITLE_PROP = 'title';

export const VIEW_LABEL: Record<ViewType, string> = {
  table: 'Table',
  board: 'Board',
  list: 'List',
  gallery: 'Gallery',
  calendar: 'Calendar',
  timeline: 'Timeline',
};

export const PROP_LABEL: Record<PropType, string> = {
  title: 'Title',
  text: 'Text',
  number: 'Number',
  select: 'Select',
  multi_select: 'Multi-select',
  status: 'Status',
  date: 'Date',
  person: 'Person',
  files: 'Files & media',
  checkbox: 'Checkbox',
  url: 'URL',
  email: 'Email',
  phone: 'Phone',
  formula: 'Formula',
  relation: 'Relation',
  created_time: 'Created time',
  last_edited_time: 'Last edited time',
  created_by: 'Created by',
  unique_id: 'ID',
};

export const opt = (name: string, color = 'default', group?: SelectOption['group']): SelectOption => ({
  id: uid(),
  name,
  color,
  ...(group ? { group } : {}),
});

export function defaultStatusOptions(): SelectOption[] {
  return [opt('Not started', 'default', 'todo'), opt('In progress', 'blue', 'in_progress'), opt('Done', 'green', 'complete')];
}

export function makeProp(type: PropType, name?: string): PropDef {
  const p: PropDef = { id: uid(), name: name || PROP_LABEL[type], type };
  if (type === 'select' || type === 'multi_select') p.options = [];
  if (type === 'status') p.options = defaultStatusOptions();
  if (type === 'number') p.numberFormat = 'number';
  if (type === 'formula') p.formula = '';
  if (type === 'unique_id') p.prefix = '';
  return p;
}

export function makeView(type: ViewType, schema: Record<string, PropDef>, name?: string): DbView {
  const props = Object.values(schema);
  const v: DbView = { id: uid(), name: name || VIEW_LABEL[type], type, filters: [], sorts: [], hidden: [], calcs: {}, widths: {} };
  if (type === 'board') {
    const g = props.find((p) => p.type === 'status') || props.find((p) => p.type === 'select');
    v.groupBy = g?.id;
  }
  if (type === 'calendar' || type === 'timeline') {
    v.dateProp = props.find((p) => p.type === 'date')?.id;
  }
  if (type === 'gallery') {
    v.cardCover = 'content';
    v.cardSize = 'medium';
  }
  if (type === 'board' || type === 'gallery' || type === 'list' || type === 'calendar' || type === 'timeline') {
    // by default only show a few properties on cards
    v.hidden = props.filter((p) => p.id !== TITLE_PROP && !['status', 'select', 'date', 'person'].includes(p.type)).map((p) => p.id);
  }
  return v;
}

/** Props for a brand new database with sensible defaults for the chosen first view. */
export function newDatabaseProps(viewType: ViewType = 'table', inline = true): BlockProps {
  const title: PropDef = { id: TITLE_PROP, name: 'Name', type: 'title' };
  const schema: Record<string, PropDef> = { [TITLE_PROP]: title };
  const order = [TITLE_PROP];
  const add = (p: PropDef) => {
    schema[p.id] = p;
    order.push(p.id);
    return p;
  };
  if (viewType === 'board') add(makeProp('status', 'Status'));
  else if (viewType === 'calendar' || viewType === 'timeline') add(makeProp('date', 'Date'));
  else {
    add(makeProp('multi_select', 'Tags'));
  }
  if (viewType === 'timeline') add(makeProp('status', 'Status'));
  const view = makeView(viewType, schema);
  return { schema, propOrder: order, views: [view], activeView: view.id, inline };
}

export const OPTION_COLORS = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
export function randomColor() {
  return OPTION_COLORS[1 + Math.floor(Math.random() * (OPTION_COLORS.length - 1))];
}
