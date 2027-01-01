// Statistics in situations that only some tables have: taxa of a third group, names with synonyms in the same table, distances that
// are not Euclidean, types that cannot be fitted, groups without spread, crossover studies, constants. The expected values come from
// R 4 (stats, MicrobiomeStat 1.4, vegan) on the tables made here.
import { strict as assert } from 'node:assert';
import { groupsOf, processDataset } from '../lib/core/process';
import type { Dataset, Processed, Settings } from '../lib/core/types';
import { runDA } from '../lib/methods/da';
import { runDesignDA } from '../lib/methods/designDA';
import { detectControls } from '../lib/methods/contamination';
import { dmmSelect } from '../lib/methods/dmm';
import { matchSet, replication, signatureMatches, candidateKeys, enrich, type BugSigLib } from '../lib/methods/enrichment';
import { evidence, filterVariants } from '../lib/methods/evidence';
import { corTest } from '../lib/methods/integration';
import { SEVERAL_GROUPS, structure } from '../lib/methods/longitudinal';
import { metaAnalyse, studyEffects } from '../lib/methods/meta';
import { groupByTime, multiGroup } from '../lib/methods/multigroup';
import { cooccurrence, differentialAssociations } from '../lib/methods/network';
import { permanovaPower } from '../lib/methods/power';
import { testStudies } from '../lib/methods/crossStudy';
import { distanceMatrix, pcoa } from '../lib/stats/diversity';
import { buildDesign } from '../lib/stats/lm';
import { nmds } from '../lib/stats/nmds';
import { permdisp } from '../lib/stats/permdisp';
import { mulberry32, randGamma, randNormal, randPoisson } from '../lib/stats/stats';

const near = (x: number, y: number, tol = 1e-6, what = '') => assert.ok(Math.abs(x - y) <= tol, `${what} ${x} is not ${y}`);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const settings = { rank: 'Genus', normalisation: 'relative', minDepth: 0, minPrevalence: 0.1, minRelAbundance: 0, groupField: 'g', groupA: 'A', groupB: 'B', alpha: 0.05 } as Settings;
const table = (counts: number[][], metadata: Record<string, string>[]) => ({
  name: 'test', samples: metadata.map((_, j) => `s${j}`), features: counts.map((_, i) => `t${i}`), counts, taxonomy: {}, isRelative: false,
  metadata: Object.fromEntries(metadata.map((m, j) => [`s${j}`, m])), metaFields: Object.keys(metadata[0]),
}) as unknown as Dataset;
const bray = (counts: number[][]) => {
  const tot = counts[0].map((_, j) => counts.reduce((s, r) => s + r[j], 0));
  return distanceMatrix({ samples: tot.map((_, j) => `s${j}`), rel: counts.map((r) => r.map((v, j) => v / tot[j])) } as Processed, 'Bray–Curtis');
};

// linda() of R: log2 fold change, p and q of B against A
const LINDA: [string, number, number, number][] = [['t15', 0.8751192, 0.0471077, 0.5278316], ['t20', -0.3435692, 0.4522672, 0.9595285], ['t47', 0.9018861, 0.0530677, 0.5278316], ['t52', 0.0000170, 0.9999695, 0.9999695], ['t59', -0.8121168, 0.1519228, 0.5697105]];
const LINDA_AGE: [string, number, number][] = [['t15', 0.8661714, 0.0167005], ['t20', -0.4077050, 0.2551372], ['t47', 0.8417749, 0.0229636], ['t52', 0.0031726, 0.9938941], ['t59', -0.8806383, 0.1049606]];
const CMDSCALE = [0.8838948, 0.3237434, 0.0409115], MONOMDS = 0.1095292;

