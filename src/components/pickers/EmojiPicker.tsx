import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  Search, Shuffle, Upload, Link2,
  Activity, AlarmClock, Anchor, Archive, Award, Baby, Backpack, BadgeCheck, Banknote, BarChart3, Bell, Bike, Book, BookOpen,
  Bookmark, Box, Brain, Briefcase, Brush, Bug, Building2, Cake, Calculator, Calendar, Camera, Car, Cat, ChefHat, CircleCheck,
  Clipboard, Clock, Cloud, Code, Coffee, Compass, Cpu, CreditCard, Crown, Database, Dog, Dumbbell, Feather, FileText, Film,
  Flag, Flame, FlaskConical, Folder, Gamepad2, Gift, GitBranch, Globe, GraduationCap, Hammer, Heart, Home, Image, Inbox, Key,
  Laptop, Leaf, Lightbulb, List, Lock, Mail, Map, MapPin, MessageCircle, Mic, Moon, Mountain, Music, Newspaper, Package,
  Palette, PenTool, Pencil, Phone, PieChart, Pin, Plane, Puzzle, Rocket, Scissors, Settings, Shield, ShoppingCart, Smile,
  Sparkles, Star, Sun, Tag, Target, Terminal, ThumbsUp, Trophy, Truck, Umbrella, User, Users, Video, Wallet, Wrench, Zap,
  type LucideProps,
} from 'lucide-react';
import { saveFile, pickFiles } from '../../lib/files';
import { normalizeUrl } from '../../lib/utils';
import './pickers.css';

interface EmojiEntry {
  label: string;
  unicode: string;
  group?: number;
  order?: number;
  tags?: string[];
  skins?: { unicode: string; hexcode: string }[];
  hexcode?: string;
}

const CATEGORIES: { name: string; groups: number[] }[] = [
  { name: 'People', groups: [0, 1] },
  { name: 'Animals and nature', groups: [3] },
  { name: 'Food and drink', groups: [4] },
  { name: 'Activity', groups: [6] },
  { name: 'Travel and places', groups: [5] },
  { name: 'Objects', groups: [7] },
  { name: 'Symbols', groups: [8] },
  { name: 'Flags', groups: [9] },
];

const TONES = [
  { hex: '', swatch: '#ffc93a', hand: '✋' },
  { hex: '1F3FB', swatch: '#fadcbc', hand: '✋🏻' },
  { hex: '1F3FC', swatch: '#e0bb95', hand: '✋🏼' },
  { hex: '1F3FD', swatch: '#bf8f68', hand: '✋🏽' },
  { hex: '1F3FE', swatch: '#9b643d', hand: '✋🏾' },
  { hex: '1F3FF', swatch: '#594539', hand: '✋🏿' },
];

const RECENT_KEY = 'notion-clone:recent-emoji';
const TONE_KEY = 'notion-clone:emoji-tone';

/**
 * Newer emoji (Unicode 14+) may not be in the OS font and render as tofu boxes. For those, render
 * to a canvas and keep only glyphs that draw colored pixels.
 */
let testCtx: CanvasRenderingContext2D | null | undefined;
function isSupported(u: string): boolean {
  const recent = Array.from(u).some((ch) => {
    const cp = ch.codePointAt(0)!;
    return cp >= 0x1fa70 || (cp >= 0x1f6d5 && cp <= 0x1f6ff) || (cp >= 0x1f7e0 && cp <= 0x1f7ff) || (cp >= 0x1f90c && cp <= 0x1f90f) || cp === 0x1f972 || cp === 0x1f977 || cp === 0x1f978 || cp === 0x1f9a3 || cp === 0x1f9a4 || cp === 0x1f9cb || cp === 0x1f9cc || cp === 0x1f9e9;
  }) || u.includes('‍');
  if (!recent) return true;
  if (testCtx === undefined) {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 20;
      testCtx = c.getContext('2d', { willReadFrequently: true });
    } catch {
      testCtx = null;
    }
  }
  const ctx = testCtx;
  if (!ctx) return true;
  ctx.clearRect(0, 0, 20, 20);
  ctx.font = "16px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#000';
  // unsupported ZWJ sequences fall apart into several glyphs
  if (u.includes('‍') && ctx.measureText(u).width > ctx.measureText('😀').width * 1.4) return false;
  ctx.fillText(u, 0, 0);
  const d = ctx.getImageData(0, 0, 20, 20).data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 0 && (d[i] !== d[i + 1] || d[i + 1] !== d[i + 2])) return true;
  }
  return false;
}

