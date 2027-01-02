// Three additions: the result before and after a batch correction, the metadata that studies have before they are opened, and the
// machine-learning columns in the file of the evidence table.
import assert from 'node:assert/strict';
import { modelColumns } from '../features/compare/ml/evidenceColumns';
import { percent, recordedText } from '../features/data/recordedFields';
import { setKept } from '../app/kept';
import { defaultSettings } from '../lib/core/defaults';
import { undoBatch } from '../lib/core/edits';
import { processDataset } from '../lib/core/process';
import { subsetDataset } from '../lib/core/subset';
import type { Dataset, Settings } from '../lib/core/types';
import { recordedIn, type CuratedStudy } from '../lib/io/curated';
import { readList } from '../lib/io/curated.worker';
import { adjustBatch, encodeCovariates } from '../lib/methods/batch';
import { changesTable, counts, judge, tested } from '../lib/methods/changes';
import { runDA } from '../lib/methods/da';
import { evidence, filterVariants } from '../lib/methods/evidence';
import type { CrossOutput } from '../lib/ml/crossStudy';
import type { Evaluation, FoldFit, ModelId, ModelRun } from '../lib/ml/types';
import { mulberry32, randNormal } from '../lib/stats/stats';
import { CATALOGUE, DESCRIPTION, fixture } from './curatedFixture';

Object.assign(globalThis, { __APP_VERSION__: 'test', __REVISION__: 'test' });
const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

// ---------- before and after a batch correction ----------
// 48 samples in two runs; Batchy is six times higher in the second run, which holds more cases
const N = 48, rng = mulberry32(4), samples = Array.from({ length: N }, (_, k) => `s${k}`), run2 = samples.map((_, k) => k >= 24), isCase = samples.map((_, k) => (k < 24 ? k % 6 === 0 : k % 6 !== 0));
const features = ['Group', 'Batchy', ...Array.from({ length: 16 }, (_, i) => `Other${i}`)];
const raw = features.map((f, i) => samples.map((_, k) => Math.round(300 * (1 + (i % 3)) * Math.exp((f === 'Group' && isCase[k] ? 1.5 : 0) + (f === 'Batchy' && run2[k] ? 1.8 : 0) + 0.3 * randNormal(rng)))));
const metadata: Dataset['metadata'] = Object.fromEntries(samples.map((s, k) => [s, { group: isCase[k] ? 'case' : 'control', run: k === 5 ? '' : run2[k] ? 'r2' : 'r1', site: k < 4 ? 'x' : 'y' }]));
/** as the Batch correction page applies it: the sample without a run keeps its values */
function corrected(relative: boolean, protect: string[]): Dataset {
  const sum = samples.map((_, k) => raw.reduce((t, r) => t + r[k], 0)), original = relative ? raw.map((r) => r.map((v, k) => v / sum[k])) : raw, idx = samples.map((_, k) => k).filter((k) => k !== 5);
  const a = adjustBatch(original.map((r) => idx.map((k) => r[k])), idx.map((k) => metadata[samples[k]].run), encodeCovariates(idx.map((k) => samples[k]), metadata, protect));
  const now = original.map((r, i) => { const out = [...r]; idx.forEach((k, j) => { out[k] = a.adjusted[i][j]; }); return out; });
  return { name: 'made', source: 'test', samples, features, counts: now, taxonomy: {}, metadata, metaFields: ['group', 'run', 'site'], isRelative: relative, notes: [], batchCorrection: { field: 'run', covariates: protect, nAdjusted: a.nAdjusted, original } };
}
const settings = (ds: Dataset, more: Partial<Settings> = {}): Settings => ({ ...defaultSettings(ds), groupField: 'group', groupA: 'control', groupB: 'case', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 0, ...more });
/** as the robustness page calls it */
function robust(dsAll: Dataset, more: Partial<Settings> = {}, covariates: string[] = []) {
  const st = settings(dsAll, more), ds = subsetDataset(dsAll, st);
  return evidence({ ds, st, variants: filterVariants(st, ds.isRelative), covariates, studies: '', test: 'z', uncorrected: dsAll.batchCorrection && subsetDataset(undoBatch(dsAll), st) });
}
const batchOf = (e: ReturnType<typeof evidence>) => e.changes.find((c) => c.id === 'batch_correction');
/** the difference of the mean log2 CLR, without the code of the app; zeros do not occur here, and the pseudocount is half the smallest share */
function clrEffects(table: number[][], keep: number[]) {
  const share = table.map((r) => keep.map((k) => r[k] / table.reduce((t, x) => t + x[k], 0))), half = Math.min(...share.flat()) / 2, l = share.map((r) => r.map((v) => Math.log2(v + half))), mid = keep.map((_, j) => l.reduce((t, r) => t + r[j], 0) / l.length);
  const mean = (r: number[], want: boolean) => { const v = r.map((x, j) => x - mid[j]).filter((_, j) => isCase[keep[j]] === want); return v.reduce((a, b) => a + b, 0) / v.length; };
  return l.map((r) => mean(r, true) - mean(r, false));
}

