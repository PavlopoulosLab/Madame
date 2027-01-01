// Prediction across studies (lib/ml/crossStudy), on small made-up tables whose answers were worked out by hand, and against the first
// code for the cases in which both must agree.
import { strict as assert } from 'node:assert';
import type { Dataset, Settings } from '../lib/core/types';
import { splitStudies } from '../lib/methods/evidence';
import { aucDeLong, crossValidate } from '../lib/methods/ml';
import type { Study } from '../lib/methods/meta';
import { CROSS_DEFAULTS, cellList, crossData, crossSelection, crossStudyML, panelFor, type CrossOutput } from '../lib/ml/crossStudy';
import { evaluate } from '../lib/ml/evaluate';
import { LEARNERS } from '../lib/ml/learners';
import { makePlan } from '../lib/ml/plan';
import type { Learner } from '../lib/ml/types';
import { mulberry32 } from '../lib/stats/stats';
import { crossPairs } from '../../../validation/cross_cohort/pairs';
import { headline, overlapText, resultTable, secondsFor, shortTaxon, strength, taxaTable } from '../features/compare/ml/CrossText';

const settings = { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: 'no', groupB: 'yes', alpha: 0.05, topN: 15 } as Settings;
/** rows: one list of counts per taxon; the first half of the samples is "no" */
function table(name: string, rows: Record<string, number[]>, more: Record<string, string[]> = {}): Dataset {
  const features = Object.keys(rows), n = rows[features[0]].length, samples = Array.from({ length: n }, (_, j) => `${name}${j + 1}`);
  const metadata: Dataset['metadata'] = Object.fromEntries(samples.map((s, j) => [s, { group: j < n / 2 ? 'no' : 'yes', ...Object.fromEntries(Object.entries(more).map(([f, v]) => [f, v[j]])) }]));
  return { name, source: 'made up', notes: [], samples, features, counts: features.map((f) => rows[f]), isRelative: false, taxonomy: {}, metaFields: ['group', ...Object.keys(more)], metadata };
}
const study = (ds: Dataset): Study => ({ id: ds.name, name: ds.name, ds, field: 'group', a: 'no', b: 'yes' });
/** `n` samples per group; Up is higher in "yes" by `shift` on the log scale, the rest is noise */
function simulated(name: string, n: number, seed: number, shift = 1.5, more: Record<string, string[]> = {}, drop: string[] = []): Study {
  const rng = mulberry32(seed), noise = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng()), rows: Record<string, number[]> = {};
  for (const t of ['Up', ...Array.from({ length: 11 }, (_, k) => `Taxon${k + 1}`)]) { const v = Array.from({ length: 2 * n }, (_, j) => Math.round(400 * Math.exp(0.7 * noise() + (t === 'Up' && j >= n ? shift : 0)))); if (!drop.includes(t)) rows[t] = v; }
  return study(table(name, rows, more));
}
const lasso = LEARNERS.lasso, loso = (o: CrossOutput) => o.cells.filter((c) => c.scheme === 'loso');

