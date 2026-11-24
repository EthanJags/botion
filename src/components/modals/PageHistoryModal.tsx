import { Fragment, useEffect, useState } from 'react';
import { Clock, FileText, X, Table2, Play, Paperclip, Music, Link2 } from 'lucide-react';
import { closeModal, toast, useStore } from '../../lib/store';
import type { Block, ID } from '../../lib/types';
import { escapeHtml, plainText, sanitizeHtml } from '../../lib/utils';
import { listVersions, restoreVersion, type PageVersion } from '../../lib/versions';
import { useResolvedSrc } from '../../lib/files';
import { Modal } from '../ui/Popover';
import { IconView } from '../ui/PageIcon';
import './history-import.css';
import { UserAvatar } from '../ui/UserAvatar';

function versionTime(ts: number) {
  const d = new Date(ts);
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `Today, ${time}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday, ${time}`;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }) + `, ${time}`;
}

function Rich({ html, className }: { html: string; className?: string }) {
  return <span className={className} dangerouslySetInnerHTML={{ __html: sanitizeHtml(html) || '' }} />;
}

function MediaPreview({ b }: { b: Block }) {
  const src = useResolvedSrc(b.props.fileId ? 'file:' + b.props.fileId : b.props.url);
  if (b.type === 'image')
    return src ? <img className="vh-img" src={src} alt={b.props.caption || ''} /> : <div className="vh-file"><FileText size={16} /> Image</div>;
  const Icon = b.type === 'video' ? Play : b.type === 'audio' ? Music : Paperclip;
  return (
    <div className="vh-file">
      <Icon size={16} /> {b.props.name || b.props.url || b.type}
    </div>
  );
}

