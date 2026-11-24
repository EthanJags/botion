import { useLayoutEffect, useRef, useState } from 'react';
import { useStore, closeTab, setActiveTab, navigate, goBack, goForward, moveTab, pageTitle, openInNewWindow, createPage } from '../lib/store';
import { cx, MOD } from '../lib/utils';
import { PageIcon } from './ui/PageIcon';
import { Menu } from './ui/Menu';
import { NIcon } from './ui/NIcon';
import { InboxPanel } from './Sidebar';

// Values from the Notion desktop app's tab bar
const MIN_TAB = 36;
const MAX_TAB = 200;

/** 28px title-bar button (sidebar toggle, inbox, new page) */
function SideBtn({ icon, label, onClick, onMouseEnter }: { icon: string; label: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; onMouseEnter?: () => void }) {
  return (
    <button className="tb-btn tb-btn-28" aria-label={label} title={label} onClick={onClick} onMouseEnter={onMouseEnter}>
      <NIcon name={icon} size={20} />
    </button>
  );
}

/** Sidebar toggle + inbox + new page: lives in the sidebar's top row, or in the title bar when the sidebar is closed. */
export function SidebarActions({ inSidebar }: { inSidebar?: boolean }) {
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const [inbox, setInbox] = useState<HTMLElement | null>(null);
  return (
    <div className={cx('tb-sidebar-actions', inSidebar && 'in-sidebar')}>
      <SideBtn
        icon="sidebarLeft"
        label={sidebarOpen ? `Close sidebar ${MOD}\\` : `Open sidebar ${MOD}\\`}
        onClick={() => {
          document.body.classList.remove('peek-sidebar');
          useStore.setState({ sidebarOpen: !sidebarOpen });
        }}
        onMouseEnter={() => !sidebarOpen && document.body.classList.add('peek-sidebar')}
      />
      {inSidebar && <div className="grow" />}
      <SideBtn icon="inbox" label="Inbox" onClick={(e) => setInbox(inbox ? null : e.currentTarget)} />
      <SideBtn icon="compose" label={`New page ${MOD}N`} onClick={() => navigate(createPage({ parent: null }))} />
      {inbox && <InboxPanel anchor={inbox} onClose={() => setInbox(null)} />}
    </div>
  );
}

