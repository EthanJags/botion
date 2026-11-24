import {
  AlignLeft,
  ArrowUpRight,
  AtSign,
  Calendar,
  ChartGantt,
  CircleChevronDown,
  CircleUser,
  Clock,
  Fingerprint,
  Hash,
  LayoutGrid,
  Link,
  List,
  Loader,
  Paperclip,
  Phone,
  Sigma,
  SquareCheck,
  SquareKanban,
  Table2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { PropType, ViewType } from '../../lib/types';

function TitleGlyph({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden>
      <text x="0" y="12.5" fontSize="12" fontWeight="600" fontFamily="ui-sans-serif, -apple-system, sans-serif">
        Aa
      </text>
    </svg>
  );
}

const PROP_ICONS: Record<PropType, LucideIcon | null> = {
  title: null,
  text: AlignLeft,
  number: Hash,
  select: CircleChevronDown,
  multi_select: List,
  status: Loader,
  date: Calendar,
  person: Users,
  files: Paperclip,
  checkbox: SquareCheck,
  url: Link,
  email: AtSign,
  phone: Phone,
  formula: Sigma,
  relation: ArrowUpRight,
  created_time: Clock,
  last_edited_time: Clock,
  created_by: CircleUser,
  unique_id: Fingerprint,
};

export function PropIcon({ type, size = 14, className = 'db-prop-icon' }: { type: PropType; size?: number; className?: string }) {
  const I = PROP_ICONS[type];
  if (!I) return <TitleGlyph size={size} className={className} />;
  return <I size={size} strokeWidth={1.8} className={className} />;
}

const VIEW_ICONS: Record<ViewType, LucideIcon> = {
  table: Table2,
  board: SquareKanban,
  list: List,
  gallery: LayoutGrid,
  calendar: Calendar,
  timeline: ChartGantt,
};

export function ViewIcon({ type, size = 14, className }: { type: ViewType; size?: number; className?: string }) {
  const I = VIEW_ICONS[type];
  return <I size={size} strokeWidth={1.8} className={className} />;
}

/** Order of property types in the type picker, grouped like Notion. */
export const PROP_TYPE_GROUPS: { label: string; types: PropType[] }[] = [
  {
    label: 'Basic',
    types: ['text', 'number', 'select', 'multi_select', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone'],
  },
  { label: 'Advanced', types: ['formula', 'relation', 'created_time', 'last_edited_time', 'created_by', 'unique_id'] },
];
