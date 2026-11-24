import type { Block, ID, Workspace } from './types';
import { S, materialize, type Spec } from './spec';
import { makeView, opt, TITLE_PROP } from './db';
import { DEFAULT_SETTINGS } from './store';
import { toISODate, uid } from './utils';

function day(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toISODate(d);
}

function taskDatabase(): Spec {
  const status = { id: 'status', name: 'Status', type: 'status' as const, options: [opt('Not started', 'default', 'todo'), opt('In progress', 'blue', 'in_progress'), opt('Done', 'green', 'complete')] };
  const priority = { id: 'priority', name: 'Priority', type: 'select' as const, options: [opt('High', 'red'), opt('Medium', 'yellow'), opt('Low', 'green')] };
  const due = { id: 'due', name: 'Due', type: 'date' as const };
  const assignee = { id: 'assignee', name: 'Assignee', type: 'person' as const };
  const schema = { [TITLE_PROP]: { id: TITLE_PROP, name: 'Task name', type: 'title' as const }, status, assignee, due, priority };
  const board = makeView('board', schema, 'Board');
  const table = makeView('table', schema, 'All tasks');
  const cal = makeView('calendar', schema, 'Calendar');
  const [ns, ip, dn] = status.options;
  const [hi, md, lo] = priority.options;
  const row = (title: string, icon: string, st: string, pr: string, d: number, body: Spec[] = []): Spec =>
    S('page', title, { icon, values: { status: st, priority: pr, due: { start: day(d) }, assignee: ['me'] } }, body);
  return S(
    'database',
    'Tasks',
    { icon: '✅', schema, propOrder: [TITLE_PROP, 'status', 'assignee', 'due', 'priority'], views: [board, table, cal], activeView: board.id, inline: false },
    [
      row('Plan the week', '🗓️', ip.id, hi.id, 0, [S('todo', 'Review calendar', { checked: true }), S('todo', 'Block focus time')]),
      row('Write project brief', '📝', ns.id, md.id, 2),
      row('Organize reading notes', '📚', ns.id, lo.id, 5),
      row('Book dentist appointment', '🦷', dn.id, md.id, -2),
      row('Set up home office', '🪴', ip.id, lo.id, 7),
    ],
  );
}

function readingList(): Spec {
  const type = { id: 'type', name: 'Type', type: 'select' as const, options: [opt('Book', 'blue'), opt('Article', 'green'), opt('Podcast', 'purple'), opt('Film', 'orange')] };
  const status = { id: 'rstatus', name: 'Status', type: 'status' as const, options: [opt('Want to read', 'default', 'todo'), opt('Reading', 'blue', 'in_progress'), opt('Finished', 'green', 'complete')] };
  const author = { id: 'author', name: 'Author', type: 'text' as const };
  const rating = { id: 'rating', name: 'Rating', type: 'select' as const, options: [opt('⭐️⭐️⭐️⭐️⭐️', 'yellow'), opt('⭐️⭐️⭐️⭐️', 'yellow'), opt('⭐️⭐️⭐️', 'yellow')] };
  const link = { id: 'link', name: 'Link', type: 'url' as const };
  const tags = { id: 'tags', name: 'Tags', type: 'multi_select' as const, options: [opt('Design', 'pink'), opt('Productivity', 'blue'), opt('Science', 'green'), opt('Fiction', 'purple')] };
  const schema = { [TITLE_PROP]: { id: TITLE_PROP, name: 'Name', type: 'title' as const }, type, rstatus: status, author, rating, tags, link };
  const table = makeView('table', schema, 'All');
  const gallery = makeView('gallery', schema, 'Gallery');
  const board = makeView('board', schema, 'By status');
  const r = (t: string, icon: string, ty: number, st: number, au: string, ra: number, tg: number[], url = '') =>
    S('page', t, { icon, values: { type: type.options[ty].id, rstatus: status.options[st].id, author: au, rating: rating.options[ra]?.id, tags: tg.map((i) => tags.options[i].id), link: url } });
  return S(
    'database',
    'Reading List',
    { icon: '📚', schema, propOrder: [TITLE_PROP, 'type', 'rstatus', 'author', 'rating', 'tags', 'link'], views: [table, gallery, board], activeView: table.id, inline: true },
    [
      r('The Design of Everyday Things', '🚪', 0, 2, 'Don Norman', 0, [0]),
      r('Deep Work', '🧠', 0, 1, 'Cal Newport', 1, [1]),
      r('A Brief History of Time', '🌌', 0, 0, 'Stephen Hawking', -1, [2]),
      r('Hard Fork', '🎧', 2, 1, 'NYT', 2, [2]),
      r('Project Hail Mary', '🚀', 0, 2, 'Andy Weir', 0, [3, 2]),
    ],
  );
}