// taxa that only a third group has: no reads in the two compared groups, so no result, and no influence on the other taxa
{
  const rng = mulberry32(9000), n = 36, group = (j: number) => 'ABC'[Math.floor(j / 12)];
  // A and B have the same composition, B is sequenced twice as deep; t0 to t14 are in C only
  const base = range(60).map(() => Math.exp(1.5 * randNormal(rng))), counts = base.map(() => new Array<number>(n).fill(0));
  for (let j = 0; j < n; j++) {
    const a = base.map((b, i) => randGamma(2, rng) * b * ((i < 15) === (group(j) === 'C') || i >= 50 ? 1 : 0)), t = a.reduce((x, y) => x + y, 0), reads = group(j) === 'B' ? 6000 : 3000;
    a.forEach((v, i) => { counts[i][j] = randPoisson((v / t) * reads * Math.exp(0.3 * randNormal(rng)), rng); });
  }
  const ds = table(counts, range(n).map((j) => ({ g: group(j), age: String(30 + ((j * 7) % 23)), id: `p${j % 12}`, day: String(Math.floor(j / 12)) })));
  const p = processDataset(ds, settings), g = groupsOf(ds, p.samples, 'g'), A = g.get('A')!, B = g.get('B')!, at = (t: string) => p.taxa.indexOf(t);
  const absent = p.taxa.filter((_, i) => [...A, ...B].every((j) => p.counts[i][j] === 0));
  assert.equal(absent.length, 15);
  const rows = runDA(p, A, B), design = buildDesign(p.samples, ds.metadata, { main: { name: 'g', type: 'categorical', reference: 'A' }, covariates: [{ name: 'age', type: 'numeric' }], standardise: true });
  const withAge = runDesignDA(p, design, 1);
  for (const list of [rows, withAge]) {
    assert.deepEqual(list.map((r) => r.taxon), p.taxa); // every taxon keeps its row
    list.forEach((r, i) => assert.equal(r.index, i));
    for (const t of absent) { const r = list[at(t)]; assert.equal(r.call, 'ns', t); assert.ok(Object.values(r.methods).every((m) => Number.isNaN(m.p) && Number.isNaN(m.q)), t); }
  }
  // the other taxa are tested as in a table of the two groups alone
  const two = processDataset({ ...ds, samples: ds.samples.slice(0, 24), counts: ds.counts.map((r) => r.slice(0, 24)) }, { ...settings, minPrevalence: 0 }), same = runDA(two, A, B);
  for (const r of same) for (const m of ['clr_t', 'wilcox', 'linda']) { const own = rows[at(r.taxon)].methods[m]; near(own.p, r.methods[m].p, 1e-9, `${r.taxon} ${m}`); near(own.q, r.methods[m].q, 1e-9, `${r.taxon} ${m} q`); }
  // linda() of R on these 24 samples and the 45 taxa with reads
  for (const [t, effect, pv, q] of LINDA) { const m = rows[at(t)].methods.linda; near(m.effect, effect, 1e-6, `${t} LinDA effect`); near(m.p, pv, 1e-6, `${t} LinDA p`); near(m.q, q, 1e-6, `${t} LinDA q`); }
  // linda(~ g + age) of R on all 36 samples and the same 45 taxa
  for (const [t, effect, pv] of LINDA_AGE) { const m = withAge[at(t)].methods.linda; near(m.effect, effect, 1e-6, `${t} LinDA effect with age`); near(m.p, pv, 1e-6, `${t} LinDA p with age`); }

  // the same in the other tests on CLR values
  const many = multiGroup(p.clr, p.rel, Object.fromEntries(g)), pair = many.pairs.find((x) => x.a === 'A' && x.b === 'B')!;
  for (const t of absent) assert.equal(pair.p[at(t)], 1, t);
  assert.ok(many.pairs.find((x) => x.b === 'C')!.p[at('t0')] < 0.001);
  const time = groupByTime(p.clr, p.samples.map((s) => ds.metadata[s].id), p.samples.map((s) => Number(ds.metadata[s].day)), p.samples.map((_, j) => (j % 12 < 6 ? 'x' : 'y')), p.rel);
  assert.ok(time.rows.every((r) => Number.isFinite(r.p)));
  const early = groupByTime(p.clr, p.samples.map((s) => ds.metadata[s].id), p.samples.map((s, j) => (j < 24 ? Number(ds.metadata[s].day) : NaN)), p.samples.map((_, j) => (j % 12 < 6 ? 'x' : 'y')), p.rel);
  for (const t of absent) assert.ok(Number.isNaN(early.rows[at(t)].p), t);
  const study = { id: 'x', name: 'x', ds, field: 'g', a: 'A', b: 'B' };
  for (const kind of ['clr', 'linda'] as const) {
    const eff = studyEffects(study, { ...settings, minPrevalence: 0 }, kind), pooled = metaAnalyse([eff, { ...eff, study: 'y' }], 'Genus', 'REML', 2, 0);
    for (const t of absent) { assert.ok(Number.isNaN(eff.effect[eff.taxa.indexOf(t)]), t); assert.ok(!pooled.some((r) => r.taxon === t), t); }
    if (kind === 'linda') near(eff.effect[eff.taxa.indexOf('t20')], 0, 1.5, 't20');
  }
  // the comparison of two filters says why such a taxon has no number, and does not show an effect of 0 (t20 and t30 are made to differ, for findings to compare)
  const e = evidence({ ds: { ...ds, counts: ds.counts.map((r, i) => r.map((v, j) => (group(j) === 'B' && (i === 20 || i === 30) ? 20 * (v + 1) : v))) }, st: settings, variants: filterVariants(settings, false), covariates: ['age'], studies: '', test: 'z' });
  for (const c of e.changes) for (const r of c.rows.filter((x) => absent.includes(x.taxon))) assert.ok(r.from === null && r.to === null && r.lostBecause, `${c.label}: ${r.taxon}`);
  assert.ok(e.changes.some((c) => c.rows.some((r) => absent.includes(r.taxon))));
  const [s] = testStudies([study], settings);
  assert.equal(s.tested, p.taxa.length - 15);
  assert.equal(Object.values(s.taxa).filter((r) => r === 'untested').length, 15);
}

