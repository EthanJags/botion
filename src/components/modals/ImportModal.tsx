import { useRef, useState, type ReactNode } from 'react';
import { importNotionSnapshot } from '../../lib/notionSnapshot';
import { Check, AlertCircle, FileText, FileCode2, Sheet, Image as ImageIcon, FolderOpen, Loader2, UploadCloud, X, Hash } from 'lucide-react';
import { closeModal, getBlock, navigate, pageTitle, toast } from '../../lib/store';
import { importFiles, type ImportProgress } from '../../lib/importers';
import { Modal } from '../ui/Popover';
import './history-import.css';

interface Source {
  key: string;
  label: string;
  sub: string;
  icon: ReactNode;
  color: string;
  accept: string;
  folder?: boolean;
}

const SOURCES: Source[] = [
  { key: 'md', label: 'Text & Markdown', sub: '.md, .txt, Notion .zip', icon: <Hash size={22} />, color: '#37352f', accept: '.md,.markdown,.txt,.zip,text/markdown,text/plain,application/zip' },
  { key: 'html', label: 'HTML', sub: '.html', icon: <FileCode2 size={22} />, color: '#e34f26', accept: '.html,.htm,text/html' },
  { key: 'csv', label: 'CSV', sub: '.csv, .tsv', icon: <Sheet size={22} />, color: '#0f9d58', accept: '.csv,.tsv,text/csv,text/tab-separated-values' },
  { key: 'media', label: 'Files & media', sub: 'Images, PDFs, video…', icon: <ImageIcon size={22} />, color: '#2383e2', accept: '*/*' },
  { key: 'folder', label: 'Folder', sub: 'Markdown folder', icon: <FolderOpen size={22} />, color: '#cb912f', accept: '*/*', folder: true },
];

function pick(accept: string, folder = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (folder) {
      input.setAttribute('webkitdirectory', '');
      input.setAttribute('directory', '');
    } else input.accept = accept;
    input.onchange = () => resolve(Array.from(input.files || []));
    input.click();
  });
}

/** Read dropped items, recursing into folders (keeps relative paths for nesting). */
async function filesFromDrop(dt: DataTransfer): Promise<File[]> {
  const items = Array.from(dt.items || []);
  const entries = items.map((i) => (i as any).webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length || !entries.some((e: any) => e.isDirectory)) return Array.from(dt.files);
  const out: File[] = [];
  const walk = async (entry: any, path: string): Promise<void> => {
    if (entry.isFile) {
      const file: File = await new Promise((res, rej) => entry.file(res, rej));
      const rel = path + file.name;
      try {
        Object.defineProperty(file, 'webkitRelativePath', { value: rel });
      } catch {
        /* ignore */
      }
      out.push(file);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const all: any[] = [];
      for (;;) {
        const batch: any[] = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        all.push(...batch);
      }
      for (const e of all) await walk(e, path + entry.name + '/');
    }
  };
  for (const e of entries) await walk(e, '');
  return out;
}

export function ImportModal({ parent }: { parent?: string | null }) {
  const [drag, setDrag] = useState(false);
  const [items, setItems] = useState<ImportProgress[] | null>(null);
  const [running, setRunning] = useState(false);
  const [snapMsg, setSnapMsg] = useState('');
  const depth = useRef(0);

  const run = async (files: File[]) => {
    if (!files.length || running) return;
    setRunning(true);
    try {
      const ids = await importFiles(files, parent ?? null, setItems);
      const n = ids.length;
      if (n === 0) {
        toast('Nothing was imported');
        setRunning(false);
        return;
      }
      toast(n === 1 ? `Imported "${pageTitle(getBlock(ids[0]))}"` : `Imported ${n} pages`);
      closeModal();
      if (n === 1) navigate(ids[0]);
    } catch (e) {
      toast('Import failed: ' + (e instanceof Error ? e.message : String(e)));
      setRunning(false);
    }
  };

  const done = items?.filter((i) => i.status === 'done' || i.status === 'error').length ?? 0;

  return (
    <Modal onClose={() => !running && closeModal()} className="import-modal" width={560}>
      <div className="im-head">
        <div className="im-title">Import</div>
        <div className="grow" />
        <button className="icon-btn sm" onClick={() => !running && closeModal()} title="Close">
          <X size={16} />
        </button>
      </div>
      <div className="im-body">
        {!items && (
          <>
            <div className="im-grid">
              {SOURCES.map((s) => (
                <button key={s.key} className="im-tile" onClick={async () => run(await pick(s.accept, s.folder))}>
                  <span className="im-tile-icon" style={{ color: s.color }}>
                    {s.icon}
                  </span>
                  <span className="im-tile-text">
                    <span className="im-tile-label">{s.label}</span>
                    <span className="im-tile-sub">{s.sub}</span>
                  </span>
                </button>
              ))}
            </div>
            <div
              className={'im-drop' + (drag ? ' drag' : '')}
              onDragEnter={(e) => {
                e.preventDefault();
                depth.current++;
                setDrag(true);
              }}
              onDragOver={(e) => e.preventDefault()}
              onDragLeave={() => {
                depth.current = Math.max(0, depth.current - 1);
                if (!depth.current) setDrag(false);
              }}
              onDrop={async (e) => {
                e.preventDefault();
                depth.current = 0;
                setDrag(false);
                run(await filesFromDrop(e.dataTransfer));
              }}
              onClick={async () => run(await pick('*/*'))}
            >
              <UploadCloud size={30} strokeWidth={1.5} />
              <div className="im-drop-title">Drop files here</div>
              <div className="im-drop-sub">Notion export .zip, Markdown, text, HTML, CSV, images, PDFs and other files. Drop a folder or .zip to keep its structure.</div>
            </div>
            <button
              className="btn"
              style={{ marginTop: 10, width: '100%' }}
              disabled={running}
              onClick={async () => {
                setRunning(true);
                try {
                  const r = await importNotionSnapshot('/__snapshot/', (msg, d, t) => setSnapMsg(t ? `${msg} ${d}/${t}` : msg));
                  toast(`Imported Notion workspace: ${r.blocks} blocks, ${r.files} files` + (r.failedFiles.length ? ` (${r.failedFiles.length} files failed)` : ''));
                  closeModal();
                } catch (e) {
                  toast('Snapshot import failed: ' + (e instanceof Error ? e.message : String(e)));
                  setRunning(false);
                  setSnapMsg('');
                }
              }}
            >
              {snapMsg || 'Import full Notion workspace snapshot'}
            </button>
            <div className="im-note">
              <FileText size={13} /> Each file becomes a page. CSV files become databases.
            </div>
          </>
        )}
        {items && (
          <div className="im-progress">
            <div className="im-progress-head">
              {running && done < items.length ? (
                <>
                  <Loader2 size={15} className="im-spin" /> Importing {done} of {items.length}…
                </>
              ) : (
                <>Finished importing</>
              )}
            </div>
            <div className="im-bar">
              <div className="im-bar-fill" style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} />
            </div>
            <div className="im-list">
              {items.map((it, i) => (
                <div key={i} className={'im-item ' + it.status} title={it.error}>
                  <span className="im-item-icon">
                    {it.status === 'done' ? (
                      <Check size={14} />
                    ) : it.status === 'error' ? (
                      <AlertCircle size={14} />
                    ) : it.status === 'importing' ? (
                      <Loader2 size={14} className="im-spin" />
                    ) : (
                      <span className="im-dot" />
                    )}
                  </span>
                  <span className="ellipsis">{it.name}</span>
                  {it.error && <span className="im-err ellipsis">{it.error}</span>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
