// One row at the top of each page: the page's views (e.g. Composition | Krona) on the left, and on long pages a
// contents list that jumps to each card and highlights the one in view. The contents are read from the cards'
// first headings after rendering, so every page gets them without listing its sections by hand.
import { useEffect, useState, type RefObject } from 'react';
import { navigateTabs } from '../ui/controls';
import { viewsOf, type TabId } from './navigation';

const VIEW_LABEL: Partial<Record<TabId, string>> = {
  composition: 'Bars, heatmap & hierarchy', krona: 'Krona sunburst', core: 'Core microbiome', patterns: 'Pattern search',
  differential: 'Results', heattree: 'Heat tree & cladogram',
};
const MIN_SECTIONS = 3;

export default function PageNav({ tab, goto, body }: { tab: TabId; goto: (t: TabId) => void; body: RefObject<HTMLElement | null> }) {
  const views = viewsOf(tab);
  const showViews = views.length > 1 && views[0].id !== 'data'; // Load has its own source switch
  const [items, setItems] = useState<{ el: HTMLElement; label: string }[]>([]);
  const [current, setCurrent] = useState(0);

  // collect the first heading of every top-level card, again whenever the page re-renders its cards
  useEffect(() => {
    const root = body.current;
    if (!root) return;
    let raf = 0;
    const scan = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next: { el: HTMLElement; label: string }[] = [];
        for (const card of Array.from(root.children) as HTMLElement[]) {
          if (!card.classList.contains('card')) continue;
          const h = card.querySelector('h2');
          const label = h?.textContent?.replace(/\s+/g, ' ').trim();
          if (label) next.push({ el: card, label });
        }
        setItems((old) => (old.length === next.length && old.every((o, i) => o.el === next[i].el && o.label === next[i].label) ? old : next));
      });
    };
    scan();
    const mo = new MutationObserver(records => {
      if (records.some(r => r.target === root || (r.target instanceof Element ? r.target : r.target.parentElement)?.closest('h2') ||
        [...r.addedNodes, ...r.removedNodes].some(n => n instanceof Element && (n.matches('h2') || n.querySelector('h2'))))) scan();
    });
    mo.observe(root, { childList: true, subtree: true, characterData: true });
    return () => { mo.disconnect(); cancelAnimationFrame(raf); };
  }, [body, tab]);

  // highlight the card nearest the top of the viewport
  useEffect(() => {
    if (items.length < MIN_SECTIONS) return;
    const onScroll = () => {
      const top = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hdr-vis')) + 70 || 200;
      let k = 0;
      items.forEach((it, i) => { if (it.el.getBoundingClientRect().top <= top) k = i; });
      setCurrent(k);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [items]);

  const showContents = items.length >= MIN_SECTIONS;
  if (!showViews && !showContents) return null;
  return (
    <nav className="pagenav" aria-label="On this page">
      {showViews && (
        <div className="seg" role="tablist" aria-label="Views" onKeyDown={navigateTabs}>
          {views.map((v) => <button key={v.id} role="tab" tabIndex={tab === v.id ? 0 : -1} aria-selected={tab === v.id} className={tab === v.id ? 'on' : ''} title={v.blurb} onClick={() => goto(v.id)}>{VIEW_LABEL[v.id] ?? v.label}</button>)}
        </div>
      )}
      {showContents && (
        <select className="work-jump" aria-label="Jump to section" value={current}
          onChange={e => {
            const item = items[Number(e.target.value)];
            item.el.scrollIntoView({ block: 'start' });
            item.el.tabIndex = -1;
            item.el.focus({ preventScroll: true });
          }}>
          {items.map((it, i) => <option key={i} value={i}>{it.label}</option>)}
        </select>
      )}
    </nav>
  );
}
