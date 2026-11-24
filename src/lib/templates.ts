import type { ID, PropDef, ViewType } from './types';
import { S, materializeList, type Spec } from './spec';
import { makeView, opt, TITLE_PROP, defaultStatusOptions } from './db';
import { insertTree, useStore } from './store';
import { toISODate } from './utils';

export interface Template {
  id: string;
  name: string;
  icon: string;
  category: string;
  description: string;
  /** cover for the created page */
  cover?: string;
  /** builds a fresh spec tree (fresh option ids each call) */
  build: () => Spec;
}

export const TEMPLATE_CATEGORIES = ['Personal', 'Work', 'School', 'Planning'] as const;

function day(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toISODate(d);
}

/** Build a database spec from a list of props (title prop is added automatically). */
function database(
  title: string,
  icon: string,
  titleName: string,
  props: PropDef[],
  views: { type: ViewType; name?: string }[],
  rows: Spec[],
  inline = true,
): Spec {
  const schema: Record<ID, PropDef> = { [TITLE_PROP]: { id: TITLE_PROP, name: titleName, type: 'title' } };
  for (const p of props) schema[p.id] = p;
  const vs = views.map((v) => makeView(v.type, schema, v.name));
  return S(
    'database',
    title,
    { icon, schema, propOrder: [TITLE_PROP, ...props.map((p) => p.id)], views: vs, activeView: vs[0].id, inline },
    rows,
  );
}

const row = (title: string, values: Record<string, any>, icon?: string, body: Spec[] = []): Spec =>
  S('page', title, { ...(icon ? { icon } : {}), values }, body);

// ---------------------------------------------------------------------------

const todoList: Template = {
  id: 'todo',
  name: 'To-do list',
  icon: '✅',
  category: 'Personal',
  description: 'A simple checklist to keep track of everything on your plate.',
  build: () =>
    S('page', 'To-do list', { icon: '✅' }, [
      S('callout', 'Check things off as you go. Drag the ⋮⋮ handle to reorder.', { icon: '💡', color: 'gray_bg' }),
      S('h2', 'Today'),
      S('todo', 'Reply to emails'),
      S('todo', 'Go for a 20 minute walk'),
      S('todo', 'Buy groceries', {}, [S('todo', 'Oat milk'), S('todo', 'Bread')]),
      S('h2', 'This week'),
      S('todo', 'Call the bank'),
      S('todo', 'Plan weekend trip'),
      S('h2', 'Done'),
      S('todo', 'Set up this page', { checked: true }),
    ]),
};

const meetingNotes: Template = {
  id: 'meeting',
  name: 'Meeting notes',
  icon: '🗓️',
  category: 'Work',
  description: 'Capture agenda, discussion and action items for every meeting.',
  build: () => {
    const type = { id: 'mtype', name: 'Type', type: 'select' as const, options: [opt('Standup', 'blue'), opt('1:1', 'purple'), opt('Planning', 'orange'), opt('Retro', 'green')] };
    const date = { id: 'mdate', name: 'Date', type: 'date' as const };
    const att = { id: 'matt', name: 'Attendees', type: 'person' as const };
    const body = (agenda: string[]) => [
      S('h2', 'Agenda'),
      ...agenda.map((a) => S('bulleted', a)),
      S('h2', 'Notes'),
      S('text', ''),
      S('h2', 'Action items'),
      S('todo', ''),
    ];
    return S('page', 'Meeting notes', { icon: '🗓️' }, [
      S('text', 'Every meeting gets its own page. Click <b>New</b> to start notes for your next meeting.'),
      database(
        'Meetings',
        '🗓️',
        'Name',
        [type, date, att],
        [{ type: 'table', name: 'All meetings' }, { type: 'board', name: 'By type' }, { type: 'calendar' }],
        [
          row('Weekly sync', { mtype: type.options[2].id, mdate: { start: day(1) }, matt: ['me'] }, '🔄', body(['Last week recap', 'Priorities', 'Blockers'])),
          row('Daily standup', { mtype: type.options[0].id, mdate: { start: day(0) }, matt: ['me'] }, '☀️', body(['Yesterday', 'Today', 'Blockers'])),
          row('Sprint retro', { mtype: type.options[3].id, mdate: { start: day(-3) } }, '🔁', body(['What went well', 'What could be better', 'Next steps'])),
        ],
      ),
    ]);
  },
};

