import { checklistKey, hideNamesInKeys } from '../lib/io/checklistKeys';
// Statistics: tests without an answer, samples without a value, adjusted designs, taxon names across studies.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeExample } from '../data/example';
import { timecourseDataset } from '../data/timecourse';
import { TUTORIALS, tutorialDataset } from '../features/data/tutorials';
import { dataChecks, inputChecks, openPoints, studyDesign } from '../lib/core/checks';
import { spoken, stepState } from '../app/steps';
import { defaultSettings } from '../lib/core/defaults';
import { diagnostics } from '../lib/core/diagnostics';
import { kindOf, resolveDesign } from '../lib/core/design';
import { isId } from '../lib/core/fields';
import { chi2Upper } from '../lib/stats/stats';
import { relation, sharingNetwork, strainSharing } from '../lib/core/strains';
import { parseNewick } from '../lib/core/newick';
import { categoricalFields, groupsOf, processDataset } from '../lib/core/process';
import { repeatedSubjects, repeatsNote } from '../lib/core/repeats';
import { subsetDataset } from '../lib/core/subset';
import { RANKS, type Dataset, type Processed, type Settings } from '../lib/core/types';
import { loadPublicExample, PUBLIC_EXAMPLES } from '../lib/io/publicExamples';
import { harmonise, leftOutNames, metaAnalyse, studyEffects, type Study } from '../lib/methods/meta';
import { foldWarning, makeFolds } from '../lib/methods/ml';
import { pairwisePermanova } from '../lib/methods/multigroup';
import { randomForest } from '../lib/methods/rf';
import { distanceMatrix, permanova } from '../lib/stats/diversity';
import { symEigen } from '../lib/stats/eigen';
import { buildDesign } from '../lib/stats/lm';
import { nmds } from '../lib/stats/nmds';
import { dbrda, rpca } from '../lib/stats/ordination';
import { permanovaDesign } from '../lib/stats/permanova';
import { matchTree, unifrac } from '../lib/stats/phylo';
import { median, mulberry32, quantile } from '../lib/stats/stats';
import { TASKS } from '../workers/tasks';
import { alpha, beta, buildContext } from '../../server/analysis';

const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const grid = (n: number, f: (i: number, j: number) => number) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : f(i, j))));
const study = (samples: string[], counts: number[][], metadata: Record<string, Record<string, string>>): Dataset => ({
  name: 'test', source: 'test', samples, counts, features: counts.map((_, i) => 't' + i), taxonomy: {}, isRelative: false, notes: [],
  metadata, metaFields: [...new Set(Object.values(metadata).flatMap(Object.keys))] });

assert.deepEqual([median([1, 100]), quantile([4, 1, 3, 2], 0.25), median([])], [50.5, 1.75, NaN]);

// PERMANOVA and db-RDA: no answer for identical samples or without replicates, an infinite F for perfect separation
const abc = ['a', 'a', 'a', 'b', 'b', 'b'], same = grid(6, () => 0), apart = grid(6, (i, j) => Number(abc[i] !== abc[j]));
const untested = { F: NaN, R2: NaN, p: NaN };
assert.deepEqual(permanova(same, abc), untested);
assert.deepEqual(permanova(apart, [...'abcdef']), untested);
assert.deepEqual(permanova(apart, abc), { F: Infinity, R2: 1, p: 0.103 });
const flat = dbrda(same, abc.map((l) => [Number(l === 'a')]));
assert.deepEqual([flat.F, flat.p], [NaN, NaN]);
const two = buildDesign(abc.map((_, i) => 's' + i), Object.fromEntries(abc.map((group, i) => ['s' + i, { group }])), { main: { name: 'group', type: 'categorical' }, covariates: [], standardise: false });
const [none] = permanovaDesign(same, two).rows, [perfect] = permanovaDesign(apart, two).rows;
assert.deepEqual([none.F, none.r2, none.p, perfect.F], [NaN, NaN, NaN, Infinity]);
assert.ok(perfect.p > 0.05);
// 3 vs 3 far apart: 2 of the 20 splits are as extreme, so p is about 0.1 and ties lost to rounding would lower it
const at = [0.1, 0.23, 0.37, 9.1, 9.42, 9.77], far = grid(6, (i, j) => Math.abs(at[i] - at[j]));
const ps = Array.from({ length: 60 }, (_, seed) => permanovaDesign(far, two, 999, undefined, seed + 1).rows[0].p), meanP = ps.reduce((a, b) => a + b) / ps.length;
assert.ok(meanP > 0.095 && meanP < 0.105 && Math.min(...ps) > 0.05, `mean p ${meanP}`);
// the same tie rule in the main PERMANOVA: 2 + 2 + 2 samples have 15 splits, so p is about 1/15 and never near 0.03
{
  const rng = mulberry32(12), six = ['a', 'a', 'b', 'b', 'c', 'c'];
  for (let k = 0; k < 60; k++) {
    const x = six.map((l) => ['a', 'b', 'c', 'd', 'e', 'f'].map((v) => rng() + Number(v === l))), sum = x.map((r) => r.reduce((a, b) => a + b));
    const D = distanceMatrix({ samples: six, rel: x[0].map((_, t) => x.map((r, j) => r[t] / sum[j])) } as Processed, 'Bray–Curtis'), { p } = permanova(D, six, 999, k + 1);
    assert.ok(p > 0.035, `p ${p}`);
  }
}
// db-RDA of perfectly separated groups: no residual, so F is infinite and p agrees with PERMANOVA
for (const [groups, size] of [[2, 6], [2, 8], [3, 4], [3, 8], [4, 10]]) {
  const rng = mulberry32(groups * size), of = Array.from({ length: groups * size }, (_, i) => 'g' + (i % groups));
  const between = grid(groups, () => 0).map((r) => r.map(() => 0.3 + rng() / 2)), D = grid(of.length, (i, j) => { const [a, b] = [i % groups, j % groups].sort(); return a === b ? 0 : between[a][b]; });
  const r = dbrda(D, of.map((l) => Array.from({ length: groups - 1 }, (_, k) => Number(l === 'g' + k))), 199);
  assert.deepEqual([r.F, r.unconstrained], [Infinity, 0]);
  near(r.p, permanova(D, of, 199).p, 0.02);
}
// a pair without a test leaves the q-values of the others alone; NA is not a level
const trio = ['a', 'a', 'a', 'b', 'b', 'b', 'c', 'c', 'c', 'NA', 'NA'], where = [0, 0, 0, 0, 0, 0, 1, 1.2, 1.1, 5, 6];
const pairs = pairwisePermanova(grid(11, (i, j) => Math.abs(where[i] - where[j])), trio, 199);
assert.deepEqual(pairs.levels, ['a', 'b', 'c']);
const tested = pairs.pairs.slice(1), worst = Math.max(...tested.map((x) => x.p));
assert.deepEqual([pairs.pairs[0].p, pairs.pairs[0].q], [NaN, NaN]);
for (const x of tested) near(x.q, Math.min(worst, 2 * x.p));

