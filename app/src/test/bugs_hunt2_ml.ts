// Bugs of the machine learning page found in the second search, on made-up tables. Each check failed before its repair.
import { strict as assert } from 'node:assert';
import { knownRule, START } from '../features/compare/ml/agreement';
import { fitSeconds } from '../features/compare/ml/choices';
import { workload } from '../features/compare/ml/setup';
import { noteModels } from '../lib/io/figureModels';
import { figureRefs } from '../lib/io/methods';
import { mlScripts } from '../lib/io/mlScripts';
import { codaGlmnet } from '../lib/methods/balances';
import { enetLogistic, enetPath, foldShift, lambdaPath, withinFolds } from '../lib/methods/ml';
import { CROSS_DEFAULTS, crossStudyML, type CrossData } from '../lib/ml/crossStudy';
import { DEFAULT_OPTIONS, evaluate, svmRemarks } from '../lib/ml/evaluate';
import { LEARNERS } from '../lib/ml/learners';
import { logistic } from '../lib/ml/learners/logistic';
import { makePlan } from '../lib/ml/plan';
import { screenPredictors } from '../lib/ml/screen';
import type { Dataset } from '../lib/core/types';
import { mulberry32 } from '../lib/stats/stats';

const normal = (r: () => number) => Math.sqrt(-2 * Math.log(r() || 1e-12)) * Math.cos(2 * Math.PI * r());
/** standardised columns; the first five differ between the groups by `effect` */
function table(n: number, p: number, effect: number, seed: number) {
  const r = mulberry32(seed), y = Array.from({ length: n }, (_, i) => i % 2), raw = y.map((v) => Array.from({ length: p }, (_, j) => normal(r) + (j < 5 ? v * effect : 0)));
  const mean = raw[0].map((_, j) => raw.reduce((s, x) => s + x[j], 0) / n), sd = mean.map((m, j) => Math.sqrt(raw.reduce((s, x) => s + (x[j] - m) ** 2, 0) / n));
  return { y, X: raw.map((x) => Float64Array.from(x, (v, j) => (v - mean[j]) / sd[j])) };
}
const check = async (name: string, f: () => void | Promise<void>) => { try { await f(); } catch (e) { (e as Error).message = `${name}: ${(e as Error).message}`; throw e; } };

await check('every fit of a path meets the optimum conditions of the penalised likelihood, also where the groups can nearly be separated', () => {
  for (const [n, p, effect] of [[60, 20, 0.5], [60, 90, 0.5], [80, 60, 3], [150, 60, 1]]) for (const alpha of [1, 0.5, 0]) {
    const { X, y } = table(n, p, effect, n + p), path = lambdaPath(X, y, alpha, 30), fits = enetPath(path, logistic(X, y, alpha), X, y);
    const largest = path[0] * Math.max(alpha, 1e-3);
    for (const [k, { b0, beta }] of fits.entries()) {
      const rest = y.map((v, i) => v - 1 / (1 + Math.exp(-(b0 + X[i].reduce((s, x, j) => s + x * beta[j], 0))))), where = `${n} × ${p}, alpha ${alpha}, fit ${k + 1}`;
      assert.ok(Math.abs(rest.reduce((a, b) => a + b, 0) / n) < 1e-8 * Math.max(1, largest), `intercept, ${where}`);
      beta.forEach((b, j) => {
        const g = X.reduce((s, x, i) => s + x[j] * rest[i], 0) / n - path[k] * (1 - alpha) * b, miss = b ? Math.abs(g - Math.sign(b) * path[k] * alpha) : Math.max(0, Math.abs(g) - path[k] * alpha);
        assert.ok(miss < 1e-8 * largest, `taxon ${j + 1} misses by ${miss / largest}, ${where}`);
      });
    }
  }
});

await check('the strongest penalty leaves no weight behind, so it predicts nothing', () => {
  for (let seed = 1; seed <= 60; seed++) for (const alpha of [1, 0.5]) {
    // groups of different size and sums that do not come out even, as in a real training set: rounding then decides at the edge
    const made = table(50, 30, 0.3, seed), at = made.y.flatMap((v, i) => (v || i % 3 ? [i] : [])), y = at.map((i) => made.y[i]), X = at.map((i) => made.X[i].map((v) => v / 1.07)), l = lambdaPath(X, y, alpha, 30)[0];
    for (const f of [enetLogistic(X, y, l, alpha), logistic(X, y, alpha)(l)]) assert.ok(Array.from(f.beta).every((b) => b === 0), `seed ${seed}, alpha ${alpha}`);
    // empty models of folds with the same share of cases give the same probability to the last digit: a tie, not an order
    assert.equal(logistic(X, y, alpha)(l).b0, Math.log(y.filter(Boolean).length / y.filter((v) => !v).length));
  }
});

