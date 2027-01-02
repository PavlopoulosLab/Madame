// Local copies (lib/io/localAnalyses.ts) and the autosave (app/workspace/autosave.ts), against a small IndexedDB in memory with
// switches for what goes wrong in browsers. The same in real browsers: e2e/local_copies.spec.ts.
import { strict as assert } from 'node:assert';
import { createAutosave } from '../app/workspace/autosave';
import type { Workspace } from '../app/workspace/types';
import { defaultSettings } from '../lib/core/defaults';
import type { Dataset } from '../lib/core/types';
import * as local from '../lib/io/localAnalyses';

// ---------- IndexedDB in memory: only what the module uses ----------
type Key = string | (string | number)[];
interface Range { lo: string; hi: string }
const text = (k: Key) => (Array.isArray(k) ? `${k[0]}/${k.length > 1 ? (Array.isArray(k[1]) ? '~' : String(k[1]).padStart(6, '0')) : ''}` : k);
const broken = { absent: false, silent: false, quota: false, quotaAtEnd: false, abort: false, version: 0, closed: false };
const disk = new Map<string, { version: number; stores: Map<string, Map<string, { key: Key; value: unknown }>>; open: Set<FakeDb> }>();
const puts: string[] = []; // every write, as "store key"
const fault = (name: string) => new DOMException(name, name);
const soon = (f: () => void) => setTimeout(f, 0);

class Req { result: any; error: unknown = null; transaction: any = null; onsuccess: any; onerror: any; onupgradeneeded: any; onblocked: any }
const event = (target: unknown) => ({ target, preventDefault() { /* nothing to prevent here */ } });
class Tx {
  oncomplete: any; onabort: any; onerror: any; error: unknown = null;
  private queue: (() => void)[] = []; private state: 'active' | 'committing' | 'over' = 'active';
  private before: Map<string, Map<string, { key: Key; value: unknown }>>;
  private static line: Tx[] = []; // one after the other, as browsers do with transactions that write to the same stores
  constructor(readonly db: FakeDb, private upgrade = false) {
    this.before = new Map();
    if (!upgrade) { Tx.line.push(this); soon(() => this.step()); }
  }
  step() {
    while (Tx.line.length && Tx.line[0].state === 'over') Tx.line.shift();
    if (this.state === 'over') return;
    if (!this.upgrade && Tx.line[0] !== this) { soon(() => this.step()); return; }
    if (!this.before.size) this.before = new Map([...this.db.at.stores].map(([n, s]) => [n, new Map(s)]));
    const next = this.queue.shift();
    if (next) { next(); soon(() => this.step()); return; }
    if (broken.quotaAtEnd && puts.length) { this.error = fault('QuotaExceededError'); return this.undo(); }
    if (broken.abort) return this.undo();
    this.state = 'over'; this.oncomplete?.(event(this));
  }
  commit() { this.state = 'committing'; }
  abort() { if (this.state !== 'active') throw fault('InvalidStateError'); this.undo(); }
  private undo() { this.state = 'over'; this.queue = []; for (const [n, s] of this.before) this.db.at.stores.set(n, s); soon(() => this.onabort?.(event(this))); }
  ask(work: () => unknown, write?: string): Req {
    if (this.state !== 'active') throw fault('TransactionInactiveError');
    const r = new Req();
    if (write) puts.push(write);
    this.queue.push(() => {
      if (write && broken.quota) { r.error = this.error = fault('QuotaExceededError'); r.onerror?.(event(r)); this.onerror?.(event(r)); return this.undo(); }
      r.result = work(); r.onsuccess?.(event(r));
    });
    return r;
  }
  objectStore(name: string) {
    const rows = () => this.db.at.stores.get(name)!, hit = (k: Key | Range) => (x: string) => (typeof k === 'object' && 'lo' in k ? x >= k.lo && x <= k.hi : x === text(k as Key));
    const all = (k?: Range) => [...rows()].filter(([x]) => !k || hit(k)(x)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v);
    return {
      get: (k: Key) => this.ask(() => structuredClone(rows().get(text(k))?.value)),
      getAll: (k?: Range) => this.ask(() => all(k).map((v) => structuredClone(v.value))),
      getAllKeys: (k?: Range) => this.ask(() => all(k).map((v) => v.key)),
      put: (value: unknown, key: Key) => { const copy = structuredClone(value); return this.ask(() => void rows().set(text(key), { key, value: copy }), `${name} ${text(key)}`); },
      delete: (k: Key | Range) => this.ask(() => { for (const x of [...rows().keys()].filter(hit(k))) rows().delete(x); }),
      clear: () => this.ask(() => rows().clear()),
    };
  }
}
class FakeDb {
  onversionchange: any; onclose: any; closed = false;
  constructor(readonly name: string) { }
  get at() { return disk.get(this.name)!; }
  transaction() { if (this.closed) throw fault('InvalidStateError'); return new Tx(this); }
  createObjectStore(n: string) { this.at.stores.set(n, new Map()); }
  close() { this.closed = true; disk.get(this.name)?.open.delete(this); }
}
const fake = {
  open(name: string, version: number) {
    if (broken.absent) throw fault('SecurityError');
    const r = new Req();
    if (broken.silent) return r;
    soon(() => {
      if (broken.version > version) { r.error = fault('VersionError'); return r.onerror?.(event(r)); }
      const db = new FakeDb(name), isNew = !disk.has(name);
      if (isNew) {
        disk.set(name, { version, stores: new Map(), open: new Set() });
        let off = false;
        r.result = db; r.transaction = { abort: () => { off = true; } };
        r.onupgradeneeded?.(event(r));
        if (off) { disk.delete(name); r.error = fault('AbortError'); r.result = undefined; return r.onerror?.(event(r)); }
      }
      disk.get(name)!.open.add(db); r.result = db; r.onsuccess?.(event(r));
    });
    return r;
  },
  deleteDatabase(name: string) {
    const r = new Req();
    for (const d of [...(disk.get(name)?.open ?? [])]) d.onversionchange?.();
    soon(() => { disk.delete(name); r.onsuccess?.(event(r)); });
    return r;
  },
};
const storage = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };
const kept = storage(), tab = storage();
const page = Object.assign(new EventTarget(), { visibilityState: 'visible' }), win = new EventTarget();
for (const [k, value] of Object.entries({ indexedDB: fake, localStorage: kept, sessionStorage: tab, document: page, window: win, IDBKeyRange: { bound: (a: Key, b: Key): Range => ({ lo: text(a), hi: text(b) }) } }))
  Object.defineProperty(globalThis, k, { value, configurable: true });

