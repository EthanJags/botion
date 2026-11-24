import { useEffect, useRef, useState } from 'react';
import { Image, Video, Music, Paperclip, FileType, Bookmark, Globe, Download, MoreHorizontal, AlignLeft, AlignCenter, AlignRight, Maximize2, MessageSquareText, Link as LinkIcon, RefreshCw, Trash2 } from 'lucide-react';
import type { Block } from '../../../lib/types';
import { updateProps, deleteBlocks, openModal } from '../../../lib/store';
import { saveFile, pickFiles, useResolvedSrc, getFile } from '../../../lib/files';
import { cx, formatBytes, hostname, normalizeUrl, download } from '../../../lib/utils';
import { Popover } from '../../ui/Popover';
import { Menu } from '../../ui/Menu';
import { autoOpen } from '../commands';

const META: Record<string, { icon: any; label: string; accept: string; linkLabel: string; uploadable: boolean }> = {
  image: { icon: Image, label: 'Add an image', accept: 'image/*', linkLabel: 'Embed image', uploadable: true },
  video: { icon: Video, label: 'Embed or upload a video', accept: 'video/*', linkLabel: 'Embed video', uploadable: true },
  audio: { icon: Music, label: 'Embed or upload audio', accept: 'audio/*', linkLabel: 'Embed audio', uploadable: true },
  file: { icon: Paperclip, label: 'Upload or embed a file', accept: '*/*', linkLabel: 'Embed link', uploadable: true },
  pdf: { icon: FileType, label: 'Embed or upload a PDF', accept: 'application/pdf', linkLabel: 'Embed PDF', uploadable: true },
  bookmark: { icon: Bookmark, label: 'Add a web bookmark', accept: '', linkLabel: 'Create bookmark', uploadable: false },
  embed: { icon: Globe, label: 'Add an embed', accept: '', linkLabel: 'Embed link', uploadable: false },
};

export function toEmbedUrl(url: string) {
  try {
    const u = new URL(url);
    if (u.hostname.includes('youtube.com') && u.searchParams.get('v')) return `https://www.youtube.com/embed/${u.searchParams.get('v')}`;
    if (u.hostname === 'youtu.be') return `https://www.youtube.com/embed${u.pathname}`;
    if (u.hostname.includes('vimeo.com') && /^\/\d+/.test(u.pathname)) return `https://player.vimeo.com/video${u.pathname}`;
    if (u.hostname.includes('loom.com') && u.pathname.startsWith('/share/')) return url.replace('/share/', '/embed/');
    if (u.hostname.includes('figma.com')) return `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url)}`;
    if (u.hostname.includes('google.com') && u.pathname.startsWith('/maps')) return url.includes('output=embed') ? url : url + (url.includes('?') ? '&' : '?') + 'output=embed';
    if (u.hostname.includes('codepen.io')) return url.replace('/pen/', '/embed/');
    if (u.hostname.includes('spotify.com') && !u.pathname.startsWith('/embed')) return `https://open.spotify.com/embed${u.pathname}`;
  } catch {}
  return url;
}

function isVideoHost(url?: string) {
  return !!url && /(youtube\.com|youtu\.be|vimeo\.com|loom\.com)/.test(url);
}

