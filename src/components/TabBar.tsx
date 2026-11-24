import { useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, X, Home, ChevronsRight, Menu as MenuIcon } from 'lucide-react';
import { useStore, closeTab, setActiveTab, navigate, goBack, goForward, moveTab, pageTitle, openInNewWindow } from '../lib/store';
import { cx, MOD } from '../lib/utils';
import { PageIcon } from './ui/PageIcon';
import { Menu } from './ui/Menu';

export function TabBar() {
  const titlebar = false;
  const tabs = useStore((s) => s.tabs);
  const activeId = useStore((s) => s.activeTab);
  const blocks = useStore((s) => s.blocks);
  const sidebarOpen = useStore((s) => s.sidebarOpen);
  const active = tabs.find((t) => t.id === activeId);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [ctx, setCtx] = useState<{ el: HTMLElement; id: string } | null>(null);

  return (
    <div className={cx('tabbar', titlebar && 'titlebar')}>
      {(titlebar || !sidebarOpen) && (
        <button
          className="icon-btn sm open-sidebar"
          title={`Open sidebar ${MOD}\\`}
          onClick={() => useStore.setState({ sidebarOpen: !sidebarOpen })}
          onMouseEnter={() => document.body.classList.add('peek-sidebar')}
        >
          <MenuIcon size={16} className="show-default" />
          <ChevronsRight size={16} className="show-hover" />
        </button>
      )}
      <div className="tab-nav">
        <button className="icon-btn sm" title={`Go back ${MOD}[`} disabled={!active || active.index === 0} onClick={goBack}>
          <ChevronLeft size={18} />
        </button>
        <button className="icon-btn sm" title={`Go forward ${MOD}]`} disabled={!active || active.index >= active.history.length - 1} onClick={goForward}>
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="tabs">
        {tabs.map((t, i) => {
          const route = t.history[t.index];
          const page = blocks[route];
          const title = route === 'home' ? 'Home' : page ? pageTitle(page) : 'Not found';
          return (
            <div
              key={t.id}
              className={cx('tab', t.id === activeId && 'active', dragIdx === i && 'dragging')}
              title={title}
              draggable
              onDragStart={() => setDragIdx(i)}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragIdx !== null && dragIdx !== i) {
                  moveTab(dragIdx, i);
                  setDragIdx(i);
                }
              }}
              onDragEnd={(e) => {
                // dragged outside the window: open as a new window
                if (e.clientY < 0 || e.clientX < 0 || e.clientX > window.innerWidth || e.clientY > window.innerHeight) {
                  if (tabs.length > 1) {
                    openInNewWindow(route);
                    closeTab(t.id);
                  }
                }
                setDragIdx(null);
              }}
              onMouseDown={(e) => {
                if (e.button === 0) setActiveTab(t.id);
              }}
              onAuxClick={(e) => {
                if (e.button === 1) closeTab(t.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setCtx({ el: e.currentTarget, id: t.id });
              }}
            >
              <span className="tab-icon">{route === 'home' ? <Home size={14} /> : <PageIcon page={page} size={15} />}</span>
              <span className="tab-title">{title}</span>
              <button
                className="tab-close"
                title={`Close tab ${MOD}W`}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(t.id);
                }}
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
        <button className="icon-btn sm new-tab" title={`New tab ${MOD}T`} onClick={() => navigate('home', { newTab: true })}>
          <Plus size={16} />
        </button>
      </div>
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
            {
              label: 'Close other tabs',
              onClick: () => useStore.setState({ tabs: tabs.filter((t) => t.id === ctx.id), activeTab: ctx.id }),
            },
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
