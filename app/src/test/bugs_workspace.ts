// Replacing the open workspace: what counts as unsaved work, every answer and every failure, requests that overtake each
// other, going back, the limit of the memory, and addresses that open a study in another tab.
import assert from 'node:assert/strict';
import { baselineOf, cellsOf, changesOf, freshWork, isView, same } from '../app/workspace/changes';
import { addressOf, openInNewTab, parseOpenHash, takeMark } from '../app/workspace/elsewhere';
import type { Answer, Back, Question, Workspace } from '../app/workspace/types';
import { createWorkspaces, MAX_OPEN, MEMORY_CELLS, type Saved, type WorkspaceHost, type WorkspaceRequest } from '../app/workspace/workspace';
import { defaultSettings } from '../lib/core/defaults';
import type { Dataset, DatasetRef, Settings } from '../lib/core/types';
import { reportStore } from '../lib/io/report';
import { idOf, keepResult, resultOf, sameId } from '../workers/results';

const freeze = <T,>(x: T): T => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze); } return x; };
const data = (name: string, ref: DatasetRef = { kind: 'public', id: 'smokers' }, more: Partial<Dataset> = {}): Dataset => {
  const samples = ['s1', 's2', 's3', 's4'], features = ['a', 'b', 'c'];
  return { name, source: 'test', samples, features, counts: features.map((_, i) => samples.map((_, j) => 2000 + i * j)), taxonomy: {}, metadata: Object.fromEntries(samples.map((s, j) => [s, { group: j % 2 ? 'case' : 'control' }])), metaFields: ['group'], isRelative: false, notes: [], ref, ...more };
};
const own = (name: string, more: Partial<Dataset> = {}) => data(name, { kind: 'upload' }, more);
const workspace = (d: Dataset, more: Partial<Workspace> = {}): Workspace => ({ dataset: d, settings: defaultSettings(d), tab: 'composition', selected: [], branches: [], lists: [], palette: 'madame', kept: {}, figureStyles: null, figureColors: null, texts: {}, studies: [], rResults: null, ...more });
/** a table that says it is large, without the cells */
const large = (name: string, cells: number, ref?: DatasetRef) => data(name, ref, { samples: Object.assign([], { length: cells / 3 }) as string[] });
const defer = <T,>() => { let done!: (x: T) => void, fail!: (e: unknown) => void; const promise = new Promise<T>((a, b) => { done = a; fail = b; }); return { promise, done, fail }; };
const tick = () => new Promise((r) => setTimeout(r, 0));
const texts = (c: readonly { text: string }[]) => c.map((x) => x.text);

// ---------- what counts as a change ----------
{
  const d = data('Study'), w = freeze(workspace(d, { settings: { ...defaultSettings(d), excluded: ['s1'] } })), base = baselineOf(w);
  const of = (more: Partial<Workspace>, ran: string[] = []) => texts(changesOf({ ...w, ...more }, base, ran));
  assert.deepEqual(of({}), []);
  assert.deepEqual(of({ tab: 'differential' }), [], 'another page is no work');
  assert.deepEqual(of({ settings: { ...w.settings, excluded: ['s1'], design: undefined }, selected: [], kept: {}, figureStyles: {}, figureColors: undefined, texts: { checklist: { a: '' } } }), [], 'the same by value');
  assert.deepEqual(of({ settings: { ...w.settings, alpha: 0.1 } }), ['1 setting']);
  assert.deepEqual(of({ settings: { ...w.settings, alpha: 0.1, excluded: [], rank: 'Family' } }), ['3 settings']);
  const branch = { name: 'b', settings: w.settings, summary: '' };
  assert.deepEqual(of({ branches: [branch] }), ['1 branch']);
  assert.deepEqual(of({ branches: [branch, { ...branch, name: 'c' }] }), ['2 branches']);
  assert.deepEqual(of({ selected: ['a'] }), ['1 selected taxon']);
  assert.deepEqual(of({ selected: ['a', 'b'] }), ['2 selected taxa']);
  assert.deepEqual(of({ lists: [{ id: 'l', name: 'L', taxa: ['a'], source: '' }], palette: 'viridis' }), ['1 taxon list', 'the colour palette']);
  assert.deepEqual(of({ kept: { 'network minAbs': 0.7, 'view ml metric': 'x', 'differential sort': { k: 'q' } } }), ['1 choice on a page'], 'searches and sort orders are no work');
  assert.deepEqual(of({ figureStyles: { volcano: { text: 2 } }, figureColors: { volcano: { palette: 'x' }, pcoa: { palette: 'x' } } }), ['styles of 1 figure', 'colours of 2 figures']);
  assert.deepEqual(of({ texts: { draft: { text: 'same', source: 'same' } } }), []);
  assert.deepEqual(of({ texts: { draft: { text: 'mine', source: 'same' }, checklist: { a: 'note' } } }), ['edited report text', '1 note in the reporting checklist']);
  assert.deepEqual(of({ studies: [{ id: '1', name: 'x', ds: d, field: 'group', a: 'a', b: 'b' }] }), ['1 study of the meta-analysis']);
  const r = { key: 'k', defs: [], res: { deseq2: [] }, include: true, ran: '' };
  assert.deepEqual(of({ rResults: r }), ['results of R packages']);
  assert.deepEqual(texts(changesOf({ ...w, rResults: { ...r, include: false } }, baselineOf({ ...w, rResults: r }))), [], 'the same results, not shown');
  assert.deepEqual(of({}, ['machine learning', 'machine learning', 'network']), ['3 finished calculations (machine learning, network)']);
  assert.deepEqual(of({}, ['', 'network', '']), ['1 finished calculation (network)'], 'results that are not kept any more');
  assert.deepEqual(of({ figures: ['f1', 'f2'] }), ['2 figures collected for the ZIP']);
  assert.deepEqual(texts(changesOf({ ...w, figures: ['f1', 'f2'] }, baselineOf({ ...w, figures: ['f1'] }))), ['1 figure collected for the ZIP']);
  assert.deepEqual(of({ dataset: { ...d, edited: true } }), [], 'nothing in the data differs');
  assert.deepEqual(of({ dataset: { ...d, edited: true, metadata: {}, newick: '(a,b);' } }), ['changes to the data (metadata, tree)']);
  const filled = baselineOf(workspace(d, { selected: ['a', 'b'], branches: [branch], lists: [{ id: 'l', name: 'L', taxa: [], source: '' }] }));
  assert.deepEqual(texts(changesOf(workspace(d, { settings: filled.workspace.settings }), filled)), ['removed branches', 'the cleared selection', 'removed taxon lists']);
  assert.deepEqual(texts(changesOf({ ...filled.workspace, selected: ['b', 'a'] }, filled)), [], 'the order of a selection means nothing');

  assert.equal(freshWork(d), null);
  assert.equal(freshWork(data('x', { kind: 'example', example: 'ibd' })), null);
  assert.equal(freshWork({ ...d, edited: true }), 'data that were changed in MADAME');
  assert.equal(freshWork(own('x')), 'data from your files');
  assert.equal(freshWork(data('x', { kind: 'curated', studies: ['A'], site: '' })), 'data from curatedMetagenomicData');
  assert.equal(freshWork(own('x', { provenance: { v: 1, source: 'qiita', repository: 'Qiita', accessions: [], urls: [], retrieved: '' } })), 'data from Qiita');
  assert.ok(isView('view prevalence log') && isView('composition row order') && !isView('ml metadata') && !isView('review'));
  assert.ok(same(new Set([1]), new Set([1])) && !same(new Set([1]), new Set([2])) && !same([], {}) && same(NaN, NaN) && same({ a: undefined }, {}) && !same(null, {}));
  const loop: Record<string, unknown> = {}, loop2: Record<string, unknown> = {}; loop.x = loop; loop2.x = loop2;
  assert.equal(same(loop, loop2), false, 'a value that holds itself ends');
}
{ // a large table costs nothing, because it is never read
  const row = new Array(2000).fill(1), big = data('Big', undefined, { samples: row.map((_, j) => `s${j}`), features: new Array(1000).fill('').map((_, i) => `f${i}`), counts: new Array(1000).fill(row) });
  const touched = () => { throw Error('the table was read'); };
  Object.defineProperty(big.counts, '0', { get: touched, enumerable: true });
  const w = { ...workspace(data('x')), dataset: big }, base = baselineOf(w), start = performance.now();
  for (let i = 0; i < 1000; i++) assert.equal(changesOf({ ...w, settings: { ...w.settings, topN: 20 + i }, kept: { 'network minAbs': i } }, base).length, 2);
  const ms = performance.now() - start;
  assert.ok(ms < 500, `${ms} ms for 1,000 comparisons`);
  assert.equal(cellsOf(w, w, { ...w, dataset: { ...big, name: 'renamed' } }), 2_000_000, 'a shared table counts once');
}

