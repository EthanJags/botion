import { useState } from 'react';
import { Link2, Search } from 'lucide-react';
import { UploadPane } from './EmojiPicker';
import { normalizeUrl } from '../../lib/utils';
import './pickers.css';

const SOLIDS: [string, string][] = [
  ['Red', '#e16259'],
  ['Yellow', '#dfab01'],
  ['Blue', '#0b6e99'],
  ['Teal', '#4dab9a'],
  ['Beige', '#e8ddd0'],
  ['Pink', '#f5e0e9'],
  ['Slate', '#7e8a97'],
  ['Charcoal', '#37352f'],
];

const GRADIENTS: [string, string][] = [
  ['Sunrise', 'linear-gradient(135deg,#f6d365 0%,#fda085 100%)'],
  ['Sky', 'linear-gradient(120deg,#a1c4fd 0%,#c2e9fb 100%)'],
  ['Mint', 'linear-gradient(120deg,#d4fc79 0%,#96e6a1 100%)'],
  ['Peach', 'linear-gradient(120deg,#fccb90 0%,#d57eeb 100%)'],
  ['Lavender', 'linear-gradient(135deg,#e0c3fc 0%,#8ec5fc 100%)'],
  ['Ocean', 'linear-gradient(135deg,#2e3192 0%,#1bffff 100%)'],
  ['Flamingo', 'linear-gradient(135deg,#ff9a9e 0%,#fecfef 99%,#fecfef 100%)'],
  ['Dusk', 'linear-gradient(135deg,#2c3e50 0%,#fd746c 100%)'],
  ['Forest', 'linear-gradient(135deg,#134e5e 0%,#71b280 100%)'],
  ['Citrus', 'linear-gradient(135deg,#f7971e 0%,#ffd200 100%)'],
  ['Aurora', 'linear-gradient(135deg,#00c6ff 0%,#7f00ff 100%)'],
  ['Night', 'linear-gradient(180deg,#0f2027 0%,#203a43 50%,#2c5364 100%)'],
  ['Rose gold', 'linear-gradient(135deg,#eecda3 0%,#ef629f 100%)'],
  ['Glacier', 'linear-gradient(180deg,#e6e9f0 0%,#eef1f5 100%)'],
  ['Ember', 'linear-gradient(135deg,#ff512f 0%,#dd2476 100%)'],
  ['Lagoon', 'linear-gradient(135deg,#43cea2 0%,#185a9d 100%)'],
];

const PATTERNS: [string, string][] = [
  [
    'Mesh blush',
    'radial-gradient(at 20% 30%,#ffd1dc 0px,transparent 50%),radial-gradient(at 80% 20%,#c1e1ff 0px,transparent 50%),radial-gradient(at 60% 80%,#ffe7b3 0px,transparent 50%),#fdf6f0',
  ],
  [
    'Mesh ocean',
    'radial-gradient(at 10% 20%,#4facfe 0px,transparent 55%),radial-gradient(at 90% 10%,#00f2fe 0px,transparent 50%),radial-gradient(at 50% 90%,#6a11cb 0px,transparent 55%),#1d2b64',
  ],
  [
    'Mesh meadow',
    'radial-gradient(at 0% 0%,#a8e063 0px,transparent 50%),radial-gradient(at 100% 50%,#56ab2f 0px,transparent 55%),radial-gradient(at 30% 100%,#f9f586 0px,transparent 50%),#e8f5c8',
  ],
  [
    'Mesh sunset',
    'radial-gradient(at 15% 85%,#ff6b6b 0px,transparent 50%),radial-gradient(at 85% 15%,#feca57 0px,transparent 50%),radial-gradient(at 70% 75%,#ff9ff3 0px,transparent 50%),#5f27cd',
  ],
  ['Stripes', 'repeating-linear-gradient(45deg,#f3e9dc 0 18px,#e9d8c4 18px 36px)'],
  ['Candy stripes', 'repeating-linear-gradient(-45deg,#ffd6e0 0 14px,#fff0f3 14px 28px)'],
  ['Dots', 'radial-gradient(circle,#c7d2fe 2px,transparent 2.5px) 0 0/18px 18px,#eef2ff'],
  ['Night dots', 'radial-gradient(circle,rgba(255,255,255,.35) 1.5px,transparent 2px) 0 0/16px 16px,#1e293b'],
  [
    'Grid',
    'linear-gradient(rgba(55,53,47,.08) 1px,transparent 1px) 0 0/24px 24px,linear-gradient(90deg,rgba(55,53,47,.08) 1px,transparent 1px) 0 0/24px 24px,#fbfaf8',
  ],
  [
    'Blueprint',
    'linear-gradient(rgba(255,255,255,.18) 1px,transparent 1px) 0 0/20px 20px,linear-gradient(90deg,rgba(255,255,255,.18) 1px,transparent 1px) 0 0/20px 20px,#1f5f99',
  ],
  [
    'Waves',
    'radial-gradient(circle at 100% 50%,transparent 20%,#9ad0ec 21%,#9ad0ec 34%,transparent 35%,transparent) 0 0/48px 48px,radial-gradient(circle at 0% 50%,transparent 20%,#9ad0ec 21%,#9ad0ec 34%,transparent 35%,transparent) 24px 24px/48px 48px,#e6f4fb',
  ],
  ['Checker', 'conic-gradient(#f1ece4 25%,#e4dccf 0 50%,#f1ece4 0 75%,#e4dccf 0) 0 0/32px 32px'],
  [
    'Zigzag',
    'linear-gradient(135deg,#f7c59f 25%,transparent 25%) -16px 0/32px 32px,linear-gradient(225deg,#f7c59f 25%,transparent 25%) -16px 0/32px 32px,linear-gradient(315deg,#f7c59f 25%,transparent 25%) 0 0/32px 32px,linear-gradient(45deg,#f7c59f 25%,transparent 25%) 0 0/32px 32px,#fbe3d0',
  ],
  ['Rays', 'repeating-conic-gradient(from 0deg at 50% 120%,#ffe29f 0deg 8deg,#ffa99f 8deg 16deg)'],
  ['Halo', 'radial-gradient(circle at 50% 120%,#fff6b7 0%,#f6416c 45%,#2b1055 100%)'],
  ['Prism', 'conic-gradient(from 210deg at 30% 60%,#a18cd1,#fbc2eb,#fad0c4,#a1c4fd,#a18cd1)'],
];

