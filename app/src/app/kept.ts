// Choices made on a page (a method, a layout, a sort order) stay as they are when another page is opened and this one is
// opened again. Settings that change results on several pages are in Settings, not here. Other data start afresh.
import { useCallback, useRef, useState } from 'react';
import { fitted } from '../lib/io/sessionParts';

const store = new Map<string, unknown>();
/** names whose value came from a file or a copy and was not changed since; such a value is checked before a page uses it */
const given = new Set<string>();
/** counts the analyses that were put in place */
let turn = 0;
const forgetKept = () => { turn++; store.clear(); given.clear(); };
export const keptNow = (): Readonly<Record<string, unknown>> => Object.fromEntries(store);
/** Puts the choices of another workspace in place. Pages that are open must be built again (App raises `opened`). */
export const setKept = (kept: Readonly<Record<string, unknown>>) => { forgetKept(); for (const [name, v] of Object.entries(kept)) { store.set(name, v); given.add(name); } };
/** For a page that broke: forgets the values that came from outside. False when there were none, so a page is tried again once only. */
export const dropGiven = () => { const any = given.size > 0; given.forEach((name) => store.delete(name)); given.clear(); return any; };
const listeners = new Set<() => void>();
/** Calls `f` after the user changed a choice. */
export const onKept = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
let told = false;
// a moment later: a choice is stored while React draws, when no other component may change; several at once are one
const tell = () => { if (told) return; told = true; queueMicrotask(() => { told = false; listeners.forEach((f) => f()); }); };

function first<T>(name: string, initial: T | (() => T), ok?: (v: T) => boolean): T {
  const start = (): T => (initial instanceof Function ? initial() : initial);
  if (!store.has(name)) return start();
  if (!given.has(name)) return store.get(name) as T;
  const from = start(), v = fitted(store.get(name), from, ok);
  if (v === from && store.get(name) !== from) { store.delete(name); given.delete(name); }
  return v;
}

/** useState whose value outlives the page; `name` is "page choice", and pages that share a name share the choice. */
export function useKept<T>(name: string, initial: T | (() => T), ok?: (v: NoInfer<T>) => boolean): [T, (next: T | ((old: T) => T)) => void] {
  const [value, set] = useState<T>(() => first(name, initial, ok)), mine = useRef(turn);
  mine.current = turn; // a page that is gone is not drawn again: what it still chooses, after reading a file, belongs to the analysis before
  const keep = useCallback((next: T | ((old: T) => T)) => { if (mine.current === turn) set((old) => {
    const v = next instanceof Function ? next(old) : next;
    store.set(name, v); given.delete(name); tell();
    return v;
  }); }, [name]);
  return [value, keep];
}

/** Third argument of useKept for a choice out of a list: another word or number, which only a file can bring, gives the default. */
export const oneOf = (...known: unknown[]) => (v: unknown) => known.includes(v);
/** the same for a slider or a number field */
export const within = (least: number, most: number) => (v: number) => v >= least && v <= most;

/** A column that the user chose ('' is none), else the guess of the page: nothing was chosen, or the open data do not have the column. */
export const fieldOr = (chosen: string | null, fields: readonly string[], guess: string) => (chosen !== null && (chosen === '' || fields.includes(chosen)) ? chosen : guess);