await check('the log-ratio signature keeps the samples of a subject in one fold', () => {
  // taxa that differ between people, not between groups: only a model that has met the person can predict
  const r = mulberry32(5), people = Array.from({ length: 12 }, (_, i) => ({ y: i % 2, age: 30 + 50 * r(), base: Array.from({ length: 20 }, () => 4 * normal(r)) }));
  const rows = people.flatMap((q, i) => Array.from({ length: 6 }, () => ({ id: `P${i}`, y: q.y, age: q.age, x: q.base.map((b) => Math.exp(b + 0.1 * normal(r))) }))), x = rows.map((v) => v.x), blocks = rows.map((v) => v.id);
  const split = (foldid: number[]) => blocks.some((b, i) => foldid[blocks.indexOf(b)] !== foldid[i]);
  const open = codaGlmnet(x, rows.map((v) => v.y), { nfolds: 5, seed: 1 }), kept = codaGlmnet(x, rows.map((v) => v.y), { nfolds: 5, seed: 1, blocks });
  assert.ok(split(open.foldid) && !split(kept.foldid));
  assert.ok(open.fits['lambda.min'].cvAuc > 0.95 && kept.fits['lambda.min'].cvAuc < 0.75, `${open.fits['lambda.min'].cvAuc} and ${kept.fits['lambda.min'].cvAuc}`);
  const age = codaGlmnet(x, rows.map((v) => v.age), { family: 'gaussian', nfolds: 5, seed: 1, blocks });
  assert.ok(!split(age.foldid) && new Set(age.foldid).size === 5 && age.fits['lambda.min'].cvCor < 0.6);
});

await check('a model whose probabilities shift between the folds is not called worse without a word', async () => {
  // two samples of each group in each fold, always in the right order; the level of the second fold is lower
  assert.equal(withinFolds([[0.5, 0.6, 0.1, 0.2]], [0, 1, 0, 1], [[[0, 1], [2, 3]]]), 1);
  assert.equal(withinFolds([[0.5, 0.5]], [0, 1], [[[0, 1]]]), 0.5);
  // one strong penalty for all training sets, and folds with different shares of cases, which set the level
  const { X, y } = table(70, 8, 1.4, 3), rows = X.map((x) => { const v = x.map((z) => Math.exp(0.5 * z)), s = v.reduce((a, b) => a + b, 0); return v.map((w) => w / s); }), names = Array.from({ length: 8 }, (_, j) => `t${j}`);
  const some = y.map((v, i) => i).filter((i) => i % 2 || i % 3), plan = makePlan(some.map((i) => y[i]), { scheme: 'kfold', folds: 10, repeats: 1, innerFolds: 3, seed: 2 });
  const lasso = { name: 'LASSO', pooled: 0.73, within: 0.83 };
  assert.match(foldShift([lasso]), /^LASSO orders .* \(AUROC 0\.83\) than over all test sets together \(0\.73, as shown\)/);
  assert.match(foldShift([lasso, { name: 'Ridge', pooled: 0.7, within: 0.8 }, { name: 'Elastic net', pooled: 0.79, within: 0.8 }]), /^LASSO and Ridge order .* \(AUROC 0\.83 and 0\.80\)/);
  assert.equal(foldShift([{ ...lasso, within: 0.69, pooled: 0.5 }, { ...lasso, pooled: 0.8 }]), '');
  const e = await evaluate({ rows: some.map((i) => rows[i]), names, taxa: 8 }, some.map((i) => y[i]), some.map((i) => `s${i}`), plan, [LEARNERS.ridge], { draws: 1, params: { ridge: { lambda: [1000] } } });
  assert.match(e.warnings.join(' '), /orders the samples better inside each test set .* Do not read this as a worse model/);
});

await check('an SVM says when it stopped early and when its cost is partly chance', () => {
  const fold = (tuned: Record<string, number>, C = [0.1, 1]) => ({ tuned, searched: { C } }) as never;
  assert.match(svmRemarks('Linear SVM', { id: 'svm_linear', folds: [fold({ C: 1, converged: 0 }), fold({ C: 1 })] }, 30)[0], /largest number of steps in 1 of 2 training sets/);
  assert.match(svmRemarks('Linear SVM', { id: 'svm_linear', folds: [fold({ C: 1 })] }, 5)[0], /5 independent samples/);
  assert.deepEqual([svmRemarks('Linear SVM', { id: 'svm_linear', folds: [fold({ C: 1 })] }, 8), svmRemarks('Linear SVM', { id: 'svm_linear', folds: [fold({ C: 1 }, [1])] }, 5), svmRemarks('LASSO', { id: 'lasso', folds: [fold({})] }, 5)], [[], [], []]);
});

