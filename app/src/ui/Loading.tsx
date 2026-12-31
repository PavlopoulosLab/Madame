// What is shown while the user waits: the logo, a magnifier, looks around a field of microbes. It moves by CSS transforms
// only, so it keeps moving while a large table keeps the page itself busy. index.html holds the same markup for the time
// before the app starts.
import { useSyncExternalStore } from 'react';

const Look = () => (
  <div className="loading-field" aria-hidden>
    <i /><i /><i /><i /><i /><i /><i /><i />
    <span className="loading-x"><span className="loading-y"><b className="mark" /></span></span>
  </div>
);

/** In place of a page. It appears after a moment, so a page that opens at once does not flicker. */
export const LoadingPage = ({ text }: { text: string }) => (
  <div className="loading" role="status">
    <Look />
    <p>{text}</p>
    <p className="loading-more small muted">Still working. Large tables and slow connections can take a minute.</p>
  </div>
);

/** The logo beside a progress bar */
export const MovingMark = () => <b className="mark moving-mark" aria-hidden />;

let now: { text: string }[] = [];
const listeners = new Set<() => void>();
const set = (next: typeof now) => { now = next; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Shows the loading page over the current one while `work` runs, which starts after the page is painted. */
export async function whileLoading<T>(text: string, work: () => T | Promise<T>): Promise<T> {
  const item = { text };
  set([...now, item]);
  try {
    // a tab in the background paints no frame, hence the timer
    await new Promise<void>((go) => { const t = setTimeout(go, 120); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); go(); })); });
    return await work();
  } finally { set(now.filter((x) => x !== item)); }
}

export function LoadingOverlay() {
  const last = useSyncExternalStore(subscribe, () => now[now.length - 1]);
  return last ? <div className="loading-over"><LoadingPage text={last.text} /></div> : null;
}