// a name of the library stands for the taxon that is called so, and for a taxon with that synonym only where the table has no such row
{
  const lib: BugSigLib = {
    release: '', conditions: ['c'], sites: ['s'], hosts: ['h'], names: { genus: ['Limosilactobacillus', 'Bacteroides'], family: [], species: [], phylum: [] },
    signatures: [['1/1/1', 0, 0, 0, 1, '', '', '', 2020, [0, 1], [], [], []], ['2/1/1', 0, 0, 0, 1, '', '', '', 2021, [0, 1], [], [], []]],
  };
  const filter = { host: 'any', site: 'any', minSignatures: 1 }, call = { Limosilactobacillus: 'up', Lactobacillus: 'down', Bacteroides: 'up', Other: 'ns' } as const;
  const run = (taxa: (keyof typeof call)[]) => {
    const keys = taxa.map((t) => candidateKeys(t, 'Genus')), calls = taxa.map((t) => call[t]), set = { id: '', name: '', group: 'x', keys: new Set(['limosilactobacillus']) };
    return {
      studies: Object.fromEntries(replication(lib, 'Genus', filter, [0], taxa, keys, calls).map((r) => [r.taxon, r.studies])),
      match: signatureMatches(lib, 'Genus', filter, taxa, keys, calls).map((m) => [[...m.concordant].sort(), m.discordant, Number(m.p.toFixed(6))]),
      members: matchSet(set, keys).map((i) => taxa[i]),
    };
  };
  const one = run(['Limosilactobacillus', 'Bacteroides', 'Lactobacillus', 'Other']);
  assert.deepEqual(one, run(['Lactobacillus', 'Bacteroides', 'Limosilactobacillus', 'Other']));
  assert.deepEqual(one.studies, { Limosilactobacillus: 2, Bacteroides: 2, Lactobacillus: 0, Other: 0 });
  assert.deepEqual(one.match[0], [['Bacteroides', 'Limosilactobacillus'], [], 0.166667]);
  assert.deepEqual(one.members, ['Limosilactobacillus']);
  assert.equal(run(['Lactobacillus', 'Bacteroides', 'Other']).studies.Lactobacillus, 2); // a table with the old name only
  // a taxon without an effect is no zero in the ranking
  const keys = range(8).map((i) => [`k${i}`]), set = (name: string, of: number[]) => ({ id: name, name, group: 'x', keys: new Set(of.map((i) => `k${i}`)) });
  const r = enrich([set('a', [0, 1, 2, 7]), set('b', [3, 4, 5, 6])], keys, [1, 2, 3, 4, 5, 6, 7, NaN], null, 3).find((x) => x.set.name === 'a')!;
  assert.equal(r.size, 3); near(r.medianEffect, 2);
}