// ---------- a host without a browser ----------
function setup(start: Workspace, answers: Answer[] = []) {
  let open = freeze(start);
  const asked: Question[] = [], notes: { kind: string; text: string; restore?: Back | null }[] = [], applied: Workspace[] = [], files: Workspace[] = [], opened: string[] = [];
  const env = { save: async (w: Workspace): Promise<Saved> => { files.push(w); return 'saved'; }, tab: true, ask: null as null | ((q: Question, s: AbortSignal) => Promise<Answer>), apply: null as null | ((w: Workspace) => void), loading: null as null | AbortController, late: false };
  const host: WorkspaceHost = {
    capture: () => ({ ...open }),
    apply: (w) => { freeze(w); env.apply?.(w); applied.push(w); if (env.late) setTimeout(() => { open = w; }, 5); else open = w; },
    ask: async (q, signal) => { asked.push(q); if (env.ask) return env.ask(q, signal); const a = answers.shift(); assert.ok(a, `not expected: a question about ${q.incoming} (${texts(q.changes)})`); return a; },
    openElsewhere: (ref, tab) => { opened.push(`${ref.kind} ${tab}`); return env.tab; },
    notify: (n) => { notes.push(n); },
    save: (w) => env.save(w),
    loading: async (_, work) => { // as whileLoading
      const stop = env.loading = new AbortController();
      await tick();
      if (stop.signal.aborted) return undefined;
      try { return await work(() => {}, stop.signal); } catch (e) { if (stop.signal.aborted) return undefined; throw e; }
    },
  };
  const ws = createWorkspaces(host);
  ws.touch();
  return { ws, env, host, asked, notes, applied, files, opened, get open() { return open; }, change(more: Partial<Workspace>) { open = freeze({ ...open, ...more }); ws.touch(); }, set(patch: Partial<Settings>) { this.change({ settings: { ...open.settings, ...patch } }); } };
}
/** the analysis that was open last, as the list shows it, and the names of all of them */
const last = (t: ReturnType<typeof setup>) => t.ws.get().analyses[1] ?? null;
const names = (t: ReturnType<typeof setup>) => t.ws.get().analyses.map((a) => a.name).join(', ');
const go = (t: ReturnType<typeof setup>, name: string) => t.ws.switchTo(t.ws.get().analyses.find((a) => a.name === name)!.id);
const incoming = (name: string, more: Partial<WorkspaceRequest> = {}): WorkspaceRequest => ({ name, get: () => ({ dataset: data(name) }), ...more });
/** the open workspace, the list and the unsaved work are as before */
const untouched = async (t: ReturnType<typeof setup>, act: () => Promise<unknown>, outcome: string) => {
  const before = t.open, list = t.ws.get().analyses.map(({ state: _, ...a }) => a), changes = texts(t.ws.get().changes), n = t.applied.length;
  assert.equal(await act(), outcome);
  assert.equal(t.open, before); assert.deepEqual(t.ws.get().analyses.map(({ state: _, ...a }) => a), list); assert.deepEqual(texts(t.ws.get().changes), changes); assert.equal(t.applied.length, n);
};

