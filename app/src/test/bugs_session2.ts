// The session file, format version 2: what goes in comes out again, files of version 1 open as before, a part that is not right is left
// out with a sentence, and saving says only what the browser confirmed. The version 1 files were written by the code of revision cfee80e.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import type { RResults } from '../app/context';
import type { TabId } from '../app/navigation';
import type { Workspace } from '../app/workspace/types';
import { TUTORIALS } from '../features/data/tutorials';
import { exampleDataset } from '../data/example';
import { defaultSettings } from '../lib/core/defaults';
import { saveEdits } from '../lib/core/edits';
import { processDataset } from '../lib/core/process';
import { subsetDataset } from '../lib/core/subset';
import type { Dataset, Settings } from '../lib/core/types';
import { recordProvenance } from '../lib/io/provenance';
import { saveText, sessionName } from '../lib/io/saveText';
import { buildSession, hasResults, parseSession, sessionFileName, sessionOf, sessionText, workspaceOf, type SavedBranch, type SessionFile } from '../lib/io/session';
import { cleanKept, cleanTexts, fingerprint, fits, fitted, migrate, RESTORED, sortKept } from '../lib/io/sessionParts';

/** Plain objects without undefined fields, so that a comparison sees contents only. NaN stays NaN. */
const contents = (v: unknown): any => (Array.isArray(v) ? v.map(contents) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, contents(x)])) : v);
const equal = (a: unknown, b: unknown, what?: string) => assert.deepEqual(contents(a), contents(b), what);
const known = (t: string) => t as TabId;
const reopen = (w: Workspace, results = false) => { const j = parseSession(JSON.stringify(sessionOf(w, results))); return { j, w: workspaceOf(j, known) }; };
const fixture = (name: string) => readFileSync(`src/test/fixtures/session_v1_${name}.json`, 'utf8');

// ---------- files of version 1 ----------
for (const name of ['counts', 'proportions', 'example']) {
  const raw = JSON.parse(fixture(name)), j = parseSession(fixture(name));
  assert.equal(raw.version, 1);
  assert.equal(j.version, 2);
  assert.deepEqual([j.notes, j.leftOut, j.opened], [[], [], { studies: [], rResults: null }], name);
  for (const k of ['counts', 'samples', 'features', 'taxonomy', 'metadata', 'metaFields', 'notes', 'name', 'ref', 'newick', 'isRelative', 'edited']) equal((j.dataset as any)[k], raw.dataset[k], `${name} ${k}`);
  for (const k of ['settings', 'selected', 'lists', 'palette', 'tab', 'created', 'snapshots', 'figureStyles', 'figureColors']) equal((j as any)[k], raw[k], `${name} ${k}`);
  const w = workspaceOf(j, known), again = reopen(w);
  equal(again.w, { ...w, figureStyles: w.figureStyles ?? {}, figureColors: w.figureColors ?? {}, scales: { seq: 'madame', div: 'madame' } }, `${name}: saved as version 2 and opened again`);
  assert.deepEqual([again.j.notes, again.j.version], [[], 2]);
}
{
  const j = parseSession(fixture('counts'));
  assert.deepEqual(j.snapshots!.map((b) => b.name), ['strict', 'raw']);
  assert.deepEqual(j.figureStyles, { volcano: { text: 1.2, font: 'times' } });
  const values = parseSession(fixture('proportions')).dataset.omics![0].values;
  assert.ok(Number.isNaN(values[0][3]) && values[1][3] === 6, 'a missing value is written as null; it must not become a number');
  assert.equal(parseSession(fixture('proportions')).dataset.hostOf, undefined);
  const stray = migrate({ ...JSON.parse(fixture('example')), kept: { a: 1 }, results: 5, studies: 'x' });
  assert.ok(!('kept' in stray) && !('results' in stray) && !('studies' in stray), 'version 1 had no such parts');
  assert.deepEqual(parseSession(JSON.stringify({ ...JSON.parse(fixture('example')), kept: { a: 1 } })).kept, {});
}
for (const [change, why] of [[{ version: 3 }, /version 3 is not supported.*newer/], [{ version: '2' }, /not supported/], [{ version: undefined }, /not supported/], [{ madame: 'x' }, /not a MADAME session/]] as const)
  assert.throws(() => parseSession(JSON.stringify({ ...JSON.parse(fixture('example')), ...change })), why);