// PCoA: a negative eigenvalue never takes the place of an axis (cmdscale(D, eig = TRUE) of R)
{
  const r = pcoa(bray([[353, 67, 222, 0, 3], [0, 0, 0, 275, 102], [0, 201, 155, 0, 36], [0, 0, 0, 6, 0], [0, 2, 0, 8, 0], [1, 4, 0, 2, 0]]), 3);
  CMDSCALE.forEach((v, k) => near(r.coords.reduce((s, x) => s + x[k] ** 2, 0), v, 1e-6, `eigenvalue ${k + 1}`));
  // more samples than are solved exactly: five groups whose distances are far from Euclidean give the same axes
  const n = 310, kind = (i: number) => i % 5, base = bray([[353, 67, 222, 0, 3], [0, 0, 0, 275, 102], [0, 201, 155, 0, 36], [0, 0, 0, 6, 0], [0, 2, 0, 8, 0], [1, 4, 0, 2, 0]]);
  pcoa(range(n).map((i) => range(n).map((j) => base[kind(i)][kind(j)])), 3).explained.forEach((v, k) => near(v, r.explained[k], 1e-6, `large table, axis ${k + 1}`));
}

// NMDS: stress-1 of the configuration as vegan gives it (monoMDS started there, which cannot improve it)
{
  const rng = mulberry32(1), counts = range(30).map(() => { const b = Math.exp(2 * randNormal(rng)); return range(20).map(() => randPoisson(20 * b * randGamma(0.7, rng), rng)); });
  const D = bray(counts), fit = nmds(D, 2, { tries: 10, iters: 400 }), pairs = range(20).flatMap((i) => range(i).map((j) => [i, j]));
  const rows = pairs.map(([i, j]) => ({ x: D[i][j], d: Math.hypot(fit.coords[i][0] - fit.coords[j][0], fit.coords[i][1] - fit.coords[j][1]) })).sort((a, b) => a.x - b.x);
  // isotonic regression written out: max over the left ends of min over the right ends of the block means
  const sum = [0]; rows.forEach((r) => sum.push(sum[sum.length - 1] + r.d));
  const hat = rows.map((_, k) => Math.max(...range(k + 1).map((a) => Math.min(...range(rows.length - k).map((b) => (sum[k + b + 1] - sum[a]) / (k + b + 1 - a))))));
  near(fit.stress, Math.sqrt(rows.reduce((s, r, k) => s + (r.d - hat[k]) ** 2, 0) / rows.reduce((s, r) => s + r.d ** 2, 0)), 1e-5, 'stress-1');
  near(fit.stress, MONOMDS, 1e-4, 'stress of vegan');
}

// number of community types: K = 6 has no fit with 12 samples (NaN in DirichletMultinomial, too), and the others are still compared
{
  const rng = mulberry32(12), X = range(12).map(() => range(5).map((k) => randPoisson(40 * (k + 1) * randGamma(0.5, rng), rng)));
  const r = dmmSelect(X, 6, 1), laplace = r.fits.map((f) => f.laplace);
  assert.ok(laplace.some(Number.isNaN), 'this table was made to have a number of types without a fit');
  assert.equal(r.bestLaplace, laplace.indexOf(Math.min(...laplace.filter(Number.isFinite))) + 1);
  assert.ok(r.bestLaplace && r.bestBic && r.bestAic);
  assert.throws(() => dmmSelect([...X.slice(1), [0, 0, 0, 0, 0]], 2, 1), /No number of types/);
}

// PERMDISP: two groups without any spread have no test, neither from the t distribution nor from permutations
{
  const r = permdisp(bray([[10, 10, 10, 5, 5, 5, 20, 3, 9, 1], [10, 10, 10, 15, 15, 15, 3, 9, 11, 4], [1, 1, 1, 7, 7, 7, 5, 20, 0, 9]]), [...'aaabbbcccc'], 199);
  const ab = r.pairwise.find((x) => x.a === 'a' && x.b === 'b')!;
  assert.deepEqual([ab.t, ab.pParam, ab.pPerm], [NaN, NaN, NaN]);
  assert.ok(r.pairwise.filter((x) => x !== ab).every((x) => x.pPerm > 0 && x.pPerm <= 1));
}

