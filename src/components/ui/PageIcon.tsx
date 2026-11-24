import { FileText, File, Table2, Home } from 'lucide-react';
import { useResolvedSrc } from '../../lib/files';
import type { Block } from '../../lib/types';
import { plainText } from '../../lib/utils';

export function IconView({ icon, size = 18, fallback }: { icon?: string; size?: number; fallback?: React.ReactNode }) {
  const isImg = !!icon && (icon.startsWith('file:') || /^(https?:|data:|blob:)/.test(icon));
  const src = useResolvedSrc(isImg ? icon : undefined);
  if (!icon) return <>{fallback}</>;
  if (isImg) return src ? <img src={src} className="icon-img" style={{ width: size, height: size }} alt="" /> : <span style={{ width: size, height: size, display: 'inline-block' }} />;
  return (
    <span className="emoji" style={{ fontSize: size * 0.95, lineHeight: 1 }}>
      {icon}
    </span>
  );
}

/** Icon for a page: its emoji/image, or a default page / database glyph */
export function PageIcon({ page, size = 18 }: { page?: Block; size?: number }) {
  if (page === undefined) return <FileText size={size} strokeWidth={1.6} className="default-icon" />;
  const hasContent = page.children.length > 0 || plainText(page.text).length > 0;
  const fallback =
    page.type === 'database' ? (
      <Table2 size={size * 0.95} strokeWidth={1.6} className="default-icon" />
    ) : hasContent ? (
      <FileText size={size * 0.95} strokeWidth={1.6} className="default-icon" />
    ) : (
      <File size={size * 0.95} strokeWidth={1.6} className="default-icon" />
    );
  return <IconView icon={page.props.icon} size={size} fallback={fallback} />;
}

export function HomeIcon({ size = 18 }) {
  return <Home size={size} strokeWidth={1.7} />;
}
