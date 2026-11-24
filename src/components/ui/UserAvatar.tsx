import { useStore } from '../../lib/store';

/** True when an avatar value is an image (data: or http URL) rather than an emoji/letter. */
export const isImageAvatar = (a?: string) => !!a && /^(data:|https?:|blob:|\/)/.test(a);

/** The current user's avatar: their photo when there is one, otherwise the emoji or first initial. */
export function UserAvatar({ size = 20, className }: { size?: number; className?: string }) {
  const user = useStore((s) => s.user);
  const a = user.avatar;
  if (isImageAvatar(a)) {
    return <img className={'user-avatar' + (className ? ' ' + className : '')} src={a} alt="" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />;
  }
  const text = a || (user.name || 'U').charAt(0).toUpperCase();
  return (
    <span className={'user-avatar emoji' + (className ? ' ' + className : '')} style={{ width: size, height: size, fontSize: size * 0.68, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      {text}
    </span>
  );
}