await check('the verb follows the number that is shown', async () => {
  const side = (name: string, seed: number) => { const r = mulberry32(seed), y = Array.from({ length: 24 }, (_, i) => i % 2); return { name, a: 'no', b: 'yes', samples: y.map((_, i) => `${name}${i}`), y, rows: y.map(() => { const v = [r(), r(), r()], s = v[0] + v[1] + v[2]; return Float64Array.from(v, (x) => x / s); }), row: ['measured', 'measured', 'measured'] as const, subjects: y.map((_, i) => `${name}${i}`), subjectField: 'subject', repeated: false }; };
  const data = { taxa: ['a', 'b', 'c'], rank: 'Genus', studies: [side('A', 1), side('B', 2)], overlaps: [{ a: 0, b: 1, kind: 'subject', inA: [0, 1], inB: [0], sure: false }] } as unknown as CrossData;
  const out = await crossStudyML(data, [LEARNERS.ridge], { ...CROSS_DEFAULTS, schemes: ['transfer'], minPrevalence: 0, draws: 1 }), said = (test: number) => out.cells.find((c) => c.test === test)!.warnings.find((w) => w.includes('subject ID'))!;
  assert.match(said(0), /^2 subject IDs of A also occur in B/); assert.match(said(1), /^1 subject ID of B also occurs in A/);
});

await check('a field that is named like a batch says so', () => {
  const samples = Array.from({ length: 40 }, (_, i) => `s${i}`), y = samples.map((_, i) => i % 2), fields = ['batch', 'sequencing_run', 'Study', 'study_day', 'age', 'smoker'];
  const metadata = Object.fromEntries(samples.map((s, i) => [s, { batch: `b${(i >> 1) % 2}`, sequencing_run: String((i >> 2) % 3), Study: 'XY'[(i >> 1) % 2], study_day: String(i), age: String(30 + ((i * 7) % 40)), smoker: ['yes', 'no'][(i >> 2) % 2] }]));
  const screened = screenPredictors({ samples, metaFields: fields, metadata, features: [], counts: [], taxonomy: {} } as unknown as Dataset, samples, y, { outcome: 'group', groups: ['a', 'b'] });
  assert.deepEqual(screened.filter((f) => f.flags.some((g) => g.id === 'study')).map((f) => f.field), ['batch', 'sequencing_run', 'Study']);
});

await check('a rule from a file stays within the limits of its fields', () => {
  assert.ok(knownRule(START));
  for (const part of [{ n: -5 }, { n: 1e9 }, { n: 2.5 }, { percent: 0 }, { percent: 101 }, { frequency: 1.5 }, { fall: -1 }, { fall: 0.6 }]) assert.ok(!knownRule({ ...START, ...part }), JSON.stringify(part));
});

await check('a figure cites the methods of the models that it shows', () => {
  const c = {} as Parameters<typeof figureRefs>[1];
  noteModels('compare', [{ id: 'lasso', calibrated: 'model' }, { id: 'ridge', calibrated: 'model' }]);
  assert.deepEqual(figureRefs('ml_compare_roc', c), ['glmnet']);
  assert.ok(figureRefs('ml_cross_matrix', c).includes('svm'), 'another page is another run');
  noteModels('cross', [{ id: 'forest', calibrated: 'platt' }]); noteModels('sources', [{ id: 'svm_rbf', calibrated: 'platt' }]);
  assert.deepEqual([figureRefs('ml_cross_matrix', c), figureRefs('ml_sources_roc', c)], [['breiman', 'platt'], ['svm', 'smo', 'platt']]);
});

await check('the waiting time follows the size of the table', () => {
  const plan = (n: number) => makePlan(Array.from({ length: n }, (_, i) => i % 2), { scheme: 'kfold', folds: 5, repeats: 3, innerFolds: 5, seed: 1 }), o = { shuffles: 5, innerFolds: 5, params: {} };
  for (const [n, p] of [[60, 12], [60, 200], [150, 60]]) assert.match(workload(plan(n), ['lasso', 'enet', 'ridge', 'forest'], p, o).text, /^less than a minute/, `${n} × ${p}`);
  assert.ok(fitSeconds('lasso', 440, 220) > 20 * fitSeconds('lasso', 100, 50));
});

await check('the scripts read any name, run without a package, and work with one taxon and one test sample', () => {
  const make = (models: Parameters<typeof mlScripts>[0]['models']) => mlScripts({ models, options: DEFAULT_OPTIONS, seed: 1 }), { R, Python } = make(['lasso', 'svm_linear']);
  assert.match(R, /na\.strings = character\(0\)/);
  assert.match(R, /# Needs: R with pROC, glmnet and e1071\./);
  assert.doesNotMatch(R, /library\((randomForest|glmnet|e1071)\)/);
  assert.match(R, /is not installed\. Left out/);
  assert.match(make(['ridge']).R, /# Needs: R with pROC and glmnet\./);
  // a matrix loses a dimension at each of these places without drop = FALSE
  for (const part of ['X[names(y), , drop = FALSE]', 'X[train, common, drop = FALSE]', 'x[fold != f, , drop = FALSE]', 'x[, k, drop = FALSE]']) assert.ok(R.includes(part), part);
  assert.equal(R.match(/matrix\(sapply\(/g)?.length, 2);
  assert.match(Python, /MIXED = dict\(penalty="elasticnet"\) if .* < \(1, 8\) else \{\}/);
});
console.log('bugs_hunt2_ml: ok');
