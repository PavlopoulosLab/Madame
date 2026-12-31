// An "i" beside a text: the longer explanation opens on hover, on keyboard focus and on a tap, so that touch screens get it too.
// Results, warnings and what the reader must do stay in the text itself. The popup stays in the page while it is closed,
// because the caption of a saved figure is read from there.
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export function Hint({ children, label = 'More about this' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState<false | 'hover' | 'pinned'>(false);
  const box = useRef<HTMLSpanElement>(null), pop = useRef<HTMLSpanElement>(null), wait = useRef(0), id = useId();
  const later = (next: false | 'hover', ms: number) => {
    clearTimeout(wait.current);
    wait.current = window.setTimeout(() => setOpen((now) => (now === 'pinned' ? now : next)), ms);
  };
  useEffect(() => () => clearTimeout(wait.current), []);
  // under the button, or above it where there is no room, and always inside the window
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const b = box.current?.firstElementChild?.getBoundingClientRect(), p = pop.current;
      if (!b || !p) return;
      const below = b.bottom + 8, above = b.top - p.offsetHeight - 8;
      p.style.left = `${Math.max(12, Math.min(b.left - 16, document.documentElement.clientWidth - p.offsetWidth - 12))}px`;
      p.style.top = `${below + p.offsetHeight > window.innerHeight - 8 && above > 8 ? above : below}px`;
    };
    place();
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        e.stopPropagation(); // only the popup closes, not the drawer or the full-screen figure around it
        if (pop.current?.contains(document.activeElement)) box.current?.querySelector('button')?.focus();
      } else if (box.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    window.addEventListener('scroll', place, { passive: true, capture: true });
    window.addEventListener('resize', place);
    document.addEventListener('keydown', close, true);
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
      document.removeEventListener('keydown', close, true);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, [open]);
  return (
    <span className="hint" ref={box} onPointerEnter={(e) => e.pointerType === 'mouse' && later('hover', 120)} onPointerLeave={(e) => e.pointerType === 'mouse' && later(false, 220)}>
      <button type="button" className="hint-btn" aria-label={label} aria-expanded={!!open} aria-controls={id}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setOpen((now) => now || 'hover'); }}
        onClick={() => { clearTimeout(wait.current); setOpen(open === 'pinned' ? false : 'pinned'); }}>
        <svg viewBox="0 0 16 16" aria-hidden><path d="M6 6.4a2 2 0 1 1 2.9 1.8c-.6.3-.9.7-.9 1.3M8 11.6v.1" /></svg>
      </button>
      <span className="hint-pop" id={id} ref={pop} role="note" hidden={!open}>{children}</span>
    </span>
  );
}