// a covariate that explains everything takes the effect of a group that goes along with it
{
  const rng = mulberry32(4), ids = Array.from({ length: 40 }, (_, i) => 's' + i);
  const meta = Object.fromEntries(ids.map((s, i) => [s, { site: i < 20 ? 'gut' : 'skin', group: i % 20 < 15 === i < 20 ? 'A' : 'B' }]));
  const x = ids.map((_, i) => Number(i >= 20) + rng() / 2), D = grid(40, (i, j) => Math.abs(x[i] - x[j]));
  const fit = (covariates: string[]) => permanovaDesign(D, buildDesign(ids, meta, { main: { name: 'group', type: 'categorical' }, covariates: covariates.map((name) => ({ name, type: 'categorical' })), standardise: false }));
  const adjusted = fit(['site']);
  assert.deepEqual([adjusted.formula, adjusted.main, adjusted.rows.map((r) => r.term)], ['~ site + group', 'group', ['site', 'group']]);
  assert.ok(fit([]).rows[0].p < 0.01 && adjusted.rows[1].p > 0.05);
}

// distances with an empty sample, a removed feature row and a tip that is not in the table: worked out by hand
{
  const tree = parseNewick('(((A:1,B:2):1,C:3):0,(D:5,E:1):1);');
  const ds = { ...study(['s0', 's1', 's2', 's3'], [[1, 1, 0, 0], [1, 0, 0, 0], [0, 1, 1, 0]], {}), features: ['A', 'B', 'C', 'D'] };
  ds.counts[3] = undefined as unknown as number[];
  const m = matchTree(tree, ds), D = (kind: Parameters<typeof unifrac>[4]) => unifrac(tree, m, ds, [0, 1, 2, 3], kind)[0];
  D('Unweighted UniFrac').forEach((v, j) => near(v, [0, 5 / 7, 1, 1][j]));
  // s0 = ½A + ½B, s1 = ½A + ½C; root to tip: A 2, B 3, C 3
  D('Weighted UniFrac').forEach((v, j) => near(v, [0, (0.5 * 2 + 0.5 * 1 + 0.5 * 3) / (2.5 + 2.5), 1, 1][j]));
  const w = [1, 2 * Math.sqrt(0.5), Math.sqrt(1.5), 3 * Math.sqrt(0.5)]; // branches A, B, AB, C
  near(D('Generalised UniFrac (α=0.5)')[1], (w[1] + w[2] / 3 + w[3]) / (w[0] + w[1] + w[2] + w[3]));
  const jaccard = distanceMatrix({ samples: ds.samples, rel: ds.counts.slice(0, 3) } as Processed, 'Jaccard');
  assert.deepEqual(jaccard, [[0, 1 - 1 / 3, 1, 1], [1 - 1 / 3, 0, 0.5, 1], [1, 0.5, 0, 1], [1, 1, 1, 0]]);
}

