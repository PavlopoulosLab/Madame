// Copies of analyses in the IndexedDB of this browser. Off until the user switches it on: before that nothing is written, also no
// name and no empty database. Three stores, so that a changed setting does not write the table again:
//   entries  one small record per copy, all that a list needs
//   data     the datasets, as [copy, number]; written only when another dataset object came in
//   state    the session file without its tables (lib/io/session.ts), so settings, branches, page choices, texts; written every time
// One transaction per save: when it fails, the copy from before is still there, whole.
import type { RResults } from '../../app/context';
import type { TabId } from '../../app/navigation';
import type { LocalEntry, Workspace } from '../../app/workspace/types';
import type { Dataset, Settings } from '../core/types';
import type { Study } from '../methods/meta';
import { localSetting, SETTING, type LocalSetting } from './localSetting';
import { parseSession, readDataset, readResults, readStudies, workspaceOf } from './readSession';
import { sessionOf, type SessionFile } from './session';
import { packResults, type SavedResults } from './sessionParts';

const NAME = 'madame-analyses', VERSION = 1, STORES = ['entries', 'data', 'state'];
/** of the records; raise it when their shape changes, and read the older shapes in `get` */
const FORMAT = 1;
const LOCK = 'madame-analysis-';

export type LocalProblem = 'off' | 'unavailable' | 'newer' | 'quota' | 'missing' | 'damaged' | 'failed';
/** `message` is for the user; `kind` is for the program */
export class LocalError extends Error { constructor(readonly kind: LocalProblem, message: string) { super(message); this.name = 'LocalError'; } }
const TEXT: Record<Exclude<LocalProblem, 'damaged'>, string> = {
  off: 'Local copies are switched off in this browser.',
  unavailable: 'This browser does not let MADAME keep local copies, for example in a private window. Save the session as a file.',
  newer: 'The local copies were written by a newer version of MADAME. Reload this page to get that version.',
  quota: 'The browser has no room left for this local copy; the copy from before is kept. Delete older copies, or save the session as a file.',
  missing: 'This local copy is no longer in the browser.',
  failed: 'The browser could not write or read the local copies. Save the session as a file.',
};
const problem = (kind: keyof typeof TEXT) => new LocalError(kind, TEXT[kind]);
/** What a failed request means to the user. */
function readable(e: unknown, otherwise: keyof typeof TEXT = 'failed'): LocalError {
  if (e instanceof LocalError) return e;
  const name = (e as { name?: string } | null)?.name;
  return problem(name === 'QuotaExceededError' ? 'quota' : name === 'VersionError' ? 'newer' : name === 'SecurityError' ? 'unavailable' : otherwise);
}

// ---------- the setting, and news for the page and for other tabs ----------
export { localSetting, type LocalSetting };
/** False when the browser does not keep the setting; then nothing is switched on. To switch off and delete: this first, then `removeAll`. */
export function setLocalSetting(next: LocalSetting): boolean {
  try {
    // who never said yes leaves no trace; after a yes the days still count for copies that stay
    if (next.on || localStorage.getItem(SETTING) !== null) localStorage.setItem(SETTING, JSON.stringify({ on: next.on, days: next.days }));
  } catch { return false; }
  tell({ what: 'setting' });
  return true;
}