// a subject with samples in several groups is not given the group of its first sample
{
  const ds = table([[1, 1, 1, 1, 1, 1]], [['1', '0', 'x'], ['1', '1', 'y'], ['2', '0', 'y'], ['2', '1', 'x'], ['3', '0', ''], ['3', '1', 'x']].map(([id, day, g]) => ({ id, day, g })));
  const groups = (group: string) => Object.fromEntries(structure(ds, ds.samples, { subject: 'id', time: 'day', group, baseline: '' }).subjects.map((s) => [s.id, s.group]));
  assert.deepEqual(groups('g'), { 1: SEVERAL_GROUPS, 2: SEVERAL_GROUPS, 3: 'x' });
  assert.deepEqual(groups(''), { 1: 'all', 2: 'all', 3: 'all' });
}

// a constant has no correlation, whatever its value (R: the standard deviation is zero)
for (const c of [0, 0.1, 0.3, 0.7, 1e9]) for (const how of ['pearson', 'spearman'] as const) { const r = corTest([1, 2, 3, 4, 5, 6, 7], new Array(7).fill(c), how); assert.ok(Number.isNaN(r.r) && Number.isNaN(r.p), `${how} ${c}`); }

// Fisher's z needs more than 3 samples in each group (its variance is 1 / (n - 3)); with 3 the strongest pairs looked changed in every table
{
  const rng = mulberry32(5), samples = 11, counts = range(8).map(() => range(samples).map(() => randPoisson(50 * randGamma(1, rng), rng)));
  const p = processDataset(table(counts, range(samples).map(() => ({ g: 'x' }))), { ...settings, minPrevalence: 0 }), net = (idx: number[]) => cooccurrence(p, idx, { method: 'clr-pearson', minAbs: 0.6, alpha: 0.05, minPrev: 0 });
  const small = differentialAssociations(net([0, 1, 2]), net([3, 4, 5, 6]), 0.6).pairs;
  assert.ok(small.length === 28 && small.every((d) => Number.isNaN(d.p) && Number.isNaN(d.q)));
  for (const d of differentialAssociations(net([0, 1, 2, 3]), net([4, 5, 6, 7, 8, 9, 10]), 0.6).pairs) near(d.z, (Math.atanh(d.wA) - Math.atanh(d.wB)) / Math.sqrt(1 + 1 / 4), 1e-9, 'z');
}

// PERMANOVA power: a draw in which all samples are the same has no R2, and is left out of the mean of the others
{
  const x = [0, 0, 0, 0, 1, 0, 0, 0, 0, 3], [r] = permanovaPower(x.map((a) => x.map((b) => Math.abs(a - b))), range(5), range(5).map((i) => i + 5), [2], 60, 99, 0.05);
  assert.ok(r.meanR2 > 0 && r.meanR2 < 1, `mean R2 ${r.meanR2}`);
}

// blanks and mock communities are recognised by words: the page takes the guess and names contaminants from it at once
{
  const guess = (field: string, values: string[], more: Record<string, string> = {}) => { const d = detectControls(table([values.map(() => 1)], values.map((v) => ({ [field]: v, ...more })))); return [d.negValues, d.mockValues, d.concField, d.batchField]; };
  assert.deepEqual(guess('SampleType', ['Feces', 'Freshwater', 'Freshwater (creek)', 'Mock', 'Ocean']), [[], ['Mock'], '', '']);
  for (const [field, values] of [['hiv_status', ['HIV negative', 'HIV positive']], ['HIV_type', ['negative', 'positive', '']], ['diet', ['standard diet', 'high fat']], ['time', ['Evening', 'Morning']], ['extraction_kit', ['ZymoBIOMICS', 'PowerSoil']], ['arm', ['mock-infected', 'infected']], ['site', ['water', 'soil']]] as const)
    assert.deepEqual(guess(field, [...values]).slice(0, 2), [[], []], field);
  assert.deepEqual(guess('sample_type', ['sample', 'negative', 'positive', 'extraction_blank', 'NTC-2', 'PCR water', 'NegCtrl', 'ZymoBIOMICS standard']), [['negative', 'extraction_blank', 'NTC-2', 'PCR water', 'NegCtrl'], ['positive', 'ZymoBIOMICS standard'], '', '']);
  assert.deepEqual(guess('g', ['a', 'b'], { longitude: '23.7', platelets: '250', dna_ng_ul: '3', PlateID: '1' }).slice(2), ['dna_ng_ul', 'PlateID']);
}

console.log('Hunt 2, statistics: passed.');