// ---------- helpers ----------
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, ok: () => boolean) => { for (let i = 0; i < 400; i++) { if (ok()) return; await wait(5); } assert.fail(`timed out: ${what}`); };
const study = (name = 'Gut study', counts = [[1, 300, 70000], [0, 5, 2], [9, 0, 4]]): Dataset => ({
  name, source: 'table.tsv', samples: ['A', 'B', 'C'], features: ['t1', 't2', 't3'], counts, isRelative: false, notes: ['a note'],
  taxonomy: { t1: ['Bacteria', 'P', 'C', 'O', 'F', 'Gen1', ''], t2: ['Bacteria', 'P', 'C', 'O', 'F', 'Gen2', ''] },
  metadata: { A: { group: 'x' }, B: { group: 'y' }, C: { group: 'y' } }, metaFields: ['group'], ref: { kind: 'upload' },
});
const workspace = (dataset = study(), more: Partial<Workspace> = {}): Workspace => ({
  dataset, settings: defaultSettings(dataset), tab: 'beta', selected: ['Gen1'], branches: [{ name: 'loose', settings: { ...defaultSettings(dataset), minPrevalence: 0.2 }, summary: 'x against y' }],
  lists: [{ id: 'l1', name: 'mine', taxa: ['Gen1'], source: 'me' }], palette: 'madame', kept: { 'beta method': 'nmds' }, figureStyles: {}, figureColors: {},
  texts: { draft: { text: 'My words', source: 'v' }, checklist: { '1.0': 'yes' } }, studies: [], rResults: null, ...more,
});
const stored = () => [...(disk.get('madame-analyses')?.stores ?? [])].map(([n, s]) => [n, s.size]);
const fails = async (work: Promise<unknown>, kind: string) => { const e = await work.then(() => assert.fail(`${kind}: nothing was thrown`), (x) => x); assert.equal(e.kind, kind, String(e)); assert.ok(e.message.length > 20 && !/undefined|Error/.test(e.message), e.message); };
const reset = async () => { Object.assign(broken, { absent: false, silent: false, quota: false, quotaAtEnd: false, abort: false, version: 0 }); local.setLocalSetting({ on: false, days: '7' }); await local.removeAll(); assert.equal(disk.size, 0); kept.m.clear(); tab.m.clear(); puts.length = 0; };
const nothing = (when: string) => { assert.deepEqual([disk.size, [...kept.m.keys()], [...tab.m.keys()], puts], [0, [], [], []], when); };