export type LocalNews = { what: 'setting' } | { what: 'saved'; id: string } | { what: 'removed'; ids: string[] | 'all' } | { what: 'renamed'; id: string; name: string };
const listeners = new Set<(n: LocalNews) => void>();
let channel: BroadcastChannel | null = null;
const onStorage = (e: StorageEvent) => { if (e.key === SETTING || e.key === null) hear({ what: 'setting' }); };
/** Hears of every change to the setting and the copies, also by other tabs. Returns the function that ends it. */
export function onLocalNews(f: (n: LocalNews) => void): () => void {
  if (!listeners.size && typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  listeners.add(f);
  return () => { listeners.delete(f); if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', onStorage); };
}
function hear(n: LocalNews) {
  if (n.what === 'removed') for (const id of n.ids === 'all' ? [...written.keys(), ...named.keys()] : n.ids) { written.delete(id); named.delete(id); }
  if (n.what === 'renamed' && named.has(n.id)) named.delete(n.id); // it is read again from the record
  if (n.what === 'renamed') { const w = written.get(n.id); if (w) w.label = { name: n.name, of: w.of }; }
  for (const f of [...listeners]) f(n);
}
function tell(n: LocalNews) {
  if (n.what !== 'setting') channel?.postMessage(n); // the setting arrives in other tabs as a storage event
  hear(n);
}

// ---------- the database ----------
let db: IDBDatabase | null = null;
/** what this page knows to be in the database, so that an unchanged table is not written again */
/** Datasets only as weak keys: what was written must not keep a table in memory that the page has let go. */
interface Written { of: string; label?: { name: string; of: string }; next: number; data: WeakMap<Dataset, { key: number; bytes: number }>; all: { key: number; bytes: number }[]; results: WeakMap<Dataset, Results> }
/** results of the R packages, made ready once: that takes a look at every cell */
interface Results { st: Settings; r: RResults; saved: SavedResults }
const written = new Map<string, Written>();
const forget = () => { db = null; written.clear(); };
/** the writes of a copy that are under way (the page can close, or the analysis come back, while one is being written), and the newest of them */
interface Writing { count: number; newest: { over: Promise<LocalEntry> } }
const busy = new Map<string, Writing>();
/** names that the user gave to copies that were opened here; this page has not written them yet */
const named = new Map<string, Written['label']>();

/** Opens the database. Without `create`, a database that does not exist stays so, and the answer is null. */
async function open(create: boolean): Promise<IDBDatabase | null> {
  if (db) return db;
  return new Promise((done, fail) => {
    let absent = false, late = false, request: IDBOpenDBRequest;
    try { request = indexedDB.open(NAME, VERSION); } catch { return fail(problem('unavailable')); }
    // some browsers never answer in a private window
    const timer = setTimeout(() => { late = true; fail(problem('unavailable')); }, 8000);
    request.onupgradeneeded = () => {
      if (!create || late) { absent = true; request.transaction!.abort(); return; } // takes the new, empty database away again
      for (const s of STORES) request.result.createObjectStore(s);
    };
    request.onerror = (e) => {
      e.preventDefault();
      clearTimeout(timer);
      if (absent) done(null); else fail(readable(request.error, 'unavailable'));
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      const got = request.result;
      if (late || (db && db !== got)) { got.close(); return late ? undefined : done(db); }
      // a newer version, or the deletion of all copies, in another tab must not wait for this one
      got.onversionchange = () => { got.close(); if (db === got) forget(); };
      got.onclose = () => { if (db === got) forget(); }; // the browser deleted the storage while it was open
      db = got;
      if (!channel && typeof BroadcastChannel !== 'undefined') { channel = new BroadcastChannel(NAME); channel.onmessage = (e) => hear(e.data); }
      done(got);
    };
  });
}

type Work<T> = (tx: IDBTransaction, give: (x: T) => void, stop: (why: unknown) => void) => void;
/** One transaction; resolves when it is complete, not when its last request is. `give` sets the result, `stop` takes everything back. */
function transact<T>(base: IDBDatabase, mode: IDBTransactionMode, work: Work<T>, atOnce = false): Promise<T | undefined> {
  return new Promise((done, fail) => {
    let out: T | undefined, cause: unknown;
    const tx = base.transaction(STORES, mode);
    tx.oncomplete = () => done(out);
    tx.onerror = (e) => { e.preventDefault(); cause ??= (e.target as IDBRequest).error; };
    tx.onabort = () => fail(cause ?? tx.error ?? problem('failed'));
    const stop = (why: unknown) => { cause = why; tx.abort(); };
    try { work(tx, (x) => { out = x; }, stop); if (atOnce) tx.commit?.(); } catch (e) { stop(e); }
  });
}
/** The same with a new connection when the one at hand turns out to be closed. */
async function run<T>(create: boolean, mode: IDBTransactionMode, work: Work<T>): Promise<T | undefined> {
  try {
    const base = await open(create);
    if (!base) return undefined;
    try { return await transact(base, mode, work); }
    catch (e) {
      if ((e as { name?: string })?.name !== 'InvalidStateError') throw e;
      forget();
      const again = await open(create);
      return again ? await transact(again, mode, work) : undefined;
    }
  } catch (e) { throw readable(e); }
}

/** Whether this browser can keep copies. Creates nothing. */
export async function localSupport(): Promise<{ ok: true } | { ok: false; kind: LocalProblem; text: string }> {
  try { await open(false); return { ok: true }; }
  catch (e) { const p = readable(e, 'unavailable'); return { ok: false, kind: p.kind, text: p.message }; }
}

// ---------- tables as typed arrays ----------
type Cells = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float32Array | Float64Array;
interface Grid { grid: 1; rows: number; cols: number; cells: Cells }
const isGrid = (x: unknown): x is Grid => (x as Grid | null)?.grid === 1 && ArrayBuffer.isView((x as Grid).cells);
const isPlain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(x));

/** A table of numbers in the smallest type that holds every value exactly; null when it is none. */
function* toGrid(table: unknown[]): Generator<void, Grid | null> {
  const cols = Array.isArray(table[0]) ? table[0].length : 0;
  if (!cols) return null;
  let whole = true, single = true, lo = 0, hi = 0;
  for (const row of table) {
    if (!Array.isArray(row) || row.length !== cols) return null;
    for (let j = 0; j < cols; j++) {
      const v = row[j];
      if (typeof v !== 'number') return null;
      if (whole && (!Number.isInteger(v) || Object.is(v, -0))) whole = false;
      if (single && !Object.is(Math.fround(v), v)) single = false;
      if (v < lo) lo = v; else if (v > hi) hi = v;
    }
    yield;
  }
  const Type = whole && lo >= 0 && hi < 2 ** 32 ? (hi < 256 ? Uint8Array : hi < 65536 ? Uint16Array : Uint32Array)
    : whole && lo >= -(2 ** 31) && hi < 2 ** 31 ? Int32Array : single ? Float32Array : Float64Array;
  const cells = new Type(table.length * cols);
  for (let i = 0; i < table.length; i++) { cells.set(table[i] as number[], i * cols); yield; }
  return { grid: 1, rows: table.length, cols, cells };
}
function* fromGrid({ rows, cols, cells }: Grid): Generator<void, number[][]> {
  if (cells.length !== rows * cols) throw new LocalError('damaged', 'This local copy is damaged: the data table is incomplete.');
  const table: number[][] = [];
  for (let i = 0; i < rows; i++) { table.push(Array.from(cells.subarray(i * cols, (i + 1) * cols))); yield; }
  return table;
}
/** The dataset with its tables (also those of the second table and of the batch correction) as typed arrays, or back. */
function* convert(x: unknown, back: boolean, depth = 0): Generator<void, unknown> {
  if (isGrid(x)) return back ? yield* fromGrid(x) : x;
  if (Array.isArray(x)) {
    if (!back && Array.isArray(x[0])) return (yield* toGrid(x)) ?? x;
    if (depth > 2 || x.length > 100 || !isPlain(x[0])) return x;
    const out = [];
    for (const v of x) out.push(yield* convert(v, back, depth + 1));
    return out;
  }
  if (depth > 2 || !isPlain(x) || Object.keys(x).length > 100) return x;
  const out: [string, unknown][] = []; // not by assignment: a taxon can have a name like “__proto__”
  for (const [k, v] of Object.entries(x)) out.push([k, yield* convert(v, back, depth + 1)]);
  return Object.fromEntries(out);
}
/** Roughly what a value takes up on the disk. */
function* weigh(x: unknown): Generator<void, number> {
  if (typeof x === 'string') return x.length + 2;
  if (!x || typeof x !== 'object') return 8;
  if (ArrayBuffer.isView(x)) return x.byteLength;
  let n = 4;
  for (const [k, v] of Object.entries(x)) n += (Array.isArray(x) ? 0 : k.length + 2) + (typeof v === 'string' ? v.length + 2 : typeof v === 'number' ? 8 : yield* weigh(v));
  yield;
  return n;
}

const finish = <T,>(steps: Generator<void, T>): T => { for (;;) { const s = steps.next(); if (s.done) return s.value; } };
// a message comes back at once; a timer waits for 4 ms or more, and for a second in a hidden tab
const turn = () => new Promise<void>((done) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); done(); }; c.port2.postMessage(0); });
/** Does the steps in pieces of a few milliseconds, so that the page stays usable. */
async function inPieces<T>(steps: Generator<void, T>, signal?: AbortSignal): Promise<T> {
  for (let since = performance.now(); ;) {
    const s = steps.next();
    if (s.done) return s.value;
    if (performance.now() - since > 8) { await turn(); signal?.throwIfAborted(); since = performance.now(); }
  }
}

