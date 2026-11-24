import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, MessageSquare, MoreHorizontal, Pencil, RotateCcw, SmilePlus, Trash2, X } from 'lucide-react';
import { addComment, deleteComment, updateComment, useStore } from '../../lib/store';
import type { Block, Comment, ID } from '../../lib/types';
import { formatDateTime, plainText, timeAgo } from '../../lib/utils';
import { Popover } from '../ui/Popover';
import { Menu } from '../ui/Menu';
import { EmojiPicker } from '../pickers/EmojiPicker';
import './history-import.css';
import { UserAvatar, isImageAvatar } from '../ui/UserAvatar';

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Scroll the editor to a block and flash it. */
export function scrollToBlock(blockId: ID) {
  const el = document.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockId)}"]`);
  if (!el) return false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.remove('flash');
  // force reflow so the animation restarts
  void el.offsetWidth;
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1000);
  return true;
}

function useThreads(pageId: ID) {
  const comments = useStore((s) => s.comments);
  return useMemo(() => {
    const all = Object.values(comments).filter((c) => c.pageId === pageId);
    const roots = all.filter((c) => !c.threadId);
    return roots;
  }, [comments, pageId]);
}

function useReplies(rootId: ID) {
  const comments = useStore((s) => s.comments);
  return useMemo(
    () =>
      Object.values(comments)
        .filter((c) => c.threadId === rootId)
        .sort((a, b) => a.createdAt - b.createdAt),
    [comments, rootId],
  );
}

/** Document order of blocks in a page (depth-first), used to sort threads like Notion. */
function blockOrder(pageId: ID, blocks: Record<ID, Block>): Map<ID, number> {
  const order = new Map<ID, number>();
  let i = 0;
  const visit = (id: ID) => {
    const b = blocks[id];
    if (!b) return;
    order.set(id, i++);
    if (id !== pageId && (b.type === 'page' || b.type === 'database')) return;
    b.children.forEach(visit);
  };
  visit(pageId);
  return order;
}