// eigenvectors: A v = d v, orthonormal; three samples span two dimensions
{
  const n = 9, rng = mulberry32(8), A = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) A[i * n + j] = A[j * n + i] = rng() - 0.5;
  const { d, V } = symEigen(A, n), vec = (k: number) => V.subarray(k * n, k * n + n);
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < n; i++) near(vec(k).reduce((s, v, j) => s + A[i * n + j] * v, 0), d[k] * vec(k)[i], 1e-10);
    for (let l = 0; l <= k; l++) near(vec(k).reduce((s, v, j) => s + v * vec(l)[j], 0), Number(k === l), 1e-10);
  }
  const three = rpca([[9, 1, 4], [2, 8, 3], [5, 5, 1], [7, 2, 9]], 3);
  near(three.eig[2], 0);
  three.samples.forEach((s) => near(s[2], 0));
}

// fixed seeds: the faster forest and NMDS give the results of the plain versions they replaced
{
  const rng = mulberry32(5), X = Array.from({ length: 40 }, () => Array.from({ length: 8 }, () => Math.round(rng() * 20) / 20));
  const y = X.map((x) => (x[0] + x[1] > 1 ? 'A' : 'B'));
  const votes = (blocks?: string[]) => createHash('sha1').update(JSON.stringify(randomForest(X, y, { trees: 60, seed: 9, blocks }).votes)).digest('hex').slice(0, 12);
  assert.deepEqual([votes(), votes(X.map((_, i) => (i < 20 ? 'big' : 's' + i))), votes(X.map((_, i) => 'b' + Math.floor(i / 3)))], ['8a9376b459d9', '530eacb80619', 'f6ff7b5f690b']);
  near(nmds(grid(40, (i, j) => Math.hypot(...X[i].map((v, k) => v - X[j][k]))), 2, { tries: 4, iters: 100, seed: 3 }).stress, 0.2637182733, 1e-6);
}

// samples without a value: left out by the page, the API and the default groups, never a group of their own
{
  const x = Array.from({ length: 30 }, (_, i) => Math.sin(i * 7) + Number(i >= 10)), D = grid(30, (i, j) => Math.abs(x[i] - x[j]));
  const labels = x.map((_, i) => (i < 10 ? 'x' : i < 20 ? 'y' : i % 2 ? 'NA' : ''));
  const all = TASKS.permanova({ D, labels, perms: 199 });
  assert.deepEqual(all, TASKS.permanova({ D: D.slice(0, 20).map((r) => r.slice(0, 20)), labels: labels.slice(0, 20), perms: 199 }));
  assert.equal(all.n, 20);
  assert.ok(Number.isNaN(TASKS.permanova({ D, labels: labels.map((l) => (l === 'y' ? '' : l)), perms: 9 }).p));

  // the example data with an "arm" recorded for the controls only
  const ex = makeExample(), [head, ...rows] = ex.metadata.trim().split('\n');
  let k = 0;
  for (const blank of ['', 'NA', 'unknown']) {
    k = 0;
    const metadata = [head + '\tarm', ...rows.map((r) => r + '\t' + (/\tControl(\t|$)/.test(r) ? 'arm' + (1 + (k++ % 2)) : blank))].join('\n');
    const c = buildContext({ table: ex.table, metadata, settings: { groupField: 'arm' } }), b = beta(c);
    assert.deepEqual([b.permanova?.pseudoF, b.permanova?.R2, b.permanova?.p], [0.640209, 0.0282775, 0.774]);
    assert.deepEqual([b.samplesWithoutGroup.length, Object.keys(b.dispersion).sort()], [26, ['arm1', 'arm2']]);
    assert.deepEqual(alpha(c).tests.Shannon.kruskalWallis, { H: 1.61333, p: 0.204024 });
  }
  assert.equal(k, 24);
  const single = { table: 'id\ts1\ts2\ts3\nA\t10\t20\t30\nB\t5\t9\t1', metadata: 'id\tg\ns1\tx\ns2\ty\ns3\tz', settings: { groupField: 'g', minDepth: 0 } };
  assert.equal(beta(buildContext(single)).permanova, null);

  const ids = ['s1', 's2', 's3', 's4', 's5', 's6'], counts = [ids.map(() => 2000), ids.map((_, i) => 1000 + i)];
  const arms = study(ids, counts, Object.fromEntries([...ids, 'extra1', 'extra2'].map((s, i) => [s, { arm: ['arm1', 'arm2', '', 'n/a', 'arm1', 'arm2', 'arm3', 'arm4'][i], site: i < 6 ? 'gut' : 'skin' }])));
  const st = defaultSettings(arms);
  assert.deepEqual([categoricalFields(arms), st.groupA, st.groupB, groupsOf(arms, ids, 'arm').get('NA')], [['arm'], 'arm1', 'arm2', [2, 3]]);
  // "none" is a treatment, not a missing value
  const treated = study(ids, counts, Object.fromEntries(ids.map((s, i) => [s, { treatment: i < 3 ? 'none' : 'drug' }])));
  const own = defaultSettings(treated), design = resolveDesign(treated, processDataset(treated, own), { ...own, design: { enabled: true, main: 'treatment', covariates: [], block: '', standardise: false } });
  assert.deepEqual([own.groupA, own.groupB, design?.ok && design.d.samples.length], ['none', 'drug', 6]);
}

