// Where the notes of the reporting checklist are kept in this browser.
import type { Dataset } from '../core/types';
import { changePrefs, readPrefs } from './tabPrefs';

const PREFIX = 'madame-storms:';
/** two rounds of FNV-1a: enough to tell the studies of one browser apart, and the names cannot be read from it */
const shortHash = (text: string) => [0x811c9dc5, 0x01000193].map((seed) => { let h = seed; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); return (h >>> 0).toString(36); }).join('');

/** The key for a study, from its name, size and first samples. */
export const checklistKey = (study: string) => PREFIX + shortHash(PREFIX + study);

/** Earlier versions kept that text itself in the key, with three sample names, for every study opened: rename all such keys. */
export function hideNamesInKeys(given?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & object) {
  try {
    const store = given ?? localStorage; // where site data are blocked, already this throws
    for (const old of Object.keys(store).filter((k) => k.startsWith(PREFIX) && k.includes('|'))) {
      const now = checklistKey(old.slice(PREFIX.length));
      if (store.getItem(now) === null) store.setItem(now, store.getItem(old)!);
      store.removeItem(old);
    }
  } catch { /* private mode */ }
}

type Study = Pick<Dataset, 'name' | 'samples' | 'features'>;
const keyOf = (d: Study) => checklistKey(`${d.name}|${d.samples.length}x${d.features.length}|${d.samples.slice(0, 3).join(',')}`);
/** The notes for a study, as this tab knows them. */
export const readNotes = (d: Study): Record<string, string> => Object.fromEntries(Object.entries(readPrefs(keyOf(d))).filter((e): e is [string, string] => typeof e[1] === 'string'));
/** Changes these notes; the others stay, also those of another tab. The event tells App that there is something new to save. */
export function writeNotes(d: Study, notes: Readonly<Record<string, string>>) {
  const now = readNotes(d), changed = Object.fromEntries(Object.entries(notes).filter(([id, text]) => now[id] !== text));
  changePrefs<string>(keyOf(d), (all) => ({ ...all, ...changed }));
  window.dispatchEvent(new Event('madame-checklist'));
}
