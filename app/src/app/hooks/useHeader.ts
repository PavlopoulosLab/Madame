import { useEffect, useLayoutEffect, useRef } from 'react';
import { onResize, setVar } from '../../ui/onResize';

/** Publishes the height of the header (--hdr) and of the part that stays in view while scrolling, the path of steps
 * (--hdr-vis), for everything that sticks below it. */
export function useHeader() {
  const header = useRef<HTMLElement>(null);
  const measure = () => {
    const h = header.current, root = document.documentElement;
    if (!h) return;
    setVar(root, '--hdr', `${h.offsetHeight}px`);
    setVar(root, '--hdr-vis', `${h.querySelector<HTMLElement>('.path')?.offsetHeight ?? 0}px`);
  };
  useLayoutEffect(measure); // a page with another header is right from its first frame
  useEffect(() => (header.current ? onResize(header.current, measure) : undefined), []);
  return header;
}