// Free photos (Unsplash license, served by picsum.photos: no account or key needed). [id, subject, photographer]
const PHOTOS: [number, string, string][] = [
  [1015, 'Fjord', 'Alexey Topolyanskiy'], [1036, 'Snowy peaks', 'Wolfgang Lutz'], [1018, 'Green cliffs', 'Andrew Ridley'], [1043, 'Forest', 'Christian Joudrey'],
  [10, 'Lake view', 'Paul Jarvis'], [11, 'Misty meadow', 'Paul Jarvis'], [13, 'Shoreline', 'Paul Jarvis'], [16, 'Calm sea', 'Paul Jarvis'],
  [17, 'Country path', 'Paul Jarvis'], [28, 'Ferns', 'Jerry Adney'], [29, 'Mountain valley', 'Go Wild'], [15, 'Waterfall', 'Paul Jarvis'],
  [1019, 'Storm clouds', 'Patrick Fore'], [1039, 'Jungle falls', 'Andrew Coelho'], [1044, 'River', 'Steve Carter'], [1050, 'Coast town', 'Joseph Barrientos'],
  [1016, 'Canyon', 'Philippe Wuyts'], [1002, 'Earth from space', 'NASA'], [184, 'Desert night', 'Tim de Groot'], [54, 'Blue sky', 'Nicholas Swanson'],
  [110, 'Golden field', 'Kenneth Thewissen'], [112, 'Wheat', 'Zugr'], [128, 'Lakeside', 'Matteo Minelli'], [191, 'Mountain road', 'Alex Talmon'],
  [49, 'Santorini', 'Margaret Barley'], [1067, 'City skyline', 'Kevin Young'], [122, 'Night harbor', 'Vadim Sherbakov'], [152, 'Violets', 'Steven Spassov'],
];
const photoUrl = (id: number, w: number, h: number) => `https://picsum.photos/id/${id}/${w}/${h}`;

interface FoundImage {
  id: string;
  thumb: string;
  url: string;
  title: string;
  by: string;
}