// ---------- off by default, and then nothing at all is written ----------
{
  assert.deepEqual(local.localSetting(), { on: false, days: '7' });
  const auto = createAutosave({ rest: 5, most: 10, retry: 10 }), w = workspace();
  let change = () => { };
  const stop = auto.start(() => w, (f) => { change = f; return () => { }; });
  change(); await wait(40);
  page.visibilityState = 'hidden'; page.dispatchEvent(new Event('visibilitychange')); win.dispatchEvent(new Event('pagehide')); page.visibilityState = 'visible';
  await auto.flush();
  assert.equal(await auto.adopt('abc', w), false);
  assert.equal(auto.status().state, 'off');
  await fails(local.put('x', w), 'off');
  assert.deepEqual(await local.list(), []);
  assert.equal(await local.expire(), 0);
  assert.equal((await local.sizes()).bytes, 0);
  assert.deepEqual(await local.localSupport(), { ok: true });
  await local.remove('x'); await local.removeAll();
  await fails(local.get('x'), 'missing');
  local.setLocalSetting({ on: false, days: '30' }); // to switch off what was never on
  stop();
  nothing('while the setting is off');
  kept.m.set('madame-local-copies', '{"on":"yes","days":"99"}');
  assert.deepEqual(local.localSetting(), { on: false, days: '7' }, 'a strange setting is no yes');
  kept.m.clear();
}

// ---------- a copy comes back as it was ----------
{
  local.setLocalSetting({ on: true, days: '7' });
  const other = study('Other study', [[0.5, 1.25, 3], [0, 0, 1], [1, 2, 3]]);
  other.isRelative = true;
  const ds: Dataset = { ...study(), omics: [{ name: 'metabolites', features: ['m1', 'm2'], samples: ['A', 'B', 'C'], values: [[0.1, NaN, -3], [1e-300, 2 ** 40, 0]] }, { name: 'whole', features: ['w'], samples: ['A', 'B', 'C'], values: [[1, 0, -0]] }], batchCorrection: { field: 'group', covariates: [], nAdjusted: 1, original: [[1, 2, 3], [4, 5, 6], [7, 8, 300]] } };
  const open: Dataset = { ...ds, hostOf: study('virome') };
  const w = workspace(open, { studies: [{ id: 's1', name: 'Other', ds: other, field: 'group', a: 'x', b: 'y' }, { id: 's2', name: 'This', ds: open, field: 'group', a: 'x', b: 'y' }] });
  const before = structuredClone(w);
  const e = await local.put('one', w);
  assert.deepEqual(w, before, 'saving changes nothing');
  assert.deepEqual([e.name, e.samples, e.features, e.kind], ['Gut study', 3, 3, 'auto']);
  assert.ok(e.bytes > 300 && e.bytes < 20000, String(e.bytes));
  assert.deepEqual(stored(), [['entries', 1], ['data', 2], ['state', 1]], 'the open data are not stored twice');
  const cells = (disk.get('madame-analyses')!.stores.get('data')!.get('one/000000')!.value as any);
  assert.ok(cells.counts.cells instanceof Uint32Array && cells.omics[0].values.cells instanceof Float64Array && cells.batchCorrection.original.cells instanceof Uint16Array);
  const { workspace: back, notes } = await local.get('one');
  assert.deepEqual(notes, []);
  const plain = (x: unknown) => structuredClone(x);
  for (const k of ['counts', 'samples', 'features', 'omics', 'batchCorrection', 'notes', 'metaFields', 'isRelative', 'name'] as const) assert.deepEqual(back.dataset[k], ds[k], k);
  assert.deepEqual(plain({ ...back.dataset.metadata.A }), { group: 'x' });
  assert.ok(Object.is(back.dataset.omics![1].values[0][2], -0), 'lossless to the sign of zero');
  assert.equal('hostOf' in back.dataset, false);
  for (const k of ['settings', 'tab', 'selected', 'branches', 'lists', 'palette', 'kept', 'texts'] as const) assert.deepEqual(back[k], w[k], k);
  assert.equal(back.studies.length, 2);
  assert.deepEqual(back.studies[0].ds.counts, other.counts);
  assert.equal(back.studies[1].ds, back.dataset);

  // the table is written once; after that only the small parts are
  puts.length = 0;
  await local.put('one', { ...w, settings: { ...w.settings, alpha: 0.01 } });
  assert.deepEqual(puts.map((p) => p.split(' ')[0]).sort(), ['entries', 'state']);
  assert.equal((await local.get('one')).workspace.settings.alpha, 0.01);
  puts.length = 0;
  await local.put('one', { ...w, dataset: { ...w.dataset, name: 'Changed' }, studies: [] });
  assert.equal(puts.filter((p) => p.startsWith('data')).length, 1);
  assert.deepEqual(stored(), [['entries', 1], ['data', 1], ['state', 1]], 'tables that are not used any more are deleted');

  // names
  await local.rename('one', '  My name ');
  assert.equal((await local.put('one', { ...w, dataset: { ...w.dataset, name: 'Changed' }, studies: [] })).name, 'My name', 'a name of the user stays');
  assert.equal((await local.put('one', w)).name, 'Gut study', 'but not for other data');
  await fails(local.rename('none', 'x'), 'missing');
  await fails(local.rename('one', '  '), 'failed');

  // values in page choices that cannot be written do not stop the copy
  await local.put('one', { ...w, kept: { good: [1, 2], bad: () => 1, set: new Set([1]), long: 'x'.repeat(30_000) } });
  assert.deepEqual((await local.get('one')).workspace.kept, { good: [1, 2] });

  // R results come back for the same data and settings only
  const rows = [{ effect: 1, p: 0.01, q: 0.02 }, { effect: -1, p: 0.5, q: 0.5 }];
  const small = workspace(study(), { settings: { ...defaultSettings(study()), minDepth: 0, minPrevalence: 0 } });
  const r = { key: 'k', defs: [{ id: 'r_x', name: 'X', short: 'X', desc: 'X' }], res: { r_x: [...rows, rows[1]] }, include: true, ran: '12:00' };
  await local.put('r', { ...small, rResults: r });
  const again = await local.get('r');
  assert.deepEqual(again.workspace.rResults?.res.r_x.map((x) => x.p), [0.01, 0.5, 0.5], again.notes.join());
  await reset();
}