// IDs without a value: not one person, not one family, and no block for cross-validation or the forest
for (const word of ['unknown', 'not collected', 'NA', 'none', '']) {
  const meta = { s1: { subject: word, family: 'f1' }, s2: { subject: word, family: 'f1' }, s3: { subject: 'p3', family: word }, s4: { subject: 'p4', family: word } };
  const ds = study(Object.keys(meta), [], meta), rel = (a: string, b: string) => relation(ds, a, b, 'subject', 'family');
  assert.deepEqual([rel('s1', 's2'), rel('s3', 's4'), rel('s3', 's3')], ['related', 'unrelated', 'same person'], word);
  const y = Array.from({ length: 24 }, (_, i) => i % 2), blocks = y.map((_, i) => (i < 12 ? 'p' + (i >> 1) : word));
  assert.match(foldWarning(y, 3, blocks), /subject ID/);
  assert.throws(() => makeFolds(y, 3, mulberry32(1), blocks), /subject ID/);
  assert.throws(() => randomForest(y.map((v) => [v]), y.map(String), { trees: 5, blocks }), /block identifier for sample 13/);
}

// the strain-sharing network agrees with the rates: people without an ID stay apart, and "unknown" is no family
{
  const meta = { a: { subject: 'unknown', family: '1' }, b: { subject: 'unknown', family: '1' }, c: { subject: 'p3', family: 'NA' }, d: { subject: 'p4', family: 'NA' }, e: { subject: 'p5', family: '' }, f: { subject: 'p5', family: '2' }, g: { subject: 'p6', family: '2' } };
  const ds = study(Object.keys(meta), [], meta), pair = (a: string, b: string) => ({ a, b, d: 0 });
  const opts = { subjectField: 'subject', familyField: 'family' };
  const { pairRates } = strainSharing(ds, { measure: 'distance', species: { X: [pair('a', 'b'), pair('c', 'd'), pair('e', 'f'), pair('f', 'g')] }, sources: [] }, { ...opts, fixed: 0.1 });
  assert.deepEqual(pairRates.map((p) => p.rel), ['related', 'unrelated', 'same person', 'related']);
  const net = (unrelated: boolean) => { const n = sharingNetwork(ds, pairRates, { ...opts, unrelated }); return [n.edges.map((e) => e.a + '-' + e.b), n.people.map((p) => p.id + ':' + p.family)]; };
  assert.deepEqual(net(false), [['a-b', 'p5-p6'], ['a:1', 'b:1', 'p5:2', 'p6:2']]);
  assert.deepEqual(net(true), [['a-b', 'p3-p4', 'p5-p6'], ['a:1', 'b:1', 'p3:', 'p4:', 'p5:2', 'p6:2']]);
}

