const WAIT = 8000;
const USER = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
let stop = () => {};

/** Scrolls to a part of the page and keeps it there while what stands above it is still being drawn or calculated.
 * As soon as the user does something, the user leads. A later call takes over. */
export function bringIntoView(el: Element | null | undefined) {
  stop();
  if (!el) return;
  el.scrollIntoView({ block: 'start' });
  const again = new ResizeObserver(() => { if (el.isConnected) el.scrollIntoView({ block: 'start' }); else end(); });
  const timer = window.setTimeout(() => end(), WAIT);
  function end() { clearTimeout(timer); again.disconnect(); USER.forEach((e) => window.removeEventListener(e, end, true)); window.removeEventListener('hashchange', end); }
  stop = end;
  again.observe(document.body);
  USER.forEach((e) => window.addEventListener(e, end, { capture: true, passive: true }));
  window.addEventListener('hashchange', end);
}
