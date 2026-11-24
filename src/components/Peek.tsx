import { useState } from 'react';
import { ChevronsRight, Maximize2, PanelRight, Square, ChevronUp, ChevronDown, MoreHorizontal } from 'lucide-react';
import { useStore, navigate, getBlock, setSettings, trashPage, openInNewWindow } from '../lib/store';
import { cx } from '../lib/utils';
import { PageView } from './PageView';
import { Menu } from './ui/Menu';

/** Side peek / center peek for database rows and Alt-clicked pages */
export function Peek() {
  const peek = useStore((s) => s.peek);
  const mode = useStore((s) => s.settings.openPagesIn);
  const [width, setWidth] = useState(() => Number(localStorage.getItem('peek-width')) || 560);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  if (!peek || !getBlock(peek)) return null;
  const close = () => useStore.setState({ peek: null });
  const center = mode === 'center';
  // siblings for prev/next navigation inside a database
  const b = getBlock(peek)!;
  const parent = getBlock(b.parent);
  const sibs = parent?.type === 'database' ? parent.children.filter((c) => !getBlock(c)?.trashed) : [];
  const idx = sibs.indexOf(peek);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = width;
    const move = (ev: MouseEvent) => setWidth(Math.max(380, Math.min(window.innerWidth - 300, w0 - (ev.clientX - x0))));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setWidth((w) => (localStorage.setItem('peek-width', String(w)), w));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const header = (
    <div className="peek-header">
      <button className="icon-btn sm" title="Close" onClick={close}>
        <ChevronsRight size={18} />
      </button>
      <button className="icon-btn sm" title="Open as full page" onClick={() => navigate(peek)}>
        <Maximize2 size={15} />
      </button>
      {sibs.length > 1 && (
        <>
          <button className="icon-btn sm" disabled={idx <= 0} onClick={() => useStore.setState({ peek: sibs[idx - 1] })}>
            <ChevronUp size={16} />
          </button>
          <button className="icon-btn sm" disabled={idx >= sibs.length - 1} onClick={() => useStore.setState({ peek: sibs[idx + 1] })}>
            <ChevronDown size={16} />
          </button>
        </>
      )}
      <div className="grow" />
      <button className={cx('icon-btn sm', !center && 'active')} title="Side peek" onClick={() => setSettings({ openPagesIn: 'side' })}>
        <PanelRight size={15} />
      </button>
      <button className={cx('icon-btn sm', center && 'active')} title="Center peek" onClick={() => setSettings({ openPagesIn: 'center' })}>
        <Square size={14} />
      </button>
      <button className="icon-btn sm" onClick={(e) => setMenu(e.currentTarget)}>
        <MoreHorizontal size={16} />
      </button>
      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Open as full page', onClick: () => navigate(peek) },
            { label: 'Open in new tab', onClick: () => navigate(peek, { newTab: true }) },
            { label: 'Open in new window', onClick: () => openInNewWindow(peek) },
            { label: 'Copy link', onClick: () => navigator.clipboard.writeText(`${location.origin}${location.pathname}#/${peek}`) },
            { divider: true, label: '' },
            { label: 'Delete', danger: true, onClick: () => { trashPage(peek); close(); } },
          ]}
        />
      )}
    </div>
  );

  if (center) {
    return (
      <div className="peek-overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
        <div className="peek-center">
          {header}
          <div className="peek-scroll page-scroller">
            <PageView pageId={peek} inPeek />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="peek-side" style={{ width }}>
      <div className="peek-resizer" onMouseDown={startResize} />
      {header}
      <div className="peek-scroll page-scroller">
        <PageView pageId={peek} inPeek />
      </div>
    </div>
  );
}