for (const text of ['', '{', 'null', '5', '[]']) assert.throws(() => parseSession(text), /not a MADAME session/);

// ---------- every built-in dataset is the same after saving and opening ----------
for (const t of TUTORIALS) {
  const { hostOf: _, ...ds } = t.make(), back = parseSession(JSON.stringify(buildSession({ ds, st: defaultSettings(ds), tab: 'data', selected: new Set(), lists: [], palette: '' })));
  equal(back.dataset, ds, t.id);
  equal(back.settings, defaultSettings(ds), t.id);
  assert.equal(fingerprint(back.dataset), fingerprint(ds), t.id);
}

// ---------- a whole workspace ----------
const example = exampleDataset();
const retrieved = await recordProvenance({ ...example, name: 'Five cohorts', ref: { kind: 'curated', studies: ['ZellerG_2014'], site: 'stool' } }, { source: 'curated', repository: 'curatedMetagenomicData', accessions: ['ZellerG_2014'], urls: ['https://example.org/x'], release: '3.18' });
const f0 = retrieved.features[0], s0 = retrieved.samples[0], field0 = retrieved.metaFields[0];
const changed = saveEdits(retrieved, [
  { kind: 'value', row: f0, column: s0, from: retrieved.counts[0][0], to: retrieved.counts[0][0] + 7 },
  { kind: 'metadata', row: s0, column: field0, from: retrieved.metadata[s0][field0], to: 'by hand' },
  { kind: 'field', column: 'note' },
]);
const settings: Settings = { ...defaultSettings(changed), minPrevalence: 0.15, alpha: 0.1, distance: 'Aitchison', permutations: 999, excluded: [retrieved.samples[3]], filters: [] };
const analysed = processDataset(subsetDataset(changed, settings), settings), n = analysed.taxa.length;
const rResults: RResults = { key: RESTORED, include: true, ran: '14:30:00', defs: [{ id: 'r_linda', name: 'LinDA [R]', short: 'LinDA-R', desc: 'MicrobiomeStat 1.4' }, { id: 'r_maaslin3_prev', name: 'M', short: 'M', desc: '', inEffect: false }],
  res: Object.fromEntries(['r_linda', 'r_maaslin3_prev'].map((id, k) => [id, analysed.taxa.map((_, i) => ({ effect: i ? i / 7 - k : NaN, p: (i + 1) / (n + 1), q: 1 }))])) };
const other: Dataset = { ...example, name: 'Second study', samples: example.samples.slice(0, 20), counts: example.counts.map((r) => r.slice(0, 20)) };
const workspace: Workspace & { scales: { seq: string; div: string } } = {
  scales: { seq: 'viridis', div: 'rdbu' },
  dataset: changed, settings, tab: 'differential', selected: analysed.taxa.slice(0, 3),
  branches: [{ name: 'strict', settings: { ...settings, minPrevalence: 0.5 }, summary: 'fewer taxa' }, { name: 'clr', settings: { ...settings, normalisation: 'clr' }, summary: '' }],
  lists: [{ id: 'a', name: 'Butyrate producers', taxa: ['Roseburia'], source: 'pasted', group: 'g' }], palette: 'okabe',
  kept: {
    'network alpha': 0.01, 'compare models': { models: ['lasso'], scheme: 'kfold', study: '', folds: 10, repeats: 3, seed: 42, top: 0 }, 'cross-study models': { schemes: ['loso'], source: null, seed: 7 },
    'enrichment bugsigdb': false, 'ml metadata': ['age', 'sex'], 'view completeness fields': null, 'view overlap picked constructor': ['x'], 'meta test': 'hksj',
  },
  figureStyles: { volcano: { text: 1.4, legendPos: 'top', bold: true } }, figureColors: { pcoa: { palette: 'okabe', custom: { '#0f766e': '#aa0000' } } },
  texts: { draft: { text: '# My text\n\nΜε ελληνικά, "quotes" and \u2028 lines.', source: '[1,"x"]true' }, checklist: { '1.1': 'Cohort of 2024', '6.4': '' } },
  studies: [{ id: 's1', name: 'Open', ds: changed, field: field0, a: 'x', b: 'y' }, { id: 's2', name: 'Second', ds: other, field: field0, a: 'x', b: 'y' }], rResults,
};
{
  const { j, w } = reopen(workspace, true);
  assert.deepEqual([j.notes, j.leftOut], [[], []]);
  const noIds = (x: Workspace) => ({ ...x, studies: x.studies.map(({ id: _, ...s }) => s) });
  equal(noIds(w), noIds(workspace), 'everything comes back');
  assert.equal(w.studies[0].ds, w.dataset, 'a study that is the open dataset is written once');
  assert.deepEqual(w.studies.map((s) => s.id), ['f1', 'f2'], 'the page counts new studies from s1');
  assert.deepEqual(w.dataset.edits, changed.edits);
  assert.equal(w.dataset.edits!.length, 3);
  assert.deepEqual([w.dataset.edited, w.dataset.provenance!.sha256], [true, retrieved.provenance!.sha256], 'the checksum is still that of what was retrieved');
  equal(w.dataset.provenance, retrieved.provenance);
  assert.deepEqual(processDataset(subsetDataset(w.dataset, w.settings), w.settings), analysed, 'the analysis is the same');
  // without results: named, not silently gone
  assert.ok(hasResults(workspace) && !hasResults({ studies: [], rResults: null }));
  const light = reopen(workspace);
  assert.deepEqual(light.j.leftOut, ['2 studies of the meta-analysis', 'results of the R packages']);
  equal({ ...light.w, studies: [], rResults: null }, { ...workspace, studies: [], rResults: null });
  assert.deepEqual([light.w.studies, light.w.rResults], [[], null]);
  assert.ok(JSON.stringify(sessionOf(workspace)).length < JSON.stringify(sessionOf(workspace, true)).length);
  assert.equal(JSON.stringify(sessionOf({ ...workspace, studies: [], rResults: null })).includes('"leftOut"'), false);
}