// ---------- what a table says about a taxon ----------
{
  // by hand: shares of the first sample of P: X 10/40, Y 30/40. Z has a row without a read in P, and no row in Q. W is in Q only.
  const P = study(table('P', { X: [10, 0, 5, 5], Y: [30, 20, 15, 5], Z: [0, 0, 0, 0] })), Q = study(table('Q', { W: [1, 1, 1, 1], Y: [3, 1, 1, 3], X: [0, 2, 2, 0] }));
  const d = crossData([P, Q], settings);
  assert.deepEqual(d.taxa, ['X', 'Y', 'Z', 'W'], 'in the order of the first table that has them');
  assert.deepEqual(d.studies.map((s) => s.row), [['measured', 'measured', 'zero', 'absent'], ['measured', 'measured', 'absent', 'measured']]);
  assert.deepEqual([...d.studies[0].rows[0]], [0.25, 0.75, 0, 0]);
  assert.deepEqual(d.studies[0].y, [0, 0, 1, 1]);
  // trained on P, tested on Q: Z has no read in P, W has no row there
  const p = panelFor(d, [0], d.studies[0].rows, 1, { panel: 'training', minPrevalence: 0.5 });
  assert.deepEqual([p.taxa, p.rare, p.untrained, p.zero, p.absent], [[0, 1], [2], [3], [], []]);
  // X is in 2 of 4 samples of Q, so 0.6 keeps Y and W; W has no row in P and Z is not among them
  const q = panelFor(d, [1], d.studies[1].rows, 0, { panel: 'training', minPrevalence: 0.6 });
  assert.deepEqual([q.taxa, q.rare, q.untrained, q.absent], [[1, 3], [0], [2], [3]]);
  // in every sample of both studies, but never above half a percent: the models drop it, so it is not offered either
  const scarce = (n: string) => study(table(n, { X: [99, 99, 99, 99], Y: [100, 100, 100, 100], Low: [1, 1, 1, 1] })), few = crossData([scarce('F'), scarce('G')], settings);
  const f = panelFor(few, [0], few.studies[0].rows, 1, { panel: 'training', minPrevalence: 0.5, minMax: 0.01 });
  assert.deepEqual([f.taxa, f.rare], [[0, 1], [2]]);
  // trained on P alone with a rule that Z could pass if it were counted as measured in Q: a zero row in the test study is a zero, not an unknown
  const R = study(table('R', { X: [1, 1, 1, 1], Y: [1, 1, 1, 1], Z: [2, 2, 2, 2] })), e = crossData([P, R], settings), r = panelFor(e, [1], e.studies[1].rows, 0, { panel: 'training', minPrevalence: 0.1 });
  assert.deepEqual([r.taxa, r.zero, r.absent], [[0, 1, 2], [2], []]);
  assert.deepEqual(panelFor(e, [1], e.studies[1].rows, 0, { panel: 'shared', minPrevalence: 0.1 }).taxa, [0, 1], 'the shared panel asks for reads in every study');
}
{
  // two rows of one table with the same genus after the names are matched: neither stands for it
  const P = study(table('P', { Clostridium: [5, 5, 5, 5], 'Clostridium sensu stricto 1': [5, 5, 5, 5], Y: [1, 2, 3, 4] })), Q = study(table('Q', { Clostridium: [5, 5, 5, 5], Y: [1, 2, 3, 4] }));
  const d = crossData([P, Q], settings), at = d.studies[0].row.indexOf('unclear');
  assert.ok(at >= 0, 'look-alike names are unclear, not absent');
  assert.deepEqual(panelFor(d, [1], d.studies[1].rows, 0, { panel: 'training', minPrevalence: 0 }).unclear, [at]);
  assert.ok(panelFor(d, [0], d.studies[0].rows, 1, { panel: 'training', minPrevalence: 0 }).untrained.includes(at));
}

// ---------- nothing of the test study enters training ----------
const three = [simulated('A', 20, 1), simulated('B', 20, 2), simulated('C', 20, 3)], data = crossData(three, settings);
const whole = await crossStudyML(data, [lasso, LEARNERS.forest], { draws: 200 });
{
  assert.equal(whole.cells.length, 12);
  const rng = mulberry32(9), changed = { ...data, studies: data.studies.map((s, k) => (k === 2 ? { ...s, y: s.y.map((v) => 1 - v), rows: s.rows.map((r) => r.map(() => (rng() < 0.4 ? 0 : rng()))) } : s)) };
  const again = await crossStudyML(changed, [lasso, LEARNERS.forest], { schemes: ['loso'], draws: 1 });
  for (const m of [0, 1]) {
    const a = loso(whole)[2].runs[m].folds[0], b = loso(again)[2].runs[m].folds[0];
    assert.deepEqual([a.features, a.weights, a.native, a.tuned, a.platt, a.threshold], [b.features, b.weights, b.native, b.tuned, b.platt, b.threshold], 'new abundances and labels in the test study leave the model as it was');
  }
  const flipped = { ...data, studies: data.studies.map((s, k) => (k === 2 ? { ...s, y: s.y.map((v) => 1 - v) } : s)) }, f = await crossStudyML(flipped, [lasso], { schemes: ['loso'], draws: 1 });
  assert.deepEqual(loso(f)[2].runs[0].prob, loso(whole)[2].runs[0].prob);
  assert.ok(Math.abs(loso(f)[2].metrics.lasso!.auroc.value + loso(whole)[2].metrics.lasso!.auroc.value - 1) < 1e-12);
}

