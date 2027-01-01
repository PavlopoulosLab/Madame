// What is shown while the user waits: the logo, a magnifier, looks around a field of microbes. It moves by CSS transforms
// only, so it keeps moving while a large table keeps the page itself busy. index.html holds the same markup for the time
// before the app starts.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import './loading.css';

const Look = () => (
  <div className="loading-field" aria-hidden>
    <i /><i /><i /><i /><i /><i /><i /><i />
    <span className="loading-x"><span className="loading-y"><b className="mark" /></span></span>
  </div>
);

/** In place of a page. It appears after a moment, so a page that opens at once does not flicker. */
export const LoadingPage = ({ text, done }: { text: string; done?: number }) => (
  <div className="loading" role="status">
    <Look />
    <p>{text}</p>
    {done !== undefined && <ProgressBar label={text} done={done} />}
    <p className="loading-more small muted">Still working. Large tables and slow connections can take a minute.</p>
  </div>
);

/** The logo beside a progress bar */
export const MovingMark = () => <b className="mark moving-mark" aria-hidden />;

/** How far something has got: 0 to 1, or a moving bar while that is not known. */
export const ProgressBar = ({ label, done }: { label: string; done?: number }) => (
  <div className={'progress' + (done === undefined ? ' waiting' : '')} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={done === undefined ? undefined : Math.round(100 * done)}>
    <i style={done === undefined ? undefined : { width: `${100 * done}%` }} />
  </div>
);

interface Shown { text: string; done?: number; cancel?: () => void }
let now: Shown[] = [];
const listeners = new Set<() => void>();
const set = (next: typeof now) => { now = next; listeners.forEach((f) => f()); };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Changes the text and shows a progress bar. */
export type Tell = (text: string, done?: number) => void;

/**
 * Shows the loading page over the current one while `work` runs, which starts after the page is painted. Work that takes
 * the signal can be cancelled: it gets a Cancel button, passes the signal on to its requests, and calls
 * signal.throwIfAborted() before it changes anything. Cancelled work ends without a message; the answer is then undefined.
 * A `catch` inside `work` has to let it pass: if (signal.aborted) return.
 */
export async function whileLoading<T>(text: string, work: (tell: Tell, signal: AbortSignal) => T | Promise<T>): Promise<T | undefined> {
  const stop = new AbortController();
  // a button that does nothing would be worse than none, so only work that asks for the signal gets one
  const cancel = work.length > 1 ? () => { stop.abort(new DOMException('Cancelled.', 'AbortError')); close(); } : undefined;
  let item: Shown = { text, cancel };
  const close = () => set(now.filter((x) => x !== item));
  set([...now, item]);
  const tell: Tell = (text, done) => { const next = { text, done, cancel }; set(now.map((x) => (x === item ? next : x))); item = next; };
  try {
    // a tab in the background paints no frame, hence the timer
    await new Promise<void>((go) => { const t = setTimeout(go, 120); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); go(); })); });
    if (stop.signal.aborted) return undefined;
    return await work(tell, stop.signal);
  } catch (e) {
    if (stop.signal.aborted) return undefined;
    throw e;
  } finally { close(); }
}

/** The keyboard goes to the loading page, where Escape or the button stops the work, and back to where it was. */
function Cancellable({ shown }: { shown: Shown }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    box.current!.focus({ preventScroll: true });
    // after a moment, because the button that started the work is switched off until the page knows that it has ended
    return () => { setTimeout(() => { if (document.activeElement === document.body && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true }); }, 50); };
  }, []);
  return (
    <div className="loading-over" ref={box} tabIndex={-1} role="group" aria-label="Loading" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); shown.cancel!(); } }}>
      <div className="loading-stack">
        <LoadingPage text={shown.text} done={shown.done} />
        <button type="button" className="btn" onClick={shown.cancel}>Cancel</button>
      </div>
    </div>
  );
}

export function LoadingOverlay() {
  const last = useSyncExternalStore(subscribe, () => now[now.length - 1]);
  if (!last) return null;
  return last.cancel ? <Cancellable shown={last} /> : <div className="loading-over"><LoadingPage text={last.text} done={last.done} /></div>;
}
