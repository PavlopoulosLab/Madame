// Opens a section of the page that is shown: chooses its tab, unfolds it, scrolls to its title and moves the focus there.
// The section may still be computed, so it is waited for; as soon as the user does something, the user leads.
import { fold } from './Folds';
import type { Place } from './findTopics';
import { bringIntoView } from '../ui/bringIntoView';

const WAIT = 12_000, SETTLE = 2500;
let stop = () => {};

export function reveal(page: () => HTMLElement | null, { subtab, section }: Omit<Place, 'tab'>) {
  stop();
  if (!subtab && !section) return;
  const tabs = [subtab ?? []].flat();
  const begun = performance.now();
  let title: HTMLElement | null = null, found = 0;
  const show = (h: HTMLElement) => {
    const card = h.closest<HTMLElement>('.card');
    if (card) { fold(card, false); }
    for (let d = h.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
    h.tabIndex = -1;
    bringIntoView(h);
    h.focus({ preventScroll: true });
  };
  const look = () => {
    const root = page(), now = performance.now();
    if (now - begun > WAIT || (found && now - found > SETTLE)) return stop();
    if (!root) return;
    for (const name of tabs) {
      const tab = [...root.querySelectorAll<HTMLElement>('.subtab-list [role=tab], .seg button, select.subtab-pick option')].find((t) => t.textContent === name && !t.closest('[hidden]'));
      if (!tab) return;
      if (tab instanceof HTMLOptionElement) {
        const list = tab.closest('select')!;
        if (list.value !== tab.value) { list.value = tab.value; list.dispatchEvent(new Event('change', { bubbles: true })); return; }
      } else if (!['aria-selected', 'aria-pressed'].some((a) => tab.getAttribute(a) === 'true')) { tab.click(); return; }
    }
    // again when the section was not ready to unfold, or when a calculation drew its title anew: the focus is lost then
    if (title && document.activeElement === title) return;
    const titles = [...root.querySelectorAll<HTMLElement>('h2, h3')].filter((h) => !h.closest('.fold > h2') && !h.closest('[hidden]'));
    title = titles.find((h) => (section ? h.textContent!.trim().startsWith(section) : !!h.closest('.subtab'))) ?? null;
    if (!title) return;
    show(title);
    if (document.activeElement === title) found ||= now;
  };
  const timer = window.setInterval(look, 80);
  const user = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
  const end = () => { clearInterval(timer); user.forEach((e) => window.removeEventListener(e, end, true)); };
  stop = end;
  user.forEach((e) => window.addEventListener(e, end, { capture: true, passive: true }));
}