const weeklyPlanner: Template = {
  id: 'weekly',
  name: 'Weekly planner',
  icon: '📅',
  category: 'Planning',
  description: 'Plan your week day by day, with priorities and a weekly reflection.',
  cover: 'color:linear-gradient(120deg,#d4fc79 0%,#96e6a1 100%)',
  build: () => {
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
    return S('page', 'Weekly planner', { icon: '📅', cover: 'color:linear-gradient(120deg,#d4fc79 0%,#96e6a1 100%)' }, [
      S('callout', 'Top 3 priorities for this week', { icon: '🎯', color: 'yellow_bg' }, [S('numbered', ''), S('numbered', ''), S('numbered', '')]),
      S('column_list', '', {}, [
        S('column', '', { ratio: 0.5 }, days.slice(0, 3).flatMap((d) => [S('h3', d), S('todo', ''), S('todo', '')])),
        S('column', '', { ratio: 0.5 }, [...days.slice(3).flatMap((d) => [S('h3', d), S('todo', ''), S('todo', '')]), S('h3', 'Weekend'), S('todo', 'Rest 🌿')]),
      ]),
      S('divider'),
      S('h2', 'Reflection'),
      S('toggle', 'What went well?', { open: true }, [S('text', '')]),
      S('toggle', 'What could be better?', { open: false }, [S('text', '')]),
    ]);
  },
};