// ---------- the same numbers as the code that was there before ----------
{
  const shared = { ...CROSS_DEFAULTS, panel: 'shared' as const, draws: 1 }, out = await crossStudyML(data, [lasso], shared);
  const old = await crossPairs({ studies: three, settings, rank: 'Genus', opts: { alpha: 1, folds: 5, repeats: 2, innerFolds: 5, nLambda: 30, norm: 'log.std', seed: 1 } });
  for (const c of out.cells) {
    const mine = aucDeLong(c.runs[0].prob[0].map((_, i) => c.runs[0].prob.reduce((s, p) => s + p[i], 0) / c.runs[0].prob.length), out.studies[c.test].y).auc; // the first code averages the repeats
    assert.ok(Math.abs(mine - (c.scheme === 'loso' ? old.loso[c.test] : old.auc[c.train[0]][c.test])) < 1e-12, c.id);
  }
  const A = data.studies[0], cv = await crossValidate(A.rows, A.y, { alpha: 1, folds: 5, repeats: 2, innerFolds: 5, nLambda: 30, norm: 'log.std', seed: 1 });
  cv.perRepeat.forEach((p, r) => p.forEach((v, i) => assert.ok(Math.abs(v - out.cells[0].runs[0].prob[r][i]) < 1e-9)));
  // leaving studies out one by one is also a plan of evaluate()
  const rows = data.studies.flatMap((s) => s.rows), y = data.studies.flatMap((s) => s.y), names = data.studies.flatMap((s) => s.samples), from = data.studies.flatMap((s) => s.y.map(() => s.name));
  const e = await evaluate({ rows, names: data.taxa, taxa: data.taxa.length }, y, names, makePlan(y, { scheme: 'study', folds: 5, repeats: 1, innerFolds: 5, seed: 1, studies: from }), [lasso, LEARNERS.forest], { draws: 1 });
  const all = await crossStudyML(data, [lasso, LEARNERS.forest], { schemes: ['loso'], minPrevalence: 0, draws: 1 });
  for (const m of [0, 1]) loso(all).flatMap((c) => c.runs[m].prob[0]).forEach((v, i) => assert.ok(Math.abs(v - e.runs[m].prob[0][i]) < 1e-12));
}

// ---------- means and differences ----------
{
  const mean = (m: 'lasso' | 'forest') => loso(whole).reduce((s, c) => s + c.metrics[m]!.auroc.value, 0) / 3, d = whole.loso!.differences.find((x) => x.metric === 'auroc')!;
  assert.ok(Math.abs(whole.loso!.metrics.lasso!.auroc.value - mean('lasso')) < 1e-12);
  assert.ok(Math.abs(d.value - (mean('lasso') - mean('forest'))) < 1e-12 && d.ci[0] <= d.value && d.value <= d.ci[1]);
  assert.ok(mean('lasso') > 0.85, 'the difference that all three studies share is found');
}

