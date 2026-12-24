import { useEffect, useRef } from 'react';

/** Publishes the height of the header (--hdr) and of the part that stays in view while scrolling, the path of steps
 * (--hdr-vis), for everything that sticks below it. */
export function useHeader() {
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const h = header.current, root = document.documentElement;
    if (!h) return;
    const measure = () => {
      root.style.setProperty('--hdr', `${h.offsetHeight}px`);
      root.style.setProperty('--hdr-vis', `${h.querySelector<HTMLElement>('.path')?.offsetHeight ?? 0}px`);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(h);
    return () => ro.disconnect();
  }, []);
  return header;
}
