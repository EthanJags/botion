import { createContext, useContext } from 'react';
import type { Block, DbView, ID } from '../../lib/types';
import type { QueryCtx } from '../../lib/dbquery';

export interface DbUi {
  db: Block;
  view: DbView;
  ctx: QueryCtx;
  /** create a filter on a property and open its editor */
  addFilter: (propId: ID) => void;
  /** add / replace a sort */
  addSort: (propId: ID, dir: 'asc' | 'desc') => void;
  /** create a row in this view (applying filter defaults) and optionally open it */
  newRow: (opts?: { values?: Record<ID, any>; open?: boolean; afterId?: ID; index?: number }) => ID;
}

export const DbUiContext = createContext<DbUi | null>(null);
export const useDbUi = () => useContext(DbUiContext);

export interface ViewProps {
  db: Block;
  view: DbView;
  rows: Block[];
  ctx: QueryCtx;
  inline: boolean;
}