function VersionBlocks({ ids, blocks, depth = 0 }: { ids: ID[]; blocks: Record<ID, Block>; depth?: number }) {
  let num = 0;
  return (
    <>
      {ids.map((id) => {
        const b = blocks[id];
        if (!b) return null;
        num = b.type === 'numbered' ? num + 1 : 0;
        const kids = b.children.length && b.type !== 'page' && b.type !== 'database' ? (
          <div className="vh-children">
            <VersionBlocks ids={b.children} blocks={blocks} depth={depth + 1} />
          </div>
        ) : null;
        const color = b.props.color ? (b.props.color.endsWith('_bg') ? 'bg-' + b.props.color.slice(0, -3) : 'c-' + b.props.color) : '';
        switch (b.type) {
          case 'h1':
          case 'h2':
          case 'h3':
            return (
              <Fragment key={id}>
                <div className={`vh-${b.type} ${color}`}>
                  <Rich html={b.text} />
                </div>
                {kids}
              </Fragment>
            );
          case 'bulleted':
          case 'numbered':
          case 'todo':
          case 'toggle':
            return (
              <div key={id} className={'vh-li ' + color}>
                <div className="vh-row">
                  <span className="vh-marker">
                    {b.type === 'bulleted' ? (['•', '◦', '▪'][depth % 3]) : b.type === 'numbered' ? `${num}.` : b.type === 'todo' ? (
                      <span className={'vh-check' + (b.props.checked ? ' on' : '')}>{b.props.checked ? '✓' : ''}</span>
                    ) : '▸'}
                  </span>
                  <Rich html={b.text} className={b.type === 'todo' && b.props.checked ? 'vh-done' : ''} />
                </div>
                {kids}
              </div>
            );
          case 'quote':
            return (
              <div key={id} className={'vh-quote ' + color}>
                <Rich html={b.text} />
                {kids}
              </div>
            );
          case 'callout':
            return (
              <div key={id} className={'vh-callout ' + (color || 'bg-gray')}>
                <span className="vh-callout-icon">
                  <IconView icon={b.props.icon || '💡'} size={20} />
                </span>
                <div>
                  <Rich html={b.text} />
                  {kids}
                </div>
              </div>
            );
          case 'divider':
            return <hr key={id} className="vh-hr" />;
          case 'code':
            return (
              <pre key={id} className="vh-code">
                <code dangerouslySetInnerHTML={{ __html: escapeHtml(b.text) }} />
              </pre>
            );
          case 'equation':
            return (
              <div key={id} className="vh-equation">
                {b.props.expression}
              </div>
            );
          case 'image':
          case 'video':
          case 'audio':
          case 'file':
          case 'pdf':
            return <MediaPreview key={id} b={b} />;
          case 'bookmark':
          case 'embed':
            return (
              <div key={id} className="vh-file">
                <Link2 size={16} /> {b.props.url || 'Link'}
              </div>
            );
          case 'table':
            return (
              <table key={id} className="vh-table">
                <tbody>
                  {(b.props.rows || []).map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) =>
                        (b.props.headerRow && ri === 0) || (b.props.headerCol && ci === 0) ? (
                          <th key={ci} dangerouslySetInnerHTML={{ __html: sanitizeHtml(cell) }} />
                        ) : (
                          <td key={ci} dangerouslySetInnerHTML={{ __html: sanitizeHtml(cell) }} />
                        ),
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          case 'column_list':
            return (
              <div key={id} className="vh-columns">
                {b.children.map((cid) => (
                  <div key={cid} className="vh-column" style={{ flex: blocks[cid]?.props.ratio ?? 1 }}>
                    <VersionBlocks ids={blocks[cid]?.children || []} blocks={blocks} depth={depth} />
                  </div>
                ))}
              </div>
            );
          case 'page':
          case 'database':
          case 'link_to_page': {
            const target = b.type === 'link_to_page' ? useStore.getState().blocks[b.props.pageId || ''] : useStore.getState().blocks[id] || b;
            return (
              <div key={id} className="vh-pagelink">
                <IconView icon={target?.props.icon} size={18} fallback={b.type === 'database' ? <Table2 size={17} /> : <FileText size={17} />} />
                <span>{target ? plainText(target.text) || 'Untitled' : 'Deleted page'}</span>
              </div>
            );
          }
          case 'toc':
          case 'breadcrumb':
            return null;
          default:
            return (
              <Fragment key={id}>
                <div className={'vh-text ' + color}>
                  <Rich html={b.text} />
                  {!b.text && ' '}
                </div>
                {kids}
              </Fragment>
            );
        }
      })}
    </>
  );
}

export function PageHistoryModal({ pageId }: { pageId: ID }) {
  const [versions, setVersions] = useState<PageVersion[] | null>(null);
  const [sel, setSel] = useState<ID | null>(null);
  const [busy, setBusy] = useState(false);
  const user = useStore((s) => s.user);

  useEffect(() => {
    let alive = true;
    listVersions(pageId).then((v) => {
      if (!alive) return;
      setVersions(v);
      setSel(v[0]?.id ?? null);
    });
    return () => {
      alive = false;
    };
  }, [pageId]);

  const current = versions?.find((v) => v.id === sel);
  const page = current?.blocks[pageId];

  const restore = async () => {
    if (!current) return;
    setBusy(true);
    const ok = await restoreVersion(pageId, current.id);
    setBusy(false);
    if (ok) {
      toast(`Restored version from ${versionTime(current.ts)}`);
      closeModal();
    } else toast('Could not restore this version');
  };

  return (
    <Modal onClose={closeModal} className="history-modal" width={1100}>
      <div className="hm-preview">
        {!versions && <div className="hm-empty">Loading…</div>}
        {versions && !page && (
          <div className="hm-empty">
            <Clock size={36} strokeWidth={1.3} />
            <div className="hm-empty-title">No page history yet</div>
            <div className="hm-empty-sub">Versions of this page are saved automatically as you edit.</div>
          </div>
        )}
        {page && (
          <div className="hm-doc">
            {page.props.cover && <CoverPreview cover={page.props.cover} />}
            <div className="hm-doc-inner">
              {page.props.icon && (
                <div className="hm-icon">
                  <IconView icon={page.props.icon} size={56} />
                </div>
              )}
              <h1 className="hm-title">{plainText(page.text) || 'Untitled'}</h1>
              <VersionBlocks ids={page.children} blocks={current!.blocks} />
            </div>
          </div>
        )}
      </div>
      <div className="hm-side">
        <div className="hm-side-head">
          <span>Page history</span>
          <div className="grow" />
          <button className="icon-btn sm" onClick={closeModal} title="Close">
            <X size={16} />
          </button>
        </div>
        <div className="hm-list">
          {versions?.map((v, i) => (
            <button key={v.id} className={'hm-item' + (v.id === sel ? ' active' : '')} onClick={() => setSel(v.id)}>
              <div className="hm-item-time">
                {versionTime(v.ts)}
                {i === 0 && <span className="hm-latest">Latest</span>}
              </div>
              <div className="hm-item-who">
                <UserAvatar size={18} className="hm-avatar" />
                <span>{user.name || 'You'}</span>
              </div>
            </button>
          ))}
          {versions && versions.length === 0 && <div className="hm-list-empty">No versions</div>}
        </div>
        <div className="hm-foot">
          <div className="hm-foot-note">Versions are kept for the last 50 edits.</div>
          <button className="btn btn-primary hm-restore" disabled={!current || busy} onClick={restore}>
            {busy ? 'Restoring…' : 'Restore version'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function CoverPreview({ cover }: { cover: string }) {
  const isColor = cover.startsWith('color:');
  const src = useResolvedSrc(isColor ? undefined : cover);
  return (
    <div
      className="hm-cover"
      style={isColor ? { background: cover.slice(6) } : src ? { backgroundImage: `url("${src}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    />
  );
}
