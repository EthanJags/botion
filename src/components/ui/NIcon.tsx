import { NICONS } from './nicons';

/** A Notion UI icon by name (e.g. "homeFill", "sidebarLeft"); fills with currentColor. */
export function NIcon({ name, size = 20, className, style }: { name: string; size?: number; className?: string; style?: React.CSSProperties }) {
  const ic = NICONS[name];
  if (!ic) return null;
  return (
    <svg viewBox={ic.v} width={size} height={size} className={className} style={{ fill: 'currentColor', flexShrink: 0, display: 'block', ...style }} aria-hidden>
      {ic.p.map((d, i) => (
        <path key={i} d={d} fillRule={ic.e ? 'evenodd' : undefined} clipRule={ic.e ? 'evenodd' : undefined} />
      ))}
    </svg>
  );
}