// ---------- saving ----------
interface Entry extends Omit<LocalEntry, 'inUse'> { format: number; /** name of the dataset */ of: string; label?: Written['label']; data: { key: number; bytes: number }[] }
interface State { format: number; session: Omit<SessionFile, 'dataset' | 'studies'>; dataset: number; studies: (Omit<Study, 'ds'> & { ds: number })[] }
interface Packed { ds: Dataset; value: unknown; bytes: number }

function* pack(ds: Dataset): Generator<void, Packed> {
  const { hostOf: _h, ...own } = ds; // as in the file: a derived table does not take its origin along
  const value = yield* convert(own, false);
  return { ds, value, bytes: yield* weigh(value) };
}
const data = (tx: IDBTransaction) => tx.objectStore('data');
const LOST = Symbol('the tables are gone');
const allOf = (id: string) => IDBKeyRange.bound([id], [id, []]); // an array comes after every number

export interface PutOptions { kind?: LocalEntry['kind']; /** the page is closing: no pauses, everything is asked for before this returns */ atOnce?: boolean; signal?: AbortSignal }
/** Writes one copy; `id` is new (`newLocalId`) or the one to replace. Throws a LocalError, and then the copy from before is unchanged.
 *  Of several writes of one copy at the same time the newest decides; an earlier one gives way and ends with it. */
