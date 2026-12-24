// The sections of the open page, read from the first heading of each card after rendering, so that every page gets a
// contents list (in the rail, or as a menu on phones) without listing its sections by hand.
import { useEffect, useState, type RefObject } from 'react';

export interface Sections { items: { el: HTMLElement; label: string }[]; current: number; jump: (i: number) => void }
const MIN_SECTIONS = 3;

export function useSections(body: RefObject<HTMLElement | null>, tab: string): Sections {
  const [items, setItems] = useState<Sections['items']>([]);
  const [current, setCurrent] = useState(0);
  // again whenever the page re-renders its cards
  useEffect(() => {
    const root = body.current;
    if (!root) { setItems([]); return; }
    let raf = 0;
    const scan = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next: Sections['items'] = [];
        for (const card of Array.from(root.children) as HTMLElement[]) {
          if (!card.classList.contains('card')) continue;
          // a card is one section, unless parts of it are marked as sections of their own
          for (const el of [card, ...card.querySelectorAll<HTMLElement>('[data-section]')]) {
            const label = el.querySelector('h2')?.textContent?.replace(/\s+/g, ' ').trim();
            if (label) next.push({ el, label });
          }
        }
        setItems((old) => (old.length === next.length && old.every((o, i) => o.el === next[i].el && o.label === next[i].label) ? old : next));
      });
    };
    scan();
    const mo = new MutationObserver((records) => {
      if (records.some((r) => r.target === root || (r.target instanceof Element ? r.target : r.target.parentElement)?.closest('h2') ||
        [...r.addedNodes, ...r.removedNodes].some((n) => n instanceof Element && (n.matches('h2') || n.querySelector('h2'))))) scan();
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, [body, tab]);

  // the section nearest the top of the screen
  useEffect(() => {
    if (items.length < MIN_SECTIONS) return;
    const onScroll = () => {
      const top = (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hdr-vis')) || 0) + 90;
      let k = 0;
      items.forEach((it, i) => { if (it.el.getBoundingClientRect().top <= top) k = i; });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) k = items.length - 1;
      setCurrent(k);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [items]);

  const jump = (i: number) => {
    const el = items[i].el;
    el.scrollIntoView({ block: 'start' });
    el.tabIndex = -1;
    el.focus({ preventScroll: true });
  };
  return { items: items.length >= MIN_SECTIONS ? items : [], current, jump };
}
