// Finished results of tasks that opted in with { cache: true }, newest last, and the ids that their keys are made of. A key names
// everything a result depends on, tables by id, so a result can only be found again for the same inputs.

const SIZE = 24;
const cache = new Map<string, unknown>();
/** the results among them that the user started, with what to call when one is given up */
const started = new Map<string, () => void>();
const watching = new Set<() => void>();

export const watchResults = (f: () => void) => { watching.add(f); return () => { watching.delete(f); }; };
export const resultOf = (key: string): unknown => cache.get(key);
/** `gone`: for a result that the user started; called when it is not kept any more */
export function keepResult(key: string, data: unknown, gone?: () => void) {
  cache.delete(key);
  cache.set(key, data);
  if (gone) { started.get(key)?.(); started.set(key, gone); } // the same calculation again counts once
  if (cache.size > SIZE) { // what comes back by itself goes first, then the oldest
    const all = [...cache.keys()], old = all.find((k, i) => i < SIZE && !started.has(k)) ?? all[0], end = started.get(old);
    cache.delete(old); started.delete(old); end?.();
  }
  watching.forEach((f) => f());
}

/** A stable numeric id per object (for building task keys from large inputs without serialising them). */
const ids = new WeakMap<object, number>();
let nextId = 1;
export function idOf(o: object | null | undefined): number {
  if (!o) return 0;
  let v = ids.get(o);
  if (v === undefined) { v = nextId++; ids.set(o, v); }
  return v;
}
const made = new Map<string, number>();
/** An object that was calculated again from the same things (`from`) gets the id it had, so finished results are found again, for example
 *  after another analysis was open. Only for a calculation that always gives the same. */
export function sameId<T extends object>(o: T, ...from: unknown[]): T {
  const key = JSON.stringify(from), id = made.get(key);
  if (made.size > 200) made.clear(); // then results are calculated again, never mixed up
  if (id) ids.set(o, id); else made.set(key, idOf(o));
  return o;
}
