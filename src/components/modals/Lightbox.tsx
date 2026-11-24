import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react';
import { closeModal } from '../../lib/store';
import { useResolvedSrc } from '../../lib/files';
import { download } from '../../lib/utils';

export function Lightbox({ src, caption }: { src: string; caption?: string }) {
  const url = useResolvedSrc(src);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        closeModal();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  const doDownload = async () => {
    if (!url) return;
    const name = (caption || src.split('/').pop()?.split('?')[0] || 'image').replace(/[^\w.\- ]+/g, '_');
    try {
      const blob = await (await fetch(url)).blob();
      const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      download(/\.\w{2,4}$/.test(name) || !ext ? name : `${name}.${ext}`, blob);
    } catch {
      window.open(url, '_blank', 'noopener');
    }
  };

  return createPortal(
    <div className="lightbox" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div className="lightbox-bar" onMouseDown={(e) => e.stopPropagation()}>
        <span className="lightbox-caption ellipsis">{caption}</span>
        <button className="lightbox-btn" onClick={() => setZoom((z) => !z)} title={zoom ? 'Zoom out' : 'Zoom in'}>
          {zoom ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
        </button>
        {url && /^https?:/.test(url) && (
          <a className="lightbox-btn" href={url} target="_blank" rel="noopener noreferrer" title="Open original">
            <ExternalLink size={18} />
          </a>
        )}
        <button className="lightbox-btn" onClick={doDownload} title="Download">
          <Download size={18} />
        </button>
        <button className="lightbox-btn" onClick={closeModal} title="Close (Esc)">
          <X size={20} />
        </button>
      </div>
      <div className={'lightbox-stage' + (zoom ? ' zoomed' : '')} onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
        {url && <img src={url} alt={caption || ''} className="lightbox-img" onClick={() => setZoom((z) => !z)} draggable={false} />}
      </div>
    </div>,
    document.body,
  );
}
