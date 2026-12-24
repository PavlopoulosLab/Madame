// Progress of a long task kept outside React state: only the components that show it re-render on each tick.
import { useSyncExternalStore } from 'react';

export interface ProgressStore { set: (f: number) => void; get: () => number; subscribe: (l: () => void) => () => void }

export function createProgressStore(): ProgressStore {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    set: (f) => { if (f !== value) { value = f; listeners.forEach((l) => l()); } },
    get: () => value,
    subscribe: (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}

/** the differential-abundance task runs for the whole workspace */
export const daProgress = createProgressStore();
export const useProgress = (store: ProgressStore) => useSyncExternalStore(store.subscribe, store.get);