// ---------- failures leave the copy from before ----------
{
  local.setLocalSetting({ on: true, days: '7' });
  const sound = workspace(), refused = { ...sound, settings: { ...sound.settings, filters: [{ kind: 'range' as const, field: 'group', min: 5, max: 4 }] } };
  await local.put('sound', sound);
  await fails(local.put('sound', refused), 'failed'); // a copy that could not be opened again does not take the place of a good one
  assert.deepEqual((await local.get('sound')).workspace.settings, sound.settings);
  await local.remove('sound');
  const w = workspace(), next = { ...w, dataset: study('New study'), settings: { ...w.settings, alpha: 0.2 } };
  await local.put('one', w);
  for (const how of ['quota', 'quotaAtEnd', 'abort'] as const) {
    broken[how] = true;
    await fails(local.put('one', next), how === 'abort' ? 'failed' : 'quota');
    await fails(local.put('two', next), how === 'abort' ? 'failed' : 'quota');
    broken[how] = false;
    assert.deepEqual((await local.list()).map((e) => [e.id, e.name]), [['one', 'Gut study']], how);
    assert.equal((await local.get('one')).workspace.settings.alpha, 0.05, how);
  }
  assert.equal((await local.put('one', next)).name, 'New study', 'it works again after a failure');
  assert.equal((await local.get('one')).workspace.dataset.name, 'New study');

  // deleted behind the back of the page, as another tab does: the table is written again with the next copy
  for (const s of disk.get('madame-analyses')!.stores.values()) s.clear();
  await local.put('one', next);
  assert.deepEqual((await local.get('one')).workspace.dataset.counts, next.dataset.counts);
  // the browser clears the storage while the database is open
  const open = [...disk.get('madame-analyses')!.open][0];
  disk.delete('madame-analyses'); open.closed = true; open.onclose?.();
  await local.put('one', next);
  assert.equal((await local.list()).length, 1);
  // closed without a word
  for (const d of disk.get('madame-analyses')!.open) d.closed = true;
  assert.equal((await local.list()).length, 1);
  for (const d of disk.get('madame-analyses')!.open) d.closed = true;
  await local.put('one', next);

  // the setting goes off while the table is being packed
  const big = study('Big', Array.from({ length: 3000 }, () => [1, 2, 3])); big.features = big.counts.map((_, i) => `f${i}`);
  const writing = local.put('big', workspace(big, { branches: [] }));
  local.setLocalSetting({ on: false, days: '7' });
  assert.ok(await writing.then((e) => e.id === 'big', (e) => e.kind === 'off'));
  const stopped = new AbortController();
  local.setLocalSetting({ on: true, days: '7' });
  stopped.abort();
  await assert.rejects(local.put('late', w, { signal: stopped.signal }), { name: 'AbortError' });
  assert.ok(!(await local.list()).some((e) => e.id === 'late'));
  await reset();
}

