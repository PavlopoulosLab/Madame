// Statistics on awkward input: strong effects, equal sequencing depth, covariates in any unit, repeated taxa and curves,
// incomplete metadata. The expected values come from R 4 (stats, breakaway 4.8).
import { strict as assert } from 'node:assert';
import { chi2Upper, kruskalWallis, mannWhitney, mulberry32, randNormal } from '../lib/stats/stats';
import { buildDesign, logitFit, olsBasis, olsFit, tP } from '../lib/stats/lm';
import { betta } from '../lib/stats/richnessRatios';
import { permanovaDesign } from '../lib/stats/permanova';
import { permdisp } from '../lib/stats/permdisp';
import { decontam } from '../lib/methods/contamination';
import { treeStats } from '../lib/methods/da';
import { runDesignDA } from '../lib/methods/designDA';
import { cooccurrence, differentialAssociations } from '../lib/methods/network';
import { trajectoryClusters } from '../lib/methods/dynamics';
import { groupByTime } from '../lib/methods/multigroup';
import { structure } from '../lib/methods/longitudinal';
import { confounderScreen } from '../lib/methods/ml';
import { processDataset } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';

const near = (x: number, y: number, rel = 1e-6, what = '') => assert.ok(Math.abs(x - y) <= rel * Math.abs(y), `${what} ${x} is not ${y}`);
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const rng = mulberry32(20);
const settings = { rank: 'Genus', normalisation: 'relative', minDepth: 0, minPrevalence: 0, minRelAbundance: 0, groupField: 'g', groupA: 'A', groupB: 'B', alpha: 0.05 } as Settings;
const table = (counts: number[][], metadata: Record<string, string>[], taxonomy: Record<string, string[]> = {}) => ({
  name: 'test', samples: metadata.map((_, j) => `s${j}`), features: counts.map((_, i) => `t${i}`), counts, taxonomy, isRelative: false,
  metadata: Object.fromEntries(metadata.map((m, j) => [`s${j}`, m])), metaFields: Object.keys(metadata[0]),
}) as unknown as Dataset;

// p-values far in the tail are small numbers, not 0
near(mannWhitney(range(1, 50), range(51, 100)).p, 7.06607193039e-18, 1e-9, 'Wilcoxon');
near(kruskalWallis([range(1, 50), range(51, 100), range(101, 150)]).p, 1.7329100998e-29, 1e-9, 'Kruskal-Wallis');
near(chi2Upper(81, 1), 2.2571768119076e-19, 1e-9, 'chi-squared');

// betta: standard errors are the root of the diagonal of (X'WX)^-1 (`cov` of breakaway::betta)
{
  const b = betta([120, 135, 150, 110, 170, 190, 160, 205], [10, 12, 8, 15, 9, 14, 11, 13], range(0, 7).map((i) => [1, i < 4 ? 0 : 1]));
  near(b.beta[1], 49.0417903, 1e-4, 'betta difference');
  near(b.se[0], 9.331589, 1e-3, 'betta SE'); near(b.se[1], 13.31508, 1e-3, 'betta SE');
  let hits = 0;
  for (let r = 0; r < 1000; r++) {
    const se = range(1, 40).map(() => 5 + 10 * rng());
    if (betta(se.map((v) => 100 + 10 * randNormal(rng) + v * randNormal(rng)), se, se.map((_, i) => [1, i % 2])).p[1] < 0.05) hits++;
  }
  assert.ok(hits < 90, `betta calls ${hits} of 1000 comparisons without a difference significant at 0.05`);
}