export function put(id: string, w: Workspace, options: PutOptions = {}): Promise<LocalEntry> {
  const me = {} as Writing['newest'], count = (busy.get(id)?.count ?? 0) + 1;
  busy.set(id, { count, newest: me });
  me.over = write(id, w, me, options).finally(() => { const b = busy.get(id)!; if (--b.count === 0) busy.delete(id); });
  return me.over;
}
async function write(id: string, w: Workspace, me: Writing['newest'], { kind = 'auto', atOnce = false, signal }: PutOptions): Promise<LocalEntry> {
  const mayWrite = () => { signal?.throwIfAborted(); if (!localSetting().on) throw problem('off'); };
  mayWrite();
  const sets = [...new Set([w.dataset, ...w.studies.map((s) => s.ds)])];
  try {
    for (let attempt = 0; ; attempt++) {
      const base = db ?? (await open(true))!; // no wait when it is open already
      // beside another write of this copy nobody knows which tables will be there, so all of them are written
      const last = written.get(id), before = busy.get(id)!.count > 1 ? undefined : last, fresh: Packed[] = [];
      for (const ds of sets) if (!before?.data.has(ds)) fresh.push(atOnce ? finish(pack(ds)) : await inPieces(pack(ds), signal));
      const known = new Map<Dataset, { key: number; bytes: number }>();
      let next = last?.next ?? 0;
      for (const ds of sets) known.set(ds, before?.data.get(ds) ?? { key: next++, bytes: fresh.find((f) => f.ds === ds)!.bytes });
      const key = (ds: Dataset) => known.get(ds)!.key;
      const { dataset, settings: st, rResults: r } = w, old = last?.results.get(dataset);
      const results = !r ? undefined : old && old.r === r && old.st === st ? old : { st, r, saved: packResults(dataset, st, r) };
      let whole: SessionFile;
      try { whole = sessionOf({ ...w, studies: [], rResults: null }); } catch (e) { throw new LocalError('failed', `The local copy was not written: ${(e as Error).message}`); }
      const { dataset: _d, ...session } = whole;
      const state: State = { format: FORMAT, session: { ...session, ...(results ? { results: results.saved } : {}) }, dataset: key(dataset), studies: w.studies.map(({ ds, ...s }) => ({ ...s, ds: key(ds) })) };
      const bytes = [...known.values()].reduce((n, d) => n + d.bytes, finish(weigh(state)));
      const entry = (label: Written['label']): Entry => ({
        id, name: label?.of === dataset.name ? label.name : dataset.name, of: dataset.name, ...(label?.of === dataset.name ? { label } : {}),
        samples: dataset.samples.length, features: dataset.features.length, saved: Date.now(), bytes, kind, format: FORMAT, data: [...known.values()],
      });
      const all = (tx: IDBTransaction, label: Written['label'], give: (x: Entry) => void) => {
        const e = entry(label), using = new Set(e.data.map((d) => d.key));
        if (before) { for (const d of before.all) if (!using.has(d.key)) data(tx).delete([id, d.key]); } else data(tx).delete(allOf(id));
        for (const f of fresh) data(tx).put(f.value, [id, key(f.ds)]);
        tx.objectStore('state').put(state, id);
        tx.objectStore('entries').put(e, id);
        give(e);
      };
      mayWrite(); // the setting can have changed while the table was packed
      const { newest } = busy.get(id)!;
      if (newest !== me) return await newest.over;
      let done: Entry;
      try {
        done = (await transact<Entry>(base, 'readwrite', (tx, give, stop) => {
          if (atOnce) return all(tx, last?.label ?? named.get(id), give);
          const old = tx.objectStore('entries').get(id) as IDBRequest<Entry | undefined>;
          old.onsuccess = () => {
            const there = new Set(old.result?.data.map((d) => d.key));
            // deleted, or written by another page: the tables that were to be left out are not there
            if (before && !before.all.every((d) => there.has(d.key))) return stop(LOST);
            try { all(tx, old.result?.label, give); } catch (e) { stop(e); }
          };
        }, atOnce))!;
      } catch (e) {
        const closed = (e as { name?: string } | null)?.name === 'InvalidStateError';
        if (attempt || !(e === LOST || closed)) throw e;
        if (closed) forget(); else written.delete(id);
        continue; // once more, with every table
      }
      written.set(id, { of: dataset.name, label: done.label, next, data: new WeakMap(known), all: done.data, results: new WeakMap(results ? [[dataset, results]] : []) });
      tell({ what: 'saved', id });
      return listed(done);
    }
  } catch (e) { if (signal?.aborted) throw e; throw readable(e); }
}