{ // an untouched study is replaced without a question, and kept
  const t = setup(workspace(data('One'), { lists: [{ id: 'l', name: 'L', taxa: ['a'], source: '' }], palette: 'viridis', kept: { 'network minAbs': 1 }, texts: { checklist: { a: 'x' } } })), one = t.open;
  assert.deepEqual(t.ws.get(), { state: 'clean', changes: [], analyses: [{ id: 1, name: 'One', mark: '', samples: 4, features: 3, state: 'clean' }] });
  assert.equal(await t.ws.request(incoming('Two', { tab: 'check' })), 'opened');
  assert.equal(t.asked.length, 0);
  const two = t.open;
  assert.deepEqual([two.dataset.name, two.tab, two.selected, two.kept, two.texts, two.palette, two.lists.length], ['Two', 'check', [], {}, {}, 'viridis', 1], 'lists and colours belong to the browser');
  assert.deepEqual(two.settings, defaultSettings(two.dataset));
  assert.deepEqual(t.notes, [{ kind: 'opened', restore: { id: 1, name: 'One', mark: '' }, text: '“Two” is open.' }]);
  assert.deepEqual(last(t), { id: 1, name: 'One', mark: '', samples: 4, features: 3, state: 'clean' });
  assert.equal(t.ws.get().state, 'clean');
  assert.equal(t.ws.atRisk(), false);
  // back, and back again
  assert.equal(await t.ws.restorePrevious(), 'opened');
  assert.deepEqual(t.open, one);
  assert.equal(last(t)!.name, 'Two');
  await t.ws.restorePrevious();
  assert.deepEqual(t.open, two);
  assert.equal(t.asked.length, 0);
  assert.equal(await setup(workspace(data('One'))).ws.restorePrevious(), 'cancelled', 'nothing to restore');
}
{ // every answer
  const dirty = (answers: Answer[]) => { const t = setup(workspace(data('One')), answers); t.set({ alpha: 0.01 }); t.change({ selected: ['a'] }); assert.equal(t.ws.get().state, 'unsaved'); return t; };
  let got = 0;
  const two = incoming('Two', { elsewhere: { kind: 'public', id: 'smokers' }, tab: 'check', get: () => { got++; return { dataset: data('Two') }; } });
  let t = dirty(['cancel']);
  await untouched(t, () => t.ws.request(two), 'cancelled');
  assert.deepEqual(t.asked, [{ open: { id: 1, name: 'One', samples: 4, features: 3 }, incoming: 'Two', changes: [{ part: 'settings', text: '1 setting' }, { part: 'selected', text: '1 selected taxon' }], elsewhere: true, recoverable: true }]);
  assert.deepEqual(t.notes, []);

  t = dirty(['elsewhere']);
  await untouched(t, () => t.ws.request(two), 'elsewhere');
  assert.deepEqual(t.opened, ['public check']);
  t = dirty(['elsewhere']); t.env.tab = false;
  await untouched(t, () => t.ws.request(two), 'failed');
  assert.match(t.notes[0].text, /pop-up/);
  assert.equal(got, 0, 'nothing is asked from a source before the answer');

  t = dirty(['discard']);
  const one = t.open;
  assert.equal(await t.ws.request(two), 'opened');
  assert.deepEqual([t.files.length, t.open.dataset.name, t.ws.atRisk()], [0, 'Two', true], 'it is still in the list, and a closed tab would lose it');
  await t.ws.restorePrevious();
  assert.deepEqual(t.open, one);
  assert.deepEqual(texts(t.ws.get().changes), ['1 setting', '1 selected taxon'], 'what was unsaved is still unsaved');

  t = dirty(['save']);
  const before = t.open;
  assert.equal(await t.ws.request(two), 'opened');
  assert.deepEqual(t.files, [before]);
  assert.doesNotMatch(t.notes[0].text, /download/);
  await t.ws.restorePrevious();
  assert.equal(t.ws.get().state, 'file');

  t = dirty(['save']); t.env.save = async () => 'started';
  await t.ws.request(two);
  assert.match(t.notes[0].text, /download of your session file was started/);
  await t.ws.restorePrevious();
  assert.equal(t.ws.get().state, 'downloading');

  // a failed or cancelled save keeps the question open, and the work unsaved
  t = dirty(['save', 'save', 'save']);
  const saves = [async (): Promise<Saved> => { throw Error('The disk is full'); }, async (): Promise<Saved> => 'cancelled', async (): Promise<Saved> => 'saved'];
  const states: string[] = [];
  t.ws.subscribe(() => states.push(t.ws.get().state));
  t.env.save = () => saves.shift()!();
  assert.equal(await t.ws.request(two), 'opened');
  assert.deepEqual(t.asked.map((q) => q.problem), [undefined, 'The disk is full.', 'The save window was closed before a file was written.']);
  assert.deepEqual(states.slice(0, 2), ['saving', 'failed']);
  t = dirty(['save', 'cancel']); t.env.save = () => { throw new RangeError('Invalid string length'); }; // not even a promise
  await untouched(t, () => t.ws.request(two), 'cancelled');
  assert.match(t.asked[1].problem!, /not enough memory/);
  assert.equal(t.ws.get().state, 'failed');
  t.set({ alpha: 0.02 });
  assert.equal(t.ws.get().state, 'unsaved');

  // the question does not offer a tab for what another tab cannot open
  t = dirty(['cancel']); await t.ws.request({ ...two, elsewhere: { kind: 'upload' } }); assert.equal(t.asked[0].elsewhere, false);
}
{ // every failure leaves everything as it was, also after "go on without saving"
  const bad: [string, WorkspaceRequest['get'], RegExp][] = [
    ['an error', () => { throw Error('EMBL-EBI did not answer'); }, /^Could not open “Two”: EMBL-EBI did not answer\. Your open analysis is unchanged\.$/],
    ['a rejection', async () => { throw new TypeError('Failed to fetch'); }, /Failed to fetch/],
    ['memory', () => { throw new RangeError('Array buffer allocation failed'); }, /not enough memory/],
    ['no message', () => { throw undefined; }, /not known/],
    ['nothing', () => undefined as never, /incomplete/],
    ['rows missing', () => ({ dataset: { ...data('Two'), counts: [] } }), /incomplete/],
    ['no samples', () => ({ dataset: { ...data('Two'), samples: [] } }), /no samples/],
    ['no settings possible', () => ({ dataset: { ...data('Two'), metadata: undefined as never } }), /Could not open/],
  ];
  for (const [, get, text] of bad) {
    const t = setup(workspace(data('One')), ['discard']);
    await t.ws.request(incoming('Zero')); // so that there is a previous one
    t.change({ selected: ['b'], tab: 'beta' });
    await untouched(t, () => t.ws.request({ name: 'Two', get }), 'failed');
    assert.equal(t.notes.at(-1)!.kind, 'error'); assert.match(t.notes.at(-1)!.text, text);
  }
  const t = setup(workspace(own('One')), ['discard', 'cancel']), one = t.open;
  t.env.apply = (w) => { if (w.dataset.name === 'Two') throw Error('Broken'); };
  assert.equal(await t.ws.request(incoming('Two')), 'failed');
  assert.equal(t.open.dataset, one.dataset, 'the old one is put back');
  assert.equal(last(t), null);
  await t.ws.request(incoming('Three'));
  assert.deepEqual(texts(t.asked[1].changes), ['data from your files'], 'the decision held for that request only');
}
{ // stopped while it loads: by the button, although the source does not listen
  const t = setup(workspace(data('One'))), never = defer<{ dataset: Dataset }>();
  let heard = false;
  await untouched(t, async () => { const r = t.ws.request({ name: 'Two', get: (_, signal) => { signal.addEventListener('abort', () => { heard = true; }); return never.promise; } }); await tick(); await tick(); t.env.loading!.abort(); return r; }, 'cancelled');
  assert.ok(heard);
  never.done({ dataset: data('Two') }); await tick();
  assert.equal(t.open.dataset.name, 'One'); assert.deepEqual(t.notes, []);
}
for (const order of ['older first', 'newer first']) { // the newest request wins
  const t = setup(workspace(data('One'))), a = defer<{ dataset: Dataset }>(), b = defer<{ dataset: Dataset }>();
  let stopped = false;
  const first = t.ws.request({ name: 'A', get: (_, s) => { s.addEventListener('abort', () => { stopped = true; }); return a.promise; } });
  await tick(); await tick();
  const second = t.ws.request({ name: 'B', get: () => b.promise });
  assert.equal(await first, 'cancelled', 'it does not wait for its source');
  assert.ok(stopped);
  await tick(); await tick();
  const end = [() => a.done({ dataset: data('A') }), () => b.done({ dataset: data('B') })];
  for (const f of order === 'older first' ? end : end.reverse()) { f(); await tick(); }
  assert.equal(await second, 'opened');
  assert.deepEqual([t.open.dataset.name, t.applied.length, last(t)!.name], ['B', 1, 'One']);
}
{ // a failure of an older request says nothing
  const t = setup(workspace(data('One'))), a = defer<{ dataset: Dataset }>(), first = t.ws.request({ name: 'A', get: () => a.promise });
  await tick(); await tick();
  const second = t.ws.request(incoming('B'));
  a.fail(Error('too late'));
  assert.deepEqual([await first, await second], ['cancelled', 'opened']);
  assert.deepEqual(t.notes.map((x) => x.kind), ['opened']);
}
{ // a second request while the question of the first is open, and while the first is being saved
  const t = setup(workspace(own('One'))), a = defer<Answer>(), b = defer<Answer>(), signals: AbortSignal[] = [];
  t.env.ask = (q, s) => { signals.push(s); return q.incoming === 'A' ? a.promise : b.promise; };
  const first = t.ws.request(incoming('A')), second = t.ws.request(incoming('B'));
  assert.equal(await first, 'cancelled');
  assert.deepEqual(signals.map((s) => s.aborted), [true, false]);
  a.done('discard'); await tick();
  assert.equal(t.open.dataset.name, 'One', 'an answer that comes too late does nothing');
  b.done('discard');
  assert.equal(await second, 'opened');
  assert.equal(t.open.dataset.name, 'B');

  const u = setup(workspace(own('One')), ['save', 'discard']), file = defer<Saved>();
  u.env.save = () => file.promise;
  const saving = u.ws.request(incoming('A'));
  await tick();
  assert.equal(u.ws.get().state, 'saving');
  assert.equal(await u.ws.request(incoming('B')), 'opened');
  assert.equal(await saving, 'cancelled');
  file.done('saved'); await tick();
  assert.equal(u.ws.get().state, 'clean', 'the file is that of the previous one');
  await u.ws.restorePrevious();
  assert.equal(u.ws.get().state, 'file');
}
{ // work that appears while the new data load is kept, and not forgotten
  const t = setup(workspace(data('One')), ['cancel']), two = defer<{ dataset: Dataset }>(), r = t.ws.request({ name: 'Two', get: () => two.promise });
  await tick(); await tick();
  t.ws.noteResult('machine learning');
  two.done({ dataset: data('Two') });
  assert.equal(await r, 'opened');
  assert.equal(t.ws.atRisk(), true, 'a closed tab would lose it');
  // others that are opened later stand beside it in the list, and the question is about the open one alone
  assert.equal(await t.ws.request(incoming('Three')), 'opened');
  assert.equal(names(t), 'Three, Two, One');
  t.change({ selected: ['a'] });
  await untouched(t, () => t.ws.request(incoming('Four')), 'cancelled');
  assert.deepEqual(texts(t.asked[0].changes), ['1 selected taxon']);
}
{ // whatever the answer, the open analysis and those before it stay in the list
  for (const answer of ['save', 'discard'] as const) {
    const t = setup(workspace(own('One')), [answer]);
    await t.ws.request({ name: 'table', derived: true, get: () => ({ dataset: own('table', { counts: [[1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1]] }) }) });
    assert.deepEqual(texts(t.ws.get().changes), ['a table made from unsaved data']);
    await t.ws.request(incoming('Two'));
    assert.deepEqual([t.asked.length, names(t), t.ws.get().analyses.map((a) => a.state)], [1, 'Two, table, One', ['clean', answer === 'save' ? 'file' : 'unsaved', 'unsaved']]);
  }
}
{ // derived tables ask nothing, and the way back brings the settings back
  const t = setup(workspace(own('One'))), one = t.open.dataset;
  t.set({ alpha: 0.2 });
  const before = t.open;
  assert.equal(await t.ws.request({ name: 'hosts', derived: true, tab: 'virome', get: () => ({ dataset: own('hosts', { hostOf: one }) }) }), 'opened');
  assert.equal(t.open.settings.alpha, 0.05);
  assert.equal(await t.ws.request({ name: 'One', derived: true, tab: 'virome', get: () => ({ dataset: t.open.dataset.hostOf! }) }), 'opened');
  assert.deepEqual(t.open, { ...before, tab: 'virome' });
  assert.equal(last(t)!.name, 'hosts');
  assert.equal(t.asked.length, 0);
  // from data that are safe, it is safe
  const u = setup(workspace(data('One')));
  u.change({ selected: ['a'] });
  await u.ws.request({ name: 'table', derived: true, get: () => ({ dataset: own('table') }) });
  assert.deepEqual(u.ws.get().changes, []);
}
{ // lists and studies that were added since are not taken away by going back, and are no change
  const l = (id: string) => ({ id, name: id, taxa: ['a'], source: '' }), t = setup(workspace(data('One'), { lists: [l('1')] }));
  await t.ws.request(incoming('Two', { get: () => ({ dataset: data('Two'), lists: [l('1'), l('2')] }) }));
  assert.deepEqual(t.open.lists.map((x) => x.id), ['1', '2']);
  t.change({ lists: [...t.open.lists, l('3')], studies: [{ id: 's1', name: 'x', ds: t.open.dataset, field: 'group', a: 'a', b: 'b' }] });
  await t.ws.restorePrevious();
  assert.deepEqual([t.open.lists.map((x) => x.id), t.open.studies.length, t.ws.get().changes], [['1', '2', '3'], 1, []]);
}
{ // the limit of the memory
  const half = MEMORY_CELLS / 2;
  let t = setup({ ...workspace(data('One')), dataset: large('One', half) });
  await t.ws.request(incoming('fits', { get: () => ({ dataset: large('fits', half), settings: defaultSettings(data('x')) }) }));
  assert.equal(last(t)!.name, 'One');
  await t.ws.request(incoming('too large', { get: () => ({ dataset: large('too large', half + 3), settings: defaultSettings(data('x')) }) }));
  assert.equal(last(t), null, 'nothing unsaved, so nothing is asked');
  assert.deepEqual([t.notes.at(-1)!.restore, t.notes.at(-1)!.text], [null, '“too large” is open. “fits” and “One” had no unsaved work and left the open analyses: the tables are too large to be kept in memory together.']);

  // unsaved work: the promise of the question does not hold, so there is another one that says so
  const big = incoming('Two', { get: () => ({ dataset: large('Two', half + 3), settings: defaultSettings(data('x')) }) });
  for (const second of ['cancel', 'discard', 'save'] as const) {
    t = setup({ ...workspace(data('One')), dataset: large('One', half, { kind: 'upload' }) }, ['discard', second]);
    if (second === 'cancel') await untouched(t, () => t.ws.request(big), 'cancelled'); else assert.equal(await t.ws.request(big), 'opened');
    assert.deepEqual(t.asked.map((q) => q.recoverable), [true, false]);
    assert.equal(t.files.length, second === 'save' ? 1 : 0);
  }
  t = setup({ ...workspace(data('One')), dataset: large('One', half, { kind: 'upload' }) }, ['save']);
  assert.equal(await t.ws.request(big), 'opened', 'a file was written: one question is enough');
  t = setup({ ...workspace(data('One')), dataset: large('One', MEMORY_CELLS + 3, { kind: 'upload' }) }, ['discard']);
  assert.equal(await t.ws.request(incoming('Two')), 'opened');
  assert.deepEqual(t.asked.map((q) => q.recoverable), [false]);
  // a derived table asks only then
  t = setup({ ...workspace(data('One')), dataset: large('One', half, { kind: 'upload' }) }, ['cancel']);
  await untouched(t, () => t.ws.request({ ...big, derived: true }), 'cancelled');
  assert.equal(t.asked[0].recoverable, false);
  // and so does going back, when the open one has grown
  t = setup(workspace(data('One')), ['cancel', 'discard']);
  await t.ws.request(incoming('Two'));
  t.change({ dataset: { ...large('Two', MEMORY_CELLS), edited: true } });
  await untouched(t, () => t.ws.restorePrevious(), 'cancelled');
  assert.equal(await t.ws.restorePrevious(), 'opened');
  assert.deepEqual([t.open.dataset.name, last(t), t.notes.at(-1)!.text], ['One', null, 'Switched to “One”.'], 'the question said that it leaves');
}
{ // "Save and continue" saves the open analysis; another one with unsaved work that has no room any more is asked about by itself
  const half = MEMORY_CELLS / 2, huge = incoming('Huge', { get: () => ({ dataset: large('Huge', half + 3), settings: defaultSettings(data('x')) }) });
  for (const end of ['save', 'discard', 'cancel'] as const) {
    const t = setup({ ...workspace(data('One')), dataset: large('Older', half, { kind: 'upload' }) }, ['save', end]);
    await t.ws.request({ name: 'table', derived: true, get: () => ({ dataset: own('table') }) });
    assert.equal(await t.ws.request(huge), end === 'cancel' ? 'cancelled' : 'opened');
    assert.deepEqual(t.asked.map((q) => [q.open.name, q.recoverable, q.about, texts(q.changes)]), [['table', true, undefined, ['a table made from unsaved data']], ['Older', false, 'memory', ['data from your files']]]);
    assert.deepEqual(t.files.map((w) => w.dataset.name), end === 'save' ? ['table', 'Older'] : ['table']);
    assert.equal(names(t), end === 'cancel' ? 'table, Older' : 'Huge, table');
  }
}
{ // after a change of the data the baseline still holds the table from before, so it counts for the memory
  const third = 3 * Math.ceil(MEMORY_CELLS / 9), t = setup({ ...workspace(data('One')), dataset: large('One', third) }, ['discard', 'discard']);
  t.change({ dataset: { ...large('One', third), counts: [[], [], []], edited: true } });
  await t.ws.request(incoming('Two', { get: () => ({ dataset: large('Two', third + 3), settings: defaultSettings(data('x')) }) }));
  assert.deepEqual([last(t), t.asked.map((q) => q.recoverable)], [null, [true, false]]);
}
{ // the colours of the heatmaps come with a file, and a message that says what is missing waits for the reader
  const t = setup(workspace(data('One'), { scales: { seq: 'madame', div: 'madame' } }));
  await t.ws.request({ name: 'Mine', stored: 'file', note: () => 'Not in the file: 2 studies.', get: () => workspace(own('Mine'), { scales: { seq: 'viridis', div: 'rdbu' } }) });
  assert.deepEqual([t.open.scales, t.ws.get().changes], [{ seq: 'viridis', div: 'rdbu' }, []]);
  assert.deepEqual(t.notes, [{ kind: 'opened', restore: { id: 1, name: 'One', mark: '' }, stay: true, text: '“Mine” is open. Not in the file: 2 studies.' }]);
  t.change({ scales: { seq: 'magma', div: 'rdbu' } });
  assert.deepEqual(texts(t.ws.get().changes), ['the colours of the heatmaps']);
  await t.ws.restorePrevious();
  assert.deepEqual(t.open.scales, { seq: 'madame', div: 'madame' });
  // news about a copy of the data that were open before says nothing about these
  const old = t.open; await t.ws.restorePrevious();
  t.ws.markSaved('local', old); t.ws.markSaved('failed', old);
  assert.equal(t.ws.get().state, 'unsaved');
  t.ws.markSaved('failed'); t.ws.markSaved('local', old);
  assert.equal(t.ws.get().state, 'failed');
}
{ // saving from the menu, local copies, results and choices of a page
  const t = setup(workspace(own('One')));
  let told = 0;
  const off = t.ws.subscribe(() => { told++; });
  const first = t.ws.get();
  t.ws.touch(); t.change({ tab: 'beta' });
  assert.equal(t.ws.get(), first, 'the same object while nothing is new, for useSyncExternalStore');
  assert.equal(told, 0);
  assert.equal(await t.ws.save(), 'saved');
  assert.equal(t.ws.get().state, 'file');
  assert.equal(t.ws.atRisk(), false);
  t.set({ alpha: 0.01 }); assert.equal(t.ws.get().state, 'unsaved');
  t.set({ alpha: 0.05 }); assert.equal(t.ws.get().state, 'file', 'back to the old value');
  // what changes while the file is written is not in it
  t.env.save = async () => { t.set({ topN: 30 }); return 'started'; };
  t.set({ alpha: 0.01 });
  assert.equal(await t.ws.save(), 'started');
  assert.deepEqual([t.ws.get().state, texts(t.ws.get().changes)], ['unsaved', ['1 setting']]);
  assert.equal(await t.ws.save(async () => 'cancelled'), 'cancelled');
  assert.equal(t.notes.length, 0);
  assert.equal(await t.ws.save(async () => { throw Error('No.'); }), 'failed');
  assert.deepEqual([t.ws.get().state, t.notes[0].kind], ['failed', 'error']);
  // a local copy is no file: the work is still unsaved
  t.ws.markSaved('local');
  assert.deepEqual([t.ws.get().state, t.ws.get().changes.length, t.ws.atRisk()], ['local', 1, true]);
  t.set({ topN: 31 }); assert.equal(t.ws.get().state, 'unsaved');
  t.ws.markSaved('unavailable'); assert.equal(t.ws.get().state, 'unavailable');
  t.ws.markSaved('off'); assert.equal(t.ws.get().state, 'unsaved');
  t.ws.markSaved('file', t.open); assert.equal(t.ws.get().state, 'file');
  // calculations
  t.ws.noteResult('network', data('other')); assert.equal(t.ws.get().state, 'file', 'of other data');
  t.ws.noteResult('network', t.open.dataset);
  assert.deepEqual(texts(t.ws.get().changes), ['1 finished calculation (network)']);
  t.ws.markSaved('downloading'); assert.equal(t.ws.get().state, 'downloading');
  t.ws.noteResult('network'); assert.equal(t.ws.get().state, 'unsaved', 'the same calculation again');
  t.ws.markSaved('file');
  // a page chooses something by itself
  t.ws.moveBaseline({ settings: { distance: 'Jaccard' }, kept: { 'ml metadata': ['age'] } });
  t.change({ settings: { ...t.open.settings, distance: 'Jaccard' }, kept: { 'ml metadata': ['age'] } });
  assert.equal(t.ws.get().state, 'file');
  off(); told = 0; t.set({ alpha: 0.2 }); assert.equal(told, 0);
}
{ // a session file has nothing unsaved; a local copy is in no file
  const t = setup(workspace(data('One')), ['cancel']), saved = workspace(own('Mine'), { selected: ['a'], tab: 'network' });
  await t.ws.request({ name: 'Mine', stored: 'file', get: () => saved });
  assert.deepEqual([t.ws.get().state, t.open.tab, t.open.selected], ['clean', 'network', ['a']]);
  await t.ws.request({ name: 'copy', stored: 'copy', get: () => workspace(data('copy')) });
  assert.deepEqual(texts(t.ws.get().changes), ['an analysis that is in no file yet']);
  await t.ws.request(incoming('Two'));
  assert.equal(t.asked.length, 1);
}
{ // studies of the meta-analysis go along: no question about them, but a closed tab would lose them
  const t = setup(workspace(data('One')), ['discard']), s = (id: string) => ({ id, name: id, ds: data(id), field: 'group', a: 'a', b: 'b' });
  t.change({ studies: [s('s1')] });
  await t.ws.request(incoming('Two'));
  assert.deepEqual([t.ws.get().changes, t.ws.atRisk(), t.open.studies.length], [[], true, 1]);
  await t.ws.request(incoming('Three'));
  assert.equal(t.asked.length, 1);
  await t.ws.save();
  assert.deepEqual(t.ws.get().analyses.map((a) => `${a.name} ${a.state}`), ['Three file', 'Two clean', 'One unsaved'], 'no file holds "One" with its study');
  await go(t, 'One'); await t.ws.save(); await go(t, 'Three');
  assert.equal(t.ws.atRisk(), false);
  await t.ws.request({ name: 'f', stored: 'file', get: () => workspace(own('f'), { studies: [s('f1')] }) });
  assert.equal(t.ws.atRisk(), false, 'they are in the file');
}
{ // a page that says itself what is open: it gets the rest of the message
  const t = setup(workspace(data('One'))), heard: unknown[] = [];
  await t.ws.request({ name: 'Two', note: () => 'Not in the file: 2 studies.', onOpened: (...x) => heard.push(x), get: () => workspace(data('Two')) });
  assert.deepEqual([heard, t.notes], [[['Not in the file: 2 studies.', { id: 1, name: 'One', mark: '' }]], []]);
}
{ // a page that shows its errors itself: no second message
  const t = setup(workspace(data('One'))), heard: string[] = [];
  await untouched(t, () => t.ws.request({ name: 'Two', onError: (e) => heard.push((e as Error).message), get: () => { throw Error('EMBL-EBI did not answer'); } }), 'failed');
  assert.deepEqual([heard, t.notes], [['EMBL-EBI did not answer'], []]);
}
{ // React shows a new state a moment later: nothing is compared with the wrong baseline meanwhile
  const t = setup(workspace(data('One')));
  t.env.late = true;
  await t.ws.request(incoming('Two', { get: () => ({ dataset: own('Two') }) }));
  assert.equal(t.open.dataset.name, 'One');
  assert.equal(t.ws.current().dataset.name, 'Two');
  t.ws.touch();
  assert.deepEqual(texts(t.ws.get().changes), ['data from your files']);
  await new Promise((r) => setTimeout(r, 10));
  t.ws.touch();
  assert.deepEqual(texts(t.ws.get().changes), ['data from your files']);
}