const journal: Template = {
  id: 'journal',
  name: 'Journal',
  icon: '📓',
  category: 'Personal',
  description: 'A daily journal with mood tracking and prompts.',
  build: () => {
    const mood = { id: 'mood', name: 'Mood', type: 'select' as const, options: [opt('😄 Great', 'green'), opt('🙂 Good', 'blue'), opt('😐 Okay', 'yellow'), opt('😔 Low', 'gray')] };
    const date = { id: 'jdate', name: 'Date', type: 'date' as const };
    const tags = { id: 'jtags', name: 'Tags', type: 'multi_select' as const, options: [opt('Gratitude', 'pink'), opt('Work', 'blue'), opt('Health', 'green'), opt('Ideas', 'purple')] };
    const entry = () => [
      S('h3', 'Today I am grateful for…'),
      S('bulleted', ''),
      S('h3', 'What happened today'),
      S('text', ''),
      S('h3', 'Tomorrow I want to…'),
      S('todo', ''),
    ];
    return S('page', 'Journal', { icon: '📓' }, [
      S('quote', 'Write a little every day. Small entries add up.'),
      database(
        'Entries',
        '📓',
        'Entry',
        [date, mood, tags],
        [{ type: 'list', name: 'Recent' }, { type: 'calendar' }, { type: 'gallery' }],
        [
          row(new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric' }), { jdate: { start: day(0) }, mood: mood.options[1].id, jtags: [tags.options[0].id] }, '✍️', entry()),
          row('A slow Sunday', { jdate: { start: day(-1) }, mood: mood.options[0].id, jtags: [tags.options[2].id] }, '☕', entry()),
        ],
      ),
    ]);
  },
};

const readingListTpl: Template = {
  id: 'reading',
  name: 'Reading list',
  icon: '📚',
  category: 'Personal',
  description: 'Track books, articles and podcasts you want to get to.',
  build: () => {
    const type = { id: 'rtype', name: 'Type', type: 'select' as const, options: [opt('Book', 'blue'), opt('Article', 'green'), opt('Podcast', 'purple')] };
    const status = { id: 'rstat', name: 'Status', type: 'status' as const, options: [opt('To read', 'default', 'todo'), opt('Reading', 'blue', 'in_progress'), opt('Finished', 'green', 'complete')] };
    const author = { id: 'rauth', name: 'Author', type: 'text' as const };
    const score = { id: 'rscore', name: 'Score /5', type: 'select' as const, options: [opt('⭐️⭐️⭐️⭐️⭐️', 'yellow'), opt('⭐️⭐️⭐️⭐️', 'yellow'), opt('⭐️⭐️⭐️', 'yellow')] };
    const link = { id: 'rlink', name: 'Link', type: 'url' as const };
    return S('page', 'Reading list', { icon: '📚' }, [
      S('text', 'Everything you want to read, in one place.'),
      database(
        'Reading list',
        '📚',
        'Name',
        [type, status, author, score, link],
        [{ type: 'board', name: 'By status' }, { type: 'table', name: 'All' }, { type: 'gallery' }],
        [
          row('Atomic Habits', { rtype: type.options[0].id, rstat: status.options[1].id, rauth: 'James Clear' }, '⚛️'),
          row('Thinking, Fast and Slow', { rtype: type.options[0].id, rstat: status.options[0].id, rauth: 'Daniel Kahneman' }, '🧠'),
          row('The Pragmatic Programmer', { rtype: type.options[0].id, rstat: status.options[2].id, rauth: 'Hunt & Thomas', rscore: score.options[0].id }, '🛠️'),
          row('How to Do Great Work', { rtype: type.options[1].id, rstat: status.options[0].id, rauth: 'Paul Graham', rlink: 'https://paulgraham.com/greatwork.html' }, '📰'),
        ],
      ),
    ]);
  },
};

const habitTracker: Template = {
  id: 'habits',
  name: 'Habit tracker',
  icon: '🔥',
  category: 'Personal',
  description: 'Check off daily habits and watch your streaks grow.',
  build: () => {
    const date = { id: 'hdate', name: 'Date', type: 'date' as const };
    const habits = [
      { id: 'h_ex', name: '🏃 Exercise', type: 'checkbox' as const },
      { id: 'h_read', name: '📖 Read', type: 'checkbox' as const },
      { id: 'h_med', name: '🧘 Meditate', type: 'checkbox' as const },
      { id: 'h_water', name: '💧 8 glasses', type: 'checkbox' as const },
      { id: 'h_sleep', name: '😴 Sleep by 11', type: 'checkbox' as const },
    ];
    const rows: Spec[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const values: Record<string, any> = { hdate: { start: toISODate(d) } };
      habits.forEach((h, j) => (values[h.id] = i > 0 && (i + j) % 3 !== 0));
      rows.push(row(d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }), values));
    }
    return S('page', 'Habit tracker', { icon: '🔥' }, [
      S('callout', 'Add a row each day and tick the habits you completed.', { icon: '🔥', color: 'orange_bg' }),
      database('Daily habits', '✔️', 'Day', [date, ...habits], [{ type: 'table', name: 'This week' }, { type: 'calendar' }], rows),
    ]);
  },
};