// a file that could not be opened again is not made
assert.equal(sessionText(sessionOf(workspace, true)).length > 1000, true);
assert.throws(() => sessionText(sessionOf(workspace, true), 0.01), /would have 1 MB, and MADAME opens files of up to 0.01 MB\. Save it without the computed results\./);

// ---------- results are used only with their data, settings and rows ----------
const file = JSON.parse(JSON.stringify(sessionOf(workspace, true))) as SessionFile & Record<string, any>;
const withPart = (patch: object) => parseSession(JSON.stringify({ ...file, ...patch }));
{
  const results = file.results!, r = results.r, gone = (patch: object, why: RegExp) => { const j = withPart(patch); assert.equal(j.opened.rResults, null); assert.match(j.notes.join(' '), why); assert.equal(j.opened.studies.length, 2); };
  const counts = file.dataset.counts.map((row: number[], i: number) => (i ? row : [row[0] + 1, ...row.slice(1)]));
  gone({ dataset: { ...file.dataset, counts } }, /belong to other data/);
  gone({ settings: { ...file.settings, minPrevalence: 0.3 } }, /belong to other settings/);
  gone({ results: { ...results, rows: 'x' } }, /other samples or taxa/);
  for (const bad of [5, [], {}, { ...results, made: 'x' }, { ...results, r: { ...r, defs: [] } }, { ...results, r: { ...r, defs: [...r.defs, r.defs[0]] } }, { ...results, r: { ...r, res: null } },
    { ...results, r: { ...r, defs: [{ ...r.defs[0], id: '__proto__' }] } }, { ...results, r: { ...r, res: { ...r.res, r_linda: { ...r.res.r_linda, p: r.res.r_linda.p.slice(1) } } } },
    { ...results, r: { ...r, res: { ...r.res, r_linda: { ...r.res.r_linda, p: r.res.r_linda.p.map(() => 2) } } } }]) gone({ results: bad }, /could not be read/);
  const newer = withPart({ results: { ...results, made: { version: '9.9', revision: 'abc' } } });
  assert.ok(newer.opened.rResults);
  assert.match(newer.notes.join(), /another version of MADAME \(9\.9, abc\)/);
  assert.ok(!('results' in newer) && !('studies' in newer), 'the unchecked parts are not passed on');
  const renamed = { ...changed, name: 'New name', notes: [] };
  assert.equal(fingerprint(renamed), fingerprint(changed));
  for (const d of [{ ...changed, isRelative: true }, { ...changed, samples: [...changed.samples].reverse() }, { ...changed, taxonomy: {} }, { ...changed, metadata: { ...changed.metadata, [s0]: {} } }] as Dataset[]) assert.notEqual(fingerprint(d), fingerprint(changed));
}

