// Progress reporting for long computations. Library loops call reportProgress(fraction); a Web Worker installs a
// sink that forwards it to the page (throttled). subProgress maps a nested computation onto part of the range,
// so composite tasks (e.g. three networks, or DA then consensus) report one smooth 0 → 1 progress.
let sink: ((f: number) => void) | null = null;
let lo = 0, hi = 1;

export function setProgressSink(fn: ((f: number) => void) | null) { sink = fn; lo = 0; hi = 1; }

export function reportProgress(f: number) {
  if (sink) sink(lo + (hi - lo) * Math.min(1, Math.max(0, f)));
}

/** Run fn with its progress mapped onto [a, b] of the current range. Works for sync and async fn. */
export function subProgress<T>(a: number, b: number, fn: () => T): T {
  const l = lo, h = hi;
  lo = l + (h - l) * a; hi = l + (h - l) * b;
  const restore = () => { lo = l; hi = h; };
  try {
    const out = fn();
    if (out instanceof Promise) return out.finally(restore) as T;
    restore();
    return out;
  } catch (e) { restore(); throw e; }
}