// ---------- two writes of one copy at the same time: the later one decides, and its tables are there ----------
{
  local.setLocalSetting({ on: true, days: '7' });
  const a = study('A'), b = study('B', [[7, 7, 7], [7, 7, 7], [7, 7, 7]]);
  for (let ms = 0; ms < 14; ms++) for (const atOnce of [true, false]) {
    await local.put('one', workspace(a));
    const first = local.put('one', workspace(b));
    if (ms) await wait(ms);
    const second = local.put('one', workspace(a), { atOnce });
    await Promise.all([first, second]);
    const got = (await local.get('one')).workspace.dataset;
    assert.deepEqual(got.counts, (got.name === 'A' ? a : b).counts, `${ms} ms, ${atOnce}`);
    assert.equal(got.name, 'A', `${ms} ms, ${atOnce}`);
    await local.put('one', workspace(b)); assert.deepEqual((await local.get('one')).workspace.dataset.counts, b.counts, 'and the next one is right again');
    assert.deepEqual(stored(), [['entries', 1], ['data', 1], ['state', 1]]);
  }
  // names of taxa and samples like parts of every object, and a name that the user gave before a reload
  const odd = study('Odd'); odd.taxonomy = JSON.parse('{"__proto__":["Bacteria","","","","","",""],"t1":["Bacteria","P","","","","",""]}');
  await local.put('odd', workspace(odd));
  assert.deepEqual(Object.keys((await local.get('odd')).workspace.dataset.taxonomy).sort(), ['__proto__', 't1']);
  await local.rename('odd', 'Mine'); await local.remove('one');
  for (const d of disk.get('madame-analyses')!.open) { d.closed = true; d.onclose?.(); } // as after a reload: this page knows nothing any more
  const again = (await local.get('odd')).workspace;
  assert.equal((await local.put('odd', again, { atOnce: true })).name, 'Mine');
  await reset();
}

// ---------- damaged copies, and copies of a newer MADAME ----------
{
  local.setLocalSetting({ on: true, days: '7' });
  const w = workspace(study(), { studies: [{ id: 's1', name: 'Other', ds: study('Other study'), field: 'group', a: 'x', b: 'y' }] });
  const spoil = async (store: string, change: (v: any) => void) => { await local.put('one', { ...w }); const s = disk.get('madame-analyses')!.stores.get(store)!; for (const [k, v] of s) if (k.startsWith('one') && !k.endsWith('1')) change(v.value); };
  for (const [store, change] of [
    ['data', (v) => { v.counts.cells = v.counts.cells.slice(1); }], ['data', (v) => { v.counts = 'x'; }], ['data', (v) => { v.samples = ['A', 'A', 'B']; }], ['data', (v) => { v.counts.cells = new Float64Array(9).fill(-1); }],
    ['state', (v) => { v.session.settings.alpha = 'x'; }], ['state', (v) => { v.session.settings.groupField = 'gone'; }], ['state', (v) => { v.dataset = 7; }], ['state', (v) => { delete v.session; }],
  ] as [string, (v: any) => void][]) { await spoil(store, change); await fails(local.get('one'), 'damaged'); await local.remove('one'); }
  await spoil('entries', (v) => { v.format = 99; });
  await fails(local.get('one'), 'newer');
  await local.remove('one');
  await spoil('state', (v) => { v.session.kept = 5; v.studies[0].ds = 9; v.session.texts = { draft: 3 }; });
  const r = await local.get('one');
  assert.equal(r.notes.length, 3, r.notes.join(' '));
  assert.deepEqual([r.workspace.studies, r.workspace.kept, r.workspace.texts], [[], {}, {}]);
  disk.get('madame-analyses')!.stores.get('entries')!.set('junk', { key: 'junk', value: 5 });
  assert.equal((await local.list()).length, 1, 'a record that is none is not listed');
  await reset();
}

