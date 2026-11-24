import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Lock, Search } from 'lucide-react';
import { closeModal, isDescendant, isPageLike, isTrashed, moveBlocks, pageAncestors, pageTitle, toast, useStore, workspaceOf } from '../../lib/store';
import type { Block, ID } from '../../lib/types';
import { cx, fuzzyMatch } from '../../lib/utils';
import { Modal } from '../ui/Popover';
import { PageIcon } from '../ui/PageIcon';

interface Target {
  id: ID | null;
  title: string;
  path: string;
  block?: Block;
}

export function MoveToModal({ ids }: { ids: ID[] }) {
  const blocks = useStore((s) => s.blocks);
  const wsId = useStore((s) => s.wsId);
  const workspaces = useStore((s) => s.workspaces);
  const ws = workspaces.find((w) => w.id === wsId) || workspaces[0];
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => inputRef.current?.focus(), []);

  const targets = useMemo<Target[]>(() => {
    const out: Target[] = [];
    for (const b of Object.values(blocks)) {
      if (!isPageLike(b)) continue;
      if (ids.includes(b.id) || ids.some((m) => isDescendant(b.id, m, blocks))) continue;
      if (isTrashed(b.id, blocks)) continue;
      if ((workspaceOf(b.id, blocks) || wsId) !== wsId) continue;
      out.push({
        id: b.id,
        block: b,
        title: pageTitle(b),
        path: pageAncestors(b.id, blocks)
          .slice(0, -1)
          .map((a) => pageTitle(a))
          .join(' / '),
      });
    }
    out.sort((a, b) => (b.block!.updatedAt || 0) - (a.block!.updatedAt || 0));
    return out;
  }, [blocks, ids, wsId]);

  const filtered = useMemo(() => {
    const lq = q.trim().toLowerCase();
    if (!lq) return targets.slice(0, 50);
    return targets
      .filter((t) => fuzzyMatch(lq, t.title))
      .sort((a, b) => Number(b.title.toLowerCase().includes(lq)) - Number(a.title.toLowerCase().includes(lq)))
      .slice(0, 50);
  }, [targets, q]);

  const showPrivate = !q.trim() || fuzzyMatch(q.trim(), 'private workspace');
  const rows: Target[] = [...(showPrivate ? [{ id: null, title: 'Private', path: ws?.name || '' } as Target] : []), ...filtered];

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('.move-row.active')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (t: Target) => {
    moveBlocks(ids, t.id, undefined);
    closeModal();
    toast(`Moved to ${t.id ? t.title : 'Private'}`);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(rows.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (rows[active]) choose(rows[active]);
    }
  };

  const movingTitle = ids.length === 1 ? pageTitle(blocks[ids[0]]) : `${ids.length} pages`;

  return (
    <Modal onClose={closeModal} className="move-modal" width={460}>
      <div className="move-wrap" onKeyDown={onKey}>
        <div className="move-head">
          <Search size={16} className="faint" />
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Move ${movingTitle} to…`} />
        </div>
        <div className="move-list" ref={listRef}>
          {rows.map((t, i) => (
            <Fragment key={t.id ?? '__root'}>
              {i === (showPrivate ? 1 : 0) && filtered.length > 0 && <div className="search-group">{q.trim() ? 'Pages' : 'Suggested'}</div>}
              <div className={cx('move-row', i === active && 'active')} onMouseMove={() => i !== active && setActive(i)} onClick={() => choose(t)}>
                <span className="move-row-icon">{t.block ? <PageIcon page={t.block} size={18} /> : <Lock size={16} strokeWidth={1.7} />}</span>
                <span className="ellipsis move-row-title">{t.title}</span>
                {t.path && <span className="ellipsis move-row-path">{t.path}</span>}
                {i === active && <CornerDownLeft size={13} className="faint" style={{ flexShrink: 0 }} />}
              </div>
            </Fragment>
          ))}
          {rows.length === 0 && <div className="search-empty faint">No matching pages</div>}
        </div>
      </div>
    </Modal>
  );
}