export function buildSeed() {
  const blocks: Record<ID, Block> = {};
  const wsId = uid();

  const gettingStarted: Spec = S('page', 'Getting Started', { icon: '👋', cover: 'color:linear-gradient(135deg,#f6d365 0%,#fda085 100%)' }, [
    S('text', '👋 Welcome to your workspace! This is a working replica of Notion that runs fully in your browser.'),
    S('text', 'Here are the basics:'),
    S('todo', 'Click anywhere and just start typing'),
    S('todo', 'Hit <code>/</code> to see all the types of content you can add — headers, videos, sub pages, databases, etc.'),
    S('todo', 'Highlight any text, and use the menu that pops up to <b>style</b> <i>your</i> <s>writing</s> <span class="c-red">however</span> <span class="bg-yellow">you like</span>'),
    S('todo', 'See the <code>⋮⋮</code> to the left of this checkbox on hover? Click and drag to move this line'),
    S('todo', 'Click the <code>+ New page</code> button in the sidebar to add a new page'),
    S('todo', 'Press <code>⌘K</code> (or <code>Ctrl+K</code>) to search, <code>⌘T</code> for a new tab, and <code>⌘\\</code> to toggle the sidebar'),
    S('toggle', 'Click the ▸ to see more useful tips!', { open: false }, [
      S('text', 'Type <code>#</code> + space for a heading, <code>-</code> + space for a bulleted list, <code>[]</code> for a to-do, <code>&gt;</code> for a toggle.'),
      S('text', 'Type <code>@</code> to mention a page or a date. Type <code>[[</code> to link to a page.'),
      S('text', 'Drag a block to the far right of another block to create columns.'),
      S('text', 'Drop files anywhere on a page to upload them. Images, videos, audio and PDFs get previews.'),
      S('text', '<code>⌘/Ctrl</code>-click any page link to open it in a new tab. Use "Open in new window" from any page\'s ••• menu.'),
    ]),
    S('h2', 'Explore'),
    S('column_list', '', {}, [
      S('column', '', { ratio: 0.5 }, [
        S('callout', 'Everything you create is saved locally in your browser and syncs live across all open tabs and windows.', { icon: '💡', color: 'gray_bg' }),
      ]),
      S('column', '', { ratio: 0.5 }, [
        S('quote', 'The secret of getting ahead is getting started.'),
        S('bulleted', 'Bulleted lists'),
        S('numbered', 'Numbered lists'),
        S('numbered', 'With nesting', {}, [S('numbered', 'Like this')]),
      ]),
    ]),
    S('code', 'function hello(name) {\n  return `Hello, ${name}!`;\n}', { language: 'javascript' }),
    S('equation', '', { expression: 'e^{i\\pi} + 1 = 0' }),
    S('divider'),
    S('page', 'Example sub-page', { icon: '📄' }, [S('text', 'Pages can be nested inside other pages, as deep as you like.'), S('page', 'Nested page', { icon: '🪆' }, [S('text', 'Hello from a nested page.')])]),
  ]);

  const personalHome: Spec = S('page', 'Personal Home', { icon: '🏡', cover: 'color:linear-gradient(120deg,#a1c4fd 0%,#c2e9fb 100%)' }, [
    S('callout', 'Your personal hub. Track tasks, keep a reading list, and journal.', { icon: '🏡', color: 'blue_bg' }),
    S('h2', 'Pages'),
    taskDatabase(),
    S('page', 'Journal', { icon: '📓' }, [S('h1', 'Today'), S('text', 'How are you feeling?')]),
    S('page', 'Recipes', { icon: '🍳' }, [S('bulleted', 'Pasta al limone'), S('bulleted', 'Shakshuka')]),
    S('h2', 'Reading List'),
    readingList(),
  ]);

  const quickNote: Spec = S('page', 'Quick Note', { icon: '🗒️' }, [
    S('text', 'Jot down anything here. Try <b>markdown</b> shortcuts as you type.'),
    S('h3', 'Groceries'),
    S('todo', 'Milk'),
    S('todo', 'Eggs', { checked: true }),
    S('todo', 'Coffee'),
  ]);

  const rootIds = [gettingStarted, personalHome, quickNote].map((s) => materialize(s, null, blocks));
  for (const id of rootIds) blocks[id].props.workspaceId = wsId;

  const ws: Workspace = {
    id: wsId,
    name: "My Workspace",
    icon: '🏠',
    rootIds,
    favorites: [rootIds[1]],
    recent: [],
    createdAt: Date.now(),
  };
  return {
    blocks,
    workspaces: [ws],
    wsId,
    comments: {},
    user: { name: 'You', avatar: '😀', email: '' },
    settings: DEFAULT_SETTINGS,
  };
}