// design warnings: fields that go along with the groups, and repeated subjects
{
  const ids = Array.from({ length: 16 }, (_, i) => 's' + i), idxA = ids.map((_, i) => i).slice(0, 8), idxB = idxA.map((i) => i + 8);
  const check = (field: string, value: (i: number) => string) => {
    const ds = study(ids, [ids.map((_, i) => 900 + i), ids.map(() => 1000)], Object.fromEntries(ids.map((s, i) => [s, { group: i < 8 ? 'A' : 'B', [field]: value(i) }])));
    const st: Settings = { ...defaultSettings(ds), groupField: 'group', groupA: 'A', groupB: 'B' };
    return diagnostics({ proc: processDataset(ds, st), ds, st, idxA, idxB, design: null });
  };
  for (const gap of ['', 'NA', 'unknown']) assert.deepEqual(check('batch', (i) => (i % 8 === 3 ? gap : i < 8 ? 'b1' : 'b2')).disjointFields, ['batch']);
  assert.deepEqual(check('dose', (i) => (i < 8 ? 'none' : 'drug' + (i % 2))).disjointFields, ['dose']);
  assert.deepEqual(check('stage', (i) => (i < 8 ? '' : 'T' + (i % 2))).disjointFields, []);
  // fields that both groups share, in different proportions
  const numbered = (f: string) => study(['a', 'b', 'c', 'd'], [[1, 2, 3, 4]], Object.fromEntries(['a', 'b', 'c', 'd'].map((x, i) => [x, { [f]: String((i % 3) + 1) }])));
  const spread = (n: number, value: (i: number, b: boolean) => string, extra: (i: number, b: boolean) => Record<string, string> = () => ({}), over: Partial<Settings> = {}) => {
    const names = Array.from({ length: 2 * n }, (_, i) => 'x' + i), ds = study(names, [names.map((_, i) => 900 + i), names.map(() => 1000)], Object.fromEntries(names.map((s, i) => [s, { group: i < n ? 'A' : 'B', f: value(i % n, i >= n), ...extra(i % n, i >= n) }])));
    const st: Settings = { ...defaultSettings(ds), groupField: 'group', groupA: 'A', groupB: 'B', ...over };
    const proc = processDataset(ds, st), design = resolveDesign(ds, proc, st);
    return diagnostics({ proc, ds, st, idxA: names.map((_, i) => i).slice(0, n), idxB: names.map((_, i) => i).slice(n), design: design?.ok ? design : null });
  };
  const batch = (inB: number, n: number) => (i: number, b: boolean) => (b ? i < inB * n : i >= inB * n) ? 'two' : 'one';
  const uneven = spread(50, batch(0.75, 50)), point = uneven.points.find((p) => p.kind === 'spread')!;
  assert.deepEqual(uneven.unevenFields.map((u) => [u.field, u.strength.toFixed(3)]), [['f', '0.520']]); // 38 of 50 against 12 of 50
  near(uneven.unevenFields[0].p, chi2Upper((27.04 * 99) / 100, 1), 1e-12);
  assert.match(point.text, /^The groups differ in f\. “two” in 76% of B and 24% of A\./);
  assert.match(point.detail, /If it is a possible cause.*Do not adjust for a consequence/);
  assert.deepEqual([spread(50, batch(0.5, 50)), spread(50, batch(0.55, 50)), spread(10, batch(0.6, 10))].map((x) => x.unevenFields.length), [0, 0, 0]);
  assert.deepEqual(spread(50, (i, b) => (b ? 'two' : 'one')).unevenFields, []); // no shared value: said as confounding, once
  assert.deepEqual(spread(20, (i, b) => String(40 + (i % 10) + (b ? 6 : 0))).unevenFields.map((u) => u.text), ['median 50.5 in B and 44.5 in A']);
  assert.deepEqual(spread(20, (i, b) => 'P' + (i + (b ? 20 : 0))).unevenFields, []); // one name per sample
  // numbers whose ranges do not overlap cannot be adjusted for: the stronger message, unless so few samples do that by chance
  assert.deepEqual([spread(20, (i, b) => String(i + (b ? 20.5 : 0.5))), spread(3, (i, b) => String(i + (b ? 3.5 : 0.5)))].map((x) => [x.disjointFields, x.unevenFields]), [[['f'], []], [[], []]]);
  // row numbers and barcodes are labels
  for (const f of ['index', 'Sample', 'barcode', 'id_num', 'sample_no']) assert.ok(isId({ samples: ['a', 'b', 'c'], metaFields: [f], metadata: { a: { [f]: '1' }, b: { [f]: '2' }, c: { [f]: '3' } } } as never, f, true), f);
  // a weak imbalance matters in a large study
  assert.deepEqual([spread(275, batch(0.59, 275)), spread(275, batch(0.55, 275)), spread(115, batch(0.6, 115))].map((x) => x.unevenFields.length), [1, 0, 1]);
  // a measurement that differs a little at every visit is one observation of its subject, not eight
  const visits = (i: number, b: boolean) => ({ subject_id: (b ? 'b' : 'a') + Math.floor(i / 8) });
  assert.deepEqual(spread(48, (i, b) => (20 + ((Math.floor(i / 8) * 7 + (b ? 3 : 0)) % 12) + (i % 8) / 100).toFixed(2), visits).unevenFields, []);
  // names with full stops stay whole; long ones are cut in the text only
  const odd = 'Dr. Smith lab ' + 'x'.repeat(80), named = spread(50, () => 'same', (i, b) => ({ [odd]: batch(0.75, 50)(i, b) }));
  assert.deepEqual([named.points[0].title.startsWith('The groups differ in Dr. Smith lab xxx'), named.points[0].title.length < 90, named.unevenFields[0].field], [true, true, odd]);
  // mostly missing in one group: no statement
  assert.deepEqual(spread(30, (i, b) => (b ? (i < 27 ? 'yes' : 'no') : i < 3 ? 'no' : 'NA')).unevenFields, []);
  // eight samples of each of three subjects in a group are three observations, not twenty-four
  assert.deepEqual(spread(24, (i, b) => (b || i < 8 ? 'm' : 'w'), (i, b) => ({ subject_id: (b ? 'b' : 'a') + Math.floor(i / 8) })).unevenFields, []);
  // a field in the model is dealt with
  assert.deepEqual(spread(50, batch(0.75, 50), undefined, { design: { enabled: true, main: 'group', covariates: ['f'], block: '', standardise: false } as Settings['design'] }).unevenFields, []);
  assert.deepEqual(spread(50, batch(0.75, 50), () => ({ age: '40' }), { design: { enabled: true, main: 'group', covariates: [], block: '', standardise: false } as Settings['design'] }).unevenFields.length, 1);
  // batches 1, 2, 3 are groups in the model too, and what the model already says is not asked for again
  const coded = (inB: boolean, i: number) => (inB ? (i < 24 ? '2' : i < 32 ? '1' : '3') : i < 8 ? '2' : i < 24 ? '1' : '3');
  const adjusted = { design: { enabled: true, main: 'group', covariates: ['batch_no'], block: '', standardise: true } as Settings['design'] };
  const three = (over: Partial<Settings>) => spread(40, (i, b) => 'centre ' + coded(b, i), (i, b) => ({ batch_no: coded(b, i) }), over);
  assert.deepEqual([three({}).unevenFields.map((u) => u.field).sort(), three(adjusted).unevenFields], [['batch_no', 'f'], []]);
  assert.deepEqual([kindOf(numbered('batch_no'), 'batch_no'), kindOf(numbered('days_on_study'), 'days_on_study'), kindOf(numbered('age'), 'age')], ['code', 'number', 'number']);
  const repeated = (field: string, v = (i: number) => 'm' + (i % 8)) => check(field, v).warnings.some((w) => w.startsWith('Repeated IDs in ' + field));
  for (const f of ['mouse_id', 'host_subject_id', 'anonymized_patient', 'donor_name']) assert.ok(repeated(f), f);
  assert.ok(!repeated('host', () => 'Homo sapiens') && !repeated('pair'));
  const none = study(['s1', 's2'], [[1, 2], [3, 4]], { s1: {}, s2: {} }), st = defaultSettings(none);
  assert.ok(!diagnostics({ proc: processDataset(none, st), ds: none, st, idxA: [], idxB: [], design: null }).warnings.some((w) => /lack a value/.test(w)), 'no field, no missing values');
}