// ---------- the list of open analyses ----------
{ // three analyses, switching in all orders: each comes back as it was left, and its state is its own
  const t = setup(workspace(data('A')), ['discard', 'discard']);
  const left = new Map<string, Workspace>();
  for (const [i, name] of ['A', 'B', 'C'].entries()) {
    if (i) await t.ws.request(incoming(name));
    t.change({ selected: [name], tab: (['beta', 'network', 'ml'] as const)[i], kept: { 'network minAbs': i }, texts: { draft: { text: name, source: '' } }, branches: [{ name, settings: t.open.settings, summary: '' }], figureStyles: { [name]: { text: 2 } }, palette: `p${i}` });
    t.set({ alpha: 0.01 * (i + 1) });
    left.set(name, t.open);
  }
  assert.equal(names(t), 'C, B, A', 'the one that was open last comes first');
  for (const name of ['A', 'B', 'C', 'B', 'A', 'C', 'A']) {
    assert.equal(await go(t, name), 'opened');
    assert.deepEqual(t.open, left.get(name));
    assert.equal(t.notes.at(-1)!.text, `Switched to “${name}”.`);
    assert.equal(t.ws.get().changes.length, 7);
  }
  assert.equal(names(t), 'A, C, B');
  assert.equal(t.asked.length, 2, 'to switch is never a question');
  await t.ws.save();
  assert.deepEqual(t.ws.get().analyses.map((a) => a.state), ['file', 'unsaved', 'unsaved'], '"Save session" saves the open one');
  await go(t, 'B');
  assert.deepEqual([t.ws.get().state, t.ws.get().analyses.map((a) => `${a.name} ${a.state}`)], ['unsaved', ['B unsaved', 'A file', 'C unsaved']]);
  t.set({ alpha: 0.5 }); await go(t, 'A');
  assert.deepEqual([t.ws.get().state, t.open.settings.alpha], ['file', 0.01]);
  await go(t, 'B'); assert.equal(t.open.settings.alpha, 0.5, 'edits made after a switch are kept');
  assert.equal(await t.ws.switchTo(t.ws.get().analyses[0].id), 'cancelled', 'it is open already');
  assert.equal(await t.ws.switchTo(99), 'cancelled');
}
{ // figures for the ZIP are in no session file and in no local copy: they stay unsaved until a ZIP has them
  const t = setup(workspace(data('One')), ['cancel', 'save']);
  t.change({ figures: ['f1', 'f2'] });
  assert.deepEqual([t.ws.get().state, texts(t.ws.get().changes), t.ws.atRisk()], ['unsaved', ['2 figures collected for the ZIP'], true]);
  t.change({ selected: ['a'] });
  assert.equal(await t.ws.save(), 'saved');
  assert.deepEqual([t.ws.get().state, texts(t.ws.get().changes), t.ws.atRisk()], ['unsaved', ['2 figures collected for the ZIP'], true], 'the file does not hold them');
  t.ws.markSaved('local'); assert.equal(t.ws.get().state, 'unsaved', 'neither does a local copy');
  t.env.save = async () => { throw Error('The disk is full.'); };
  await t.ws.save(); assert.equal(t.ws.get().state, 'failed');
  t.env.save = async () => 'saved';
  await t.ws.request(incoming('Two')); assert.equal(t.open.dataset.name, 'One', 'asked');
  t.env.ask = async () => 'discard'; await t.ws.request(incoming('Two')); t.env.ask = null;
  assert.deepEqual([t.ws.get().state, t.ws.get().analyses[1].state, t.ws.atRisk()], ['clean', 'unsaved', true]);
  const seen = t.asked.length;
  assert.equal(await t.ws.close(1), 'closed'); // after saving there is one answer, not the same question again
  assert.deepEqual([t.asked.length, texts(t.asked.at(-1)!.changes), t.asked.at(-1)!.open.id], [seen + 1, ['2 figures collected for the ZIP'], 1]);
}
{ // in a ZIP: no work any more; and an analysis that has to leave the memory is asked about once, also when it was saved
  const t = setup(workspace(data('1')), ['save']);
  t.change({ figures: ['f1'] }); t.change({ figures: [] });
  assert.deepEqual([t.ws.get().state, t.ws.atRisk()], ['clean', false]);
  const u = setup(workspace(large('Big', MEMORY_CELLS + 3)), ['save']);
  u.change({ figures: ['f1'], selected: ['a'] });
  assert.equal(await u.ws.request(incoming('Two')), 'opened');
  assert.deepEqual([u.asked.length, u.asked[0].recoverable, names(u)], [1, false, 'Two']);
}
{ // a result that is not kept any more, or belongs to the data from before an edit, is not counted; also in the list
  const t = setup(workspace(data('One')), ['discard']), before = t.open.dataset;
  const gone = t.ws.noteResult('prediction'), later = t.ws.noteResult('source tracking');
  gone(); assert.deepEqual(texts(t.ws.get().changes), ['1 finished calculation (source tracking)']);
  t.change({ dataset: { ...before, edited: true, newick: '(a,b);' } });
  assert.deepEqual(texts(t.ws.get().changes), ['changes to the data (tree)']);
  t.change({ dataset: before });
  assert.deepEqual(texts(t.ws.get().changes), ['1 finished calculation (source tracking)'], 'put back, its result is there again');
  await t.ws.request(incoming('Two'));
  assert.equal(t.ws.get().analyses[1].state, 'unsaved');
  later(); assert.equal(t.ws.get().analyses[1].state, 'clean');
}
{ // a study that was still being read when another analysis was opened: one line says so
  const t = setup(workspace(data('One')));
  await t.ws.request(incoming('Two'));
  const slow = defer<{ dataset: Dataset }>(), first = t.ws.request({ name: 'Slow', get: () => slow.promise });
  await tick(); await tick();
  assert.equal(await go(t, 'One'), 'opened');
  assert.equal(await first, 'cancelled');
  assert.equal(t.notes.at(-1)!.text, 'Switched to “One”. “Slow” was still being read, so it was not opened.');
  const again = t.ws.request({ name: 'Slow', get: () => slow.promise }); await tick(); await tick();
  await t.ws.request({ name: 'Broken', get: () => { throw Error('No network.'); } });
  assert.equal(await again, 'cancelled');
  assert.match(t.notes.at(-1)!.text, /No network\..*“Slow” was still being read, so it was not opened\.$/);
  await t.ws.request(incoming('Three')); assert.ok(!t.notes.at(-1)!.text.includes('Slow'), 'said once');
}
{ // finished results: the same inputs find them again, and those that the user started stay longest
  const d = data('One'), e = data('One'), table = {}, same1 = sameId({}, idOf(d), ['x']);
  assert.equal(idOf(sameId(table, idOf(d), ['x'])), idOf(same1), 'calculated again from the same data with the same settings');
  for (const other of [sameId({}, idOf(e), ['x']), sameId({}, idOf(d), ['y']), {}]) assert.notEqual(idOf(other), idOf(same1));
  const gone: string[] = [], start = (k: string) => keepResult(k, k, () => gone.push(k));
  start('mine'); start('mine'); assert.deepEqual(gone, ['mine'], 'run again: counted once'); gone.length = 0;
  for (let i = 0; i < 60; i++) keepResult(`auto ${i}`, i);
  assert.deepEqual([resultOf('mine'), resultOf('auto 59'), resultOf('auto 10'), gone], ['mine', 59, undefined, []]);
  for (let i = 0; i < 23; i++) start(`own ${i}`);
  assert.deepEqual([resultOf('mine'), gone], ['mine', []]);
  keepResult('auto 60', 60); assert.deepEqual([resultOf('mine'), gone, resultOf('auto 60')], [undefined, ['mine'], 60], 'then the oldest goes, and says so');
}
{ // figures belong to the data of their analysis; those of another one do not mix in
  const a = data('A'), b = data('B'), add = (name: string) => reportStore.add({ name, title: name, caption: '', svg: '<svg/>', view: '#x' });
  reportStore.open(a); const one = add('one'); add('two');
  reportStore.open(b); add('three');
  assert.deepEqual([reportStore.waiting(a).length, reportStore.waiting(b).length, reportStore.waiting(data('C')).length], [2, 1, 0]);
  reportStore.open(a); reportStore.remove(one); assert.equal(reportStore.waiting(a).length, 1);
  const edited = { ...a, edited: true }; reportStore.changed(edited); reportStore.open(edited);
  assert.deepEqual(reportStore.get().map((i) => [i.name, i.dataChanged]), [['two', true]], 'kept, and marked');
  const zip = reportStore.get(); add('four'); reportStore.inZip(zip);
  assert.equal(reportStore.waiting(edited).length, 1, 'what was added after the ZIP');
}
{ // the same study twice, also when its data are one and the same object: two analyses that can be told apart
  const d = data('Same'), t = setup(workspace(d), ['discard']);
  t.change({ selected: ['a'] });
  await t.ws.request({ name: 'Same', get: () => ({ dataset: d }) });
  assert.notEqual(t.open.dataset, d); assert.deepEqual(t.open.dataset, d);
  t.ws.noteResult('network', d);
  assert.deepEqual(t.ws.get().changes, [], 'a result of the other one');
  t.change({ selected: ['b'] });
  const marks = t.ws.get().analyses.map((a) => a.mark);
  for (const m of marks) assert.match(m, /^opened \d\d:\d\d(:\d\d)?$/);
  assert.notEqual(marks[0], marks[1]);
  await t.ws.restorePrevious();
  assert.deepEqual(t.open.selected, ['a']);
  assert.equal(t.notes.at(-1)!.text, `Switched to “Same (${marks[1]})”.`);
  await t.ws.restorePrevious();
  assert.deepEqual(t.open.selected, ['b']);
  // other numbers of samples tell enough
  t.env.ask = async () => 'discard';
  await t.ws.close(last(t).id);
  await t.ws.request({ name: 'Same', get: () => ({ dataset: { ...data('Same'), samples: ['s1', 's2'], counts: d.counts.map((r) => r.slice(0, 2)) } }) });
  assert.deepEqual(t.ws.get().analyses.map((a) => a.mark), ['2 samples', '4 samples']);
}
{ // the limit: analyses without unsaved work leave, the oldest first, and one line says so
  const t = setup(workspace(data('1')), []);
  for (let i = 2; i <= MAX_OPEN; i++) await t.ws.request(incoming(`${i}`));
  assert.equal(names(t), '6, 5, 4, 3, 2, 1');
  await t.ws.request(incoming('7'));
  assert.equal(names(t), '7, 6, 5, 4, 3, 2');
  assert.equal(t.notes.at(-1)!.text, '“7” is open. “1” had no unsaved work and left the open analyses: there is room for 6.');
  await go(t, '2'); t.change({ selected: ['a'] }); // the oldest two have work now
  await go(t, '3'); t.change({ selected: ['a'] });
  for (const n of ['7', '6', '5', '4']) await go(t, n);
  await t.ws.request(incoming('8'));
  assert.equal(names(t), '8, 4, 5, 6, 3, 2', 'the oldest without work leaves, not the oldest');
  assert.equal(t.asked.length, 0);
}
for (const end of ['save', 'discard', 'cancel', 'elsewhere'] as const) { // the limit, when all have unsaved work: asked before anything is fetched
  const t = setup(workspace(own('1')), [...Array<Answer>(MAX_OPEN - 1).fill('discard'), 'discard', end]);
  for (let i = 2; i <= MAX_OPEN; i++) await t.ws.request(incoming(`${i}`, { get: () => ({ dataset: own(`${i}`) }) }));
  let got = 0;
  const next = () => t.ws.request(incoming('7', { elsewhere: { kind: 'public', id: 'smokers' }, get: () => { got++; return { dataset: data('7') }; } }));
  if (end === 'cancel' || end === 'elsewhere') { await untouched(t, next, end === 'cancel' ? 'cancelled' : 'elsewhere'); assert.equal(got, 0); } else assert.equal(await next(), 'opened');
  assert.deepEqual(t.asked.slice(-2).map((q) => [q.open.name, q.recoverable, q.about]), [['6', true, undefined], ['1', false, 'limit']]);
  assert.deepEqual(t.files.map((w) => w.dataset.name), end === 'save' ? ['1'] : []);
  assert.equal(names(t), end === 'save' || end === 'discard' ? '7, 6, 5, 4, 3, 2' : '6, 5, 4, 3, 2, 1');
  if (got) assert.equal(t.notes.at(-1)!.text, '“7” is open.', 'nothing more is said about the one that was asked about');
}
{ // closing: asked only when work would be gone, and the open one cannot be closed
  const t = setup(workspace(own('One')), ['discard', 'cancel', 'save', 'save', 'discard']);
  await t.ws.request(incoming('Two')); await t.ws.request(incoming('Three'));
  const id = (name: string) => t.ws.get().analyses.find((a) => a.name === name)!.id, one = id('One');
  assert.equal(await t.ws.close(id('Two')), 'closed'); assert.deepEqual([names(t), t.asked.length], ['Three, One', 1]);
  assert.equal(await t.ws.close(id('Three')), 'cancelled'); assert.equal(await t.ws.close(99), 'cancelled');
  await untouched(t, () => t.ws.close(one), 'cancelled');
  assert.deepEqual(t.asked[1], { open: { id: 1, name: 'One', samples: 4, features: 3 }, incoming: '', changes: [{ part: 'dataset', text: 'data from your files' }], elsewhere: false, recoverable: false, about: 'close' });
  const saves = [async (): Promise<Saved> => { throw Error('The disk is full'); }, async (w: Workspace): Promise<Saved> => { assert.equal(w.dataset.name, 'One'); return 'started'; }];
  t.env.save = (w) => saves.shift()!(w);
  assert.equal(await t.ws.close(one), 'started');
  assert.equal(t.asked[3].problem, 'The disk is full.');
  assert.deepEqual([names(t), t.ws.atRisk()], ['Three', false]);
}
{ // a question before closing gives way to a request, and an analysis that was closed meanwhile is not opened
  const t = setup(workspace(own('One')), ['discard']), never = new Promise<Answer>(() => {});
  await t.ws.request(incoming('Two'));
  t.env.ask = () => never;
  const closing = t.ws.close(last(t).id);
  await t.ws.request(incoming('Three'));
  assert.equal(await closing, 'cancelled');
  assert.equal(names(t), 'Three, Two, One');
  const two = last(t).id, opening = t.ws.switchTo(two);
  const closed = t.ws.close(two);
  assert.deepEqual([await closed, await opening], ['closed', 'cancelled']);
  assert.deepEqual([t.open.dataset.name, names(t)], ['Three', 'Three, One']);
}
{ // a switch that fails leaves the open analysis and the list as they were
  const t = setup(workspace(data('One')));
  await t.ws.request(incoming('Two')); await t.ws.request(incoming('Three'));
  t.change({ selected: ['a'] });
  const open = t.open;
  t.env.apply = (w) => { if (w.dataset.name === 'One') throw Error('Broken'); };
  assert.equal(await go(t, 'One'), 'failed');
  assert.deepEqual([t.open, names(t)], [open, 'Three, Two, One']);
  assert.equal(t.notes.at(-1)!.text, 'Could not switch to “One”: Broken. Your open analysis is unchanged.');
  t.env.apply = null;
  assert.equal(await go(t, 'One'), 'opened');
}
{ // a file that is being written belongs to the analysis that was open then, also in the list
  const t = setup(workspace(own('One')), ['discard']), one = defer<Saved>();
  const saving = t.ws.save(() => one.promise);
  await t.ws.request(incoming('Two'));
  assert.deepEqual(t.ws.get().analyses.map((a) => a.state), ['clean', 'saving']);
  one.done('saved'); await saving;
  assert.deepEqual(t.ws.get().analyses.map((a) => a.state), ['clean', 'file']);
  assert.equal(t.ws.atRisk(), false);
}
{ // what was removed in one analysis does not come back through another; what was added does come along
  const l = (id: string) => ({ id, name: id, taxa: ['a'], source: '' }), t = setup(workspace(data('One'), { lists: [l('1'), l('2')] }));
  await t.ws.request(incoming('Two'));
  await go(t, 'One');
  t.change({ lists: [l('2')] });
  await go(t, 'Two'); assert.deepEqual(t.open.lists.map((x) => x.id), ['1', '2'], 'each has its own');
  t.change({ lists: [...t.open.lists, l('3')] });
  await go(t, 'One'); assert.deepEqual(t.open.lists.map((x) => x.id), ['2', '3']);
  assert.deepEqual(texts(t.ws.get().changes), ['removed taxon lists'], 'the one that came along is no change');
}
{ // studies that are in no file are work when the last analysis that has them would go
  const s = { id: 's1', name: 's1', ds: data('s1'), field: 'group', a: 'a', b: 'b' }, t = setup(workspace(data('One')), ['discard', 'discard', 'cancel']);
  t.change({ studies: [s] });
  await t.ws.request(incoming('Two')); // it goes along
  await t.ws.request({ name: 'f', stored: 'file', get: () => workspace(own('f'), { studies: [] }) }); // and here it does not
  const two = last(t).id, one = t.ws.get().analyses[2].id;
  assert.deepEqual(t.ws.get().analyses.map((a) => a.state), ['clean', 'clean', 'unsaved']);
  assert.equal(await t.ws.close(one), 'closed');
  assert.equal(last(t).state, 'unsaved');
  await untouched(t, () => t.ws.close(two), 'cancelled');
  assert.deepEqual(texts(t.asked.at(-1)!.changes), ['1 study of the meta-analysis']);
  assert.equal(t.ws.atRisk(), true);
}