// ---------- the same samples or people in two studies ----------
{
  const A = simulated('A', 12, 4), B = simulated('B', 12, 5);
  const copies = [0, 1, 12]; // samples of A that stand in B under other names, two "no" and one "yes", with twice the reads
  for (const j of copies) B.ds.counts.forEach((r, t) => { r[j] = 2 * A.ds.counts[t][j]; });
  const d = crossData([A, B], settings);
  assert.deepEqual(d.overlaps.map((v) => [v.kind, v.inA, v.inB, v.sure, v.whole]), [['profile', copies, copies, true, false]]);
  const o = await crossStudyML(d, [lasso], { schemes: ['transfer'], draws: 1 }), c = o.cells[0];
  assert.deepEqual([c.removed, c.nTrain, c.nTest], [3, [10, 11], [12, 12]]);
  assert.match(c.warnings[0], /^3 training samples were left out/);
  assert.match(overlapText(o)[0], /^3 samples have the same measurements in A and B/);
  // a whole study twice: nothing is left to learn from, and the other tests still run
  const twice = await crossStudyML(crossData([A, { ...A, name: 'A again' }, simulated('B', 12, 5)], settings), [lasso], { schemes: ['transfer'], draws: 1 });
  assert.match(twice.cells.find((x) => x.train[0] === 0 && x.test === 1)!.error, /also in A again/);
  assert.equal(twice.cells.filter((x) => !x.error).length, 4);
  assert.ok(twice.overlaps[0].whole);
}
{
  // one table, split by visit: the same people are in both parts. Two tables: the same IDs may be other people.
  const ids = Array.from({ length: 24 }, (_, j) => `person${j}`), A = simulated('A', 12, 6, 1.5, { subject: ids }), B = simulated('B', 12, 7, 1.5, { subject: ids.map((x, j) => (j < 4 ? x : `other${j}`)) });
  const apart = crossData([A, B], settings);
  assert.deepEqual(apart.overlaps.map((v) => [v.kind, v.inA.length, v.sure]), [['subject', 4, false]]);
  const o = await crossStudyML(apart, [lasso], { schemes: ['transfer'], draws: 1 });
  assert.equal(o.cells[0].removed, 0);
  assert.match(o.cells[0].warnings[0], /^4 subject IDs of B also occur in A/);
  const joined = { ...A.ds, samples: [...A.ds.samples, ...B.ds.samples], counts: A.ds.counts.map((r, t) => [...r, ...B.ds.counts[t]]), metaFields: [...A.ds.metaFields, 'visit'],
    metadata: Object.fromEntries([A, B].flatMap((s) => s.ds.samples.map((x) => [x, { ...s.ds.metadata[x], visit: s.name }]))) } as Dataset;
  const parts = crossData(splitStudies(joined, settings, 'visit'), settings), p = await crossStudyML(parts, [lasso], { schemes: ['transfer'], draws: 1 });
  assert.deepEqual(parts.overlaps.map((v) => [v.kind, v.sure]), [['subject', true]]);
  assert.deepEqual(p.cells.map((c) => c.removed), [4, 4]);
}
{
  // two samples per person: both on one side of every split, and the intervals draw people
  const pairs = Array.from({ length: 24 }, (_, j) => `p${Math.floor(j / 2)}`), A = simulated('A', 12, 8, 1.5, { subject: pairs }), d = crossData([A, simulated('B', 12, 9)], settings);
  assert.deepEqual([d.studies[0].repeated, d.studies[0].subjectField, d.studies[1].repeated], [true, 'subject', false]);
  const seen: string[][] = [], spy: Learner = { ...lasso, fit: (r, y, t, c) => { seen.push(c.blocks ?? []); return lasso.fit(r, y, t, c); } };
  await crossStudyML(d, [spy], { schemes: ['within'], draws: 1 });
  for (const b of seen.slice(0, 10)) for (const id of new Set(b)) assert.equal(b.filter((x) => x === id).length, 2);
}

