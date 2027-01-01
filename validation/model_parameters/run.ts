// The parameters that a user can set, at other values than the defaults, through the same function that the pages call (Learner.fit).
// Step 1: made-up tables and the results of MADAME (commands in REPORT.md).
import { mkdirSync, writeFileSync } from 'node:fs';
import { aucDeLong, enetPath, lambdaPath, makeFolds } from '../../app/src/lib/methods/ml';
import { LEARNERS } from '../../app/src/lib/ml/learners';
import { logistic } from '../../app/src/lib/ml/learners/logistic';
import { boost, sortColumns } from '../../app/src/lib/ml/learners/boosting';
import { fitScaler, screen, pick } from '../../app/src/lib/ml/prep';
import type { ModelId, Params } from '../../app/src/lib/ml/types';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';

const out = process.argv[2], range = (n: number) => Array.from({ length: n }, (_, i) => i), prep = { norm: 'log.std' as const, minMax: 0.001, minPrevalence: 0, top: 0 };
mkdirSync(out, { recursive: true });
const save = (f: string, o: unknown) => writeFileSync(`${out}/${f}.json`, JSON.stringify(o, (_, v) => (v instanceof Float64Array ? [...v] : v)));
/** proportions of p taxa, the first five higher in class 1 */
function made(n: number, p: number, effect: number, rare: number, seed: number) {
  const rng = mulberry32(seed), draw = (v: number) => { const r = Float64Array.from({ length: p }, (_, j) => (rng() < 0.3 ? 0 : Math.exp(randNormal(rng) + (j < 5 ? effect * v : 0)))), s = r.reduce((a, b) => a + b, 0); return r.map((x) => x / s); };
  const y = range(n).map((i) => Number(i % rare === 0)), yt = range(1000).map((i) => i % 2);
  return { y, rows: y.map(draw), yt, test: yt.map(draw) };
}
const tables = { overlap: made(200, 40, 0.5, 2, 1), wide: made(70, 150, 0.9, 2, 2), rare: made(240, 30, 0.8, 5, 3) };
const inner = (y: number[]) => { const f = makeFolds(y, 5, mulberry32(4)); return range(5).map((q) => ({ train: range(y.length).filter((i) => f[i] !== q), test: range(y.length).filter((i) => f[i] === q) })); };
const fit = (t: (typeof tables)['wide'], id: ModelId, params: Params, seed = 1) => LEARNERS[id].fit(t.rows, t.y, t.rows[0].length, { inner: inner(t.y), prep, seed, classWeight: 'none', params });

// each parameter at several fixed values, the others at theirs
const FIXED: [ModelId, Params[]][] = [
  ['lasso', [0.15, 0.05, 0.02, 0.005].map((l) => ({ lambda: [l] }))], ['ridge', [30, 1, 0.1, 0.01].map((l) => ({ lambda: [l] }))],
  ['enet', [0.05, 0.25, 0.75, 0.95].flatMap((a) => [0.05, 0.02].map((l) => ({ alpha: [a], lambda: [l] })))],
  ['svm_linear', [0.00002, 0.003, 0.3, 10].map((c) => ({ C: [c] }))], ['svm_rbf', [0.05, 2, 200].flatMap((c): Params[] => [{ C: [c], gammaScale: [0.02] }, { C: [c], gammaScale: [3] }, { C: [c], gamma: [0.002] }, { C: [c], gamma: [0.1] }])],
  ['boosting', ([{ rate: [0.02] }, { rate: [0.5] }, { minLeaf: [1] }, { minLeaf: [25] }, { l2: [0] }, { l2: [30] }, { depth: [5] }, { depth: [5], minLeaf: [15], l2: [4] }, { rounds: [400] }] as Params[]).map((p) => ({ rounds: [60], depth: [1], rowShare: [1], columnShare: [1], ...p }))],
];
const SEARCH: [ModelId, Params][] = [['lasso', { lambda: [0.3, 0.1, 0.05, 0.02, 0.01] }], ['lasso', { penalties: [60] }], ['enet', { alpha: [0.1, 0.4, 0.7, 0.95], lambda: [0.3, 0.1, 0.03, 0.01] }], ['ridge', { lambda: [100, 10, 1, 0.1, 0.01] }],
  ['svm_linear', { C: [0.0003, 0.003, 0.03, 0.3, 3] }], ['svm_rbf', { C: [0.3, 3, 30], gamma: [0.0005, 0.005, 0.05] }], ['svm_rbf', { C: [1, 10], gammaScale: [0.1, 1, 10] }]];