// what the data check says about the compared field: missing values, two spellings, repeated subjects
const checkOf = (ds: Dataset, over: Partial<Settings> = {}) => {
  const st = { ...defaultSettings(ds), ...over }, proc = processDataset(ds, st), g = groupsOf(ds, proc.samples, st.groupField);
  return Object.fromEntries(dataChecks({ dsAll: ds, ds, proc, st, idxA: g.get(st.groupA) ?? [], idxB: g.get(st.groupB) ?? [] }).map((c) => [c.id, c]));
};
{
  const ids = Array.from({ length: 24 }, (_, i) => 's' + i), counts = [ids.map((_, i) => 900 + i), ids.map(() => 1000)];
  const arms = (value: (i: number) => object) => study(ids, counts, Object.fromEntries(ids.map((s, i) => [s, { group: i < 12 ? 'Healthy' : 'IBD', age: '40', ...value(i) }])));
  assert.deepEqual([checkOf(arms(() => ({}))).metadata.level, checkOf(arms(() => ({}))).groups.level], ['ok', 'ok']);
  const gap = checkOf(arms((i) => (i === 3 || i === 15 ? { group: 'NA' } : {}))).metadata;
  assert.deepEqual([gap.level, gap.title, gap.detail], ['warn', '2 samples have no group', 's3, s15. They are left out of the comparison.']);
  const other = checkOf(arms((i) => (i === 3 ? { age: '' } : {}))).metadata;
  assert.deepEqual([other.level, /missing in age/.test(other.detail)], ['ok', true]);
  assert.equal(checkOf(arms((i) => (i === 3 ? { group: '', sample_type: 'blank' } : { sample_type: 'stool' }))).metadata.level, 'ok', 'a blank belongs to no group');
  assert.match(checkOf(arms((i) => (i === 3 ? { group: '', age: '' } : i === 4 ? { group: '' } : {}))).metadata.detail, /left out of comparisons\. 1 more has no group\.$/);
  const spelled = checkOf(arms((i) => (i === 3 ? { group: 'healthy ' } : {}))).groups;
  assert.deepEqual([spelled.level, spelled.title, spelled.goto], ['warn', '“healthy ” (1 sample) looks like “Healthy”', 'metadata']);

  // subjects: a unique ID, a trait, a yes/no column and another name for the groups repeat nobody
  const who = (field: string, value: (i: number) => string) => repeatedSubjects(arms((i) => ({ [field]: value(i) })), ids, 'group');
  assert.deepEqual(who('subject', (i) => 'p' + (i >> 1)), { field: 'subject', subjects: 12, samples: 24, crossed: false });
  assert.deepEqual(who('subject', (i) => 'p' + (i % 12)), { field: 'subject', subjects: 12, samples: 24, crossed: true });
  assert.deepEqual(who('subject', (i) => (i < 4 ? 'NA' : 'p' + (i >> 1))), { field: 'subject', subjects: 10, samples: 20, crossed: false });
  for (const [field, value] of [['subject_id', (i) => 'p' + i], ['patient', (i) => (i % 3 ? 'yes' : 'no')], ['donor', (i) => (i < 12 ? 'D1' : 'D2')], ['patient_age', (i) => String(30 + (i % 5))], ['PatientAge', (i) => String(30 + (i % 5))], ['days_since_donor', (i) => String(i % 5)], ['donor_diet', (i) => ['a', 'b', 'c'][i % 3]], ['subject', () => 'NA'], ['batch', (i) => 'p' + (i >> 1)]] as [string, (i: number) => string][]) assert.equal(who(field, value), null, field);
  const paired = arms((i) => ({ subject: 'p' + (i % 12) }));
  const block = { enabled: true, main: 'group', covariates: [], block: 'subject', standardise: false };
  assert.deepEqual([checkOf(paired).repeats.settings, checkOf(paired, { design: block }).repeats], ['compare', undefined]);

  const days = timecourseDataset(), seen = checkOf(days).repeats;
  assert.deepEqual([seen.level, seen.settings], ['warn', 'data']);
  assert.ok(checkOf(days, { design: { ...block, main: days.metaFields.find((f) => /group|arm|treat/i.test(f)) ?? 'group' } }).repeats, 'a block of subjects that are each in one group cannot be fitted');
  assert.ok(seen.detail.startsWith('96 samples come from 16 subjects (subject). Tests that treat samples as independent give p-values that are too small.'));
  assert.equal(checkOf({ ...days, samples: days.samples.filter((s) => days.metadata[s].day === '7'), counts: days.counts.map((r) => r.filter((_, j) => days.metadata[days.samples[j]].day === '7')) }).repeats, undefined);
  assert.doesNotMatch(repeatsNote({ field: 'subject', subjects: 12, samples: 24, crossed: true }), /too small/);
}

