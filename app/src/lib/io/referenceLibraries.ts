// The taxon-set libraries of the enrichment analysis. MADAME holds no copy: the browser reads a fixed release from the
// repository of each source when the user asks for it, and keeps the library for the open page.
import type { BugSigLib, TraitLib } from '../methods/enrichment';
import { announce } from '../announce';
import { download } from './download';
import { sha256 } from './provenance';

export type LibraryId = 'bugsigdb' | 'traits';
interface Libraries { bugsigdb: BugSigLib; traits: TraitLib }

const TRAITS_COMMIT = '96fb61689de98e877f11f42f6a270b64d1973463';
/** `bytes`: size of the unpacked file, which is what the progress counts; `mb`: what goes over the network */
export const LIBRARY_SOURCES = {
  bugsigdb: {
    name: 'BugSigDB', version: 'release 1.4.0', mb: 2.8, bytes: 27_418_493, url: 'https://raw.githubusercontent.com/waldronlab/BugSigDBExports/v1.4.0/full_dump.csv',
    sha256: '2e92ba5fedef8629b122b1388070f212e9f9be6402f71425343407daf9d9d6fa', ref: 'bugsigdb',
  },
  traits: {
    name: 'the Madin trait table', version: `commit ${TRAITS_COMMIT.slice(0, 7)}`, mb: 0.9, bytes: 6_129_036, url: `https://raw.githubusercontent.com/jmadin/bacteria_archaea_traits/${TRAITS_COMMIT}/output/condensed_species.csv`,
    sha256: 'f55cd6243762d1e802b310418f254fa2931e71a4ce6c7559df5c78ae674376c8', ref: 'madin',
  },
} as const;

/** What was read. `sha256` is missing where the browser cannot compute it; `changed`: it is not the file that MADAME was checked with. */
export interface LibraryRecord { id: LibraryId; url: string; retrieved: string; sha256?: string; changed: boolean }
export interface LibraryState<T> { lib?: T; record?: LibraryRecord; /** what is going on, and how much of it is done (0 to 1) */ step?: string; share?: number; error?: string }

async function build<K extends LibraryId>(id: K, bytes: Uint8Array, signal: AbortSignal): Promise<Libraries[K]> {
  if (typeof Worker === 'undefined') { // tests
    const { buildBugSigDB, buildTraits } = await import('./referenceRules');
    return (id === 'bugsigdb' ? buildBugSigDB : buildTraits)(new TextDecoder().decode(bytes)) as Libraries[K];
  }
  const worker = new Worker(new URL('./reference.worker.ts', import.meta.url), { type: 'module', name: 'madame-reference' });
  try {
    return await new Promise((done, fail) => {
      signal.addEventListener('abort', () => fail(signal.reason), { once: true });
      worker.onmessage = (e: MessageEvent<{ lib?: Libraries[K]; error?: string }>) => (e.data.lib ? done(e.data.lib) : fail(new Error(e.data.error)));
      worker.onerror = () => fail(new Error('the calculation could not start; reload the page'));
      worker.postMessage({ id, bytes }, [bytes.buffer]);
    });
  } finally { worker.terminate(); }
}

function library<K extends LibraryId>(id: K) {
  const source = LIBRARY_SOURCES[id], listeners = new Set<() => void>();
  let state: LibraryState<Libraries[K]> = {}, running: AbortController | undefined;
  const set = (next: typeof state) => { state = next; listeners.forEach((l) => l()); };
  return {
    get: () => state,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    async read() {
      if (state.lib || running) return;
      const mine = running = new AbortController(), now = () => running === mine;
      const step = (text: string, share: number) => { const pct = Math.round(share * 100) / 100; if (now() && (state.step !== text || state.share !== pct)) set({ step: text, share: pct }); };
      let what = `Reading ${source.name}`;
      step(what, 0);
      try {
        const bytes = await download(source.url, {
          from: 'GitHub', signal: mine.signal, maxBytes: source.bytes * 1.5,
          progress: (read) => step(what, Math.min(0.95, read / source.bytes)), again: () => { what = `Trying again to read ${source.name}`; step(what, 0); },
        });
        step(`Preparing ${source.name}`, 0.95);
        const sum = await sha256(bytes);
        const lib = await build(id, bytes, mine.signal).catch((e) => { throw mine.signal.aborted ? e : new Error(`The file from GitHub could not be used: ${(e as Error).message}.`); });
        if (!now()) return;
        set({ lib, record: { id, url: source.url, retrieved: new Date().toISOString(), sha256: sum, changed: !!sum && sum !== source.sha256 } });
        announce(`${source.name} is ready`);
      } catch (e) {
        if (now()) set({ error: (e as Error).message });
      } finally { if (now()) running = undefined; }
    },
    cancel() { running?.abort(); running = undefined; if (!state.lib) set({}); },
  };
}

export const LIBRARIES = { bugsigdb: library('bugsigdb'), traits: library('traits') };

/** One sentence for the methods text with the libraries that were read on this page; empty when there were none. */
export function librariesText(cite: (keys: ('bugsigdb' | 'madin')[]) => string): string {
  const read = (['bugsigdb', 'traits'] as const).flatMap((id) => LIBRARIES[id].get().record ?? []);
  const part = (r: LibraryRecord) => { const s = LIBRARY_SOURCES[r.id]; return `${s.name} (${s.version}${r.sha256 ? `, SHA-256 ${r.sha256}` : ''}) ${cite([s.ref])}`; };
  return read.length ? `Taxon sets were taken from ${read.map(part).join(' and from ')}.` : '';
}