export function MediaBlock({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  const src = b.props.fileId ? 'file:' + b.props.fileId : b.props.url;
  const has = !!src;
  if (!has) return <MediaPlaceholder b={b} readOnly={readOnly} />;
  switch (b.type) {
    case 'image':
      return <ImageView b={b} src={src!} readOnly={readOnly} />;
    case 'video':
      return <VideoView b={b} src={src!} readOnly={readOnly} />;
    case 'audio':
      return <AudioView b={b} src={src!} readOnly={readOnly} />;
    case 'pdf':
      return <PdfView b={b} src={src!} readOnly={readOnly} />;
    case 'bookmark':
      return <BookmarkView b={b} readOnly={readOnly} />;
    case 'embed':
      return <EmbedView b={b} readOnly={readOnly} />;
    default:
      return <FileView b={b} src={src!} readOnly={readOnly} />;
  }
}

function MediaPlaceholder({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const meta = META[b.type];
  useEffect(() => {
    if (autoOpen.has(b.id)) {
      autoOpen.delete(b.id);
      setOpen(true);
    }
  }, [b.id]);
  const Icon = meta.icon;
  return (
    <>
      <div ref={ref} className="media-placeholder" onClick={() => !readOnly && setOpen(true)}>
        <Icon size={20} strokeWidth={1.5} />
        <span>{meta.label}</span>
      </div>
      {open && ref.current && (
        <Popover anchor={ref.current} onClose={() => setOpen(false)} placement="bottom">
          <MediaSourcePicker b={b} onDone={() => setOpen(false)} />
        </Popover>
      )}
    </>
  );
}

export function MediaSourcePicker({ b, onDone }: { b: Block; onDone: () => void }) {
  const meta = META[b.type];
  const [tab, setTab] = useState<'upload' | 'link'>(meta.uploadable ? 'upload' : 'link');
  const [url, setUrl] = useState('');
  const upload = async () => {
    const [f] = await pickFiles(meta.accept);
    if (!f) return;
    const m = await saveFile(f);
    updateProps(b.id, { fileId: m.id, name: m.name, size: m.size, mime: m.type, url: undefined });
    onDone();
  };
  return (
    <div className="media-picker" style={{ width: 540 }}>
      <div className="media-picker-tabs">
        {meta.uploadable && (
          <button className={cx('tab', tab === 'upload' && 'active')} onClick={() => setTab('upload')}>
            Upload
          </button>
        )}
        <button className={cx('tab', tab === 'link' && 'active')} onClick={() => setTab('link')}>
          {meta.uploadable ? 'Embed link' : 'Link'}
        </button>
      </div>
      <div className="media-picker-body">
        {tab === 'upload' ? (
          <>
            <button className="btn btn-block" onClick={upload}>
              Upload file
            </button>
            <div className="faint center small">The maximum size per file is limited only by your browser storage.</div>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!url.trim()) return;
              updateProps(b.id, { url: normalizeUrl(url), fileId: undefined, name: hostname(normalizeUrl(url)) });
              onDone();
            }}
          >
            <input className="input" autoFocus placeholder={b.type === 'bookmark' ? 'Paste in https://…' : 'Paste in https://…'} value={url} onChange={(e) => setUrl(e.target.value)} />
            <button type="submit" className="btn btn-primary btn-block" style={{ marginTop: 10, width: 260, alignSelf: 'center' }}>
              {meta.linkLabel}
            </button>
            <div className="faint center small">Works with any {b.type === 'image' ? 'image' : b.type === 'video' ? 'YouTube, Vimeo, Loom or video file' : 'link'} from the web</div>
          </form>
        )}
      </div>
    </div>
  );
}

function MediaToolbar({ b, src, readOnly, extra }: { b: Block; src?: string; readOnly?: boolean; extra?: React.ReactNode }) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [replace, setReplace] = useState<HTMLElement | null>(null);
  if (readOnly) return null;
  const doDownload = async () => {
    if (b.props.fileId) {
      const f = await getFile(b.props.fileId);
      if (f) download(f.meta.name, f.blob);
    } else if (b.props.url) window.open(b.props.url, '_blank');
  };
  return (
    <div className="media-toolbar" contentEditable={false}>
      {extra}
      {b.type === 'image' && (
        <button title="Caption" onClick={() => updateProps(b.id, { caption: b.props.caption ?? '' , showCaption: true })}>
          <MessageSquareText size={14} />
        </button>
      )}
      {src && (
        <button title="Download" onClick={doDownload}>
          <Download size={14} />
        </button>
      )}
      <button title="More" onClick={(e) => setMenu(e.currentTarget)}>
        <MoreHorizontal size={14} />
      </button>
      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Replace', icon: <RefreshCw />, onClick: () => setReplace(menu) },
            ...(b.props.url ? [{ label: 'Copy link', icon: <LinkIcon />, onClick: () => navigator.clipboard.writeText(b.props.url!) }] : []),
            { label: 'Download', icon: <Download />, onClick: doDownload },
            ...(b.type === 'image' ? [{ label: 'View original', icon: <Maximize2 />, onClick: () => openLightbox(b) }] : []),
            { label: 'Delete', icon: <Trash2 />, danger: true, onClick: () => deleteBlocks([b.id]) },
          ]}
        />
      )}
      {replace && (
        <Popover anchor={replace} onClose={() => setReplace(null)} placement="bottom-end">
          <MediaSourcePicker b={b} onDone={() => setReplace(null)} />
        </Popover>
      )}
    </div>
  );
}