for (const relative of [false, true]) {
  const ds = corrected(relative, ['group']), e = robust(ds), c = batchOf(e)!;
  assert.deepEqual([c.from, c.to, c.samples, tested(c)], ['Before the correction', 'Corrected for run', [N, N], [18, 18]]);
  assert.deepEqual(c.quantities, ['q', 'effect', 'rank']);
  // the left side is the plain comparison of the data that were never corrected, the right side that of the data in use
  assert.equal(batchOf(robust(undoBatch(ds))), undefined, 'nothing to choose where nothing was corrected');
  for (const [side, table] of [['from', undoBatch(ds)], ['to', ds]] as const) {
    const group = (want: boolean) => samples.map((_, k) => k).filter((k) => isCase[k] === want), direct = runDA(processDataset(table, settings(table)), group(false), group(true));
    for (const r of direct) { const { effect, p, q } = r.methods[relative ? 'clr_t' : 'linda']; assert.deepEqual(c.rows.find((x) => x.taxon === r.taxon)![side], { effect, p, q }); }
  }
  if (relative) {
    const all = samples.map((_, k) => k), before = clrEffects(ds.batchCorrection!.original, all), after = clrEffects(ds.counts, all);
    for (const r of c.rows) { near(r.from!.effect, before[features.indexOf(r.taxon)]); near(r.to!.effect, after[features.indexOf(r.taxon)]); }
  }
  const batchy = judge(c, 0.05).find((r) => r.taxon === 'Batchy')!;
  assert.equal(batchy.outcome, 'lost', 'a difference between the runs looked like one between the groups');
  // what the numbers mean is said: one method on both sides, no measured counts, what the correction can do to the test, who was left alone
  assert.match(c.why, /The comparison, the filters and the method are the same\. A finding here is one of (LinDA-like|CLR \+ Welch t) alone/);
  assert.match(c.why, relative ? /estimates, not measured proportions/ : /estimates, not read counts, although the method reads them as counts/);
  assert.match(c.why, /which protected group, and after it/); assert.match(c.why, /can find too much/); assert.match(c.why, /1 sample has no value for the batch or a protected field and was not corrected/);
  assert.match(changesTable(c, judge(c, 0.05), 0.05, new Set(), []), /# what differs: Only the table differs: before the batch correction for run/);
}
const open = batchOf(robust(corrected(false, [])))!;
assert.match(open.why, /group was not protected, the correction can also have removed a part of the difference/); assert.doesNotMatch(open.why, /which protected|too much/);

// the subset and the filters of the page hold on both sides
const some = batchOf(robust(corrected(false, ['group']), { filters: [{ field: 'site', kind: 'in', values: ['y'] }], removedFeatures: ['Other3'] }))!;
assert.deepEqual([some.samples, tested(some)], [[44, 44], [17, 17]]);
// a taxon that only one of the two tables keeps stands apart and is no zero; then plain log-ratios have no common scale
const rare = corrected(true, ['group']), i = features.indexOf('Other0');
rare.counts = rare.counts.map((r, k) => (k === i ? r.map((v, j) => (j < 40 ? v * 1e-4 : v)) : r));
const cut = batchOf(robust(rare, { minRelAbundance: 0.001, minPrevalence: 0.3 }))!, lone = judge(cut, 0.05).find((r) => r.taxon === 'Other0')!;
assert.deepEqual([lone.outcome, lone.to, lone.lostBecause], ['apart', null, 'removed by your filters in the corrected table']);
assert.deepEqual([tested(cut), cut.quantities], [[18, 17], ['q', 'rank']]); assert.match(cut.why, /Effects are not compared/);
// offered also when the corrected table has no finding, because the correction may be the reason
const none = robust(corrected(false, ['group']), { alpha: 1e-90 });
assert.deepEqual([none.rows.length, none.changes.map((x) => x.id)], [0, ['batch_correction']]);
// a design formula, and the model that adjusts a corrected table once more
const own = robust(corrected(false, ['group']), { design: { enabled: true, main: 'group', mainAsFactor: true, covariates: ['site'], block: '', standardise: true } }, ['run']), twice = own.changes.find((x) => x.label.endsWith('with run'))!;
assert.match(batchOf(own)!.why, /LinDA/); assert.match(twice.why, /already corrected for run, so this model adjusts for it a second time/); assert.doesNotMatch(twice.why, /before and after a batch correction/);
assert.equal(counts(judge(batchOf(own)!, 0.05)).both >= 1, true);
console.log('ok  before and after a batch correction: same samples, filters and method on both sides');

// ---------- metadata of studies that are not open yet ----------
const ix = readList({ metadata: fixture('sampleMetadata.rda'), catalogue: CATALOGUE, description: DESCRIPTION }), of = (s: string) => ix.studies.find((x) => x.study === s)! as CuratedStudy;
// curatedFixture.R: Alpha has everything, Gamma no BMI, Large neither age nor BMI
assert.deepEqual(recordedIn(of('AlphaA_2020'), 'stool'), [12, 12, 12, 12, 12]);
assert.deepEqual([recordedIn(of('GammaC_2019_a'), 'skin'), recordedIn(of('GammaC_2019_a'), ''), recordedIn(of('GammaC_2019_a'), 'milk')], [[4, 4, 0, 4, 4], [9, 9, 0, 9, 9], [0, 0, 0, 0, 0]]);
assert.deepEqual(recordedIn(of('LargeL_2022'), 'stool'), [0, 3001, 0, 3001, 3001]);
assert.deepEqual([percent(0, 9), percent(1, 3000), percent(2999, 3000), percent(3000, 3000), percent(1, 3)], ['none', '1%', '99%', '100%', '33%'], 'none and all are said only when they are true');
const field = (name: string, filled: number) => ({ name, filled });
assert.equal(recordedText([field('host_age', 40), field('sex', 50), field('host_sex', 10), field('geographic location (country and/or sea,region)', 50), field('sewage_treatment', 9), field('disease_duration', 7)], 50),
  'Samples with a value: age (host age) 40 of 50, sex 50 of 50, country (geographic location (country and/or sea,region)) 50 of 50. No field is named like BMI or disease.');
assert.match(recordedText([field('depth', 5)], 5), /^No field is named like age, sex, BMI, country or disease\.$/);
console.log('ok  metadata of studies before they are opened');

// ---------- the machine-learning columns of the file ----------
const fold = (names: string[], weights: number[]): FoldFit => ({ repeat: 0, split: 0, features: names, tuned: {}, threshold: 0.5, weights });
const model = (id: ModelId, folds: FoldFit[]): ModelRun => ({ id, name: id, scale: 'probability', score: [], prob: [], calibrated: 'none', call: [], folds, fitMs: 0, predictMs: 0, error: '' });
const comparison = { taxa: 3, plan: { repeats: [[{}, {}]] }, runs: [model('lasso', [fold(['A (x)', 'B'], [2, 0]), fold(['A (x)', 'B'], [1, 0])]), model('ridge', [fold(['A (x)', 'B'], [-2, 1]), fold(['A (x)', 'B'], [-2, 1])])] } as unknown as Evaluation;
const rows = [{ taxon: 'A', lineage: ['k', 'A'], dir: 'up' as const }, { taxon: 'B', lineage: ['k', 'B'], dir: 'up' as const }, { taxon: 'C', lineage: ['k', 'C'], dir: 'down' as const }];
const names = new Map([['k|A', 'A (x)'], ['k|B', 'B'], ['k|C', 'C']]), groups = { contrast: { a: 'control', b: 'case' } } as Parameters<typeof modelColumns>[0];
setKept({ 'view ml rule': { kind: 'top', n: 1, percent: 10, frequency: 0.5, fall: 0, measure: 'own' } });
const t = modelColumns(groups, rows, { comparison, names, cross: null, loaded: false }), at = (k: number, name: string) => t.cells[k][t.head.indexOf(`machine learning, ${name}`)];
assert.ok(t.head.every((h) => h.startsWith('machine learning, ')) && new Set(t.head).size === t.head.length && t.cells.every((r) => r.length === t.head.length));
assert.match(at(0, 'compared models: status'), /^calculated on the same samples.*2 training sets.*among the 1 taxon with the best median rank/);
assert.deepEqual(['result', 'selected in training sets', 'in the top 1 of training sets', 'median rank', 'points to'].map((c) => at(0, `compared models, LASSO: ${c}`)), ['supports', '2 of 2', '2 of 2', '1 of 2', 'case'], 'found by its lineage, although the models know it by another name');
assert.deepEqual([at(0, 'compared models, Ridge: result'), at(0, 'compared models, Ridge: points to')], ['tested without support (it points to the other group)', 'control']);
assert.deepEqual([at(1, 'compared models, LASSO: result'), at(1, 'compared models, LASSO: median rank'), at(2, 'compared models, LASSO: result')], ['not selected', '', 'filtered']);
assert.equal(at(0, 'trained without one study: status'), 'not calculated in this visit for these data, settings and models');
assert.deepEqual(['result', 'selected in', 'ranks', 'points to'].map((c) => at(0, `trained without one study: ${c}`)), ['', '', '', '']);
const cell = (test: number) => ({ scheme: 'loso', test, train: [], runs: [model('lasso', [fold(['A', 'B'], [1, 0])])], panel: { taxa: [], rare: [], untrained: [], zero: [], absent: [], unclear: [] } });
const cross = { taxa: ['A', 'B', 'C'], options: { unit: 'study' }, studies: [{ name: 'North' }, { name: 'South' }], cells: [cell(0), cell(1)] } as unknown as CrossOutput;
const u = modelColumns(groups, rows, { comparison: null, names: null, cross, loaded: true }), un = (k: number, name: string) => u.cells[k][u.head.indexOf(`machine learning, ${name}`)];
assert.match(un(0, 'trained without one study: status'), /^calculated; .*of the Meta-analysis page; selected means a weight that is not zero$/);
assert.deepEqual([un(0, 'trained without one study, LASSO: result'), un(0, 'trained without one study, LASSO: selected in'), un(0, 'compared models: status')], ['supports', '2 of 2', 'not calculated in this visit for these data, settings and models']);
assert.match(modelColumns(groups, rows, { comparison: null, names: null, cross: { ...cross, cells: [] }, loaded: false }).cells[0].join(), /the last run left out no study/);
assert.deepEqual(modelColumns(groups, [], { comparison, names, cross, loaded: false }).cells, []);
console.log('ok  machine-learning columns: apart, named, and empty with the reason when nothing was calculated');