// ---------- a bad part is left out, and the rest opens ----------
{
  const bad = (part: string, values: unknown[], check: (j: ReturnType<typeof parseSession>) => void, note = true) => {
    for (const v of values) { const j = withPart({ [part]: v }); check(j); assert.equal(j.notes.length > 0, note, `${part} ${JSON.stringify(v)?.slice(0, 60)}`); equal(j.dataset.counts, changed.counts); }
  };
  bad('kept', [5, 'x', [1], null], (j) => assert.deepEqual(j.kept, {}));
  bad('texts', [5, [], null, { draft: 'x' }, { draft: { text: 5, source: '' } }, { draft: { text: 'x' } }, { checklist: 'x' }, { checklist: { '1.1': 5 } }, { checklist: { '<b>': 'x' } }], (j) => assert.deepEqual(j.texts, {}));
  bad('studies', [5, {}, [null], [5], [{ name: 'x' }], [{ name: 'x', field: '', a: '', b: '', ds: { samples: ['a'], features: ['b'], counts: [['x']] } }], [{ name: 5, field: '', a: '', b: '', ds: 'open' }]], (j) => assert.deepEqual(j.opened.studies, []));
  const one = withPart({ studies: [file.studies![1], { ...file.studies![1], name: 'Broken', ds: {} }] });
  assert.deepEqual([one.opened.studies.map((s) => s.name), one.notes], [['Second'], ['Left out of the meta-analysis, because the file is damaged there: Broken.']]);
  bad('scales', [5, { seq: 'constructor', div: 'madame' }, { seq: 'madame' }, { seq: 1, div: 2 }], (j) => assert.equal(j.scales, undefined), false);
  bad('leftOut', ['x', [5, null, '']], (j) => assert.deepEqual(j.leftOut, []), false);
  bad('made', ['x', { version: 1 }], (j) => assert.equal(j.made, undefined), false);
  bad('created', [5], (j) => assert.equal(j.created, ''), false);
  bad('figureStyles', ['x', { volcano: { text: 1e9, font: 'x', other: 1 } }], (j) => assert.deepEqual(j.figureStyles, {}), false);
  // a bad dataset or bad settings still refuse the file
  for (const patch of [{ dataset: { ...file.dataset, counts: [] } }, { dataset: null }, { settings: { ...file.settings, rank: 'x' } }, { settings: null }, { dataset: { ...file.dataset, coverage: { breadth: 5 } } }]) assert.throws(() => withPart(patch));
}

// ---------- choices of pages ----------
{
  const evil = JSON.parse('{"__proto__":{"polluted":1},"a b":{"__proto__":{"polluted":1},"x":1},"constructor":"c","deep":[[[[[[[[1]]]]]]]],"ok":[1,"b",null,true]}'), { kept, left } = sortKept(evil);
  assert.deepEqual([Object.keys(kept), left], [['a b', 'constructor', 'ok'], ['__proto__', 'deep']]);
  assert.deepEqual(Object.keys(kept['a b'] as object), ['x']);
  assert.equal(({} as any).polluted, undefined);
  assert.equal((kept['a b'] as any).polluted, undefined);
  for (const v of [() => 1, new Set([1]), new Map(), new Date(), NaN, Infinity, { a: () => 1 }, [new Set()], 'x'.repeat(20_001), 'é'.repeat(10_001), Symbol('x'), 5n]) assert.deepEqual([cleanKept({ v }), sortKept({ v }).left], [{}, ['v']]);
  const round: any = {}; round.me = round;
  assert.deepEqual(cleanKept({ round, 1: 1, '': 2, [`n${'x'.repeat(300)}`]: 1, gone: undefined }), { 1: 1 });
  assert.equal(Object.keys(cleanKept(Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`k${i}`, i])))).length, 1000);
  for (const raw of [null, undefined, 5, 'abc', [1, 2]]) assert.deepEqual(cleanKept(raw), {});
  // a page that kept something a file cannot hold: said, and the file is made
  assert.deepEqual(buildSession({ ds: example, st: defaultSettings(example), tab: 'data', selected: [], lists: [], palette: '', kept: { 'x sets': new Set([1]), 'x fine': 1 } }).leftOut, ['the choice “x sets”']);

  const yes: [unknown, unknown][] = [['b', 'a'], [2, 1], [false, true], [['x'], ['a', 'b']], [[], ['a']], [['x'], []], [null, null], [['a'], null], ['a', null], [{ a: 2, b: 'x' }, { a: 1 }], [{ k: true }, {}], [{ a: ['q'], s: 'field' }, { a: ['p'], s: null }]];
  const no: [unknown, unknown][] = [[1, 'a'], ['1', 1], [NaN, 1], [1, true], ['a', ['a']], [[1], ['a']], [{ 0: 'a' }, ['a']], [[{ a: 1 }], []], [null, 'a'], [null, { a: 1 }], [['a'], { a: 1 }], [{}, { a: 1 }], [{ a: 'x' }, { a: 1 }], [{ a: 1 }, null], [[[1]], null], [{ a: 1, x: { y: { z: 1 } } }, { a: 1 }], [undefined, 1]];
  for (const [v, i] of yes) assert.ok(fits(v, i), JSON.stringify([v, i]));
  for (const [v, i] of no) assert.ok(!fits(v, i), JSON.stringify([v, i]));
  const start = { folds: 5, seed: 1, norm: 'log.std' };
  assert.deepEqual(fitted({ folds: 10, seed: 3 }, start), { folds: 10, seed: 3, norm: 'log.std' }, 'a choice that was added later starts as usual');
  assert.equal(fitted({ folds: 'ten', seed: 3, norm: 'x' }, start), start);
  const same = { folds: 1, seed: 1, norm: 'x' };
  assert.equal(fitted(same, start), same, 'the same object, so nothing counts as changed');
  assert.equal(fitted('pca', 'pcoa', (v) => ['pcoa', 'nmds'].includes(v)), 'pcoa');
  assert.equal(fitted('nmds', 'pcoa', (v) => ['pcoa', 'nmds'].includes(v)), 'nmds');
  assert.equal(fitted('x', 'a', () => { throw Error(); }), 'a');
  const long = cleanTexts({ draft: { text: 'x'.repeat(5_000_001), source: '' }, checklist: JSON.parse('{"__proto__":"x","1.1":"y"}') });
  assert.deepEqual([long.texts, long.notes.length], [{ checklist: { 1.1: 'y' } }, 2]);
}