// ---------- the list ----------
const listed = ({ id, name, samples, features, saved, bytes, kind }: Entry, inUse = false): LocalEntry => ({ id, name, samples, features, saved, bytes, kind, ...(inUse ? { inUse } : {}) });
const isEntry = (e: unknown): e is Entry => isPlain(e) && typeof e.id === 'string' && typeof e.name === 'string' && Number.isFinite(e.saved) && Number.isFinite(e.bytes) && Array.isArray(e.data);

/** A new name for a copy. It says nothing about the data. */
export const newLocalId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

const mine = new Set<string>();
/** Marks a copy as open in this tab, for as long as the page lives or until the returned function is called. Null: another tab has it,
 *  or this browser cannot tell. */
export async function holdLocal(id: string): Promise<(() => void) | null> {
  if (typeof navigator === 'undefined' || !navigator.locks) return null;
  return new Promise((done) => {
    // a page that reloads may have to wait for a moment until the lock of the page before is free
    navigator.locks.request(LOCK + id, { signal: AbortSignal.timeout(600) }, () => new Promise<void>((free) => {
      mine.add(id);
      done(() => { mine.delete(id); free(); });
    })).catch(() => done(null));
  });
}
async function inTabs(): Promise<Set<string>> {
  try { return new Set((await navigator.locks.query()).held?.flatMap((l) => (l.name?.startsWith(LOCK) ? [l.name.slice(LOCK.length)] : []))); } catch { return new Set(mine); }
}

const entriesOf = async () => ((await run<unknown[]>(false, 'readonly', (tx, give) => { const all = tx.objectStore('entries').getAll(); all.onsuccess = () => give(all.result); })) ?? []).filter(isEntry);

/** Every copy, the newest first. Copies that are older than the setting allows are deleted before. */
export async function list(): Promise<LocalEntry[]> {
  await expire();
  const [all, open] = [await entriesOf(), await inTabs()];
  return all.sort((a, b) => b.saved - a.saved).map((e) => listed(e, open.has(e.id) && !mine.has(e.id)));
}

/** What the copies take up, and what the browser would still give (undefined when it does not say). */
export async function sizes(): Promise<{ entries: number; bytes: number; free?: number }> {
  const all = await entriesOf();
  let free: number | undefined;
  try { const { quota, usage } = await navigator.storage.estimate(); if (quota !== undefined) free = Math.max(0, quota - (usage ?? 0)); } catch { /* not every browser says */ }
  return { entries: all.length, bytes: all.reduce((n, e) => n + e.bytes, 0), ...(free !== undefined ? { free } : {}) };
}

export async function rename(id: string, name: string): Promise<void> {
  const clean = name.trim().slice(0, 200);
  if (!clean) throw new LocalError('failed', 'Give the copy a name.');
  const found = await run<boolean>(false, 'readwrite', (tx, give) => {
    const entries = tx.objectStore('entries'), old = entries.get(id) as IDBRequest<Entry | undefined>;
    old.onsuccess = () => { if (old.result) { entries.put({ ...old.result, name: clean, label: { name: clean, of: old.result.of } }, id); give(true); } };
  });
  if (!found) throw problem('missing');
  tell({ what: 'renamed', id, name: clean });
}