// the units of a covariate change neither the fit nor whether it repeats another one
{
  const n = 24, samples = range(1, n).map((i) => `s${i}`), y = samples.map(() => randNormal(rng));
  const base = samples.map((_, i) => 1e6 + 2e5 * Math.sin(i * i));
  const design = (cols: number[][], standardise = false) => buildDesign(samples, Object.fromEntries(samples.map((s, i) => [s, { g: i % 2 ? 'B' : 'A', ...Object.fromEntries(cols.map((c, k) => [`c${k}`, String(c[i])])) }])),
    { main: { name: 'g', type: 'categorical', reference: 'A' }, covariates: cols.map((_, k) => ({ name: `c${k}`, type: 'numeric' as const })), standardise });
  for (let r = 0; r < 50; r++) {
    const x = samples.map(() => Math.round(1e6 + 2e5 * randNormal(rng)));
    for (const std of [false, true]) assert.throws(() => olsBasis(design([x, x.map((v) => v / 3)], std).X), /singular/, 'the same covariate twice');
  }
  const p = [1, 1e-13, 1e6].map((u) => { const d = design([base.map((v) => v * u)]), b = olsBasis(d.X), f = olsFit(b, d.X, y); return tP(f.beta[1], f.se[1], b.df); });
  near(p[1], p[0], 1e-6, 'tiny units'); near(p[2], p[0], 1e-6, 'huge units');
  // values that hardly differ beside their size, such as long numbers as IDs, keep their precision
  const z8 = samples.map(() => randNormal(rng)), far = [0, 1e8].map((shift) => { const d = design([z8.map((v) => shift + v)]), b = olsBasis(d.X), f = olsFit(b, d.X, y); return tP(f.beta[2], f.se[2], b.df); });
  near(far[1], far[0], 1e-5, 'a large constant added to a covariate');
  const a = [31, 25, 40, 38, 52, 47, 29, 33, 60, 44, 35, 28, 51, 46, 39, 58, 30, 42, 37, 49], z = [1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1];
  for (const u of [1, 1e-9]) {
    const f = logitFit(z.map((_, i) => [1, i < 10 ? 0 : 1, a[i] * u]), z);
    near(f.beta[1], 2.386455575670, 1e-6, 'logistic effect'); near(f.se[1], 1.109296122605, 1e-6, 'logistic SE');
  }
  const X = design([base], true).X, basis = olsBasis(X), same = olsFit(basis, X, y.map(() => 0.1 + 0.2)); // the same in every sample
  assert.equal(tP(same.beta[1], same.se[1], basis.df), 1);
}

// prevalence model: a table with the same depth in every sample (rarefied) keeps its test
{
  const present = [1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1], n = present.length;
  const age = [31, 25, 40, 38, 52, 47, 29, 33, 60, 44, 35, 28, 51, 46, 39, 58, 30, 42, 37, 49];
  const other = range(1, 6).map(() => present.map(() => 10 + Math.floor(40 * rng())));
  const counts = [present.map((v) => 5 * v), ...other, present.map((v, j) => 1000 - 5 * v - other.reduce((s, r) => s + r[j], 0))];
  const p = processDataset(table(counts, range(0, n - 1).map((j) => ({ g: j < 10 ? 'A' : 'B', age: String(age[j]) }))), settings);
  const d = buildDesign(p.samples, Object.fromEntries(p.samples.map((s, j) => [s, { g: j < 10 ? 'A' : 'B', age: String(age[j]) }])), { main: { name: 'g', type: 'categorical', reference: 'A' }, covariates: [{ name: 'age', type: 'numeric' }], standardise: true });
  const row = runDesignDA(p, d, 1).find((r) => r.index === p.taxa.findIndex((_, i) => p.counts[i].some((v) => v === 0)))!;
  near(row.methods.prev.p, 0.0314506207159, 1e-6, 'prevalence model at equal depth'); // glm(present ~ group + age, binomial)
}

// heat tree: a clade that holds every read of every sample has nothing to test
{
  const taxonomy = Object.fromEntries(range(0, 29).map((i) => [`t${i}`, ['Bacteria', `P${i % 3}`, 'C', 'O', `F${i % 7}`, `G${i}`, '']]));
  const p = processDataset(table(range(0, 29).map(() => range(1, 40).map(() => Math.floor(200 * rng() ** 3))), range(1, 40).map((j) => ({ g: j <= 20 ? 'A' : 'B' })), taxonomy), settings);
  const q = treeStats(p, range(0, 19), range(20, 39)).filter((t) => t.depth === 0).map((t) => t.q);
  assert.deepEqual(q, [1]);
}

// differential network: perfectly associated taxa have finite z, and the list stays sorted
{
  const counts = range(1, 8).map(() => range(1, 20).map(() => 1 + Math.floor(60 * rng() ** 2)));
  counts.push([...counts[0]]); // the same taxon twice
  const p = processDataset(table(counts, range(1, 20).map((j) => ({ g: j <= 10 ? 'A' : 'B' }))), settings);
  for (const method of ['clr-pearson', 'rho', 'spearman'] as const) {
    const [a, b] = [range(0, 9), range(10, 19)].map((s) => cooccurrence(p, s, { method, minAbs: 0.3, alpha: 0.05, minPrev: 0.2 }));
    const { pairs } = differentialAssociations(a, b, 0.3);
    assert.ok(pairs.every((x, i) => Number.isFinite(x.z) && Number.isFinite(x.p) && (!i || pairs[i - 1].p <= x.p)), method);
    assert.ok(pairs.filter((x) => x.wA > 0.999999 && x.wB > 0.999999).every((x) => x.p > 0.999), method);
  }
}