/** The desktop window's title bar: Notion's tab strip. */
export function TitleBar() {
  const tabs = useStore((s) => s.tabs);
  const activeId = useStore((s) => s.activeTab);
  const blocks = useStore((s) => s.blocks);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const active = tabs.find((t) => t.id === activeId);
  const stripRef = useRef<HTMLDivElement>(null);
  const [stripW, setStripW] = useState(0);
  const [resizing, setResizing] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [ctx, setCtx] = useState<{ el: HTMLElement; id: string } | null>(null);

  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(([e]) => {
      setStripW(e.contentRect.width);
      // like Notion: no width animation while the window itself is being resized
      setResizing(true);
      clearTimeout(t);
      t = setTimeout(() => requestAnimationFrame(() => setResizing(false)), 100);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = tabs.length;
  const tabW = Math.max(MIN_TAB, Math.min(MAX_TAB, n ? stripW / n : MAX_TAB));
  const total = tabW * n;

  return (
    <div className={cx('titlebar-bar', !sidebarOpen && 'sidebar-closed')}>
      {!sidebarOpen && <SidebarActions />}
      <div className={cx('tb-nav', sidebarOpen && 'expanded')}>
        <button className="tb-btn" aria-label="Back" title={`Go back ${MOD}[`} disabled={!active || active.index === 0} onClick={goBack}>
          <NIcon name="arrowChevronSingleLeft" size={20} />
        </button>
        <button className="tb-btn" aria-label="Forward" title={`Go forward ${MOD}]`} disabled={!active || active.index >= active.history.length - 1} onClick={goForward}>
          <NIcon name="arrowChevronSingleRight" size={20} />
        </button>
      </div>
      <div className="tb-tabs-wrapper" style={{ maxWidth: n * MAX_TAB + 40 }}>
        <div className="tb-strip" ref={stripRef}>
          <div className="tb-strip-inner" style={{ width: total }}>
            {tabs.map((t, i) => {
              const route = t.history[t.index];
              const page = blocks[route];
              const title = route === 'home' ? 'Home' : page ? pageTitle(page) : 'Not found';
              const isActive = t.id === activeId;
              return (
                <div
                  key={t.id}
                  className="tb-tab-slot"
                  style={{ transform: `translateX(${i * tabW}px)`, width: tabW, transitionDuration: resizing ? '0ms' : '200ms' }}
                >
                  <div
                    className={cx('tb-tab', isActive && 'active', i === 0 && 'first', dragIdx === i && 'dragging', tabW > MIN_TAB + 16 && 'roomy')}
                    title={title}
                    draggable
                    onDragStart={(e) => {
                      setDragIdx(i);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragIdx !== null && dragIdx !== i) {
                        moveTab(dragIdx, i);
                        setDragIdx(i);
                      }
                    }}
                    onDragEnd={(e) => {
                      if (e.clientY < 0 || e.clientX < 0 || e.clientX > window.innerWidth || e.clientY > window.innerHeight) {
                        if (tabs.length > 1) {
                          openInNewWindow(route);
                          closeTab(t.id);
                        }
                      }
                      setDragIdx(null);
                    }}
                    onMouseDown={(e) => e.button === 0 && setActiveTab(t.id)}
                    onAuxClick={(e) => e.button === 1 && closeTab(t.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setCtx({ el: e.currentTarget, id: t.id });
                    }}
                  >
                    <div className="tb-tab-inner">
                      <span className="tb-tab-icon">
                        {route === 'home' ? <NIcon name="homeFill" size={16} /> : <PageIcon page={page} size={16} />}
                      </span>
                      <span className="tb-tab-title">{title}</span>
                      <span className="tb-tab-fade" />
                    </div>
                    {(isActive || tabW > MIN_TAB + 16) && (
                      <div className="tb-tab-close-wrap">
                        <span className="tb-tab-close-fade" />
                        <button
                          className="tb-tab-close"
                          aria-label="Close tab"
                          title={`Close tab ${MOD}W`}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            closeTab(t.id);
                          }}
                        >
                          <NIcon name="xMarkSmall" size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        <button className="tb-btn tb-new-tab" aria-label="New tab" title={`New tab ${MOD}T`} onClick={() => navigate('home', { newTab: true })}>
          <NIcon name="plus" size={20} />
        </button>
      </div>
      <div className="tb-trailing" />
      {ctx && (
        <Menu
          anchor={ctx.el}
          onClose={() => setCtx(null)}
          items={[
            { label: 'New tab to the right', onClick: () => { setActiveTab(ctx.id); navigate('home', { newTab: true }); } },
            {
              label: 'Duplicate tab',
              onClick: () => {
                const t = tabs.find((x) => x.id === ctx.id)!;
                setActiveTab(ctx.id);
                navigate(t.history[t.index], { newTab: true });
              },
            },
            {
              label: 'Move tab to new window',
              onClick: () => {
                const t = tabs.find((x) => x.id === ctx.id)!;
                openInNewWindow(t.history[t.index]);
                closeTab(ctx.id);
              },
            },
            { divider: true, label: '' },
            { label: 'Close tab', shortcut: `${MOD}W`, onClick: () => closeTab(ctx.id) },
            { label: 'Close other tabs', onClick: () => useStore.setState({ tabs: tabs.filter((t) => t.id === ctx.id), activeTab: ctx.id }) },
            {
              label: 'Close tabs to the right',
              onClick: () => {
                const i = tabs.findIndex((t) => t.id === ctx.id);
                const keep = tabs.slice(0, i + 1);
                useStore.setState({ tabs: keep, activeTab: keep.some((t) => t.id === activeId) ? activeId : ctx.id });
              },
            },
          ]}
        />
      )}
    </div>
  );
}
