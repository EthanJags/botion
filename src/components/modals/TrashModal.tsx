import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, FileText, Search, Trash2, Undo2, User } from 'lucide-react';
import { closeModal, deletePermanently, isPageLike, navigate, pageAncestors, pageTitle, restorePage, toast, useStore, workspaceOf } from '../../lib/store';
import type { Block, ID } from '../../lib/types';
import { cx, fuzzyMatch, timeAgo } from '../../lib/utils';
import { Modal, Popover } from '../ui/Popover';
import { Menu } from '../ui/Menu';
import { PageIcon } from '../ui/PageIcon';

export function TrashModal() {
  const blocks = useStore((s) => s.blocks);
  const wsId = useStore((s) => s.wsId);
  const user = useStore((s) => s.user);
  const [q, setQ] = useState('');
  const [byMe, setByMe] = useState(false);
  const [inPage, setInPage] = useState<ID | null>(null);
  const [menuEl, setMenuEl] = useState<HTMLElement | null>(null);
  const [confirm, setConfirm] = useState<{ id: ID; el: HTMLElement } | null>(null);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const trashed = useMemo(
    () =>
      Object.values(blocks)
        .filter((b) => b.trashed && isPageLike(b) && (workspaceOf(b.id, blocks) || wsId) === wsId)
        .sort((a, b) => (b.trashedAt || b.updatedAt) - (a.trashedAt || a.updatedAt)),
    [blocks, wsId],
  );

  const pathOf = (b: Block) =>
    pageAncestors(b.id, blocks)
      .slice(0, -1)
      .map((a) => pageTitle(a));

  // pages that contain trashed items, for the "In" filter
  const containers = useMemo(() => {
    const m = new Map<ID, Block>();
    for (const t of trashed) for (const a of pageAncestors(t.id, blocks).slice(0, -1)) m.set(a.id, a);
    return [...m.values()];
  }, [trashed, blocks]);

  const list = trashed.filter((b) => {
    if (inPage && !pageAncestors(b.id, blocks).some((a) => a.id === inPage && a.id !== b.id)) return false;
    if (q && !fuzzyMatch(q, pageTitle(b))) return false;
    return true;
  });

  useEffect(() => setActive(0), [q, inPage, byMe]);

  const open = (id: ID) => {
    closeModal();
    navigate(id);
  };
  const restore = (b: Block) => {
    restorePage(b.id);
    toast(`Restored "${pageTitle(b)}"`);
  };
  const destroy = (b: Block) => {
    deletePermanently(b.id);
    setConfirm(null);
    toast(`Permanently deleted "${pageTitle(b)}"`);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (confirm) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(list.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (list[active]) open(list[active].id);
    }
  };

  const inBlock = inPage ? blocks[inPage] : undefined;

  return (
    <Modal onClose={closeModal} className="trash-modal" width={420}>
      <div className="trash-wrap" onKeyDown={onKey}>
        <div className="trash-search">
          <Search size={14} />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages in Trash" />
        </div>
        <div className="trash-filters">
          <button className={cx('chip', byMe && 'on')} onClick={() => setByMe((v) => !v)}>
            <User size={13} /> Last edited by me
          </button>
          <button className={cx('chip', !!inPage && 'on')} onClick={(e) => setMenuEl(e.currentTarget)}>
            <FileText size={13} /> In{inBlock ? `: ${pageTitle(inBlock)}` : ''} <ChevronDown size={12} />
          </button>
        </div>
        <div className="trash-list">
          {list.map((b, i) => {
            const path = pathOf(b);
            return (
              <div key={b.id} className={cx('trash-row', i === active && 'active')} onMouseMove={() => i !== active && setActive(i)} onClick={() => open(b.id)}>
                <span className="trash-row-icon">
                  <PageIcon page={b} size={18} />
                </span>
                <div className="trash-row-main">
                  <div className="ellipsis trash-row-title">{pageTitle(b)}</div>
                  <div className="ellipsis trash-row-path">
                    {path.length ? path.join(' / ') : 'Private'}
                    {b.trashedAt ? ` · Deleted ${timeAgo(b.trashedAt).toLowerCase()}` : ''}
                    {byMe ? ` · ${user.name}` : ''}
                  </div>
                </div>
                <button
                  className="icon-btn sm"
                  title="Restore"
                  onClick={(e) => {
                    e.stopPropagation();
                    restore(b);
                  }}
                >
                  <Undo2 size={15} />
                </button>
                <button
                  className="icon-btn sm"
                  title="Delete permanently"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirm({ id: b.id, el: e.currentTarget });
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            );
          })}
          {list.length === 0 && (
            <div className="trash-empty">
              <Trash2 size={28} strokeWidth={1.4} />
              <div>{trashed.length ? 'No matches' : 'No pages in Trash'}</div>
            </div>
          )}
        </div>
        <div className="trash-foot">Pages in Trash can be restored at any time. Deleting them permanently can't be undone.</div>
      </div>
      {menuEl && (
        <Menu
          anchor={menuEl}
          onClose={() => setMenuEl(null)}
          search
          placeholder="Search for a page…"
          width={260}
          items={[
            { label: 'Any page', checked: !inPage, icon: <FileText size={16} />, onClick: () => setInPage(null) },
            ...containers.map((c) => ({ id: c.id, label: pageTitle(c), icon: <PageIcon page={c} size={16} />, checked: inPage === c.id, onClick: () => setInPage(c.id) })),
          ]}
        />
      )}
      {confirm && blocks[confirm.id] && (
        <Popover anchor={confirm.el} onClose={() => setConfirm(null)} placement="bottom-end">
          <div className="confirm-pop">
            <div className="confirm-pop-text">Are you sure? This can't be undone.</div>
            <button className="btn btn-danger confirm-pop-btn" autoFocus onClick={() => destroy(blocks[confirm.id])}>
              Yes, delete this page
            </button>
            <button className="btn confirm-pop-btn" onClick={() => setConfirm(null)}>
              Cancel
            </button>
          </div>
        </Popover>
      )}
    </Modal>
  );
}