// ---------- saving ----------
{
  const g = globalThis as any, log: string[] = [], named = (name: string) => Object.assign(new Error(name), { name });
  const picker = (o: { pick?: Error; write?: Error; close?: Error; size?: number } = {}) => { g.showSaveFilePicker = async (p: any) => {
    log.push(`pick ${p.suggestedName}`);
    if (o.pick) throw o.pick;
    return { getFile: async () => ({ size: o.size ?? 0 }), remove: async () => { log.push('remove'); }, createWritable: async () => ({
      write: async (t: string) => { if (o.write) throw o.write; log.push(`write ${t}`); }, close: async () => { if (o.close) throw o.close; log.push('close'); }, abort: async () => { log.push('abort'); } }) };
  }; };
  const took = async (run: () => Promise<unknown>) => { log.length = 0; const r = await run().catch((e: Error) => e.message); return [r, ...log]; };
  const make = () => { log.push('make'); return 'T'; };
  const links: any[] = [];
  g.document = { createElement: () => { const a = { click: () => { log.push(`download ${(a as any).download}`); links.push(a); }, remove: () => {} }; return a; }, body: { appendChild: () => {} } };

  picker();
  assert.deepEqual(await took(() => saveText('a.json', make)), ['saved', 'pick a.json', 'make', 'write T', 'close'], 'the window comes first: later the browser refuses it');
  picker({ pick: named('AbortError') });
  assert.deepEqual(await took(() => saveText('a.json', make)), ['cancelled', 'pick a.json'], 'nothing is made and nothing downloaded');
  picker({ write: named('QuotaExceededError') });
  assert.deepEqual(await took(() => saveText('a.json', make)), ['There is not enough space on the disk.', 'pick a.json', 'make', 'abort', 'remove']);
  picker({ close: new Error('disk gone'), size: 12 });
  assert.deepEqual(await took(() => saveText('a.json', make)), ['The file could not be written: disk gone', 'pick a.json', 'make', 'write T', 'abort'], 'a file with content is not removed');
  picker({ write: named('AbortError') });
  assert.match(String((await took(() => saveText('a.json', make)))[0]), /could not be written/, 'only closing the window counts as cancelled');
  picker();
  assert.deepEqual(await took(() => saveText('a.json', () => { throw new RangeError('Invalid string length'); })), ['The analysis is too large to be written as one file.', 'pick a.json', 'remove']);
  picker({ pick: named('SecurityError') });
  assert.deepEqual(await took(() => saveText('a.json', make)), ['started', 'pick a.json', 'make', 'download a.json']);
  picker({ pick: named('NotAllowedError') });
  assert.deepEqual(await took(() => saveText('a.json', make)), ['The browser was not allowed to write to this file.', 'pick a.json']);
  delete g.showSaveFilePicker;
  assert.deepEqual(await took(() => saveText('a.json', async () => make())), ['started', 'make', 'download a.json'], 'never "saved" after a download');
  assert.deepEqual(await took(() => saveText('a.json', () => { throw Error('no'); })), ['The file could not be prepared: no']);
  delete g.document;

  const at = new Date(2027, 0, 1, 14, 5);
  assert.equal(sessionName('CRC five cohorts', at), 'MADAME_CRC_five_cohorts_2027-01-01_1405.madame.json');
  assert.equal(sessionFileName({ name: 'Colorectal cancer — five cohorts' }, at), 'MADAME_Colorectal_cancer_five_cohorts_2027-01-01_1405.madame.json');
  for (const [name, base] of [['../../etc/passwd', 'etc_passwd'], ['a:b*c?"<>|\\/\n\u0000d.tsv', 'a_b_c_d_tsv'], ['', 'analysis'], ['///', 'analysis'], ['Μελέτη εντέρου', 'Μελέτη_εντέρου'], ['x'.repeat(200), 'x'.repeat(40)], ['-rf _', 'rf']]) assert.equal(sessionName(name, at), `MADAME_${base}_2027-01-01_1405.madame.json`);
  assert.ok(Buffer.byteLength(sessionName('𠀀'.repeat(200), at)) < 255);
}