// ---------- age, lists and deletion ----------
{
  local.setLocalSetting({ on: true, days: '7' });
  const now = Date.now(), day = 86_400_000, age = (id: string, days: number) => { (disk.get('madame-analyses')!.stores.get('entries')!.get(id)!.value as any).saved = now - days * day; };
  const ids = ['a', 'b', 'c'];
  for (const id of ids) await local.put(id, workspace(study(id)), { kind: id === 'c' ? 'kept' : 'auto' });
  age('a', 2); age('b', 8); age('c', 40);
  assert.deepEqual([(await local.sizes()).entries, (await local.sizes()).bytes > 500], [3, true]);
  local.setLocalSetting({ on: true, days: 'always' });
  assert.deepEqual((await local.list()).map((e) => e.id), ['a', 'b', 'c']);
  const free = await local.holdLocal('c');
  assert.ok(free, 'this Node has locks');
  assert.equal(await local.holdLocal('c'), null, 'one tab at a time');
  local.setLocalSetting({ on: true, days: '7' });
  assert.equal(await local.expire(now), 1);
  assert.deepEqual((await local.list()).map((e) => [e.id, e.inUse]), [['a', undefined], ['c', undefined]], 'the copy that is open stays; in this tab it is not "in another tab"');
  free();
  await wait(5);
  local.setLocalSetting({ on: true, days: '1' });
  assert.deepEqual(await local.list(), [], 'the list deletes what is too old');
  assert.deepEqual(stored(), [['entries', 0], ['data', 0], ['state', 0]]);
  for (const id of ids) await local.put(id, workspace(study(id)));
  await local.remove('b');
  assert.deepEqual(stored(), [['entries', 2], ['data', 2], ['state', 2]]);
  await local.removeAll();
  assert.deepEqual([stored(), kept.m.size], [[['entries', 0], ['data', 0], ['state', 0]], 1], 'while it is on, the setting stays');
  await local.put('a', workspace());
  local.setLocalSetting({ on: false, days: '7' });
  assert.equal((await local.list()).length, 1, 'switched off and kept: still listed');
  assert.ok(await local.get('a'), 'and it opens');
  await local.removeAll();
  puts.length = 0;
  nothing('switched off and deleted');
}

// ---------- browsers that cannot ----------
{
  local.setLocalSetting({ on: true, days: '7' });
  broken.absent = true;
  assert.equal((await local.localSupport() as { kind: string }).kind, 'unavailable');
  await fails(local.put('x', workspace()), 'unavailable');
  await fails(local.list(), 'unavailable');
  Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true });
  await fails(local.put('x', workspace()), 'unavailable');
  Object.defineProperty(globalThis, 'indexedDB', { value: fake, configurable: true });
  broken.absent = false; broken.version = 2;
  await fails(local.put('x', workspace()), 'newer');
  broken.version = 0; broken.silent = true;
  await fails(local.put('x', workspace()), 'unavailable'); // after 8 s
  broken.silent = false;
  await local.put('x', workspace());
  await reset();
}

