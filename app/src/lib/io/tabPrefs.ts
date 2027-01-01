// Small things that are kept in the browser's storage but belong to the analysis that is open in this tab: the styles and colours
// of its figures and the notes of its checklist. The tab goes by its own copy, so it also works where storage is full or switched
// off, and another tab cannot change it.
type All = Record<string, unknown>;
const mine = new Map<string, All>();
let failed = false;
/** Whether the browser refused the last change, so that it only lasts until the page is closed. */
export const notStored = () => failed;

const stored = (key: string): All => {
  try { const x: unknown = JSON.parse(localStorage.getItem(key) || '{}'); return x && typeof x === 'object' && !Array.isArray(x) ? (x as All) : {}; } catch { return {}; }
};

export function readPrefs<T>(key: string): Readonly<Record<string, T>> {
  if (!mine.has(key)) mine.set(key, stored(key));
  return mine.get(key) as Record<string, T>;
}

/** Makes the same change here and in the storage, where another tab may have changed other entries. */
export function changePrefs<T>(key: string, change: (all: Readonly<Record<string, T>>) => Record<string, T>): void {
  mine.set(key, change(readPrefs<T>(key)));
  try { localStorage.setItem(key, JSON.stringify(change(stored(key) as Record<string, T>))); failed = false; } catch { failed = true; }
}

/** All entries without `name`, and with `value` in its place when there is one. */
export function withEntry<T>(all: Readonly<Record<string, T>>, name: string, value?: T): Record<string, T> {
  const { [name]: _, ...rest } = all;
  return value === undefined ? rest : { ...rest, [name]: value };
}