// ---------- time for a large table ----------
{
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647, R = 2000, C = 1000;
  for (const [what, value] of [['counts', () => Math.floor(next() * 5000)], ['proportions', () => next() * 1e-3]] as const) {
    const samples = Array.from({ length: C }, (_, j) => `sample_${j}`), features = Array.from({ length: R }, (_, i) => `feature_${i}`);
    const big: Dataset = { name: 'big', source: 'upload', samples, features, counts: features.map(() => samples.map(() => (next() < 0.6 ? 0 : value()))), isRelative: what !== 'counts', taxonomy: Object.fromEntries(features.map((f, i) => [f, ['Bacteria', 'P', 'C', 'O', 'F', `G${i}`, '']])), metaFields: ['g', 'age'], metadata: Object.fromEntries(samples.map((s, j) => [s, { g: j % 2 ? 'a' : 'b', age: String(j) }])), notes: [] };
    const p = { ds: big, st: defaultSettings(big), tab: 'data', selected: [], lists: [], palette: '' }, t = [performance.now()], lap = () => t.push(performance.now());
    const text = JSON.stringify(buildSession(p)); lap();
    const back = parseSession(text); lap();
    const print = fingerprint(big); lap();
    assert.equal(fingerprint(back.dataset), print);
    const ms = (i: number) => Math.round(t[i + 1] - t[i]);
    console.log(`${R} x ${C} ${what}: text ${ms(0)} ms (${(text.length / 1e6).toFixed(1)} MB), open ${ms(1)} ms, fingerprint ${ms(2)} ms`);
  }
}
{ // a file that MADAME would refuse later is not written: a range that ends before it starts can be typed in the filters
  const d = exampleDataset(), st = defaultSettings(d), field = d.metaFields[0], wrong = { ...st, filters: [{ kind: 'range' as const, field, min: 50, max: 40 }] };
  const w = (settings: typeof st, branches: SavedBranch[] = []) => ({ dataset: d, settings, tab: 'data' as const, selected: [], branches, lists: [], palette: 'madame', kept: {}, figureStyles: {}, figureColors: {}, texts: {}, studies: [], rResults: null });
  assert.throws(() => sessionOf(w(wrong)), /MADAME could not open it again\. Invalid analysis setting “filters”/);
  // a branch like that would close the whole file; it stays behind and is named
  const s = parseSession(sessionText(sessionOf(w(st, [{ name: 'good', settings: st, summary: '' }, { name: 'bad', settings: wrong, summary: '' }]))));
  assert.deepEqual([s.snapshots!.map((b) => b.name), s.leftOut], [['good'], ['the branch “bad”, whose settings are not valid']]);
}
console.log('bugs_session2: all checks passed');
