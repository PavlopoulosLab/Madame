// The seven classifiers of lib/ml/learners: against the validated functions of ml.ts, answers worked out by hand, and the conditions
// that every optimum fulfils. The comparisons with e1071 and scikit-learn are in validation/svm and validation/gradient_boosting.
import assert from 'node:assert/strict';
import { aucDeLong, enetLogistic, forestTrainTest, lambdaPath, makeFolds, trainTest } from '../lib/methods/ml';
import { LEARNERS } from '../lib/ml/learners';
import { boost, boostedProbability, sortColumns } from '../lib/ml/learners/boosting';
import { copies } from '../lib/ml/learners/forest';
import { logistic } from '../lib/ml/learners/logistic';
import { gram, radial, solveDual } from '../lib/ml/learners/svm';
import { classWeights, prevalent, screen, tune } from '../lib/ml/prep';
import type { FitContext, Inner, ModelId, Params } from '../lib/ml/types';
import { mulberry32 } from '../lib/stats/stats';

const check = (name: string, f: () => void) => { f(); console.log(`ok  ${name}`); };
const near = (a: number, b: number, by: number, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not ${b}`);
const places = (n: number) => Array.from({ length: n }, (_, i) => i);
const normal = (rng: () => number) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
/** n samples × p taxa as proportions, two classes, the first three taxa higher in class 1 */
function table(n: number, p: number, seed: number) {
  const rng = mulberry32(seed), y = places(n).map((i) => Number(i % 5 < 2));
  const rows = y.map((v) => { const r = Float64Array.from({ length: p }, (_, j) => (rng() < 0.3 ? 0 : Math.exp(normal(rng) + (j < 3 ? 1.1 * v : 0)))), s = r.reduce((a, b) => a + b, 0); return r.map((x) => x / s); });
  return { rows, y };
}
const innerOf = (y: number[], k: number, seed: number, blocks?: string[]): Inner[] => { const f = makeFolds(y, k, mulberry32(seed), blocks); return places(k).map((q) => ({ train: places(y.length).filter((i) => f[i] !== q), test: places(y.length).filter((i) => f[i] === q) })); };
const prep = { norm: 'log.std' as const, minMax: 0.001, minPrevalence: 0, top: 0 };
const context = (y: number[], o: Partial<FitContext> = {}): FitContext => ({ inner: innerOf(y, 5, 7, o.blocks), prep, seed: 7, classWeight: 'none', ...o });
const P = 15, train = table(100, P, 1), test = table(40, P, 2);

check('penalised models give exactly the predictions of trainModel', () => {
  const blocks = train.y.map((_, i) => `s${Math.floor(i / 5)}${train.y[i]}`);
  for (const [id, alpha] of [['lasso', 1], ['enet', 0.5], ['ridge', 0]] as const) for (const [norm, b] of [['log.std', undefined], ['clr.std', blocks]] as const) {
    const old = trainTest(train.rows, train.y, test.rows, test.y, { alpha, folds: 5, repeats: 1, innerFolds: 5, nLambda: 30, norm, seed: 7, blocks: b });
    const now = LEARNERS[id].fit(train.rows, train.y, P, context(train.y, { blocks: b, prep: { ...prep, norm } }));
    assert.deepEqual(now.score(test.rows), old.pred);
  }
});

check('a path and a single fit at its penalty give the same model', () => {
  const rng = mulberry32(3);
  for (const [n, p] of [[60, 12], [30, 50]]) {
    const y = places(n).map((i) => Number(i % 3 > 0)), X = y.map((v) => Float64Array.from({ length: p }, (_, j) => normal(rng) + (j < 4 ? v : 0)));
    for (const alpha of [1, 0.5, 0]) {
      const solve = logistic(X, y, alpha);
      let b: ReturnType<typeof enetLogistic> | undefined;
      for (const l of lambdaPath(X, y, alpha, 30)) { const a = enetLogistic(X, y, l, alpha); b = solve(l, b); near(b.b0, a.b0, 1e-5); b.beta.forEach((v, j) => near(v, a.beta[j], 1e-5)); }
    }
  }
});

check('a weight of k is the same as k copies, and the balanced path starts where the first feature enters', () => {
  const rng = mulberry32(4), y = places(40).map((i) => Number(i % 4 === 0)), X = y.map((v) => Float64Array.from({ length: 6 }, (_, j) => normal(rng) + (j < 2 ? v : 0)));
  const weight = y.map((v) => (v ? 3 : 1)), at = y.flatMap((v, i) => new Array<number>(v ? 3 : 1).fill(i)), N = at.length;
  for (const alpha of [1, 0.5, 0]) {
    const a = logistic(X, y, alpha, weight)(0.05), b = enetLogistic(at.map((i) => X[i]), at.map((i) => y[i]), (0.05 * 40) / N, alpha);
    near(a.b0, b.b0, 1e-4); a.beta.forEach((v, j) => near(v, b.beta[j], 1e-4));
  }
  const balanced = classWeights(y, 'balanced'), solve = logistic(X, y, 1, balanced), top = lambdaPath(X, y, 1, 30)[0] * 40 ** 2 / (4 * 10 * 30);
  assert.ok(solve(top * 1.0001).beta.every((b) => b === 0));
  assert.equal(solve(top * 0.99).beta.filter((b) => b !== 0).length, 1);
  assert.deepEqual([...new Set(balanced)].sort(), [40 / 60, 2]);
});

check('a constant column is left out instead of giving NaN', () => {
  const y = [0, 1, 0, 1, 0, 1], X = y.map((v, i) => Float64Array.of(0, v + i / 10));
  for (const alpha of [1, 0.5]) for (const f of [logistic(X, y, alpha)(0.01), enetLogistic(X, y, 0.01, alpha)]) { assert.ok([f.b0, ...f.beta].every(Number.isFinite)); assert.equal(f.beta[0], 0); assert.ok(f.beta[1] > 0); }
});

check('the forest gives the predictions and out-of-bag votes of forestTrainTest', () => {
  const old = forestTrainTest(train.rows, train.y, test.rows, test.y, { trees: 500, seed: 7 }), now = LEARNERS.forest.fit(train.rows, train.y, P, context(train.y));
  now.score(test.rows).forEach((v, i) => near(v, old.pred[i], 1e-12));
  now.innerScore.forEach((v, i) => near(v, old.oob[i][1] / (old.oob[i][0] + old.oob[i][1]), 1e-12));
});

check('the forest draws whole subjects: identical samples of one subject do not reveal its label', () => {
  const rng = mulberry32(5), rows: Float64Array[] = [], y: number[] = [], blocks: string[] = [];
  for (let s = 0; s < 40; s++) { const r = Float64Array.from({ length: 10 }, () => rng()); for (let k = 0; k < 4; k++) { rows.push(r); y.push(s % 2); blocks.push(`s${s}`); } }
  const auc = (b?: string[]) => aucDeLong(LEARNERS.forest.fit(rows, y, 10, context(y, { blocks: b, params: { trees: [200] } })).innerScore, y).auc;
  assert.equal(auc(), 1);
  assert.ok(auc(blocks) < 0.75);
});

check('copies per class for a balanced forest', () => {
  const of = (n0: number, n1: number) => copies([...new Array(n0).fill(0), ...new Array(n1).fill(1)]);
  assert.deepEqual([of(50, 50), of(50, 45), of(90, 10), of(20, 30), of(30, 24)], [[1, 1], [1, 1], [1, 9], [3, 2], [3, 4]]);
  const f = LEARNERS.forest.fit(train.rows, train.y, P, context(train.y, { classWeight: 'balanced', params: { trees: [100] } }));
  assert.equal(f.innerScore.length, 100); assert.ok(f.innerScore.every((v) => v >= 0 && v <= 1));
});

check('SVM: two samples at −1 and 1, by hand', () => {
  const K = gram([Float64Array.of(-1), Float64Array.of(1)], [Float64Array.of(-1), Float64Array.of(1)]), sign = Int8Array.of(-1, 1);
  // free: w = 1, b = 0, both α are 1/2 and the objective is ½·1 − 1; with C = 0.1 both are at the bound and w = 0.2
  const a = solveDual(K, sign, Float64Array.of(10, 10)), b = solveDual(K, sign, Float64Array.of(0.1, 0.1));
  assert.deepEqual([[...a.coef], a.b, a.objective], [[-0.5, 0.5], 0, -0.5]);
  assert.deepEqual([...b.coef], [-0.1, 0.1]); near(b.b, 0, 1e-15); near(b.objective, 0.5 * 0.04 - 0.2, 1e-15);
});

check('SVM: every solution fulfils the optimality conditions and has no duality gap', () => {
  const rng = mulberry32(6), n = 60, y = places(n).map((i) => Number(i % 4 === 0)), sign = Int8Array.from(y, (v) => (v ? 1 : -1));
  for (const kind of ['overlap', 'separable', 'duplicates', 'wide'] as const) {
    const X = y.map((v) => Float64Array.from({ length: kind === 'wide' ? 90 : 4 }, () => normal(rng) + (kind === 'separable' ? 12 * v : 0.6 * v)));
    if (kind === 'duplicates') for (let i = 1; i < n; i += 2) X[i] = X[i - 1];
    const G = gram(X, X), size = Float64Array.from(places(n), (i) => G[i * n + i]), weight = classWeights(y, 'balanced');
    for (const K of [G, radial(G, size, size, 0.2)]) for (const C of [0.01, 1, 50]) {
      const cap = Float64Array.from(weight, (w) => C * w), s = solveDual(K, sign, cap, 1e-8), f = places(n).map((i) => s.b + places(n).reduce((t, j) => t + s.coef[j] * K[i * n + j], 0));
      assert.ok(s.converged);
      near(s.coef.reduce((a, b) => a + b, 0), 0, 1e-9 * C * n);
      s.coef.forEach((c, i) => {
        const a = c * sign[i], m = f[i] * sign[i];
        assert.ok(a >= 0 && a <= cap[i]);
        if (a < cap[i]) assert.ok(m >= 1 - 1e-6); // not at the bound: on the margin or outside
        if (a > 0) assert.ok(m <= 1 + 1e-6);      // used: on the margin or inside
      });
      const ww = places(n).reduce((t, i) => t + s.coef[i] * (f[i] - s.b), 0), primal = ww / 2 + f.reduce((t, v, i) => t + cap[i] * Math.max(0, 1 - v * sign[i]), 0);
      near(primal, -s.objective, 1e-5 * (1 + primal), `${kind} C ${C}`);
    }
  }
});

check('the corners of a square: the radial SVM and trees of two levels separate them, the linear SVM cannot', () => {
  const rng = mulberry32(8), xor = (n: number) => { const y: number[] = [], rows = places(n).map((i) => { const a = i % 2, b = Math.floor(i / 2) % 2; y.push(a ^ b); return Float64Array.of(a + 0.15 * normal(rng), b + 0.15 * normal(rng)); }); return { rows, y }; };
  const a = xor(80), b = xor(80), auc = (id: ModelId) => aucDeLong(LEARNERS[id].fit(a.rows, a.y, 0, context(a.y)).score(b.rows), b.y).auc;
  assert.ok(auc('svm_rbf') > 0.99); assert.ok(auc('boosting') > 0.95); assert.ok(auc('svm_linear') < 0.7);
});

check('weights of the linear SVM give its decision values', () => {
  const rng = mulberry32(9), y = places(50).map((i) => i % 2), rows = y.map((v) => Float64Array.of(normal(rng) * 5 + 30, normal(rng) + v)), m = LEARNERS.svm_linear.fit(rows, y, 0, context(y, { params: { C: [1] } }));
  const sd = [0, 1].map((j) => { const v = rows.map((r) => r[j]), mean = v.reduce((a, b) => a + b, 0) / 50; return { mean, sd: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / 49) }; });
  const z = (r: Float64Array) => sd.reduce((s, q, j) => s + (m.weights![j] * (r[j] - q.mean)) / q.sd, 0), s = m.score(rows), b = s[0] - z(rows[0]);
  rows.forEach((r, i) => near(s[i], z(r) + b, 1e-9));
  assert.deepEqual(m.tuned, { C: 1 }); assert.equal(m.tried, 1);
});

const plain = { rounds: 1, rate: 1, depth: 1, minLeaf: 1, rowShare: 1, columnShare: 1, l2: 0, seed: 1 };
check('boosting: one split by hand', () => {
  // six samples, three in class 1: the start is 0, every derivative is ±1/2 and every curvature 1/4. The cut at 3.5 leaves one
  // class 1 sample of three on the left: −1/2 over 3/4. With an L2 penalty of 1 the same sum is divided by 7/4.
  const rows = [1, 2, 3, 4, 5, 6].map((v) => Float64Array.of(7, v)), y = [0, 1, 0, 1, 1, 0], one = y.map(() => 1), sig = (v: number) => 1 / (1 + Math.exp(-v));
  const at = (o: object) => { const m = boost(sortColumns(rows), y, one, { ...plain, ...o }); return { cut: m.trees[0].cut[0], f: m.trees[0].feature[0], p: boostedProbability(m, rows) }; };
  // gains (sum of g² over h): cut 1.5: 0.25/0.25 + 0.25/1.25 = 1.2; 2.5: 0; 3.5: 2 × 0.25/0.75 = 0.67; 5.5: 1.2. The first of the two best ones is kept
  let m = at({}); assert.deepEqual([m.f, m.cut], [1, 1.5]); near(m.p[0], sig(-2), 1e-12); near(m.p[1], sig(0.5 / 1.25), 1e-12);
  m = at({ minLeaf: 3 }); assert.equal(m.cut, 3.5); near(m.p[0], sig(-0.5 / 0.75), 1e-12); near(m.p[5], sig(0.5 / 0.75), 1e-12);
  m = at({ minLeaf: 3, l2: 1, rate: 0.1 }); near(m.p[0], sig((-0.1 * 0.5) / 1.75), 1e-12);
  m = at({ minLeaf: 4 }); assert.equal(m.f, -1); near(m.p[0], 0.5, 1e-12);
});

check('boosting: each split is the best of all, and weights act as copies', () => {
  const rng = mulberry32(10), y = places(40).map((i) => Number(i % 3 === 0)), rows = y.map((v) => Float64Array.from({ length: 5 }, (_, j) => Math.round(4 * (normal(rng) + (j ? 0 : v))) / 4)), one = y.map(() => 1);
  const m = boost(sortColumns(rows), y, one, { ...plain, minLeaf: 4, l2: 0.5 }), q = y.reduce((a, b) => a + b, 0) / 40, part = (keep: (r: Float64Array) => boolean) => { const at = places(40).filter((i) => keep(rows[i])); return at.length < 4 ? NaN : at.reduce((s, i) => s + y[i] - q, 0) ** 2 / (at.length * q * (1 - q) + 0.5); };
  let best = 0;
  for (let f = 0; f < 5; f++) for (const r of rows) { const s = part((x) => x[f] <= r[f]) + part((x) => x[f] > r[f]); if (s > best) best = s; }
  near(m.gain.reduce((a, b) => a + b, 0), best, 1e-9);
  const o = { ...plain, rounds: 20, depth: 3, rate: 0.3, l2: 1 }, at = y.flatMap((v, i) => (v ? [i, i] : [i])), weight = y.map((v) => (v ? 2 : 1));
  const a = boostedProbability(boost(sortColumns(rows), y, weight, o), rows), b = boostedProbability(boost(sortColumns(at.map((i) => rows[i])), at.map((i) => y[i]), at.map(() => 1), o), rows);
  a.forEach((v, i) => near(v, b[i], 1e-9));
});

check('boosting draws whole subjects', () => {
  // one subject of two per tree: a leaf can never mix them, so with one round the other subject keeps the prediction of a leaf it did not shape
  const rows = [1, 1, 2, 2].map((v) => Float64Array.of(v)), y = [0, 1, 1, 1], o = { ...plain, rounds: 30, rowShare: 0.5 };
  const m = boost(sortColumns(rows), y, y.map(() => 1), o, [[0, 1], [2, 3]]);
  assert.ok(m.trees.every((t) => t.feature[0] === -1));
});

check('all models: the same seed gives the same answer, and the shape is that of the contract', () => {
  const y = train.y, rows = train.rows.map((r, i) => Float64Array.of(...r, 20 + (i * 7) % 40, i % 2, 5)); // age, a category, a constant
  for (const classWeight of ['none', 'balanced'] as const) for (const [id, L] of Object.entries(LEARNERS)) {
    const [a, b] = [0, 1].map(() => L.fit(rows, y, P, context(y, { classWeight })));
    assert.equal(L.id, id);
    assert.deepEqual(a.score(rows), b.score(rows)); assert.deepEqual(a.innerScore, b.innerScore);
    assert.ok(a.score(rows).every(Number.isFinite)); assert.ok(a.innerScore.every(Number.isFinite), id);
    assert.ok(a.columns.includes(P) && a.columns.includes(P + 1) && !a.columns.includes(P + 2), id);
    for (const w of [a.weights, a.native]) if (w) assert.equal(w.length, a.columns.length);
    assert.equal(Boolean(a.weights), ['lasso', 'enet', 'ridge', 'svm_linear'].includes(id));
    assert.ok(a.tried <= 30, id);
    assert.ok(aucDeLong(a.score(rows), y).auc > 0.7, `${id}: higher means class 1, ${aucDeLong(a.score(rows), y).auc}`);
    if (a.scale !== 'decision') assert.ok(a.score(rows).every((v) => v >= 0 && v <= 1));
  }
});

check('no inner model sees the samples it scores, neither for the screen nor for the scale', () => {
  const inner = context(train.y).inner, out = inner[0].test, changed = train.rows.map((r, i) => (i === out[0] ? r.map((v, j) => (j === P - 1 ? 0.9 : v / 10)) : r));
  for (const [id, L] of Object.entries(LEARNERS)) {
    if (id === 'forest') continue; // out-of-bag votes instead of inner folds
    const params = ({ lasso: { lambda: [0.05] }, enet: { lambda: [0.05] }, ridge: { lambda: [0.05] }, svm_linear: { C: [1] }, svm_rbf: { C: [1], gamma: [0.01] }, boosting: { depth: [2], rounds: [30] } } as Record<string, Params>)[id], [a, b] = [train.rows, changed].map((rows) => L.fit(rows, train.y, P, context(train.y, { params })).innerScore);
    for (const i of out.slice(1)) assert.equal(a[i], b[i], id);
    assert.notEqual(a[out[0]], b[out[0]], id);
  }
});

check('the screen: abundance and prevalence for taxa only, decided on the rows given', () => {
  const rows = [[0.5, 0, 0.0005, 40, 1], [0.4, 0.002, 0, 50, 1], [0.3, 0, 0, 60, 1], [0.2, 0, 0, 45, 1]].map((r) => Float64Array.from(r)), y = [0, 1, 0, 1];
  assert.deepEqual(screen(rows, y, 3, prep), [0, 1, 3]);
  assert.deepEqual(screen(rows, y, 3, { ...prep, minPrevalence: 0.5 }), [0, 3]);
  assert.deepEqual(screen(rows, y, 3, { ...prep, minMax: 0 }), [0, 1, 2, 3]);
  assert.throws(() => screen(rows.map((r) => r.slice(1, 3).map((v) => v / 10)), y, 2, prep), /No feature is left/);
  assert.throws(() => screen(rows, [1, 1, 1, 1], 3, prep), /one group only/);
});

check('an SVM refuses a table that would fill the memory, before it starts', () => {
  const y = places(5001).map((i) => i % 2), rows = y.map((v) => Float64Array.of(v));
  assert.throws(() => LEARNERS.svm_rbf.fit(rows, y, 0, context(y)), /5,001 training samples are too many/);
});

check('tuning: the simplest of equal settings wins, folds with one class are not ranked', () => {
  const y = [0, 1, 0, 1, 0, 0], inner = [{ train: [2, 3, 4, 5], test: [0, 1] }, { train: [0, 1, 4, 5], test: [2, 3] }, { train: [0, 1, 2, 3], test: [4, 5] }];
  const t = tune(6, y, inner, 3, (f) => [[0, 0], [0, 1], [5, 9]].map((s) => s.slice(0, f.test.length)));
  assert.equal(t.best, 1); assert.deepEqual(t.mean, [0.5, 1, 1]); assert.deepEqual(t.innerScore, [0, 1, 0, 1, 0, 1]);
  assert.throws(() => tune(6, y, inner.slice(2), 3, () => [[0, 0], [0, 0], [0, 0]]), /Too few independent/);
});

check('a taxon found in exactly the chosen share of the samples stays', () => {
  // 0.55 * 100 is 55.00000000000001 in floating point, so a count cannot be compared with share times samples
  const rows = places(100).map((i) => Float64Array.from([Number(i < 55), Number(i < 54), 1]));
  assert.deepEqual(prevalent(rows, 3, { ...prep, minPrevalence: 0.55 }), [0, 2]);
});