const roadmap: Template = {
  id: 'roadmap',
  name: 'Project roadmap',
  icon: '🗺️',
  category: 'Work',
  description: 'Plan projects by status on a board, with owners, priorities and dates.',
  build: () => {
    const status = { id: 'pstat', name: 'Status', type: 'status' as const, options: [opt('Backlog', 'gray', 'todo'), opt('Planned', 'default', 'todo'), opt('In progress', 'blue', 'in_progress'), opt('Shipped', 'green', 'complete')] };
    const pri = { id: 'ppri', name: 'Priority', type: 'select' as const, options: [opt('P0', 'red'), opt('P1', 'orange'), opt('P2', 'yellow')] };
    const owner = { id: 'powner', name: 'Owner', type: 'person' as const };
    const dates = { id: 'pdates', name: 'Dates', type: 'date' as const };
    const team = { id: 'pteam', name: 'Team', type: 'multi_select' as const, options: [opt('Design', 'pink'), opt('Engineering', 'blue'), opt('Marketing', 'green')] };
    const r = (t: string, icon: string, s: number, p: number, from: number, to: number, tm: number[]) =>
      row(t, { pstat: status.options[s].id, ppri: pri.options[p].id, powner: ['me'], pdates: { start: day(from), end: day(to) }, pteam: tm.map((i) => team.options[i].id) }, icon, [
        S('h2', 'Overview'),
        S('text', ''),
        S('h2', 'Goals'),
        S('bulleted', ''),
        S('h2', 'Tasks'),
        S('todo', ''),
      ]);
    return S('page', 'Project roadmap', { icon: '🗺️' }, [
      database(
        'Roadmap',
        '🗺️',
        'Project',
        [status, pri, owner, dates, team],
        [{ type: 'board', name: 'Board' }, { type: 'timeline' }, { type: 'table', name: 'All projects' }],
        [
          r('Onboarding redesign', '🎨', 2, 0, -5, 10, [0, 1]),
          r('Mobile app v2', '📱', 1, 1, 7, 40, [1]),
          r('Pricing page', '💳', 3, 1, -30, -10, [0, 2]),
          r('Public API', '🔌', 0, 2, 30, 60, [1]),
          r('Launch campaign', '🚀', 1, 0, 3, 14, [2]),
        ],
        false,
      ),
    ]);
  },
};

const travelPlanner: Template = {
  id: 'travel',
  name: 'Travel planner',
  icon: '✈️',
  category: 'Planning',
  description: 'Itinerary, packing list and bookings for your next trip.',
  cover: 'color:linear-gradient(135deg,#89f7fe 0%,#66a6ff 100%)',
  build: () =>
    S('page', 'Travel planner', { icon: '✈️', cover: 'color:linear-gradient(135deg,#89f7fe 0%,#66a6ff 100%)' }, [
      S('callout', '<b>Destination:</b> Lisbon, Portugal · <b>Dates:</b> 5 nights', { icon: '📍', color: 'blue_bg' }),
      S('h2', 'Itinerary'),
      S('toggle', 'Day 1 — Arrival', { open: true }, [S('bulleted', 'Check in to hotel'), S('bulleted', 'Dinner in Alfama')]),
      S('toggle', 'Day 2 — Explore', { open: false }, [S('bulleted', 'Tram 28'), S('bulleted', 'Belém tower & pastéis')]),
      S('toggle', 'Day 3 — Day trip', { open: false }, [S('bulleted', 'Sintra palaces')]),
      S('column_list', '', {}, [
        S('column', '', { ratio: 0.5 }, [S('h3', '🧳 Packing list'), S('todo', 'Passport'), S('todo', 'Chargers'), S('todo', 'Comfortable shoes'), S('todo', 'Sunscreen')]),
        S('column', '', { ratio: 0.5 }, [S('h3', '🎫 Bookings'), S('todo', 'Flights'), S('todo', 'Hotel'), S('todo', 'Restaurant reservations')]),
      ]),
      S('h2', 'Budget'),
      S('table', '', {
        headerRow: true,
        rows: [
          ['Item', 'Estimated', 'Actual'],
          ['Flights', '$450', ''],
          ['Hotel', '$600', ''],
          ['Food', '$300', ''],
        ],
      }),
    ]),
};