async function drop(ids: string[]) {
  if (!ids.length) return;
  await run(false, 'readwrite', (tx) => { for (const id of ids) { tx.objectStore('entries').delete(id); tx.objectStore('state').delete(id); data(tx).delete(allOf(id)); } });
  tell({ what: 'removed', ids });
}
export const remove = (id: string) => drop([id]);

/** Deletes every copy. When the setting is off, the database and the setting go too, and nothing is left. */
export async function removeAll(): Promise<void> {
  await run(false, 'readwrite', (tx) => { for (const s of STORES) tx.objectStore(s).clear(); });
  tell({ what: 'removed', ids: 'all' });
  if (localSetting().on) return;
  db?.close();
  forget();
  await new Promise<void>((done) => {
    // the copies are gone already; an old page that holds the empty database must not keep the user waiting
    const timer = setTimeout(done, 2000), end = () => { clearTimeout(timer); done(); };
    try { const r = indexedDB.deleteDatabase(NAME); r.onsuccess = end; r.onerror = (e) => { e.preventDefault(); end(); }; } catch { end(); }
  });
  try { localStorage.removeItem(SETTING); } catch { /* storage is switched off */ }
}

/** Deletes the copies that are older than the setting allows, except those that are open in a tab. Returns how many. */
export async function expire(now = Date.now()): Promise<number> {
  const { days } = localSetting();
  if (days === 'always') return 0;
  const old = (await entriesOf()).filter((e) => now - e.saved > Number(days) * 86_400_000);
  if (!old.length) return 0;
  const open = await inTabs(), ids = old.map((e) => e.id).filter((id) => !open.has(id));
  await drop(ids);
  return ids.length;
}

// ---------- opening ----------
/** A workspace, and in sentences what could not be used. */
export interface OpenedCopy { workspace: Workspace; notes: string[] }

/** One copy, checked like a session file before it is given. It changes nothing. `known`: the page for the one that was open. */
export async function get(id: string, known: (tab: string) => TabId = (t) => t as TabId): Promise<OpenedCopy> {
  const found = await run<{ entry?: Entry; state?: State; sets: Map<number, unknown> }>(false, 'readonly', (tx, give) => {
    const entry = tx.objectStore('entries').get(id), state = tx.objectStore('state').get(id), keys = data(tx).getAllKeys(allOf(id)), values = data(tx).getAll(allOf(id));
    values.onsuccess = () => give({ entry: entry.result, state: state.result, sets: new Map(keys.result.map((k, i) => [(k as [string, number])[1], values.result[i]])) });
  });
  if (!found?.entry) throw problem('missing');
  const { entry, state, sets } = found;
  if (entry.format > FORMAT) throw problem('newer');
  const damaged = (why: string) => new LocalError('damaged', `This local copy is damaged: ${why}`);
  if (!isPlain(state) || !isPlain(state.session) || !Array.isArray(state.studies) || !sets.has(state.dataset)) throw damaged('a part of it is missing.');
  const unpack = async (key: number) => await inPieces(convert(sets.get(key), true));
  try {
    const dataset = readDataset(await unpack(state.dataset)), { features, metaFields, isRelative, measure } = dataset;
    // the rest passes the check of a session file; its table is one sample of zeros there, so that no cell has to be turned into text
    const bare = { name: 'bare', source: '', samples: ['one'], features, metaFields, isRelative, measure, counts: features.map(() => [0]), taxonomy: {}, metadata: {} };
    const { results, ...session } = state.session;
    const file = parseSession(JSON.stringify({ ...session, dataset: bare }));
    const others = new Map<number, Dataset>();
    for (const { ds } of state.studies) if (ds !== state.dataset && sets.has(ds) && !others.has(ds)) others.set(ds, await unpack(ds) as Dataset);
    const meta = readStudies(state.studies.map((s) => ({ ...s, ds: s.ds === state.dataset ? 'open' : others.get(s.ds) })), dataset, readDataset);
    const r = readResults(results, dataset, file.settings);
    named.set(id, entry.label);
    return {
      workspace: workspaceOf({ ...file, dataset, opened: { studies: meta.studies, rResults: r.rResults } }, known),
      notes: [...file.notes, ...meta.notes, ...r.notes].map((n) => n.replace(/the file/g, 'the copy')),
    };
  } catch (e) {
    if (e instanceof LocalError) throw e;
    throw damaged((e as Error).message.replace(/^The session file is damaged: /, ''));
  }
}