// the bundled studies, read from disk
globalThis.fetch = (async (url: string) => ({ ok: true, json: async () => JSON.parse(readFileSync('public/' + url.slice(2), 'utf8')) })) as unknown as typeof fetch;
const real = Object.fromEntries(await Promise.all(PUBLIC_EXAMPLES.map(async ({ id }) => [id, await loadPublicExample(id)] as const)));
for (const [id, ds] of Object.entries(real)) for (const rank of RANKS) {
  const { taxa } = processDataset(ds, { ...defaultSettings(ds), rank, minPrevalence: 0 });
  assert.equal(new Set(taxa).size, taxa.length, `${id}: two rows share a name at ${rank}`);
  if (id === 'americangut' && rank === 'Species') assert.ok(taxa.includes('unclassified Clostridium (Lachnospiraceae)'));
}
{
  const ds = real.crc_zeller, st = defaultSettings(ds), proc = processDataset(ds, st), g = groupsOf(ds, proc.samples, st.groupField);
  assert.deepEqual(diagnostics({ proc, ds, st, idxA: g.get(st.groupA)!, idxB: g.get(st.groupB)!, design: null }).disjointFields, []);
  const diet = real.dietswap, repeats = (design: Partial<NonNullable<Settings['design']>>, over: Partial<Settings>) => {
    const s: Settings = { ...defaultSettings(diet), ...over, design: { enabled: true, covariates: [], standardise: false, ...design } as Settings['design'] };
    const p = processDataset(diet, s), d = resolveDesign(diet, p, s);
    assert.ok(d?.ok);
    return diagnostics({ proc: p, ds: diet, st: s, idxA: [], idxB: [], design: d }).warnings.filter((w) => /^Repeated IDs/.test(w)).join();
  };
  assert.match(repeats({ main: 'group', covariates: ['bmi_group'] }, { groupField: 'group', groupA: 'DI', groupB: 'HE' }), /Repeated IDs in subject\. Model it as the block/);
  assert.equal(repeats({ main: 'timepoint', mainAsFactor: true, block: 'subject' }, { groupField: 'timepoint', groupA: '1', groupB: '2' }), '');
}

// one taxon across studies: look-alike names are told apart, and what is left out is listed
{
  const st: Settings = { ...defaultSettings(real.crc_zeller), rank: 'Genus' };
  const cohorts: Study[] = ['FengQ_2015', 'YuJ_2015', 'VogtmannE_2016'].map((id) => ({ id, name: id, ds: subsetDataset(real.crc_multistudy, { filters: [{ kind: 'in', field: 'study', values: [id] }] }), field: 'study_condition', a: 'control', b: 'CRC' }));
  // NCBI writes a species that does not belong to its genus as "[Ruminococcus] torques"; some profiles keep that as the genus
  const torques = '[Ruminococcus] torques [h:1608]', zeller = { ...real.crc_zeller, taxonomy: { ...real.crc_zeller.taxonomy, [torques]: real.crc_zeller.taxonomy[torques].map((x: string, r: number) => (r === 5 ? '[Ruminococcus]' : x)) } };
  const eff = [{ id: 'z', name: 'Zeller', ds: zeller, field: 'Group', a: 'Control', b: 'CRC' }, ...cohorts].map((s) => studyEffects(s, st, 'clr'));
  const groups = harmonise(eff, 'Genus');
  for (const name of ['Bacteroides', 'Ruminococcus', 'Clostridium']) assert.ok(groups.find((g) => g.name === name)?.members.every((m) => m !== null), name);
  assert.ok(groups.some((g) => /^\[Ruminococcus\]/.test(g.name)));
  assert.equal(metaAnalyse(eff, 'Genus', 'REML', 2, 0.1).find((r) => r.taxon === 'Bacteroides')?.k, 4);
  const gp = real.globalpatterns, alone = studyEffects({ id: 'g', name: 'GP', ds: gp, field: 'SampleType', a: 'Feces', b: 'Soil' }, { ...defaultSettings(gp), rank: 'Genus' }, 'clr');
  const out = leftOutNames(harmonise([alone], 'Genus'), [alone]);
  assert.equal(out.find((o) => o.labels.includes('Bacteroides (Lachnospiraceae)'))?.used, 'Bacteroides (Bacteroidaceae)');
  assert.ok(out.some((o) => o.used === null && o.labels.some((l) => l.startsWith('Clostridium'))));
  // the workspace scale "absolute" must not empty studies without a measured load
  const absolute = studyEffects(cohorts[0], { ...st, normalisation: 'absolute' }, 'clr');
  assert.deepEqual([absolute.nA, absolute.nB], [eff[1].nA, eff[1].nB]);
}
console.log('Untestable comparisons, missing values, designs and names across studies passed');