const recipeBook: Template = {
  id: 'recipes',
  name: 'Recipe book',
  icon: '🍳',
  category: 'Personal',
  description: 'A gallery of your favourite recipes with ingredients and steps.',
  build: () => {
    const meal = { id: 'meal', name: 'Meal', type: 'select' as const, options: [opt('Breakfast', 'yellow'), opt('Lunch', 'green'), opt('Dinner', 'orange'), opt('Dessert', 'pink')] };
    const time = { id: 'rtime', name: 'Time (min)', type: 'number' as const, numberFormat: 'number' as const };
    const tags = { id: 'rtag', name: 'Tags', type: 'multi_select' as const, options: [opt('Vegetarian', 'green'), opt('Quick', 'blue'), opt('Comfort', 'brown')] };
    const link = { id: 'rurl', name: 'Source', type: 'url' as const };
    const recipe = (ing: string[], steps: string[]) => [
      S('h2', 'Ingredients'),
      ...ing.map((i) => S('todo', i)),
      S('h2', 'Steps'),
      ...steps.map((s) => S('numbered', s)),
    ];
    return S('page', 'Recipe book', { icon: '🍳' }, [
      database(
        'Recipes',
        '🍳',
        'Recipe',
        [meal, time, tags, link],
        [{ type: 'gallery', name: 'Gallery' }, { type: 'table', name: 'All' }, { type: 'board', name: 'By meal' }],
        [
          row('Shakshuka', { meal: meal.options[0].id, rtime: 30, rtag: [tags.options[0].id] }, '🍳', recipe(['4 eggs', '1 can tomatoes', '1 onion', 'Cumin, paprika'], ['Sauté onion', 'Add tomatoes & spices, simmer', 'Crack eggs in, cover until set'])),
          row('Pasta al limone', { meal: meal.options[2].id, rtime: 20, rtag: [tags.options[0].id, tags.options[1].id] }, '🍋', recipe(['Spaghetti', '2 lemons', 'Parmesan', 'Butter'], ['Boil pasta', 'Melt butter with lemon zest & juice', 'Toss with pasta and cheese'])),
          row('Chocolate chip cookies', { meal: meal.options[3].id, rtime: 45, rtag: [tags.options[2].id] }, '🍪', recipe(['Flour', 'Butter', 'Brown sugar', 'Chocolate chips'], ['Cream butter & sugar', 'Mix in dry ingredients', 'Bake 11 min at 180°C'])),
          row('Buddha bowl', { meal: meal.options[1].id, rtime: 25, rtag: [tags.options[0].id] }, '🥗', recipe(['Quinoa', 'Chickpeas', 'Avocado', 'Tahini'], ['Cook quinoa', 'Roast chickpeas', 'Assemble & drizzle'])),
        ],
        false,
      ),
    ]);
  },
};

const wiki: Template = {
  id: 'wiki',
  name: 'Personal wiki',
  icon: '🧠',
  category: 'Personal',
  description: 'A home for everything you know — organised into sub-pages.',
  cover: 'color:linear-gradient(120deg,#e0c3fc 0%,#8ec5fc 100%)',
  build: () =>
    S('page', 'Personal wiki', { icon: '🧠', cover: 'color:linear-gradient(120deg,#e0c3fc 0%,#8ec5fc 100%)' }, [
      S('callout', 'Your second brain. Add a sub-page for any topic with <code>/page</code>.', { icon: '🧠', color: 'purple_bg' }),
      S('h2', 'Topics'),
      S('page', 'How I work', { icon: '⚙️' }, [S('h2', 'Principles'), S('bulleted', 'Do the hard thing first'), S('bulleted', 'Write things down'), S('h2', 'Tools'), S('bulleted', 'This wiki 😉')]),
      S('page', 'Health & fitness', { icon: '💪' }, [S('h2', 'Routine'), S('todo', 'Morning stretch'), S('h2', 'Notes'), S('text', '')]),
      S('page', 'Finances', { icon: '💰' }, [S('h2', 'Goals'), S('bulleted', 'Emergency fund'), S('h2', 'Subscriptions'), S('bulleted', '')]),
      S('page', 'Ideas', { icon: '💡' }, [S('text', 'Capture ideas before they disappear.'), S('bulleted', '')]),
      S('page', 'Bookmarks', { icon: '🔖' }, [S('bookmark', '', { url: 'https://www.notion.so' })]),
      S('divider'),
      S('h2', 'Quick links'),
      S('bulleted', 'Add links to frequently visited pages here'),
    ]),
};

