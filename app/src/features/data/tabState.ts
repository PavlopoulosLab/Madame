// A search at a repository and what it found stay when another page or another study is opened, so that Back leads to the same list.
// They are kept in the memory of this tab only: search words belong into no session file (app/kept.ts would put them there).
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

const store = new Map<string, unknown>();
export function useTabState<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, set] = useState<T>(() => (store.has(name) ? (store.get(name) as T) : initial));
  useEffect(() => { store.set(name, value); }, [name, value]);
  return [value, set];
}
export const forgetTabState = (name: string) => { store.delete(name); };
