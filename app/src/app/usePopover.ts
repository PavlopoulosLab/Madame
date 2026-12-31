import { useEffect, useRef, useState } from 'react';

/** A panel under a button: opening it moves the focus inside; Escape, a click or the focus outside closes it. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    [...(box.current?.querySelectorAll<HTMLElement>('[data-panel] button') ?? [])].find((b) => b.offsetParent)?.focus(); // some are for phones only
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const resized = () => { if (!button.current?.offsetParent) setOpen(false); }; // wider window: the button is gone
    window.addEventListener('resize', resized);
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => { window.removeEventListener('resize', resized); document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside); };
  }, [open]);
  return { open, setOpen, box, button };
}
