import { useRef, Fragment } from 'react';
import type { Block } from '../../../lib/types';
import { useStore, transact } from '../../../lib/store';
import { BlockView } from '../BlockView';

export function ColumnList({ b, depth, readOnly }: { b: Block; depth: number; readOnly?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const blocks = useStore((s) => s.blocks);
  const cols = b.children.map((id) => blocks[id]).filter(Boolean);
  const total = cols.reduce((a, c) => a + (c.props.ratio || 1 / cols.length), 0) || 1;

  const startResize = (e: React.MouseEvent, i: number) => {
    e.preventDefault();
    const rect = ref.current!.getBoundingClientRect();
    const x0 = e.clientX;
    const a = cols[i];
    const c2 = cols[i + 1];
    const ra = (a.props.ratio || 1 / cols.length) / total;
    const rb = (c2.props.ratio || 1 / cols.length) / total;
    let first = true;
    const move = (ev: MouseEvent) => {
      const d = (ev.clientX - x0) / rect.width;
      const na = Math.max(0.1, Math.min(ra + rb - 0.1, ra + d));
      const nb = ra + rb - na;
      transact(
        (tx) => {
          tx.setProps(a.id, { ratio: na });
          tx.setProps(c2.id, { ratio: nb });
        },
        { coalesce: first ? undefined : 'colresize:' + b.id },
      );
      first = false;
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      document.body.style.cursor = '';
    };
    document.body.style.cursor = 'col-resize';
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <div className="column-list" ref={ref}>
      {cols.map((c, i) => (
        <Fragment key={c.id}>
          <div className="column" style={{ flexGrow: (c.props.ratio || 1 / cols.length) / total, flexBasis: 0 }}>
            <BlockView id={c.id} number={0} depth={depth} readOnly={readOnly} />
          </div>
          {i < cols.length - 1 && <div className="column-gap" onMouseDown={(e) => !readOnly && startResize(e, i)} />}
        </Fragment>
      ))}
    </div>
  );
}
