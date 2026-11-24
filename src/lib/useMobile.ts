import { useEffect, useState } from 'react';

const QUERY = '(max-width: 768px) and (pointer: coarse)';
const mq = typeof window !== 'undefined' ? window.matchMedia(QUERY) : null;

export const isMobile = () => !!mq?.matches;

/** true on phone-sized screens (≤768px wide) */
export function useIsMobile() {
  const [m, setM] = useState(isMobile);
  useEffect(() => {
    if (!mq) return;
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

/** Height the on-screen keyboard currently covers (0 when hidden). */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const on = () => setInset(Math.max(0, window.innerHeight - vv.height - vv.offsetTop));
    vv.addEventListener('resize', on);
    vv.addEventListener('scroll', on);
    on();
    return () => {
      vv.removeEventListener('resize', on);
      vv.removeEventListener('scroll', on);
    };
  }, []);
  return inset;
}
