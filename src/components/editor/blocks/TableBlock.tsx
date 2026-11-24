import { useState } from 'react';
import { Plus, MoreHorizontal, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Trash2, Rows3, Columns3 } from 'lucide-react';
import type { Block } from '../../../lib/types';
import { getBlock, updateProps } from '../../../lib/store';
import { cx, sanitizeHtml } from '../../../lib/utils';
import { Menu } from '../../ui/Menu';
import { setCaret } from '../caret';

function rowsOf(b: Block) {
  return b.props.rows && b.props.rows.length ? b.props.rows : [['', ''], ['', '']];
}

export function TableBlock({ b, readOnly }: { b: Block; readOnly?: boolean }) {
  const rows = rowsOf(b);
  const cols = Math.max(...rows.map((r) => r.length));
  const [focus, setFocus] = useState<[number, number] | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const widths = b.props.colWidths || [];

  const write = (next: string[][], extra: any = {}) => updateProps(b.id, { rows: next, ...extra });
  const setCell = (r: number, c: number, html: string) => {
    const cur = rowsOf(getBlock(b.id)!);
    const next = cur.map((row) => [...row]);
    while (next[r].length < cols) next[r].push('');
    next[r][c] = html;
    updateProps(b.id, { rows: next }, { coalesce: 'cell:' + b.id + r + c });
  };
  const addRow = (at = rows.length) => write([...rows.slice(0, at), Array(cols).fill(''), ...rows.slice(at)]);
  const addCol = (at = cols) => write(rows.map((r) => [...r.slice(0, at), '', ...r.slice(at)]), { colWidths: widths.length ? [...widths.slice(0, at), 120, ...widths.slice(at)] : undefined });
  const delRow = (r: number) => rows.length > 1 && write(rows.filter((_, i) => i !== r));
  const delCol = (c: number) => cols > 1 && write(rows.map((r) => r.filter((_, i) => i !== c)), { colWidths: widths.length ? widths.filter((_, i) => i !== c) : undefined });

  const focusCell = (r: number, c: number) => {
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-cell="${b.id}:${r}:${c}"]`);
      if (el) setCaret(el, 'end');
    });
  };

  const startColResize = (e: React.MouseEvent, c: number) => {
    e.preventDefault();
    const th = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    const x0 = e.clientX;
    const w0 = th.width;
    const move = (ev: MouseEvent) => {
      const ws = [...(getBlock(b.id)!.props.colWidths || Array(cols).fill(120))];
      while (ws.length < cols) ws.push(120);
      ws[c] = Math.max(60, w0 + ev.clientX - x0);
      updateProps(b.id, { colWidths: ws }, { coalesce: 'colw:' + b.id });
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <div className="simple-table-wrap" contentEditable={false}>
      <div className="simple-table-scroll">
        <table className={cx('simple-table', b.props.headerRow && 'header-row', b.props.headerCol && 'header-col')}>
          <colgroup>
            {Array.from({ length: cols }).map((_, c) => (
              <col key={c} style={{ width: widths[c] || 120 }} />
            ))}
          </colgroup>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {Array.from({ length: cols }).map((_, c) => (
                  <td key={c} className={cx(focus && focus[0] === r && focus[1] === c && 'focused')}>
                    <Cell
                      blockId={b.id}
                      r={r}
                      c={c}
                      html={row[c] || ''}
                      readOnly={readOnly}
                      onFocus={() => setFocus([r, c])}
                      onChange={(h) => setCell(r, c, h)}
                      onKey={(e) => {
                        if (e.key === 'Tab') {
                          e.preventDefault();
                          let nr = r, nc = c + (e.shiftKey ? -1 : 1);
                          if (nc >= cols) { nc = 0; nr++; }
                          if (nc < 0) { nc = cols - 1; nr--; }
                          if (nr >= rows.length) { addRow(); }
                          if (nr >= 0) focusCell(nr, nc);
                        } else if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (r + 1 >= rows.length) addRow();
                          focusCell(r + 1, c);
                        } else if (e.key === 'ArrowUp' && r > 0) {
                          e.preventDefault();
                          focusCell(r - 1, c);
                        } else if (e.key === 'ArrowDown' && r + 1 < rows.length) {
                          e.preventDefault();
                          focusCell(r + 1, c);
                        }
                      }}
                    />
                    {r === 0 && !readOnly && <div className="col-resize" onMouseDown={(e) => startColResize(e, c)} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!readOnly && (
          <>
            <button className="table-add-col" title="Add column" onClick={() => addCol()}>
              <Plus size={14} />
            </button>
            <button className="table-add-row" title="Add row" onClick={() => addRow()}>
              <Plus size={14} />
            </button>
          </>
        )}
      </div>
      {!readOnly && (
        <button className="table-options icon-btn sm" title="Table options" onClick={(e) => setMenu(e.currentTarget)}>
          <MoreHorizontal size={14} />
        </button>
      )}
      {menu && (
        <Menu
          anchor={menu}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Header row', icon: <Rows3 />, checked: !!b.props.headerRow, onClick: () => updateProps(b.id, { headerRow: !b.props.headerRow }) },
            { label: 'Header column', icon: <Columns3 />, checked: !!b.props.headerCol, onClick: () => updateProps(b.id, { headerCol: !b.props.headerCol }) },
            { divider: true, label: '' },
            ...(focus
              ? [
                  { label: 'Insert row above', icon: <ArrowUp />, onClick: () => addRow(focus[0]) },
                  { label: 'Insert row below', icon: <ArrowDown />, onClick: () => addRow(focus[0] + 1) },
                  { label: 'Insert column left', icon: <ArrowLeft />, onClick: () => addCol(focus[1]) },
                  { label: 'Insert column right', icon: <ArrowRight />, onClick: () => addCol(focus[1] + 1) },
                  { label: 'Delete row', icon: <Trash2 />, danger: true, onClick: () => delRow(focus[0]) },
                  { label: 'Delete column', icon: <Trash2 />, danger: true, onClick: () => delCol(focus[1]) },
                ]
              : [{ label: 'Click a cell for row/column options', disabled: true }]),
          ]}
        />
      )}
    </div>
  );
}

function Cell({ blockId, r, c, html, readOnly, onChange, onFocus, onKey }: { blockId: string; r: number; c: number; html: string; readOnly?: boolean; onChange: (h: string) => void; onFocus: () => void; onKey: (e: React.KeyboardEvent) => void }) {
  return (
    <div
      className="cell-edit"
      contentEditable={!readOnly}
      suppressContentEditableWarning
      data-cell={`${blockId}:${r}:${c}`}
      ref={(el) => {
        if (el && document.activeElement !== el && el.innerHTML !== html) el.innerHTML = html;
      }}
      onFocus={onFocus}
      onKeyDown={onKey}
      onInput={(e) => onChange((e.currentTarget as HTMLElement).innerHTML === '<br>' ? '' : (e.currentTarget as HTMLElement).innerHTML)}
      onPaste={(e) => {
        e.preventDefault();
        const h = e.clipboardData.getData('text/html');
        if (h) document.execCommand('insertHTML', false, sanitizeHtml(h));
        else document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
      }}
    />
  );
}