const classNotes: Template = {
  id: 'class',
  name: 'Class notes',
  icon: '🎓',
  category: 'School',
  description: 'Organise lecture notes by course, with key concepts and review questions.',
  build: () => {
    const course = { id: 'course', name: 'Course', type: 'select' as const, options: [opt('Biology 101', 'green'), opt('History', 'brown'), opt('Calculus', 'blue')] };
    const date = { id: 'cdate', name: 'Date', type: 'date' as const };
    const type = { id: 'ctype', name: 'Type', type: 'select' as const, options: [opt('Lecture', 'default'), opt('Reading', 'purple'), opt('Exam prep', 'red')] };
    const note = (concepts: string[]) => [
      S('h2', 'Key concepts'),
      ...concepts.map((c) => S('bulleted', c)),
      S('h2', 'Notes'),
      S('text', ''),
      S('h2', 'Review questions'),
      S('toggle', 'Question 1', { open: false }, [S('text', 'Answer…')]),
      S('h2', 'Summary'),
      S('quote', ''),
    ];
    return S('page', 'Class notes', { icon: '🎓' }, [
      database(
        'Notes',
        '🎓',
        'Topic',
        [course, date, type],
        [{ type: 'table', name: 'All notes' }, { type: 'board', name: 'By course' }],
        [
          row('Cell structure', { course: course.options[0].id, cdate: { start: day(-2) }, ctype: type.options[0].id }, '🦠', note(['Nucleus', 'Mitochondria', 'Cell membrane'])),
          row('Limits & continuity', { course: course.options[2].id, cdate: { start: day(-1) }, ctype: type.options[0].id }, '∞', note(['ε-δ definition', 'Squeeze theorem'])),
          row('Midterm review', { course: course.options[1].id, cdate: { start: day(6) }, ctype: type.options[2].id }, '📝', note(['Industrial revolution', 'World War I causes'])),
        ],
      ),
    ]);
  },
};

const goalTracker: Template = {
  id: 'goals',
  name: 'Goal tracker',
  icon: '🎯',
  category: 'Planning',
  description: 'Set goals, track progress and break them into milestones.',
  build: () => {
    const status = { id: 'gstat', name: 'Status', type: 'status' as const, options: defaultStatusOptions() };
    const area = { id: 'garea', name: 'Area', type: 'select' as const, options: [opt('Health', 'green'), opt('Career', 'blue'), opt('Learning', 'purple'), opt('Money', 'yellow')] };
    const progress = { id: 'gprog', name: 'Progress', type: 'number' as const, numberFormat: 'percent' as const };
    const deadline = { id: 'gdue', name: 'Deadline', type: 'date' as const };
    const g = (t: string, icon: string, s: number, a: number, p: number, d: number) =>
      row(t, { gstat: status.options![s].id, garea: area.options[a].id, gprog: p, gdue: { start: day(d) } }, icon, [
        S('h2', 'Why it matters'),
        S('text', ''),
        S('h2', 'Milestones'),
        S('todo', ''),
        S('todo', ''),
      ]);
    return S('page', 'Goal tracker', { icon: '🎯' }, [
      S('quote', 'A goal without a plan is just a wish.'),
      database(
        'Goals',
        '🎯',
        'Goal',
        [status, area, progress, deadline],
        [{ type: 'board', name: 'By status' }, { type: 'table', name: 'All goals' }],
        [
          g('Run a half marathon', '🏃', 1, 0, 0.4, 60),
          g('Learn Spanish basics', '🇪🇸', 1, 2, 0.25, 120),
          g('Save 3 months of expenses', '🏦', 0, 3, 0.1, 180),
          g('Ship a side project', '🚀', 2, 1, 1, -10),
        ],
      ),
    ]);
  },
};

export const TEMPLATES: Template[] = [
  todoList,
  meetingNotes,
  weeklyPlanner,
  journal,
  readingListTpl,
  habitTracker,
  roadmap,
  travelPlanner,
  recipeBook,
  wiki,
  classNotes,
  goalTracker,
];

/** Create a page from a template under `parent` (null = workspace root). Returns the new page id. */
export function applyTemplate(tpl: Template, parent: ID | null = null): ID {
  const { blocks, rootIds } = materializeList([tpl.build()], parent);
  const root = blocks.find((b) => b.id === rootIds[0])!;
  if (!parent) root.props.workspaceId = useStore.getState().wsId;
  insertTree(blocks, rootIds, parent);
  return rootIds[0];
}