// ---------- another tab ----------
const files = 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/';
const refs: DatasetRef[] = [{ kind: 'example', example: 'mags' }, { kind: 'public', id: 'dietswap' }, { kind: 'curated', studies: ['ZellerG_2014', 'YuJ_2015'], site: 'stool' },
  { kind: 'mgnify', accession: 'MGYS00005745', mgys: 'MGYS00005745', studyName: 'Étude Ω 微生物', tableUrl: `${files}x/table.tsv`, label: 'SSU, pipeline 5.0' }];
for (const ref of refs) {
  const address = addressOf(ref, 'differential')!;
  assert.match(address, /^#open=differential\/[\w-]+$/);
  assert.deepEqual(parseOpenHash(address), { ref, tab: 'differential' });
}
assert.deepEqual(parseOpenHash(addressOf({ kind: 'example' })!), { ref: { kind: 'example', example: 'ibd' }, tab: 'check' });
// never files, never more than the reference
assert.equal(addressOf({ kind: 'upload', files: ['patients.tsv'] }), null);
assert.equal(addressOf(undefined), null);
assert.equal(addressOf(refs[0], 'home'), null);
assert.equal(addressOf({ ...refs[3], tableUrl: 'https://elsewhere.org/x.tsv' } as DatasetRef), null);
assert.deepEqual(parseOpenHash(addressOf({ ...refs[1], patient: 'secret' } as unknown as DatasetRef)!), { ref: refs[1], tab: 'check' });
assert.equal((parseOpenHash(addressOf({ ...refs[3], studyName: `a\nb${'x'.repeat(5000)}` } as DatasetRef)!) as { ref: { studyName: string } }).ref.studyName.length, 140);

const made = (x: unknown, tab = 'check') => `#open=${tab}/${Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url')}`;
for (const other of ['', '#', '#data', '#s=1.abc', '#share=abc', '#opening=x/y', '#data/open=check/abc']) assert.equal(parseOpenHash(other), null, other);
const long = { kind: 'curated', studies: Array.from({ length: 101 }, () => 'A'), site: '' };
for (const bad of ['#open=', '#open=check', '#open=check/', '#open=/abc', '#open=check/a b', '#open=check/%00', '#open=check/a', `#open=check/${'A'.repeat(1e6)}`, '#open=nowhere/e30', '#open=home/e30', '#open=__proto__/e30', made('{'), made('null'), made('[]'), made('"example"'), made('1'), made({}),
  made({ kind: 'upload' }), made({ kind: 'qiita', study: '1' }), made({ kind: 'constructor' }), made({ kind: 'example', example: '__proto__' }), made({ kind: 'example', example: 'toString' }), made({ kind: 'example', example: 5 }),
  made({ kind: 'public', id: 'mgnify' }), made({ kind: 'public', id: '../../x' }), made({ kind: 'public' }), made({ ...refs[3], tableUrl: 'javascript:alert(1)' }), made({ ...refs[3], tableUrl: 'https://ftp.ebi.ac.uk@evil.org/' }),
  made({ ...refs[3], tableUrl: `${files}.evil\u202e` }), made({ ...refs[3], tableUrl: `${files}../../../../x.tsv` }), made({ ...refs[3], tableUrl: 'https://www.ebi.ac.uk/metagenomics/\\x' }), made({ ...refs[3], mgys: 'MGYS1/../..' }), made({ ...refs[3], accession: '<img>' }), made({ ...refs[3], studyName: 'x'.repeat(301) }), made({ ...refs[3], label: 'a\u0000b' }), made({ ...refs[3], mgys: `MGYS${'1'.repeat(40)}` }),
  made(long), made({ kind: 'curated', studies: ['a b'], site: '' }), made({ kind: 'curated', studies: [], site: '' }), made({ kind: 'curated', studies: ['A'], site: 'STOOL<' }), `#open=check/${Buffer.from([0xff, 0xfe]).toString('base64url')}`]) {
  const r = parseOpenHash(bad);
  assert.ok(r && 'problem' in r && r.problem.length < 200, bad.slice(0, 80));
}
assert.deepEqual(parseOpenHash(made('{"kind":"public","id":"dietswap","__proto__":{"x":1},"more":"text"}')), { ref: refs[1], tab: 'check' });

{ // the mark of a click: copied into the new tab, good once and for that address only
  const store = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
  const here = store(), there = store(), urls: string[] = [];
  const w = { sessionStorage: here, location: { pathname: '/app/', search: '' }, open: (url: string, target: string) => { urls.push(`${url} ${target}`); here.m.forEach((v, k) => there.setItem(k, v)); return {}; } };
  const address = addressOf(refs[1], 'beta')!;
  assert.equal(openInNewTab(refs[1], 'beta', w), true);
  assert.deepEqual(urls, [`/app/${address} _blank`]);
  assert.equal(here.m.size, 0, 'nothing stays in the first tab');
  assert.equal(takeMark(addressOf(refs[2], 'beta')!, there), false, 'a mark for another address');
  assert.equal(takeMark(address, there), false, 'and it is used up');
  openInNewTab(refs[1], 'beta', w);
  assert.equal(takeMark(address, there), true);
  assert.equal(takeMark(address, there), false);
  assert.equal(takeMark(address, null), false);
  assert.equal(openInNewTab({ kind: 'upload' }, 'beta', w), false);
  assert.equal(urls.length, 2);
  assert.equal(openInNewTab(refs[1], 'beta', { ...w, open: () => null }), false, 'pop-ups are blocked');
  assert.equal(here.m.size, 0);
  assert.equal(openInNewTab(refs[1], 'beta', { ...w, get sessionStorage(): never { throw Error('off'); } }), true, 'without storage it opens, and asks there');
}
console.log('workspace: changes, questions, failures, overtaking, going back, memory and addresses ok');

{ // what changes while the file of a large analysis is written is not in it, so it is asked about before the analysis leaves
  const t = setup(workspace(large('Big', MEMORY_CELLS + 3))), answers: Answer[] = ['save', 'cancel'];
  t.set({ alpha: 0.1 });
  t.env.ask = async () => answers.shift()!;
  t.env.save = async (w) => { t.files.push(w); await tick(); t.set({ alpha: 0.2 }); return 'saved'; };
  assert.equal(await t.ws.request(incoming('Small')), 'cancelled');
  assert.deepEqual([t.asked.length, t.open.dataset.name, t.open.settings.alpha, t.ws.get().state], [2, 'Big', 0.2, 'unsaved']);
}