let emojiCache: EmojiEntry[] | null = null;
let emojiPromise: Promise<EmojiEntry[]> | null = null;
function loadEmoji(): Promise<EmojiEntry[]> {
  if (emojiCache) return Promise.resolve(emojiCache);
  if (!emojiPromise) {
    emojiPromise = import('emojibase-data/en/compact.json').then((m: any) => {
      const data = ((m.default || m) as EmojiEntry[]).filter((e) => e.group !== undefined && e.group !== 2 && isSupported(e.unicode));
      data.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
      emojiCache = data;
      return data;
    });
  }
  return emojiPromise;
}

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function pushRecentEmoji(e: string) {
  try {
    const list = [e, ...readRecent().filter((x) => x !== e)].slice(0, 32);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

function withTone(e: EmojiEntry, tone: number): string {
  if (!tone || !e.skins?.length) return e.unicode;
  const hex = TONES[tone].hex;
  const match = e.skins.find((s) => {
    const mods = s.hexcode.split('-').filter((h) => /^1F3F[B-F]$/.test(h));
    return mods.length > 0 && mods.every((m) => m === hex);
  });
  return match?.unicode || e.unicode;
}

// ---- simple icon set (rendered to an SVG data URL on select) ----
const ICONS: [string, ComponentType<LucideProps>][] = [
  ['activity', Activity], ['alarm', AlarmClock], ['anchor', Anchor], ['archive', Archive], ['award', Award], ['baby', Baby],
  ['backpack', Backpack], ['badge', BadgeCheck], ['money', Banknote], ['chart', BarChart3], ['bell', Bell], ['bike', Bike],
  ['book', Book], ['reading', BookOpen], ['bookmark', Bookmark], ['box', Box], ['brain', Brain], ['briefcase', Briefcase],
  ['brush', Brush], ['bug', Bug], ['building', Building2], ['cake', Cake], ['calculator', Calculator], ['calendar', Calendar],
  ['camera', Camera], ['car', Car], ['cat', Cat], ['chef', ChefHat], ['check', CircleCheck], ['clipboard', Clipboard],
  ['clock', Clock], ['cloud', Cloud], ['code', Code], ['coffee', Coffee], ['compass', Compass], ['cpu', Cpu],
  ['card', CreditCard], ['crown', Crown], ['database', Database], ['dog', Dog], ['gym', Dumbbell], ['feather', Feather],
  ['document', FileText], ['film', Film], ['flag', Flag], ['flame', Flame], ['science', FlaskConical], ['folder', Folder],
  ['game', Gamepad2], ['gift', Gift], ['git', GitBranch], ['globe', Globe], ['school', GraduationCap], ['hammer', Hammer],
  ['heart', Heart], ['home', Home], ['image', Image], ['inbox', Inbox], ['key', Key], ['laptop', Laptop], ['leaf', Leaf],
  ['idea', Lightbulb], ['list', List], ['lock', Lock], ['mail', Mail], ['map', Map], ['pin', MapPin], ['chat', MessageCircle],
  ['mic', Mic], ['moon', Moon], ['mountain', Mountain], ['music', Music], ['news', Newspaper], ['package', Package],
  ['palette', Palette], ['pen', PenTool], ['pencil', Pencil], ['phone', Phone], ['pie', PieChart], ['pushpin', Pin],
  ['plane', Plane], ['puzzle', Puzzle], ['rocket', Rocket], ['scissors', Scissors], ['settings', Settings], ['shield', Shield],
  ['cart', ShoppingCart], ['smile', Smile], ['sparkles', Sparkles], ['star', Star], ['sun', Sun], ['tag', Tag],
  ['target', Target], ['terminal', Terminal], ['thumbs up', ThumbsUp], ['trophy', Trophy], ['truck', Truck],
  ['umbrella', Umbrella], ['user', User], ['team', Users], ['video', Video], ['wallet', Wallet], ['wrench', Wrench], ['zap', Zap],
];
const ICON_COLORS = ['#787774', '#9f6b53', '#d9730d', '#cb912f', '#448361', '#337ea9', '#9065b0', '#c14c8a', '#d44c47', '#32302c'];

function svgToDataUrl(svg: SVGElement, color: string): string {
  const clone = svg.cloneNode(true) as SVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('stroke', color);
  clone.setAttribute('width', '48');
  clone.setAttribute('height', '48');
  clone.removeAttribute('class');
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(clone.outerHTML);
}

type TabKey = 'emoji' | 'icons' | 'upload';

export function EmojiPicker({
  onSelect,
  onRemove,
  allowUpload = true,
}: {
  onSelect: (icon: string) => void;
  onRemove?: () => void;
  allowUpload?: boolean;
}) {
  const [tab, setTab] = useState<TabKey>('emoji');
  const [q, setQ] = useState('');
  const [data, setData] = useState<EmojiEntry[] | null>(emojiCache);
  const [tone, setTone] = useState<number>(() => {
    const n = Number(localStorage.getItem(TONE_KEY) || 0);
    return n >= 0 && n < TONES.length ? n : 0;
  });
  const [toneOpen, setToneOpen] = useState(false);
  const [recent] = useState<string[]>(readRecent);
  const [rendered, setRendered] = useState(2);
  const [hover, setHover] = useState<string | null>(null);
  const [iconColor, setIconColor] = useState(ICON_COLORS[0]);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    loadEmoji().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, []);

  // render remaining categories progressively so the popover opens instantly
  useEffect(() => {
    if (!data || rendered >= CATEGORIES.length) return;
    const t = setTimeout(() => setRendered((r) => r + 2), 30);
    return () => clearTimeout(t);
  }, [data, rendered]);

  useEffect(() => {
    if (tab !== 'upload') searchRef.current?.focus();
  }, [tab]);

  const choose = (e: string) => {
    pushRecentEmoji(e);
    onSelect(e);
  };

  const byCategory = useMemo(() => {
    if (!data) return [];
    return CATEGORIES.map((c) => ({ name: c.name, items: data.filter((e) => c.groups.includes(e.group!)) }));
  }, [data]);

  const results = useMemo(() => {
    if (!data || !q.trim()) return null;
    const terms = q.toLowerCase().trim().split(/\s+/);
    return data.filter((e) => {
      const hay = (e.label + ' ' + (e.tags || []).join(' ')).toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [data, q]);

  const random = () => {
    if (tab === 'icons') {
      const btns = gridRef.current?.querySelectorAll<HTMLButtonElement>('button[data-icon]');
      if (btns && btns.length) btns[Math.floor(Math.random() * btns.length)].click();
      return;
    }
    if (!data) return;
    const pool = data.filter((e) => e.group !== 9);
    const e = pool[Math.floor(Math.random() * pool.length)];
    choose(withTone(e, tone));
  };

  const setToneAndSave = (i: number) => {
    setTone(i);
    setToneOpen(false);
    try {
      localStorage.setItem(TONE_KEY, String(i));
    } catch {
      /* ignore */
    }
  };

  const renderEmoji = (e: EmojiEntry, key: string) => {
    const u = withTone(e, tone);
    return (
      <button
        key={key}
        className="ep-emoji"
        title={e.label}
        onMouseEnter={() => setHover(e.label)}
        onMouseLeave={() => setHover(null)}
        onClick={() => choose(u)}
      >
        {u}
      </button>
    );
  };

  const filteredIcons = q.trim() ? ICONS.filter(([n]) => n.includes(q.toLowerCase().trim())) : ICONS;

  return (
    <div className="emoji-picker" onMouseDown={(e) => e.stopPropagation()}>
      <div className="picker-header">
        <div className="picker-tabs">
          <button className={'picker-tab' + (tab === 'emoji' ? ' active' : '')} onClick={() => setTab('emoji')}>Emoji</button>
          <button className={'picker-tab' + (tab === 'icons' ? ' active' : '')} onClick={() => setTab('icons')}>Icons</button>
          {allowUpload && (
            <button className={'picker-tab' + (tab === 'upload' ? ' active' : '')} onClick={() => setTab('upload')}>Upload</button>
          )}
        </div>
        <div className="grow" />
        {onRemove && (
          <button className="picker-text-btn" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>

      {tab !== 'upload' && (
        <div className="ep-toolbar">
          <div className="ep-search">
            <Search size={14} />
            <input ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" />
          </div>
          <button className="ep-tool-btn" title="Random" onClick={random}>
            <Shuffle size={16} />
          </button>
          {tab === 'emoji' ? (
            <div className="ep-tone-wrap">
              <button className="ep-tool-btn emoji" title="Select skin tone" onClick={() => setToneOpen((o) => !o)}>
                {TONES[tone].hand}
              </button>
              {toneOpen && (
                <div className="ep-tones">
                  {TONES.map((t, i) => (
                    <button key={i} className={'ep-emoji' + (i === tone ? ' selected' : '')} onClick={() => setToneAndSave(i)}>
                      {t.hand}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="ep-tone-wrap">
              <button className="ep-tool-btn" title="Icon color" onClick={() => setToneOpen((o) => !o)}>
                <span className="ep-color-dot" style={{ background: iconColor }} />
              </button>
              {toneOpen && (
                <div className="ep-tones">
                  {ICON_COLORS.map((c) => (
                    <button
                      key={c}
                      className={'ep-emoji' + (c === iconColor ? ' selected' : '')}
                      onClick={() => {
                        setIconColor(c);
                        setToneOpen(false);
                      }}
                    >
                      <span className="ep-color-dot" style={{ background: c }} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'emoji' && (
        <div className="ep-grid-scroll" ref={gridRef}>
          {!data && <div className="ep-empty">Loading…</div>}
          {data && results && (
            <>
              <div className="ep-section">Results</div>
              <div className="ep-grid">{results.slice(0, 400).map((e) => renderEmoji(e, e.unicode))}</div>
              {results.length === 0 && <div className="ep-empty">No results</div>}
            </>
          )}
          {data && !results && (
            <>
              {recent.length > 0 && (
                <>
                  <div className="ep-section">Recent</div>
                  <div className="ep-grid">
                    {recent.map((r) =>
                      r.startsWith('data:') || r.startsWith('file:') || /^https?:/.test(r) ? null : (
                        <button key={'r' + r} className="ep-emoji" onClick={() => choose(r)}>
                          {r}
                        </button>
                      ),
                    )}
                  </div>
                </>
              )}
              {byCategory.slice(0, rendered).map((c) => (
                <div key={c.name}>
                  <div className="ep-section">{c.name}</div>
                  <div className="ep-grid">{c.items.map((e) => renderEmoji(e, e.unicode))}</div>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {tab === 'emoji' && (
        <div className="ep-footer ellipsis">{hover ? hover.replace(/^./, (c) => c.toUpperCase()) : ' '}</div>
      )}

      {tab === 'icons' && (
        <div className="ep-grid-scroll" ref={gridRef}>
          <div className="ep-section">Icons</div>
          <div className="ep-grid">
            {filteredIcons.map(([name, Icon]) => (
              <button
                key={name}
                data-icon={name}
                className="ep-emoji ep-icon"
                title={name}
                style={{ color: iconColor }}
                onClick={(e) => {
                  const svg = e.currentTarget.querySelector('svg');
                  if (svg) onSelect(svgToDataUrl(svg, iconColor));
                }}
              >
                <Icon size={20} strokeWidth={2} />
              </button>
            ))}
          </div>
          {filteredIcons.length === 0 && <div className="ep-empty">No results</div>}
        </div>
      )}

      {tab === 'upload' && <UploadPane onSelect={onSelect} hint="Recommended size is 280 × 280 pixels" />}
    </div>
  );
}

/** Shared upload pane: upload an image, drop it, or paste a link. */
export function UploadPane({ onSelect, hint }: { onSelect: (v: string) => void; hint?: string }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const upload = async (files: File[]) => {
    const f = files.find((x) => x.type.startsWith('image/')) || files[0];
    if (!f) return;
    setBusy(true);
    try {
      const meta = await saveFile(f);
      onSelect('file:' + meta.id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      className={'picker-upload' + (drag ? ' drag' : '')}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        upload(Array.from(e.dataTransfer.files));
      }}
      onPaste={(e) => {
        const files = Array.from(e.clipboardData.files);
        if (files.length) {
          e.preventDefault();
          upload(files);
        }
      }}
    >
      <button className="btn picker-upload-btn" disabled={busy} onClick={async () => upload(await pickFiles('image/*'))}>
        <Upload size={14} />
        {busy ? 'Uploading…' : 'Upload file'}
      </button>
      {hint && <div className="picker-hint">{hint}</div>}
      <div className="picker-or">or</div>
      <form
        className="picker-link-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) onSelect(normalizeUrl(url));
        }}
      >
        <div className="picker-input-wrap">
          <Link2 size={14} />
          <input className="picker-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste link to an image…" />
        </div>
        <button type="submit" className="btn btn-primary picker-submit" disabled={!url.trim()}>
          Submit
        </button>
      </form>
      <div className="picker-hint">Works with any image from the web.</div>
    </div>
  );
}
