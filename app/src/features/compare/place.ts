// From a taxon of the results to another page about it, and back to the same place. What is selected, sorted and set outlives the
// page anyway; this keeps how far it was scrolled, for the button (app/wayBack) and for "back" of the browser.
import { useLayoutEffect } from 'react';
import type { Ctx, TabId } from '../../app/context';
import { way, type Place } from '../../app/wayBack';

const isPlace = (v: unknown): v is Place => !!v && typeof v === 'object' && Number.isFinite((v as Place).y) && Number.isFinite((v as Place).inner);
const scrolls = () => document.querySelector<HTMLElement>('[data-keep-scroll]');

/** Call it before the other page opens. */
export function leaveFor(ctx: Ctx, to: TabId) {
  const place = { y: window.scrollY, inner: scrolls()?.scrollTop ?? 0 };
  way.left = { to, data: ctx.dsAll, place };
  history.replaceState({ ...history.state, place }, ''); // this entry of the history, for "back" of the browser
}

/** Puts the page where it was left, once; it may still be growing. As soon as the user does something, the user leads. */
export function useReturn() {
  // a layout effect also runs when this page was only hidden: who goes back while the next page is still loading finds it again
  useLayoutEffect(() => {
    const own: unknown = (history.state as { place?: unknown } | null)?.place, place = way.wanted ?? (isPlace(own) ? own : null);
    way.wanted = null;
    if (!place) return;
    way.left = null;
    const put = () => { const box = scrolls(); if (box) box.scrollTop = place.inner; window.scrollTo({ top: place.y }); };
    const grow = new ResizeObserver(put), user = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    const end = () => { clearTimeout(timer); grow.disconnect(); user.forEach((e) => window.removeEventListener(e, end, true)); };
    const timer = window.setTimeout(end, 2500);
    put();
    grow.observe(document.body);
    user.forEach((e) => window.addEventListener(e, end, { capture: true, passive: true }));
    return end;
  }, []);
}
