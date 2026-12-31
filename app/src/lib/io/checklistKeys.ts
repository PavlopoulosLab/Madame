// Where the notes of the reporting checklist are kept in this browser.
const PREFIX = 'madame-storms:';
/** two rounds of FNV-1a: enough to tell the studies of one browser apart, and the names cannot be read from it */
const shortHash = (text: string) => [0x811c9dc5, 0x01000193].map((seed) => { let h = seed; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36); }).join('');

/** The key for a study, from its name, size and first samples. */
export const checklistKey = (study: string) => PREFIX + shortHash(PREFIX + study);

/** Earlier versions kept that text itself in the key, with three sample names, for every study opened: rename all such keys. */
export function hideNamesInKeys(store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & object = localStorage) {
  try {
    for (const old of Object.keys(store).filter((k) => k.startsWith(PREFIX) && k.includes('|'))) {
      const now = checklistKey(old.slice(PREFIX.length));
      if (store.getItem(now) === null) store.setItem(now, store.getItem(old)!);
      store.removeItem(old);
    }
  } catch { /* private mode */ }
}
