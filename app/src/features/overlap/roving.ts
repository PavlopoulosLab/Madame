// One tab stop for the marks of a chart; the arrow keys move between them, Enter and Space choose (WAI-ARIA roving tabindex).
import { useRef, useState, type KeyboardEvent } from 'react';
import { hideTip, showTip } from '../../ui';
import './roving.css';

export function useRoving<T extends SVGElement>(count: number, selector: string, axis: 'x' | 'y') {
  const box = useRef<T>(null), [at, setAt] = useState(0), now = Math.max(0, Math.min(at, count - 1));
  const mark = (i: number, choose: (add: boolean) => void, tip: () => string) => ({
    role: 'button', tabIndex: i === now ? 0 : -1,
    onClick: (e: React.MouseEvent) => { setAt(i); choose(e.shiftKey || e.metaKey || e.ctrlKey); },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(e.shiftKey || e.metaKey || e.ctrlKey); return; }
      const to = { [axis === 'x' ? 'ArrowRight' : 'ArrowDown']: i + 1, [axis === 'x' ? 'ArrowLeft' : 'ArrowUp']: i - 1, Home: 0, End: count - 1 }[e.key];
      if (to === undefined || to < 0 || to >= count) return;
      e.preventDefault(); setAt(to);
      box.current?.querySelectorAll<SVGElement>(selector)[to]?.focus();
    },
    onMouseMove: (e: React.MouseEvent) => showTip(e, tip()), onMouseLeave: hideTip, onBlur: hideTip,
    onFocus: (e: React.FocusEvent<SVGElement>) => { if (!e.currentTarget.matches(':focus-visible')) return; const r = e.currentTarget.getBoundingClientRect(); showTip(axis === 'x' ? { clientX: r.right - 8, clientY: r.top + 30 } : { clientX: r.left + r.width / 2, clientY: r.bottom - 8 }, tip()); },
  });
  return { box, mark };
}