export function CommentAvatar({ author, size = 24 }: { author?: string; size?: number }) {
  const user = useStore((s) => s.user);
  const mine = !author || author === user.name;
  const content = mine ? user.avatar || (user.name || 'Y')[0].toUpperCase() : (author || '?')[0].toUpperCase();
  const isEmoji = mine && !!user.avatar;
  if (mine && isImageAvatar(user.avatar)) return <UserAvatar size={size} className="cm-avatar" />;
  return (
    <span className={'cm-avatar' + (isEmoji ? ' emoji' : '')} style={{ width: size, height: size, fontSize: isEmoji ? size * 0.68 : size * 0.5 }}>
      {content}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

function Composer({
  initial = '',
  placeholder = 'Add a comment…',
  onSubmit,
  onCancel,
  autoFocus = false,
  showAvatar = true,
  submitLabel,
  onFocusChange,
}: {
  initial?: string;
  placeholder?: string;
  onSubmit: (text: string) => void;
  onCancel?: () => void;
  autoFocus?: boolean;
  showAvatar?: boolean;
  submitLabel?: string;
  onFocusChange?: (focused: boolean) => void;
}) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = Math.min(200, el.scrollHeight) + 'px';
  }, [text]);

  useEffect(() => {
    if (autoFocus) {
      const el = ref.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    }
  }, [autoFocus]);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    onSubmit(t);
    setText('');
  };

  return (
    <div className="cm-composer">
      {showAvatar && <CommentAvatar size={24} />}
      <div className="cm-composer-box">
        <textarea
          ref={ref}
          rows={1}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancel?.();
              (e.target as HTMLTextAreaElement).blur();
            }
          }}
        />
        {submitLabel ? (
          <div className="cm-edit-actions">
            <button className="btn btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={() => onCancel?.()}>
              Cancel
            </button>
            <button className="btn btn-sm btn-primary" disabled={!text.trim()} onMouseDown={(e) => e.preventDefault()} onClick={submit}>
              {submitLabel}
            </button>
          </div>
        ) : (
          <button
            className={'cm-send' + (text.trim() ? ' ready' : '')}
            title="Send"
            disabled={!text.trim()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={submit}
          >
            <ArrowUp size={14} strokeWidth={2.4} />
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Single comment
// ---------------------------------------------------------------------------

function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return (
    <>
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noreferrer">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function CommentItem({ c, isRoot }: { c: Comment; isRoot: boolean }) {
  const [editing, setEditing] = useState(false);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [reactAnchor, setReactAnchor] = useState<HTMLElement | null>(null);

  const toggleReaction = (emoji: string) => {
    const r = { ...(c.reactions || {}) };
    if (r[emoji]) delete r[emoji];
    else r[emoji] = 1;
    updateComment(c.id, { reactions: r });
  };

  const reactions = Object.entries(c.reactions || {}).filter(([, n]) => n > 0);

  return (
    <div className={'cm-item' + (menu || reactAnchor ? ' hovering' : '')}>
      <div className="cm-item-head">
        <CommentAvatar author={c.author} size={24} />
        <span className="cm-author ellipsis">{c.author}</span>
        <span className="cm-time" title={formatDateTime(c.createdAt)}>
          {timeAgo(c.createdAt)}
        </span>
        {c.editedAt && <span className="cm-time">(edited)</span>}
        <div className="grow" />
        <div className="cm-actions" onClick={(e) => e.stopPropagation()}>
          <button className="icon-btn sm" title="Add reaction" onClick={(e) => setReactAnchor(e.currentTarget)}>
            <SmilePlus size={15} />
          </button>
          {isRoot && (
            <button
              className="icon-btn sm"
              title={c.resolved ? 'Re-open' : 'Resolve'}
              onClick={() => updateComment(c.id, { resolved: !c.resolved })}
            >
              {c.resolved ? <RotateCcw size={15} /> : <Check size={16} />}
            </button>
          )}
          <button className="icon-btn sm" title="More actions" onClick={(e) => setMenu(e.currentTarget)}>
            <MoreHorizontal size={16} />
          </button>
        </div>
      </div>
      <div className="cm-body">
        {editing ? (
          <Composer
            initial={c.text}
            autoFocus
            showAvatar={false}
            submitLabel="Save"
            onCancel={() => setEditing(false)}
            onSubmit={(t) => {
              updateComment(c.id, { text: t, editedAt: Date.now() });
              setEditing(false);
            }}
          />
        ) : (
          <div className="cm-text">
            <Linkified text={c.text} />
          </div>
        )}
        {reactions.length > 0 && (
          <div className="cm-reactions" onClick={(e) => e.stopPropagation()}>
            {reactions.map(([emoji, n]) => (
              <button key={emoji} className="cm-reaction mine" onClick={() => toggleReaction(emoji)}>
                <span className="emoji">{emoji}</span>
                <span>{n}</span>
              </button>
            ))}
            <button className="cm-reaction add" title="Add reaction" onClick={(e) => setReactAnchor(e.currentTarget)}>
              <SmilePlus size={14} />
            </button>
          </div>
        )}
      </div>
      {menu && (
        <Menu
          anchor={menu}
          placement="bottom-end"
          onClose={() => setMenu(null)}
          width={220}
          items={[
            { label: 'Edit comment', icon: <Pencil />, onClick: () => setEditing(true) },
            ...(isRoot
              ? [
                  {
                    label: c.resolved ? 'Re-open thread' : 'Resolve thread',
                    icon: c.resolved ? <RotateCcw /> : <Check />,
                    onClick: () => updateComment(c.id, { resolved: !c.resolved }),
                  },
                ]
              : []),
            { divider: true, label: '' },
            { label: isRoot ? 'Delete thread' : 'Delete comment', icon: <Trash2 />, danger: true, onClick: () => deleteComment(c.id) },
          ]}
        />
      )}
      {reactAnchor && (
        <Popover anchor={reactAnchor} onClose={() => setReactAnchor(null)} placement="bottom-end">
          <div className="cm-quick-reactions">
            {['👍', '❤️', '🎉', '😄', '👀', '🙏', '✅', '🔥'].map((e) => (
              <button
                key={e}
                className="ep-emoji"
                onClick={() => {
                  toggleReaction(e);
                  setReactAnchor(null);
                }}
              >
                {e}
              </button>
            ))}
          </div>
          <EmojiPicker
            allowUpload={false}
            onSelect={(e) => {
              if (!e.startsWith('data:')) toggleReaction(e);
              setReactAnchor(null);
            }}
          />
        </Popover>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Thread
// ---------------------------------------------------------------------------

function ThreadContext({ root }: { root: Comment }) {
  const block = useStore((s) => (root.blockId ? s.blocks[root.blockId] : undefined));
  if (root.quote) return <div className="cm-quote ellipsis-2">{root.quote}</div>;
  if (!root.blockId) return null;
  if (!block) return <div className="cm-quote deleted">Original content was deleted</div>;
  const text =
    block.type === 'equation'
      ? block.props.expression || ''
      : block.type === 'image' || block.type === 'video' || block.type === 'file' || block.type === 'pdf' || block.type === 'audio'
        ? block.props.name || block.type[0].toUpperCase() + block.type.slice(1)
        : plainText(block.text);
  return <div className="cm-quote ellipsis-2">{text.trim() || 'Empty block'}</div>;
}

export function CommentThread({
  rootId,
  showContext = true,
  onClick,
  autoFocusReply = false,
}: {
  rootId: ID;
  showContext?: boolean;
  onClick?: () => void;
  autoFocusReply?: boolean;
}) {
  const root = useStore((s) => s.comments[rootId]);
  const replies = useReplies(rootId);
  const [expanded, setExpanded] = useState(false);
  if (!root) return null;
  const hidden = !expanded && replies.length > 3 ? replies.length - 2 : 0;
  const shown = hidden ? replies.slice(-2) : replies;
  return (
    <div className={'cm-thread' + (root.resolved ? ' resolved' : '') + (onClick ? ' clickable' : '')} onClick={onClick}>
      {showContext && <ThreadContext root={root} />}
      <CommentItem c={root} isRoot />
      {hidden > 0 && (
        <button
          className="cm-more-replies"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(true);
          }}
        >
          {hidden} more {hidden === 1 ? 'reply' : 'replies'}
        </button>
      )}
      {shown.map((r) => (
        <CommentItem key={r.id} c={r} isRoot={false} />
      ))}
      {!root.resolved && (
        <div className="cm-reply" onClick={(e) => e.stopPropagation()}>
          <Composer
            placeholder="Reply…"
            autoFocus={autoFocusReply}
            onSubmit={(text) => addComment({ pageId: root.pageId, blockId: root.blockId, threadId: root.id, text })}
          />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// New comment (block / selection popover content)
// ---------------------------------------------------------------------------

export function NewCommentBox({
  pageId,
  blockId,
  quote,
  onDone,
}: {
  pageId: ID;
  blockId?: ID;
  quote?: string;
  onDone?: (commentId?: ID) => void;
}) {
  return (
    <div className="cm-new">
      {quote && <div className="cm-quote ellipsis-2">{quote}</div>}
      <Composer
        autoFocus
        placeholder="Add a comment…"
        onCancel={() => onDone?.()}
        onSubmit={(text) => {
          const id = addComment({ pageId, blockId, quote: quote || undefined, text });
          onDone?.(id);
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Right-side panel
// ---------------------------------------------------------------------------

export function CommentsPanel({ pageId, onClose }: { pageId: ID; onClose: () => void }) {
  const [tab, setTab] = useState<'open' | 'resolved'>('open');
  const roots = useThreads(pageId);
  const blocks = useStore((s) => s.blocks);
  const order = useMemo(() => blockOrder(pageId, blocks), [pageId, blocks]);
  const [composing, setComposing] = useState(false);

  const threads = useMemo(() => {
    const list = roots.filter((r) => (tab === 'open' ? !r.resolved : r.resolved));
    return list.sort((a, b) => {
      const oa = a.blockId ? order.get(a.blockId) ?? 1e9 : -1;
      const ob = b.blockId ? order.get(b.blockId) ?? 1e9 : -1;
      return oa - ob || a.createdAt - b.createdAt;
    });
  }, [roots, tab, order]);

  const openCount = roots.filter((r) => !r.resolved).length;
  const resolvedCount = roots.length - openCount;

  return (
    <div className="comments-panel">
      <div className="cp-head">
        <span className="cp-title">Comments</span>
        <div className="grow" />
        <button className="icon-btn sm" title="Close" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="cp-tabs">
        <button className={'cp-tab' + (tab === 'open' ? ' active' : '')} onClick={() => setTab('open')}>
          Open{openCount ? <span className="cp-count">{openCount}</span> : null}
        </button>
        <button className={'cp-tab' + (tab === 'resolved' ? ' active' : '')} onClick={() => setTab('resolved')}>
          Resolved{resolvedCount ? <span className="cp-count">{resolvedCount}</span> : null}
        </button>
      </div>
      <div className="cp-body">
        {tab === 'open' && (
          <div className="cp-new">
            {composing ? (
              <NewCommentBox pageId={pageId} onDone={() => setComposing(false)} />
            ) : (
              <button className="cp-add" onClick={() => setComposing(true)}>
                <CommentAvatar size={24} />
                <span>Add a comment to this page…</span>
              </button>
            )}
          </div>
        )}
        {threads.map((t) => (
          <CommentThread
            key={t.id}
            rootId={t.id}
            onClick={t.blockId ? () => scrollToBlock(t.blockId!) : undefined}
          />
        ))}
        {threads.length === 0 && (
          <div className="cp-empty">
            <MessageSquare size={32} strokeWidth={1.4} />
            <div className="cp-empty-title">{tab === 'open' ? 'No open comments' : 'No resolved comments'}</div>
            <div className="cp-empty-sub">
              {tab === 'open'
                ? 'Open comments on this page will appear here.'
                : 'Resolved comments on this page will appear here.'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page-level discussions (under the title)
// ---------------------------------------------------------------------------

export function PageDiscussions({ pageId }: { pageId: ID }) {
  const roots = useThreads(pageId);
  const page = useStore((s) => s.blocks[pageId]);
  const [showResolved, setShowResolved] = useState(false);
  const [focused, setFocused] = useState(false);
  const pageLevel = roots.filter((r) => !r.blockId).sort((a, b) => a.createdAt - b.createdAt);
  const open = pageLevel.filter((r) => !r.resolved);
  const resolved = pageLevel.filter((r) => r.resolved);
  const composing = useStore((s) => s.pageComposer === pageId);
  if (page?.props.locked && pageLevel.length === 0) return null;
  // like Notion: nothing under the title until there's a comment or "Add comment" is clicked
  if (pageLevel.length === 0 && !composing && !focused) return null;

  return (
    <div className={'page-discussions' + (open.length ? ' has-threads' : '')}>
      {open.map((t) => (
        <CommentThread key={t.id} rootId={t.id} showContext={false} />
      ))}
      {showResolved && resolved.map((t) => <CommentThread key={t.id} rootId={t.id} showContext={false} />)}
      <div className={'pd-composer' + (focused ? ' focused' : '')}>
        <Composer
          placeholder="Add a comment…"
          autoFocus={composing && pageLevel.length === 0}
          onFocusChange={(f) => {
            setFocused(f);
            if (!f && useStore.getState().pageComposer === pageId) useStore.setState({ pageComposer: null });
          }}
          onSubmit={(text) => addComment({ pageId, text })}
        />
      </div>
      {resolved.length > 0 && (
        <button className="pd-resolved" onClick={() => setShowResolved((v) => !v)}>
          {showResolved ? 'Hide' : 'Show'} {resolved.length} resolved {resolved.length === 1 ? 'comment' : 'comments'}
        </button>
      )}
    </div>
  );
}

/** Number of open comment threads on a block (handy for editor badges). */
export function useBlockCommentCount(blockId: ID) {
  return useStore((s) => {
    let n = 0;
    for (const c of Object.values(s.comments)) if (c.blockId === blockId && !c.threadId && !c.resolved) n++;
    return n;
  });
}