/** Search free photos on Wikimedia Commons (no account or key needed). */
function PhotoSearch({ onSelect }: { onSelect: (cover: string) => void }) {
  const [q, setQ] = useState('');
  const [state, setState] = useState<{ q: string; loading: boolean; error?: string; items: FoundImage[] }>({ q: '', loading: false, items: [] });
  const run = async (query: string) => {
    if (!query.trim()) return;
    setState({ q: query, loading: true, items: [] });
    try {
      const url =
        'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=40' +
        `&gsrsearch=${encodeURIComponent(query + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|size|extmetadata&iiextmetadatafilter=Artist&iiurlwidth=500`;
      const r = await fetch(url);
      if (!r.ok) throw new Error(r.status === 429 ? 'Too many searches. Try again in a minute.' : 'Photo search is busy right now. Try again in a moment.');
      type Page = { pageid: number; index: number; title: string; imageinfo?: { url: string; thumburl: string; width: number; height: number; extmetadata?: { Artist?: { value: string } } }[] };
      const d = (await r.json()) as { query?: { pages: Record<string, Page> } };
      const items = Object.values(d.query?.pages || {})
        .sort((x, y) => x.index - y.index)
        .filter((p) => p.imageinfo?.[0] && p.imageinfo[0].width >= 1000 && p.imageinfo[0].width >= p.imageinfo[0].height * 1.2)
        .slice(0, 24)
        .map((p) => {
          const ii = p.imageinfo![0];
          const big = ii.width > 1920 ? ii.thumburl.replace(/\/\d+px-/, '/1920px-') : ii.url;
          const by = (ii.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').trim();
          return { id: String(p.pageid), thumb: ii.thumburl, url: big, title: p.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), by };
        });
      setState({ q: query, loading: false, items });
    } catch (e) {
      setState({ q: query, loading: false, items: [], error: e instanceof Error && !/fetch/i.test(e.message) ? e.message : 'Could not reach the photo search. Check your connection.' });
    }
  };
  return (
    <div className="cp-scroll">
      <form
        className="cp-search"
        onSubmit={(e) => {
          e.preventDefault();
          run(q);
        }}
      >
        <div className="picker-input-wrap">
          <Search size={14} />
          <input autoFocus className="picker-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for free photos…" />
        </div>
      </form>
      {state.loading && <div className="picker-hint cp-status">Searching…</div>}
      {state.error && <div className="picker-hint cp-status">{state.error}</div>}
      {!state.loading && !state.error && state.q && !state.items.length && <div className="picker-hint cp-status">No photos found for “{state.q}”.</div>}
      {!state.q && <div className="picker-hint cp-status">Search millions of free photos from Wikimedia Commons.</div>}
      <div className="cp-grid">
        {state.items.map((it) => (
          <button key={it.id} className="cp-tile cp-photo" title={it.title + (it.by ? ' · ' + it.by : '')} style={{ backgroundImage: `url("${it.thumb}")` }} onClick={() => onSelect(it.url)} />
        ))}
      </div>
    </div>
  );
}

type Tab = 'gallery' | 'photos' | 'upload' | 'link';

export function CoverPicker({ onSelect, onRemove }: { onSelect: (cover: string) => void; onRemove: () => void }) {
  const [tab, setTab] = useState<Tab>('gallery');
  const [url, setUrl] = useState('');

  const tile = (name: string, bg: string) => (
    <button key={name} className="cp-tile" title={name} style={{ background: bg }} onClick={() => onSelect('color:' + bg)} />
  );

  return (
    <div className="cover-picker" onMouseDown={(e) => e.stopPropagation()}>
      <div className="picker-header">
        <div className="picker-tabs">
          <button className={'picker-tab' + (tab === 'gallery' ? ' active' : '')} onClick={() => setTab('gallery')}>Gallery</button>
          <button className={'picker-tab' + (tab === 'photos' ? ' active' : '')} onClick={() => setTab('photos')}>Photos</button>
          <button className={'picker-tab' + (tab === 'upload' ? ' active' : '')} onClick={() => setTab('upload')}>Upload</button>
          <button className={'picker-tab' + (tab === 'link' ? ' active' : '')} onClick={() => setTab('link')}>Link</button>
        </div>
        <div className="grow" />
        <button className="picker-text-btn" onClick={onRemove}>
          Remove
        </button>
      </div>

      {tab === 'gallery' && (
        <div className="cp-scroll">
          <div className="cp-section">Color &amp; Gradient</div>
          <div className="cp-grid">
            {SOLIDS.map(([n, c]) => tile(n, c))}
            {GRADIENTS.map(([n, c]) => tile(n, c))}
          </div>
          <div className="cp-section">Patterns &amp; Abstract</div>
          <div className="cp-grid">{PATTERNS.map(([n, c]) => tile(n, c))}</div>
          <div className="cp-section">Photos</div>
          <div className="cp-grid">
            {PHOTOS.map(([id, name, by]) => (
              <button key={id} className="cp-tile cp-photo" title={`${name} · Photo by ${by}`} style={{ backgroundImage: `url("${photoUrl(id, 320, 128)}")` }} onClick={() => onSelect(photoUrl(id, 1600, 640))} />
            ))}
          </div>
        </div>
      )}

      {tab === 'photos' && <PhotoSearch onSelect={onSelect} />}

      {tab === 'upload' && <UploadPane onSelect={onSelect} hint="Images wider than 1500 pixels work best. The maximum size per file is 5 MB." />}

      {tab === 'link' && (
        <form
          className="cp-link"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) onSelect(normalizeUrl(url));
          }}
        >
          <div className="picker-input-wrap">
            <Link2 size={14} />
            <input autoFocus className="picker-input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste link to an image…" />
          </div>
          <button type="submit" className="btn btn-primary picker-submit" disabled={!url.trim()}>
            Submit
          </button>
          <div className="picker-hint">Works with any image from the web.</div>
        </form>
      )}
    </div>
  );
}