async function openLightbox(b: Block) {
  let src = b.props.url;
  if (b.props.fileId) {
    const f = await getFile(b.props.fileId);
    if (f) src = URL.createObjectURL(f.blob);
  }
  if (src) openModal({ type: 'lightbox', src, caption: b.props.caption });
}

function Resizable({ b, children, readOnly, minPct = 15 }: { b: Block; children: React.ReactNode; readOnly?: boolean; minPct?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState<number | null>(null);
  const width = w ?? b.props.width ?? 100;
  const start = (e: React.MouseEvent, side: 1 | -1) => {
    e.preventDefault();
    e.stopPropagation();
    const parent = ref.current!.parentElement!.getBoundingClientRect();
    const startX = e.clientX;
    const startW = width;
    const center = (b.props.align || 'center') === 'center';
    const move = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) * side * (center ? 2 : 1);
      setW(Math.max(minPct, Math.min(100, startW + (dx / parent.width) * 100)));
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setW((cur) => {
        if (cur !== null) updateProps(b.id, { width: Math.round(cur) });
        return null;
      });
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const align = b.props.align || 'center';
  return (
    <div className={'media-align align-' + align}>
      <div ref={ref} className="resizable" style={{ width: width + '%' }}>
        {children}
        {!readOnly && (
          <>
            <div className="resize-handle left" onMouseDown={(e) => start(e, -1)} />
            <div className="resize-handle right" onMouseDown={(e) => start(e, 1)} />
          </>
        )}
      </div>
    </div>
  );
}

function Caption({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  if (!b.props.caption && !b.props.showCaption) return null;
  return (
    <input
      className="media-caption"
      value={b.props.caption || ''}
      placeholder="Write a caption…"
      readOnly={readOnly}
      autoFocus={b.props.showCaption && !b.props.caption}
      onChange={(e) => updateProps(b.id, { caption: e.target.value }, { coalesce: 'cap:' + b.id })}
      onBlur={() => !b.props.caption && updateProps(b.id, { showCaption: false }, { history: false })}
    />
  );
}

function AlignButtons({ b }: { b: Block }) {
  return (
    <>
      <button title="Align left" onClick={() => updateProps(b.id, { align: 'left' })}>
        <AlignLeft size={14} />
      </button>
      <button title="Align center" onClick={() => updateProps(b.id, { align: 'center' })}>
        <AlignCenter size={14} />
      </button>
      <button title="Align right" onClick={() => updateProps(b.id, { align: 'right' })}>
        <AlignRight size={14} />
      </button>
    </>
  );
}

function ImageView({ b, src, readOnly }: { b: Block; src: string; readOnly?: boolean }) {
  const url = useResolvedSrc(src);
  return (
    <div className="media-block image-block">
      <Resizable b={b} readOnly={readOnly}>
        {url ? <img src={url} alt={b.props.caption || ''} draggable={false} onDoubleClick={() => openLightbox(b)} /> : <div className="media-loading" />}
        <MediaToolbar b={b} src={src} readOnly={readOnly} extra={<AlignButtons b={b} />} />
      </Resizable>
      <Caption b={b} readOnly={readOnly} />
    </div>
  );
}

function VideoView({ b, src, readOnly }: { b: Block; src: string; readOnly?: boolean }) {
  const url = useResolvedSrc(src);
  return (
    <div className="media-block">
      <Resizable b={b} readOnly={readOnly} minPct={30}>
        {isVideoHost(b.props.url) ? (
          <div className="embed-frame ratio-16x9">
            <iframe src={toEmbedUrl(b.props.url!)} allowFullScreen allow="autoplay; encrypted-media; picture-in-picture" title="video" />
          </div>
        ) : url ? (
          <video src={url} controls style={{ width: '100%', borderRadius: 4 }} />
        ) : null}
        <MediaToolbar b={b} src={src} readOnly={readOnly} />
      </Resizable>
      <Caption b={b} readOnly={readOnly} />
    </div>
  );
}

function AudioView({ b, src, readOnly }: { b: Block; src: string; readOnly?: boolean }) {
  const url = useResolvedSrc(src);
  return (
    <div className="media-block audio-block">
      {url && <audio src={url} controls style={{ width: '100%' }} />}
      <MediaToolbar b={b} src={src} readOnly={readOnly} />
    </div>
  );
}

function PdfView({ b, src, readOnly }: { b: Block; src: string; readOnly?: boolean }) {
  const url = useResolvedSrc(src);
  return (
    <div className="media-block pdf-block">
      <Resizable b={b} readOnly={readOnly} minPct={30}>
        {url && <iframe src={url} title={b.props.name || 'PDF'} className="pdf-frame" />}
        <MediaToolbar b={b} src={src} readOnly={readOnly} />
      </Resizable>
      <Caption b={b} readOnly={readOnly} />
    </div>
  );
}

function FileView({ b, src, readOnly }: { b: Block; src: string; readOnly?: boolean }) {
  const url = useResolvedSrc(src);
  return (
    <div className="media-block file-block">
      <a className="file-row" href={url} download={b.props.name} target={b.props.fileId ? undefined : '_blank'} rel="noreferrer" onClick={(e) => !url && e.preventDefault()}>
        <Paperclip size={16} />
        <span className="file-name">{b.props.name || hostname(b.props.url) || 'File'}</span>
        {b.props.size ? <span className="file-size">{formatBytes(b.props.size)}</span> : null}
      </a>
      <MediaToolbar b={b} src={src} readOnly={readOnly} />
    </div>
  );
}

function BookmarkView({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  const url = b.props.url!;
  return (
    <div className="media-block">
      <a className="bookmark" href={url} target="_blank" rel="noreferrer">
        <div className="bookmark-text">
          <div className="bookmark-title">{b.props.title || hostname(url)}</div>
          {b.props.description && <div className="bookmark-desc">{b.props.description}</div>}
          <div className="bookmark-url">
            {b.props.favicon && <img className="bookmark-favicon" src={b.props.favicon} alt="" />}
            <span className="bookmark-url-text">{url}</span>
          </div>
        </div>
      </a>
      <MediaToolbar b={b} readOnly={readOnly} />
    </div>
  );
}

function EmbedView({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  const url = toEmbedUrl(b.props.url!);
  const [h, setH] = useState<number | null>(null);
  const height = h ?? b.props.height ?? 400;
  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const y0 = e.clientY;
    const h0 = height;
    const move = (ev: MouseEvent) => setH(Math.max(120, h0 + ev.clientY - y0));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setH((cur) => {
        if (cur !== null) updateProps(b.id, { height: cur });
        return null;
      });
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  return (
    <div className="media-block embed-block">
      <Resizable b={b} readOnly={readOnly} minPct={30}>
        <iframe src={url} style={{ height }} title="embed" allowFullScreen sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation" />
        {!readOnly && <div className="resize-handle bottom" onMouseDown={startResize} />}
        <MediaToolbar b={b} readOnly={readOnly} />
      </Resizable>
      <Caption b={b} readOnly={readOnly} />
    </div>
  );
}