save('tables', Object.fromEntries(Object.entries(tables).map(([name, t]) => {
  const s = fitScaler(t.rows, t.y, t.rows[0].length, prep), columns = screen(t.rows, t.y, t.rows[0].length, prep);
  const folds = inner(t.y).map((f) => { const tr = f.train.map((i) => t.rows[i]), y = f.train.map((i) => t.y[i]), k = fitScaler(tr, y, tr[0].length, prep); return { X: k.apply(tr), y, Xt: k.apply(f.test.map((i) => t.rows[i])), yt: f.test.map((i) => t.y[i]) }; });
  return [name, { X: s.apply(t.rows), Xt: s.apply(t.test), y: t.y, yt: t.yt, raw: pick(t.rows, columns), rawt: pick(t.test, columns), folds }];
})));
save('fixed', Object.entries(tables).flatMap(([table, t]) => FIXED.flatMap(([id, all]) => all.map((params) => { const f = fit(t, id, params); return { table, id, params, tried: f.tried, score: f.score(t.test), weights: f.weights }; }))));
save('search', Object.entries(tables).flatMap(([table, t]) => SEARCH.map(([id, params]) => { const f = fit(t, id, params); return { table, id, params, tried: f.tried, tuned: f.tuned, path: f.searched.lambda, score: f.score(t.test) }; })));
// where the path of penalties ends because 99.9% of the deviance is explained
save('ends', Object.entries({ ...tables, separable: made(60, 120, 2.5, 2, 5) }).flatMap(([table, t]) => [1, 0.5].map((alpha) => {
  const X = fitScaler(t.rows, t.y, t.rows[0].length, prep).apply(t.rows), lambda = lambdaPath(X, t.y, alpha, 60, 1e-4);
  return { table, alpha, lambda, X: table === 'separable' ? X : null, y: t.y, fits: enetPath(lambda, logistic(X, t.y, alpha), X, t.y).length };
})));
// every split of deep trees, and the random parts of samples and features: the reference draws the same ones
save('trees', Object.entries(tables).flatMap(([table, t]) => [{ depth: 5, minLeaf: 5, l2: 1 }, { depth: 5, minLeaf: 15, l2: 4 }, { depth: 8, minLeaf: 1, l2: 0.5 }].map((o) => {
  const full = { rounds: 60, rate: 0.1, rowShare: 1, columnShare: 1, seed: 1, ...o }, X = pick(t.rows, screen(t.rows, t.y, t.rows[0].length, prep));
  return { table, ...full, trees: boost(sortColumns(X), t.y, t.y.map(() => 1), full).trees };
})));
save('shares', Object.entries(tables).flatMap(([table, t]) => ([[0.3, 1], [0.6, 1], [1, 0.3], [0.5, 0.7]] as const).map(([a, b]) => { const params = { rounds: [60], depth: [1], l2: [0], rowShare: [a], columnShare: [b] }; return { table, params, score: fit(t, 'boosting', params).score(t.test) }; })));
// the forest: the programs draw other numbers, so the AUROC of new samples is compared over 20 seeds
const RANDOM: [ModelId, Params][] = [['forest', { trees: [50] }], ['forest', { trees: [1000] }], ['forest', { trees: [300], mtry: [1] }], ['forest', { trees: [300], mtry: [20] }], ['forest', { trees: [300], minLeaf: [10] }], ['forest', { trees: [300], minLeaf: [40] }]];
save('random', Object.entries(tables).flatMap(([table, t]) => RANDOM.map(([id, params]) => ({ table, id, params, auroc: range(20).map((seed) => aucDeLong(fit(t, id, params, seed).score(t.test), t.yt).auc) }))));
console.log('MADAME done');
