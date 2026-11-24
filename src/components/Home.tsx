import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BookOpen, CalendarDays, ChevronLeft, ChevronRight, Clock, Star, Plus, LayoutTemplate } from 'lucide-react';
import { createPage, isTrashed, navigate, openModal, pageAncestors, pageTitle, useStore, workspaceOf } from '../lib/store';
import type { Block, DateValue, ID, PropDef } from '../lib/types';
import { cx, greeting, MOD, parseISODate, timeAgo, toISODate } from '../lib/utils';
import { useResolvedSrc } from '../lib/files';
import { PageIcon } from './ui/PageIcon';
import { TEMPLATES, applyTemplate } from '../lib/templates';
import './modals/modals.css';
import { UserAvatar } from './ui/UserAvatar';

const BAND_COLORS = ['#f1e8e3', '#e8eef5', '#eaf2ea', '#f6efdc', '#efe8f5', '#f6e7ee', '#e5f1f3', '#f2ece4'];
const BAND_COLORS_DARK = ['#3a2f2a', '#26323d', '#283629', '#3d3524', '#332a3d', '#3d2a33', '#233639', '#36302a'];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function openFromEvent(id: ID, e: React.MouseEvent) {
  navigate(id, e.metaKey || e.ctrlKey || e.button === 1 ? { newTab: true } : {});
}

function CardCover({ page }: { page: Block }) {
  const cover = page.props.cover;
  const isColor = cover?.startsWith('color:');
  const src = useResolvedSrc(cover && !isColor ? cover : undefined);
  const dark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  const i = hash(page.id) % BAND_COLORS.length;
  const style: React.CSSProperties = cover
    ? isColor
      ? { background: cover!.slice(6) }
      : src
        ? { backgroundImage: `url(${src})`, backgroundSize: 'cover', backgroundPosition: `center ${page.props.coverY ?? 50}%` }
        : {}
    : { background: (dark ? BAND_COLORS_DARK : BAND_COLORS)[i] };
  return <div className="home-card-cover" style={style} />;
}

function PageCard({ page, meta }: { page: Block; meta: ReactNode }) {
  return (
    <div
      className="home-card"
      role="link"
      tabIndex={0}
      onClick={(e) => openFromEvent(page.id, e)}
      onAuxClick={(e) => e.button === 1 && openFromEvent(page.id, e)}
      onKeyDown={(e) => e.key === 'Enter' && navigate(page.id)}
      title={pageAncestors(page.id).map((a) => pageTitle(a)).join(' / ')}
    >
      <CardCover page={page} />
      <div className="home-card-icon">
        <PageIcon page={page} size={26} />
      </div>
      <div className="home-card-body">
        <div className="home-card-title">{pageTitle(page)}</div>
        <div className="home-card-meta">{meta}</div>
      </div>
    </div>
  );
}