// Check data and Differential abundance say the same about the design of every example, and the verdict follows the groups
{
  const verdict = (ds: Dataset, over: Partial<Settings> = {}) => {
    const st = { ...defaultSettings(ds), ...over }, proc = processDataset(ds, st), g = groupsOf(ds, proc.samples, st.groupField);
    const c = { dsAll: ds, ds, proc, st, idxA: g.get(st.groupA) ?? [], idxB: g.get(st.groupB) ?? [], design: null }, checks = dataChecks(c);
    const comparable = c.idxA.length > 1 && c.idxB.length > 1 && st.groupA !== st.groupB, review = diagnostics(c);
    const design = studyDesign(c, checks, comparable);
    if (comparable) assert.equal(design.level === 'warn', review.points.length > 0 || !!review.confounding, ds.name);
    assert.ok(!inputChecks(checks).some((x) => x.id === 'groups' || x.id === 'repeats'));
    return design;
  };
  // a warning about the spelling of the groups does not hide that a group is small
  const names = [...'1111', ...'22222222', ...'aaa', ...'AAA', '', ''].map((g, i) => [`x${i}`, { g }] as const), one = names.map(() => 5);
  const odd = { ...tutorialDataset('ibd'), name: 'odd', samples: names.map(([s]) => s), features: ['t1', 't2'], counts: [one.map((v, i) => v + i), one.map((v, i) => v + (i * 7) % 5)], taxonomy: {}, metadata: Object.fromEntries(names), metaFields: ['g'], isRelative: false } as unknown as Dataset;
  const oddDesign = verdict(odd, { groupField: 'g', groupA: '1', groupB: '2', minPrevalence: 0, minDepth: 0, minRelAbundance: 0 });
  assert.ok(oddDesign.checks.some((c) => /fewer than six/.test(c.title + c.detail)), JSON.stringify(oddDesign));
  for (const e of PUBLIC_EXAMPLES) verdict(await loadPublicExample(e.id));
  for (const t of TUTORIALS) verdict(tutorialDataset(t.id));
  const ibd = tutorialDataset('ibd');
  assert.equal(verdict(ibd).checks.find((c) => c.id === 'confounding')?.title, 'The groups share no value of subtype and calprotectin');
  const none = verdict(ibd, { groupField: '', groupA: '', groupB: '' });
  assert.equal(none.level, 'none');
  // no comparison is a fact, a comparison that cannot be made is a point; the step, its words and the list agree in each case
  const step = (design: ReturnType<typeof verdict>) => stepState('check', { waiting: 0, example: false, samples: 50, visited: new Set(['check']), input: [], design, contrast: '', hits: null });
  assert.deepEqual([none.points, openPoints({ input: [], design: none }).length, step(none).badge], [0, 0, undefined]);
  assert.equal(spoken(step(none), true), ', input checks passed, study design not assessed');
  const same = verdict(ibd, { groupA: 'IBD', groupB: 'IBD' });
  assert.deepEqual([same.level, same.points, openPoints({ input: [], design: same }).length, step(same).badge], ['none', 1, 1, 'warn']);
  const fine = verdict(await loadPublicExample('smokers'));
  assert.deepEqual([step(fine).badge, spoken(step(fine), true)], ['passed', ', checks passed']);
  // age and a test for the disease go along with the diagnosis there
  assert.ok(verdict(await loadPublicExample('crc_zeller')).checks.some((c) => c.kind === 'spread' && c.title === 'The groups differ in FOBT and Age' && c.goto === 'robustness'));
  for (const d of [none, same, fine, oddDesign, verdict(ibd)]) { const p = openPoints({ input: [], design: d }); assert.equal(p.length, d.points); assert.equal(new Set(p.map((x) => x.key)).size, p.length); }
  assert.equal(verdict(await loadPublicExample('smokers')).level, 'ok');
}

// values that differ only in the last digit cannot be split apart: the forest must stop there, not recurse for ever
{
  const a = 0.005, b = 0.005000000000000001;
  assert.doesNotThrow(() => randomForest([[a], [a], [a], [b], [b], [b]], ['x', 'x', 'x', 'y', 'y', 'y'], { trees: 20 }));
}

// keys of the reporting checklist hold no names, and notes kept under old keys survive
{
  const old = 'madame-storms:patients.tsv|40x300|Anna_K,Bob_L,Carl_M', store: Record<string, unknown> = { [old]: '{"1.1":"note"}', other: 'a|b' };
  const api = { getItem: (k: string) => (store[k] as string) ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
  hideNamesInKeys(new Proxy(store, { get: (t, k) => (k in api ? api[k as keyof typeof api] : t[k as string]) }) as never);
  assert.deepEqual(store, { [checklistKey('patients.tsv|40x300|Anna_K,Bob_L,Carl_M')]: '{"1.1":"note"}', other: 'a|b' });
  assert.ok(!Object.keys(store).some((k) => /Anna|patients/.test(k)));
}