// ---------- a taxon without a row in the test study ----------
{
  const d = crossData([simulated('A', 20, 1), simulated('B', 20, 2), simulated('C', 20, 3, 1.5, {}, ['Up'])], settings), o = await crossStudyML(d, [lasso], { draws: 1 });
  const c = loso(o)[2], up = d.taxa.indexOf('Up');
  assert.deepEqual(c.panel.absent, [up]);
  assert.ok(c.warnings.some((w) => /^1 taxon of the model has no row in the table of C\. It is taken as zero there/.test(w)));
  assert.ok(loso(o)[0].panel.untrained.includes(up), 'a training study without the row: the taxon is not offered');
  const s = crossSelection(o, 'lasso').find((t) => t.taxon === 'Up')!;
  assert.deepEqual([s.selected, s.of, s.studies.map((x) => x.status)], [1, 1, ['no row', 'no row', 'selected']]);
  const status = taxaTable(o), row = status.rows.find((r) => r[0] === 'Up')!;
  assert.deepEqual(row.slice(1), ['measured', 'measured', 'no row in the table', 'not offered: no row in the table of a training study', 'not offered: no row in the table of a training study', 'offered']);
}

// ---------- failures stay where they are ----------
{
  const broken: Learner = { ...LEARNERS.ridge, fit: () => { throw Error('no luck'); } }, o = await crossStudyML(data, [lasso, broken], { schemes: ['loso'], draws: 50 });
  assert.equal(loso(o)[0].runs[1].error, 'no luck');
  assert.ok(Number.isNaN(loso(o)[0].metrics.ridge!.auroc.value) && !o.loso!.metrics.ridge && !!o.loso!.metrics.lasso);
  assert.ok(resultTable(o).rows.some((r) => r.includes('not calculated') && r.includes('no luck')));
  const tiny = await crossStudyML(crossData([simulated('A', 20, 1), simulated('S', 3, 2)], settings), [lasso], { draws: 1 });
  assert.match(tiny.cells.find((c) => c.id === 'within 1 1')!.error, /folds/);
  assert.equal(tiny.cells.filter((c) => c.error).length, 1);
  assert.ok(tiny.cells.find((c) => c.id === 'transfer 0 1')!.warnings.some((w) => /small \(3 yes, 3 no\)/.test(w)));
  assert.throws(() => crossData([study(table('E', { X: [1, 1], Y: [1, 2] })), { ...three[0], b: 'maybe' }], settings), /A has no usable samples in maybe/);
}

// ---------- words and small helpers ----------
assert.equal(cellList(3, ['within', 'transfer', 'loso']).length, 12);
assert.equal(cellList(2, ['loso']).length, 0, 'leaving one of two studies out is a transfer');
// a test study with 30 of 40 in the compared group: guessing gives a Brier score of 0.1875 and an average precision of 0.75
const c = { nTest: [10, 30] as [number, number] };
assert.equal(strength('auroc', 0.75, c), 0.5);
assert.equal(strength('auroc', 0.25, c), -0.5);
assert.ok(Math.abs(strength('ap', 0.875, c) - 0.5) < 1e-12 && Math.abs(strength('brier', 0.09375, c) - 0.5) < 1e-12);
assert.equal(strength('brier', 0.9, c), -1);
assert.equal(strength('sensitivity', 0.3, c), 0.3);
assert.deepEqual(['Fusobacterium nucleatum', 'Parvimonas unclassified', 'Alistipes sp AP11', 'Bacteroides'].map(shortTaxon), ['F. nucleatum', 'Parvimonas unclassified', 'Alistipes sp AP11', 'Bacteroides']);
assert.match(headline(whole, 'lasso', 'auroc'), /^LASSO reaches an AUROC of \d\.\d\d to \d\.\d\d in studies it has not seen$/);
assert.ok(secondsFor([100, 100, 100], 200, ['lasso'], CROSS_DEFAULTS) > secondsFor([100, 100, 100], 200, ['lasso'], { ...CROSS_DEFAULTS, schemes: ['loso'] }));
console.log('prediction across studies: all checks passed');