function Scroller({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdges((p) => (p.left === left && p.right === right ? p : { left, right }));
  };
  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(update);
  const by = (dir: number) => ref.current?.scrollBy({ left: dir * (ref.current.clientWidth - 120), behavior: 'smooth' });
  return (
    <div className="home-scroller">
      {edges.left && (
        <button className="home-scroll-btn left" onClick={() => by(-1)} aria-label="Scroll left">
          <ChevronLeft size={16} />
        </button>
      )}
      <div className="home-scroll-track" ref={ref} onScroll={update}>
        {children}
      </div>
      {edges.right && (
        <button className="home-scroll-btn right" onClick={() => by(1)} aria-label="Scroll right">
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  );
}

function SectionHead({ icon, label, right }: { icon: ReactNode; label: string; right?: ReactNode }) {
  return (
    <div className="home-section-head">
      {icon}
      <span>{label}</span>
      <span className="grow" />
      {right}
    </div>
  );
}

interface Upcoming {
  row: Block;
  db: Block;
  prop: PropDef;
  date: DateValue;
  day: string; // yyyy-mm-dd
}

function dayLabel(iso: string) {
  const d = parseISODate(iso);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  const rest = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (diff === 0) return `Today · ${rest}`;
  if (diff === 1) return `Tomorrow · ${rest}`;
  return `${d.toLocaleDateString(undefined, { weekday: 'long' })} · ${rest}`;
}

const LEARN: { emoji: string; title: string; mins: string; bg: string; run: () => void }[] = [
  { emoji: '👋', title: 'Getting started with your workspace', mins: '3m read', bg: 'var(--bg-yellow)', run: () => openGettingStarted() },
  { emoji: '🔎', title: `Find anything with ${MOD}K search`, mins: '1m read', bg: 'var(--bg-blue)', run: () => openModal({ type: 'search' }) },
  { emoji: '🧩', title: 'Start from a template', mins: '2m read', bg: 'var(--bg-purple)', run: () => openModal({ type: 'templates', parent: null }) },
  { emoji: '⌨️', title: 'Keyboard shortcuts & markdown', mins: '4m read', bg: 'var(--bg-green)', run: () => openModal({ type: 'shortcuts' }) },
  { emoji: '📥', title: 'Import notes from other apps', mins: '2m read', bg: 'var(--bg-orange)', run: () => openModal({ type: 'import', parent: null }) },
  { emoji: '🗂️', title: 'Organize with databases & views', mins: '5m read', bg: 'var(--bg-pink)', run: () => openModal({ type: 'templates', parent: null }) },
];

function openGettingStarted() {
  const s = useStore.getState();
  const ws = s.workspaces.find((w) => w.id === s.wsId);
  const id = ws?.rootIds.find((r) => /getting started/i.test(pageTitle(s.blocks[r])) && !s.blocks[r]?.trashed);
  if (id) navigate(id);
  else openModal({ type: 'shortcuts' });
}

export function Home() {
  const blocks = useStore((s) => s.blocks);
  const wsId = useStore((s) => s.wsId);
  const workspaces = useStore((s) => s.workspaces);
  const user = useStore((s) => s.user);
  const ws = workspaces.find((w) => w.id === wsId) || workspaces[0];

  const live = (id: ID) => !!blocks[id] && !isTrashed(id, blocks);

  const recent = useMemo(() => {
    if (!ws) return [];
    const ids = ws.recent.filter(live);
    // fall back to top-level pages when nothing has been visited yet
    const list = ids.length ? ids : ws.rootIds.filter(live);
    return list.slice(0, 16).map((id) => blocks[id]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ws, blocks]);

  const favorites = useMemo(() => (ws ? ws.favorites.filter(live).map((id) => blocks[id]) : []), [ws, blocks]);

  const upcoming = useMemo<Upcoming[]>(() => {
    const out: Upcoming[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const from = toISODate(today);
    const end = new Date(today);
    end.setDate(end.getDate() + 14);
    const to = toISODate(end);
    for (const db of Object.values(blocks)) {
      if (db.type !== 'database' || !db.props.schema) continue;
      if ((workspaceOf(db.id, blocks) || wsId) !== wsId || isTrashed(db.id, blocks)) continue;
      const dateProps = Object.values(db.props.schema).filter((p) => p.type === 'date');
      if (!dateProps.length) continue;
      for (const rid of db.children) {
        const row = blocks[rid];
        if (!row || row.trashed || row.type !== 'page') continue;
        for (const prop of dateProps) {
          const v = row.props.values?.[prop.id] as DateValue | undefined;
          if (!v?.start) continue;
          const s = v.start.slice(0, 10);
          const e = (v.end || v.start).slice(0, 10);
          // in range if it starts within window, or is ongoing today
          if ((s >= from && s <= to) || (s < from && e >= from)) {
            out.push({ row, db, prop, date: v, day: s < from ? from : s });
            break;
          }
        }
      }
    }
    out.sort((a, b) => (a.day === b.day ? a.date.start.localeCompare(b.date.start) : a.day.localeCompare(b.day)));
    return out;
  }, [blocks, wsId]);

  const upcomingByDay = useMemo(() => {
    const m = new Map<string, Upcoming[]>();
    for (const u of upcoming.slice(0, 20)) {
      if (!m.has(u.day)) m.set(u.day, []);
      m.get(u.day)!.push(u);
    }
    return [...m.entries()];
  }, [upcoming]);

  const now = new Date();
  const firstName = user.name && user.name !== 'You' ? user.name.split(' ')[0] : '';

  const newFromTemplate = (i: number) => {
    const id = applyTemplate(TEMPLATES[i], null);
    navigate(id);
  };

  return (
    <div className="home page-scroller">
      <div className="home-inner">
        <h1 className="home-greeting">
          {greeting()}
          {firstName ? `, ${firstName}` : ''}
        </h1>

        <section className="home-section">
          <SectionHead icon={<Clock size={14} />} label="Recently visited" />
          <Scroller>
            {recent.map((p) => (
              <PageCard key={p.id} page={p} meta={<><UserAvatar size={16} className="home-avatar" />{timeAgo(p.updatedAt)}</>} />
            ))}
            <div
              className="home-card home-card-new"
              role="button"
              tabIndex={0}
              onClick={() => navigate(createPage({ parent: null }))}
              onKeyDown={(e) => e.key === 'Enter' && navigate(createPage({ parent: null }))}
            >
              <div className="home-card-cover" />
              <div className="home-card-icon">
                <Plus size={22} strokeWidth={1.6} className="default-icon" />
              </div>
              <div className="home-card-body">
                <div className="home-card-title faint">New page</div>
              </div>
            </div>
          </Scroller>
        </section>

        <section className="home-section">
          <SectionHead icon={<BookOpen size={14} />} label="Learn" />
          <Scroller>
            {LEARN.map((l) => (
              <div key={l.title} className="home-learn" role="button" tabIndex={0} onClick={l.run} onKeyDown={(e) => e.key === 'Enter' && l.run()}>
                <div className="home-learn-art" style={{ background: l.bg }}>
                  <span className="emoji">{l.emoji}</span>
                </div>
                <div className="home-learn-body">
                  <div className="home-learn-title">{l.title}</div>
                  <div className="home-learn-meta">
                    <BookOpen size={12} /> {l.mins}
                  </div>
                </div>
              </div>
            ))}
          </Scroller>
        </section>

        <section className="home-section">
          <SectionHead icon={<CalendarDays size={14} />} label="Upcoming" right={<span className="faint" style={{ fontSize: 12 }}>Next 14 days</span>} />
          <div className="home-upcoming">
            <div className="home-upcoming-today">
              <div className="home-upcoming-dow">{now.toLocaleDateString(undefined, { weekday: 'long' })}</div>
              <div className="home-upcoming-day">{now.getDate()}</div>
              <div className="home-upcoming-month">{now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div>
              <div className="home-upcoming-count">
                {upcoming.length ? `${upcoming.length} upcoming item${upcoming.length === 1 ? '' : 's'}` : 'Nothing scheduled'}
              </div>
            </div>
            <div className="home-upcoming-list">
              {upcomingByDay.length === 0 && (
                <div className="home-upcoming-empty">
                  <CalendarDays size={22} strokeWidth={1.4} />
                  <div>No upcoming events</div>
                  <div className="faint">Database items with a date in the next two weeks will show up here.</div>
                </div>
              )}
              {upcomingByDay.map(([d, items]) => (
                <div key={d} className="home-upcoming-group">
                  <div className={cx('home-upcoming-label', d === toISODate(now) && 'today')}>{dayLabel(d)}</div>
                  {items.map((u) => (
                    <div
                      key={u.row.id + u.prop.id}
                      className="home-upcoming-item"
                      onClick={(e) => openFromEvent(u.row.id, e)}
                      onAuxClick={(e) => e.button === 1 && openFromEvent(u.row.id, e)}
                    >
                      <span className="home-upcoming-bar" />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="home-upcoming-title ellipsis">
                          <PageIcon page={u.row} size={14} /> {pageTitle(u.row)}
                        </div>
                        <div className="home-upcoming-sub ellipsis">
                          {u.date.start.includes('T') ? parseISODate(u.date.start).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + ' · ' : ''}
                          {u.date.end && u.date.end.slice(0, 10) !== u.date.start.slice(0, 10)
                            ? `Until ${parseISODate(u.date.end.slice(0, 10)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · `
                            : ''}
                          {u.prop.name} · {pageTitle(u.db)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="home-section">
          <SectionHead icon={<Star size={14} />} label="Favorites" />
          {favorites.length ? (
            <Scroller>
              {favorites.map((p) => (
                <PageCard key={p.id} page={p} meta={<>Edited {timeAgo(p.updatedAt).toLowerCase()}</>} />
              ))}
            </Scroller>
          ) : (
            <div className="home-empty">Star pages with the ☆ in the top bar to add them to your favorites.</div>
          )}
        </section>

        <section className="home-section">
          <SectionHead
            icon={<LayoutTemplate size={14} />}
            label="Featured templates"
            right={
              <button className="btn btn-ghost btn-sm" onClick={() => openModal({ type: 'templates', parent: null })}>
                Browse all
              </button>
            }
          />
          <div className="home-templates">
            {TEMPLATES.slice(0, 4).map((t, i) => (
              <button key={t.id} className="home-template" onClick={() => newFromTemplate(i)}>
                <span className="emoji home-template-icon">{t.icon}</span>
                <span className="home-template-text">
                  <span className="home-template-name">{t.name}</span>
                  <span className="home-template-desc">{t.description}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