// ---------- the autosave ----------
{
  local.setLocalSetting({ on: true, days: '7' });
  let w: Workspace | null = workspace(), change = () => { };
  const auto = createAutosave({ rest: 40, most: 200, retry: 400 }), seen: string[] = [];
  auto.subscribe(() => seen.push(auto.status().state));
  const stop = auto.start(() => w, (f) => { change = f; return () => { change = () => { }; }; });
  const saves = () => puts.filter((p) => p.startsWith('state')).length;
  const alpha = (x: number) => { w = { ...w!, settings: { ...w!.settings, alpha: x } }; change(); };
  await until('the first copy', () => auto.status().state === 'local');
  assert.deepEqual(seen, ['unsaved', 'saving', 'local']);
  assert.equal(auto.status().workspace, w);
  assert.ok(Math.abs(auto.status().saved! - Date.now()) < 2000);
  const mine = auto.current()!;
  assert.equal(tab.m.get('madame-local-tab'), mine);

  // the same state again, also as new objects, is not written again
  w = structuredClone({ ...w!, dataset: null as never }) as Workspace; w = { ...w, dataset: (auto.status().workspace as Workspace).dataset };
  change(); await wait(260);
  assert.equal(saves(), 1);
  assert.equal(auto.status().state, 'local');

  // many changes: at most one copy in the time set for it, with the newest state
  const start = Date.now();
  for (let i = 1; i <= 30; i++) { alpha(i / 1000); await wait(10); }
  await wait(300);
  assert.ok(saves() - 1 <= Math.ceil((Date.now() - start) / 200) && saves() > 1, `${saves()} copies`);
  assert.equal((await local.get(mine)).workspace.settings.alpha, 0.03);
  assert.equal((await local.list()).length, 1, 'one copy for a tab');

  // the page is hidden or closed: at once, and only once for both events
  let n = saves();
  alpha(0.07); assert.equal(auto.status().state, 'unsaved');
  page.visibilityState = 'hidden'; page.dispatchEvent(new Event('visibilitychange')); win.dispatchEvent(new Event('pagehide')); page.visibilityState = 'visible';
  assert.equal(saves(), n + 1, 'asked for before the event is over');
  await until('the last copy', () => auto.status().state === 'local');
  assert.equal(saves(), n + 1);
  assert.equal((await local.get(mine)).workspace.settings.alpha, 0.07);

  // no room: says so, keeps the older copy, tries again with the next change and when copies are deleted
  broken.quota = true;
  alpha(0.08); await auto.flush();
  assert.equal(auto.status().state, 'failed');
  assert.match(auto.status().problem!, /no room/);
  broken.quota = false;
  assert.equal((await local.get(mine)).workspace.settings.alpha, 0.07);
  await local.remove('another');
  await until('the next try', () => auto.status().state === 'local');
  assert.equal((await local.get(mine)).workspace.settings.alpha, 0.08);

  // a copy that the user deletes does not come back before something changes
  n = saves();
  await local.removeAll();
  assert.equal(auto.status().state, 'unsaved');
  change(); await wait(260); await auto.flush();
  assert.deepEqual([saves(), auto.status().state], [n, 'unsaved']);
  alpha(0.09); await until('a copy after a change', () => auto.status().state === 'local');
  assert.deepEqual((await local.get(mine)).workspace.dataset.counts, w!.dataset.counts);

  // an example that nobody changed is not written over the copy
  const old = w; w = null; change(); await wait(260); await auto.flush();
  assert.equal((await local.list())[0].name, 'Gut study');
  w = old;

  // another analysis in this tab: the copy of the one that leaves gets its newest state and stays, and is used again when it comes back
  {
    const first = w!, next = workspace(study('Derived table'));
    alpha(0.11); const newest = w!; // not written yet
    auto.moved(next); w = next; change();
    assert.equal(auto.status().state, 'unsaved');
    await until('the copy of the next', () => auto.status().state === 'local');
    assert.notEqual(auto.current(), mine);
    assert.deepEqual((await local.list()).map((e) => e.name).sort(), ['Derived table', 'Gut study']);
    assert.equal((await local.get(mine)).workspace.settings.alpha, 0.11, 'nothing of it is lost');
    const other = auto.current()!;
    auto.moved(newest); w = newest; alpha(0.12);
    await until('back', () => auto.status().state === 'local');
    assert.deepEqual([auto.current(), (await local.list()).length, (await local.get(mine)).workspace.settings.alpha], [mine, 2, 0.12]);
    auto.moved({ ...w!, settings: first.settings }); assert.equal(auto.current(), mine, 'other settings for the same data are the same analysis');
    await local.remove(other);
    // the switch did not happen after all: the same copy goes on
    auto.moved(next); alpha(0.09); await until('not switched', () => auto.status().state === 'local');
    assert.deepEqual([auto.current(), (await local.list()).length], [mine, 1]);
    // the page is hidden between the switch and the drawing of the new data: the old ones are written once more, each to its own copy
    const before = w!, late = workspace(study('Late table'));
    auto.moved(late); w = { ...before, settings: { ...before.settings, alpha: 0.08 } }; await auto.flush();
    w = late; change(); await until('the late one', () => auto.status().state === 'local' && auto.status().workspace === late);
    assert.notEqual(auto.current(), mine);
    assert.deepEqual([(await local.list()).map((e) => e.name).sort(), (await local.get(mine)).workspace.settings.alpha], [['Gut study', 'Late table'], 0.08]);
    const extra = auto.current()!;
    auto.moved(before); w = before; change(); await until('back again', () => auto.status().state === 'local' && auto.current() === mine);
    await local.remove(extra);
  }

  // several analyses in the list of this tab: one copy each, however fast and in whatever order they are opened, and all of them in use
  {
    const one = w!, two = workspace(study('Two')), three = workspace(study('Three')), other = createAutosave({ rest: 10, most: 20, retry: 20 });
    const stopOther = other.start(() => null, () => () => { });
    const open = (to: Workspace) => { auto.moved(to); w = to; change(); auto.only([one, two, three].map((x) => x.dataset)); };
    for (const to of [two, one, two, three, one, three, two]) open(to); // before any copy of them was written
    open(one);
    await until('all three', () => auto.status().state === 'local' && !!auto.copyOf(two.dataset) && !!auto.copyOf(three.dataset));
    await wait(60);
    assert.deepEqual((await local.list()).map((e) => e.name).sort(), ['Gut study', 'Three', 'Two']);
    assert.deepEqual([(await local.get(auto.copyOf(two.dataset)!)).workspace.dataset.name, (await local.get(mine)).workspace.dataset.name], ['Two', 'Gut study']);
    assert.equal(await other.adopt(auto.copyOf(two.dataset)!), false, 'another tab does not go on with an analysis of this list');
    auto.only([one.dataset, three.dataset]); await wait(5);
    assert.equal(await other.adopt(auto.copyOf(two.dataset)!), true, 'closed here, it is free');
    assert.equal(await other.adopt(auto.copyOf(three.dataset)!), false);
    stopOther();
    // one that was in the list before copies were switched on
    const four = workspace(study('Four'));
    auto.add([four]); auto.only([one.dataset, four.dataset]); await wait(60);
    assert.equal((await local.get(auto.copyOf(four.dataset)!)).workspace.dataset.name, 'Four');
    for (const x of [two, three, four]) await local.remove(auto.copyOf(x.dataset)!);
    await until('only the first', () => auto.current() === mine);
    sessionStorage.setItem('madame-local-tab', mine); // here both tabs have the same one
  }

  // the same tab after a reload: the copy from before stays, and the new work goes to one of its own unless it is adopted
  stop();
  assert.equal(auto.status().state, 'off');
  await wait(5);
  const second = createAutosave({ rest: 10, most: 20, retry: 20 });
  assert.equal(second.current(), mine, 'the copy of this tab is known after a reload');
  let fresh: Workspace = workspace(study('After the reload'));
  second.start(() => fresh, (f) => { change = f; return () => { }; });
  await until('the copy of the second', () => second.status().state === 'local');
  assert.deepEqual((await local.list()).map((e) => e.name).sort(), ['After the reload', 'Gut study']);
  // a duplicated tab has the same sessionStorage, but never writes to the copy of the first
  const third = createAutosave({ rest: 10, most: 20, retry: 20 });
  assert.equal(third.current(), second.current());
  third.start(() => workspace(study('Duplicate')), () => () => { });
  await until('the copy of the third', () => third.status().state === 'local');
  assert.notEqual(third.current(), second.current());
  await wait(10); // for the lock of the second
  assert.equal(await third.adopt(second.current()!), false, 'open in another tab');
  const opened = (await local.get(mine)).workspace;
  assert.equal(await third.adopt(mine, opened), true);
  assert.deepEqual([third.current(), third.status().state], [mine, 'local']);
  third.stop();

  // switched off in any tab: all stop, and nothing is left when the copies are deleted
  fresh = { ...fresh, palette: 'other' }; change();
  local.setLocalSetting({ on: false, days: '7' });
  assert.equal(second.status().state, 'off');
  await local.removeAll();
  await wait(60);
  change(); win.dispatchEvent(new Event('pagehide')); await wait(40);
  puts.length = 0;
  nothing('after it was switched off');
  // and on again, without a reload
  local.setLocalSetting({ on: true, days: '30' });
  await until('on again', () => second.status().state === 'local');
  second.stop();
  await reset();

  // a browser without the storage
  broken.absent = true;
  local.setLocalSetting({ on: true, days: '7' });
  const none = createAutosave({ rest: 10, most: 20, retry: 20 });
  none.start(() => fresh, () => () => { });
  await until('unavailable', () => none.status().state === 'unavailable');
  assert.match(none.status().problem!, /private window/);
  none.stop();
  await reset();
}

// ---------- a large table ----------
{
  local.setLocalSetting({ on: true, days: '7' });
  let seed = 1;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647, counts = Array.from({ length: 2000 }, () => Array.from({ length: 1000 }, () => (rnd() < 0.8 ? 0 : Math.floor(rnd() * 5000))));
  const ds: Dataset = { ...study('Large', counts), features: counts.map((_, i) => `t${i}`), samples: counts[0].map((_, j) => `s${j}`), taxonomy: {}, metadata: {}, metaFields: [] };
  let longest = 0, before = performance.now(), on = true;
  const beat = () => { const t = performance.now(); longest = Math.max(longest, t - before); before = t; if (on) setImmediate(beat); };
  beat();
  const e = await local.put('large', workspace(ds, { branches: [] }));
  on = false;
  assert.ok(e.bytes > 4e6 && e.bytes < 4.2e6, `two bytes for a cell: ${e.bytes}`);
  assert.deepEqual((await local.get('large')).workspace.dataset.counts, counts);
  console.log(`large table: longest pause while saving ${Math.round(longest)} ms in Node`);
  await reset();
}
console.log('local copies: setting, records, failures, age, tabs and autosave ok');
process.exit(0);
