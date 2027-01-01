// Choices made on a page (a method, a layout, a sort order) stay as they are when another page is opened and this one is
// opened again. Settings that change results on several pages are in Settings, not here. Other data start afresh.
import { useCallback, useState } from 'react';

const store = new Map<string, unknown>();
export const forgetKept = () => store.clear();

/** useState whose value outlives the page; `name` is "page choice", and pages that share a name share the choice. */
export function useKept<T>(name: string, initial: T | (() => T)): [T, (next: T | ((old: T) => T)) => void] {
  const [value, set] = useState<T>(() => (store.has(name) ? store.get(name) as T : initial instanceof Function ? initial() : initial));
  const keep = useCallback((next: T | ((old: T) => T)) => set((old) => {
    const v = next instanceof Function ? next(old) : next;
    store.set(name, v);
    return v;
  }), [name]);
  return [value, keep];
}