// equal curves are one cluster
assert.equal(trajectoryClusters(range(1, 6).map(() => ({ times: [0, 1, 2], d: [0, 0, 0] })), [0, 1, 2]).k, 1);

// group x time: a subject measured in both groups belongs to neither, whatever the order of the samples
{
  const rows = range(0, 9).flatMap((s) => [0, 1, 2].map((t) => ({ s: `p${s}`, t, g: s === 0 ? (t ? 'B' : 'A') : s % 2 ? 'A' : 'B', y: randNormal(rng) })));
  const run = (r: typeof rows) => groupByTime([r.map((x) => x.y)], r.map((x) => x.s), r.map((x) => x.t), r.map((x) => x.g));
  const one = run(rows), two = run([...rows].reverse());
  assert.equal(one.nSubjects, 9); near(two.rows[0].p, one.rows[0].p, 1e-12, 'order of samples');
}

// the same time written in two ways is one time point
{
  const ds = table([[1, 1, 1, 1]], [['a', '1'], ['a', '2'], ['b', '1.0'], ['b', '2']].map(([id, day]) => ({ id, day })));
  assert.deepEqual(structure(ds, ds.samples, { subject: 'id', time: 'day', group: '', baseline: '' }).times, [1, 2]);
}

// confounder screen: a field recorded in one class only cannot be tested
{
  const y = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1];
  const r = confounderScreen(y.map((c, i) => [c ? 'xy'[i % 2] : 'NA', c ? String(3 * i) : '', c || !i ? String(20 + i * i) : 'NA']), ['drug', 'dose', 'age'], y);
  assert.deepEqual([r[1].summary, r[2].summary], ['recorded in one class only', 'one value in a class']);
  assert.ok(r.every((f) => Number.isNaN(f.p) && !f.summary.includes('NaN')), JSON.stringify(r));
}

// contamination: a clear contaminant scored 0, so the combined score was NaN and the taxon was kept (values of decontam in R)
{
  const n = 60, conc = range(0, n).map((j) => 2 ** (j % 12)), neg = conc.map((_, j) => j < 12);
  const counts = [conc.map((c, j) => (neg[j] ? 5000 : Math.round(200000 / c))), conc.map((_, j) => (neg[j] ? 3 : 1e6 + (j % 5) * 1e4))];
  const p = { samples: conc.map((_, j) => 's' + j), taxa: ['c', 'real'], counts } as unknown as Parameters<typeof decontam>[0];
  const [c, real] = decontam(p, { neg, conc, method: 'combined', threshold: 0.1 });
  assert.ok(c.pFreq! > 0 && c.pFreq! < 1e-20 && c.p! < 1e-10 && c.contaminant && !real.contaminant, 'a clear contaminant is found by the combined score');
}

// dispersion: both samples of a pair lie equally far from its centre, so two pairs cannot be compared (t was infinite, p 0.002)
{
  const x = range(1, 8).map(() => [randNormal(rng), randNormal(rng)]), D = x.map((a) => x.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])));
  const r = permdisp(D, ['A', 'A', 'A', 'A', 'B', 'B', 'C', 'C'], 199);
  assert.deepEqual(r.pairwise.map((p) => [p.a + p.b, Number.isFinite(p.t)]), [['AB', true], ['AC', true]]);
  const pairs = permdisp(D, ['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D'], 199);
  assert.ok([pairs.F, pairs.pParam, pairs.pPerm].every(Number.isNaN));
}
// PERMANOVA of a design does not depend on the unit of a covariate
{
  const names = range(0, 15).map((i) => `s${i}`), x = names.map((_, i) => (i * 7) % 11), y = names.map((_, i) => (i < 8 ? 0 : 3) + ((i * 5) % 7)), D = y.map((a) => y.map((b) => Math.abs(a - b)));
  const run = (unit: number) => permanovaDesign(D, buildDesign(names, Object.fromEntries(names.map((s, i) => [s, { g: i < 8 ? 'A' : 'B', x: String(x[i] * unit) }])),
    { main: { name: 'g', type: 'categorical', reference: 'A' }, covariates: [{ name: 'x', type: 'numeric' }], standardise: false }), 199);
  const F = (r: ReturnType<typeof permanovaDesign>) => r.rows.map((t) => t.F);
  for (const unit of [1e-9, 1e9]) F(run(unit)).forEach((v, k) => near(v, F(run(1))[k], 1e-9, 'PERMANOVA unit'));
}
console.log('Statistics on awkward input passed');
