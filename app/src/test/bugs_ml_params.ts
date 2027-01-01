// The parameters that a user can set: what is missing keeps the default, one value is fixed, several are searched in the inner folds.
// The comparison with glmnet, e1071 and scikit-learn at other values than the defaults is in validation/model_parameters.
import assert from 'node:assert/strict';
import { aucDeLong, enetLogistic, enetPath, lambdaPath, makeFolds, prCurve, type ENFit } from '../lib/methods/ml';
import { crossStudyML, type CrossData } from '../lib/ml/crossStudy';
import { evaluate, evaluationTables, judge, manifest } from '../lib/ml/evaluate';
import { LEARNERS } from '../lib/ml/learners';
import { logistic } from '../lib/ml/learners/logistic';
import { chosenValues, checkParams, combine, PARAMS, searchText, settingsOf, stopsOf } from '../lib/ml/params';
import { makePlan } from '../lib/ml/plan';
import type { FitContext, Fitted, Inner, ModelId, ModelRun, Params } from '../lib/ml/types';
import { mulberry32, randNormal } from '../lib/stats/stats';

const check = async (name: string, f: () => void | Promise<void>) => { await f(); console.log(`ok  ${name}`); };
const places = (n: number) => Array.from({ length: n }, (_, i) => i), IDS = Object.keys(LEARNERS) as ModelId[], P = 15;
function table(n: number, seed: number) {
  const rng = mulberry32(seed), y = places(n).map((i) => Number(i % 5 < 2));
  return { y, rows: y.map((v) => { const r = Float64Array.from({ length: P }, (_, j) => (rng() < 0.3 ? 0 : Math.exp(randNormal(rng) + (j < 3 ? 0.9 * v : 0)))), s = r.reduce((a, b) => a + b, 0); return r.map((x) => x / s); }) };
}
const train = table(90, 1), test = table(40, 2);
const inner: Inner[] = (() => { const f = makeFolds(train.y, 4, mulberry32(7)); return places(4).map((q) => ({ train: places(90).filter((i) => f[i] !== q), test: places(90).filter((i) => f[i] === q) })); })();
const fit = (id: ModelId, params?: Params, o: Partial<FitContext> = {}): Fitted => LEARNERS[id].fit(train.rows, train.y, P, { inner, prep: { norm: 'log.std', minMax: 0.001, minPrevalence: 0, top: 0 }, seed: 7, classWeight: 'none', params, ...o });
const same = (a: Fitted, b: Fitted, what: string) => { assert.deepEqual(a.score(test.rows), b.score(test.rows), what); assert.deepEqual(a.weights, b.weights, what); };

await check('the values that the automatic search chose, given as fixed values, give the same model to the last bit', () => {
  for (const classWeight of ['none', 'balanced'] as const) for (const id of IDS) {
    const auto = fit(id, undefined, { classWeight }), { gamma: _, ...rest } = auto.tuned;
    const own: Record<string, string[]> = { lasso: ['lambda'], enet: ['lambda', 'alpha'], ridge: ['lambda'] }, keys = own[id] ?? Object.keys(rest), fixed = Object.fromEntries(keys.map((k) => [k, [auto.tuned[k]]]));
    const again = fit(id, fixed, { classWeight });
    same(auto, again, id); assert.equal(again.tried, 1); assert.deepEqual(again.searched, {}, id);
    if (id === 'svm_rbf') same(auto, fit(id, { C: [auto.tuned.C], gamma: [auto.tuned.gamma] }, { classWeight }), 'gamma as a plain number');
    same(auto, fit(id, {}, { classWeight }), id);
  }
});

await check('a list is searched in the inner folds: the winner has the best mean AUROC, and equals the fixed value', () => {
  const lists: Record<ModelId, Params> = { lasso: { lambda: [0.01, 0.2, 0.05] }, enet: { alpha: [0.9, 0.1], lambda: [0.2, 0.02] }, ridge: { lambda: [5, 0.01] }, forest: { trees: [30, 90], mtry: [2, 8], minLeaf: [1, 9] }, svm_linear: { C: [3, 0.001] }, svm_rbf: { C: [0.5, 5], gamma: [0.3, 0.01] }, boosting: { rate: [0.3, 0.05], depth: [4, 1], rounds: [5, 40], minLeaf: [3, 12], rowShare: [0.5, 1], columnShare: [1, 0.3], l2: [0, 5] } };
  for (const id of IDS) {
    const params = lists[id], f = fit(id, params), keys = Object.keys(params), all = combine(keys.map((k) => params[k]));
    assert.equal(f.tried, all.length, id); assert.equal(settingsOf(id, params), all.length, id);
    for (const k of keys) { assert.deepEqual([...f.searched[k]].sort((a, b) => a - b), [...params[k]].sort((a, b) => a - b)); assert.ok(params[k].includes(f.tuned[k]), `${id} ${k}`); }
    same(f, fit(id, Object.fromEntries(keys.map((k) => [k, [f.tuned[k]]]))), id);
    if (id === 'boosting' || id === 'forest') continue;
    const mean = (x: Fitted) => inner.reduce((s, q) => s + aucDeLong(q.test.map((i) => x.innerScore[i]), q.test.map((i) => train.y[i])).auc, 0) / 4, best = mean(f);
    for (const v of all) assert.ok(mean(fit(id, Object.fromEntries(keys.map((k, i) => [k, [v[i]]])))) <= best + 1e-9, `${id} ${v}`);
  }
});

await check('the size of the forest: no more taxa per split than there are, and no split in a group of the largest leaf', () => {
  const a = fit('forest', { trees: [40], minLeaf: [20], mtry: [500] });
  assert.deepEqual(a.tuned, { trees: 40, mtry: P, minLeaf: 20 }); // never more than there are
  assert.equal(new Set(fit('forest', { trees: [40], minLeaf: [90] }).score(test.rows)).size, 1); // no tree is split at all
  assert.equal(fit('forest', { trees: [30, 60] }, { classWeight: 'balanced' }).tried, 2);
});

await check('the number of penalties, the largest number of trees and early stopping', () => {
  const f = fit('lasso', { penalties: [60] });
  assert.equal(f.tried, 60); assert.equal(f.searched.lambda.length, 60); assert.ok(Math.abs(f.searched.lambda[59] / f.searched.lambda[0] - 1e-4) < 1e-12);
  assert.deepEqual(stopsOf({ maxRounds: [60] }), [10, 20, 30, 50, 60]); assert.deepEqual(stopsOf({ maxRounds: [450] }).slice(-3), [300, 400, 450]); assert.deepEqual(stopsOf({ maxRounds: [300] }), stopsOf()); assert.deepEqual(stopsOf({ rounds: [7] }), [7]);
  same(fit('boosting', { maxRounds: [300] }), fit('boosting'), 'the usual limit');
  assert.equal(fit('boosting', { maxRounds: [60], depth: [1] }).tried, 5);
});

await check('settings can be chosen by the average precision', () => {
  const params = { lambda: [0.2, 0.1, 0.03, 0.01, 0.003] }, mean = (x: Fitted) => inner.reduce((s, q) => s + prCurve(q.test.map((i) => x.innerScore[i]), q.test.map((i) => train.y[i])).ap, 0) / 4;
  const best = mean(fit('lasso', params, { tuneBy: 'ap' }));
  for (const l of params.lambda) assert.ok(mean(fit('lasso', { lambda: [l] })) <= best + 1e-9);
});

await check('the path ends where 99.9% of the deviance is explained, and the last model stands for the rest', () => {
  const rng = mulberry32(3), y = places(40).map((i) => i % 2), X = y.map((v) => Float64Array.of(6 * v - 3 + 0.1 * randNormal(rng), randNormal(rng))), path = lambdaPath(X, y, 1, 30), fits = enetPath(path, logistic(X, y, 1), X, y);
  const explained = (f: ENFit) => 1 + X.reduce((s, x, i) => { const t = (2 * y[i] - 1) * (f.b0 + x[0] * f.beta[0] + x[1] * f.beta[1]); return s - Math.log1p(Math.exp(-t)); }, 0) / (40 * Math.log(2));
  assert.ok(fits.length >= 5 && fits.length < 30); assert.ok(explained(fits[fits.length - 1]) > 0.999); assert.ok(explained(fits[fits.length - 2]) <= 0.999);
  let f: ENFit | undefined;
  fits.forEach((g, k) => { f = enetLogistic(X, y, path[k], 1, f); g.beta.forEach((v, j) => assert.ok(Math.abs(v - f!.beta[j]) < 1e-6)); }); // up to there nothing changes
  const noisy = y.map(() => Float64Array.of(randNormal(rng), randNormal(rng)));
  assert.equal(enetPath(lambdaPath(noisy, y, 1, 30), logistic(noisy, y, 1), noisy, y).length, 30);
});

await check('values that do not fit are refused with the name of the parameter', () => {
  const says = (id: ModelId, p: Params, what: RegExp) => { assert.match(checkParams(id, p), what); assert.throws(() => fit(id, p), { message: checkParams(id, p) }); };
  says('lasso', { lambda: [-1] }, /^Penalty \(lambda\): -1 is outside the range from 0\.000001 to 10000/); says('lasso', { alpha: [0.5] }, /no parameter called alpha/); says('enet', { alpha: [1] }, /Mix of LASSO and ridge \(alpha\): 1 is outside/);
  says('forest', { trees: [99.5] }, /Number of trees: 99\.5 is not a whole number/); says('svm_linear', { C: [NaN] }, /Cost \(C\): every value must be a number/); says('svm_rbf', { C: [] }, /at least one number/);
  says('svm_rbf', { gamma: [0.1], gammaScale: [1] }, /Set either .*relative.* or .*absolute.*, not both|Set either .*absolute.* or .*relative.*, not both/); says('boosting', { maxRounds: [100, 200] }, /Largest number of trees: enter one number/); says('boosting', { maxRounds: [100], rounds: [50] }, /not both/);
  says('boosting', { depth: [1, 2, 3, 4, 5], rate: [0.01, 0.1, 0.3, 1], rounds: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 200] }, /220 combinations\. At most 200/);
  assert.equal(checkParams('ridge', undefined), '');
});

await check('the table of parameters is complete, and every suggestion can be used', () => {
  for (const id of IDS) {
    assert.ok(settingsOf(id) <= 30, id); assert.equal(fit(id).tried, settingsOf(id), id); assert.equal(LEARNERS[id].search(), searchText(id));
    for (const p of PARAMS[id]) { assert.equal(checkParams(id, { [p.id]: p.suggest }), '', `${id} ${p.id}`); assert.ok(/\.$/.test(p.what) && p.auto.length, p.id); assert.ok(!/undefined|NaN/.test(searchText(id, { [p.id]: p.suggest }))); }
    assert.ok(Object.keys(fit(id).searched).every((k) => PARAMS[id].some((p) => p.id === k)), id);
  }
  assert.equal(searchText('svm_rbf', { C: [1], gammaScale: [1] }), '1 setting, no search: C of 1, with gamma of 1 times 1/(number of features × variance)');
  assert.equal(searchText('forest', { trees: [1000], mtry: [5, 10] }), '2 settings: 1000 trees, 5 or 10 features tried at each split, trees grown until their leaves are pure');
});

const run = (tuned: Record<string, number>[], searched: Params): ModelRun => ({ id: 'svm_linear', name: '', scale: 'decision', score: [], prob: [], calibrated: 'platt', call: [], fitMs: 0, predictMs: 0, error: '', folds: tuned.map((t, split) => ({ repeat: 0, split, features: [], tuned: t, searched, threshold: 0.5 })) });
await check('chosen values: how often, and a hint at the edge of a list', () => {
  const [c] = chosenValues(run([{ C: 1 }, { C: 1 }, { C: 0.1 }], { C: [0.01, 0.1, 1] }));
  assert.deepEqual([c.id, c.searched, c.values], ['C', true, [{ value: 0.1, folds: 1 }, { value: 1, folds: 2 }]]); assert.equal(c.hint, 'In 2 of 3 training sets the largest value searched (1) was chosen. Larger values may do better: try some.');
  assert.match(chosenValues(run([{ C: 0.01 }], { C: [0.01, 1] }))[0].hint, /smallest value searched \(0\.01\).*Smaller values/); assert.equal(chosenValues(run([{ C: 0.1 }], { C: [0.01, 0.1, 1] }))[0].hint, '');
  assert.deepEqual(chosenValues(run([{ C: 2 }], {}))[0], { id: 'C', label: 'Cost (C)', searched: false, values: [{ value: 2, folds: 1 }], hint: '' });
  const at = { ...run([{ minLeaf: 1, depth: 3 }], { minLeaf: [5, 1], depth: [1, 2, 3] }), id: 'boosting' as const }, v = chosenValues(at);
  assert.equal(v.find((x) => x.id === 'minLeaf')!.hint, ''); assert.match(v.find((x) => x.id === 'depth')!.hint, /Larger/); // 1 is the smallest leaf there is
  const first = { ...run([{ lambda: 0.3, alpha: 1 }], { lambda: [0.3, 0.2, 0.1] }), id: 'lasso' as const };
  assert.equal(chosenValues(first)[0].hint, ''); assert.match(chosenValues(first, { lambda: [0.1, 0.2, 0.3] })[0].hint, /Larger/); // the strongest penalty of the automatic path removes every taxon already
});

const names = places(P).map((j) => `t${j}`), samples = train.y.map((_, i) => `s${i}`), design = { rows: train.rows, names, taxa: P }, plan = makePlan(train.y, { scheme: 'kfold', folds: 3, repeats: 1, innerFolds: 3, seed: 1 });
await check('a comparison passes the parameters on, and the files say what was searched and chosen', async () => {
  const params = { ridge: { lambda: [0.1, 1] }, svm_linear: { C: [0.01] }, forest: { trees: [20] } }, models = [LEARNERS.ridge, LEARNERS.svm_linear, LEARNERS.forest], o = { params, draws: 20, choose: true, tuneBy: 'ap' as const };
  const e = await evaluate(design, train.y, samples, plan, models, o), t = evaluationTables(e, ['a', 'b']).settings;
  assert.ok(e.runs.every((r) => !r.error)); assert.ok(e.runs[1].folds.every((f) => f.tuned.C === 0.01)); assert.ok(e.runs[2].folds.every((f) => f.tuned.trees === 20));
  const column = (setting: string, model = 'Ridge') => t.rows.filter((r) => r[0] === model && r[3] === setting).map((r) => r[5]);
  assert.deepEqual(column('lambda'), ['1, 0.1', '1, 0.1', '1, 0.1']); assert.deepEqual(column('C', 'Linear SVM'), new Array(3).fill('not searched')); assert.equal(column('mean average precision of the inner folds').length, 3);
  for (const p of e.chosen!.picks) { const f = e.runs.map((r) => r.folds[p.split].innerAp!); assert.equal(p.inner[p.id], Math.max(...f)); }
  const m = JSON.parse(JSON.stringify(manifest(e, models, o, { software: '', groups: ['a', 'b'], selection: {}, evaluations: 3 })));
  assert.deepEqual(m.models[0].parameters, { lambda: { searched: [0.1, 1] }, penalties: 'automatic' }); assert.deepEqual(m.models[1].parameters, { C: { fixed: 0.01 } }); assert.equal(m.models[0].settingsCompared, 2); assert.equal(m.models[0].chosen.length, 3);
  assert.equal(m.choicesOfParametersEvaluatedOnTheseSamples, 3); assert.equal(m.settingsChosenBy, 'average precision of the inner folds');
  const wrong = await evaluate(design, train.y, samples, plan, [LEARNERS.ridge], { params: { ridge: { lambda: [0] } } }); assert.match(wrong.runs[0].error, /^Penalty/);
});

await check('calibration and a fixed cut', async () => {
  const votes: Fitted = { score: () => [], scale: 'votes', innerScore: train.y.map((v, i) => 0.3 + 0.4 * v + (i % 3) / 10), columns: [], tuned: {}, tried: 1, searched: {} }, o = { classWeight: 'none' as const, threshold: 'half' as const, calibration: 'auto' as const };
  assert.equal(judge(votes, [0.5, 0.4], train.y, o).calibrated, 'platt');
  assert.deepEqual(judge(votes, [0.5, 0.4], train.y, { ...o, calibration: 'own' }), { prob: [0.5, 0.4], call: [1, 0], threshold: 0.5, calibrated: 'model' });
  assert.deepEqual(judge(votes, [0.5, 0.4], train.y, { ...o, calibration: 'own', threshold: 0.3 }).call, [1, 1]); assert.throws(() => judge(votes, [0.5], train.y, { ...o, threshold: 1 }), /between 0 and 1/);
  assert.equal(judge({ ...votes, scale: 'decision' }, [0.5], train.y, { ...o, calibration: 'own' }).calibrated, 'platt'); // a distance is never a probability
  const e = await evaluate(design, train.y, samples, plan, [LEARNERS.ridge], { calibration: 'platt', draws: 20 }); assert.equal(e.runs[0].calibrated, 'platt');
});

await check('prediction across studies takes the same parameters and shared settings', async () => {
  const study = (k: number) => { const t = table(40, 20 + k); return { name: `S${k}`, a: 'c', b: 'd', samples: t.y.map((_, i) => `${k} ${i}`), y: t.y, rows: t.rows, row: names.map(() => 'measured' as const), subjects: t.y.map((_, i) => `${k} ${i}`), subjectField: '', repeated: false }; };
  const d: CrossData = { rank: 'Genus', taxa: names, studies: [1, 2, 3].map(study), overlaps: [] }, go = (o: object) => crossStudyML(d, [LEARNERS.svm_linear, LEARNERS.svm_rbf], { draws: 20, repeats: 1, ...o });
  const a = await go({ params: { svm_linear: { C: [0.02] }, svm_rbf: { C: [1], gammaScale: [0.5, 2] } }, top: 6, tuneBy: 'ap', shuffles: 3 });
  assert.ok(a.cells.every((c) => !c.error && c.runs.every((r) => !r.error && r.folds.every((f) => f.features.length === 6 && (r.id === 'svm_rbf' ? [0.5, 2].includes(f.tuned.gammaScale) : f.tuned.C === 0.02)))));
  assert.equal(a.options.params!.svm_linear!.C[0], 0.02); assert.ok(a.cells.filter((c) => c.scheme === 'loso').every((c) => c.runs[1].folds[0].permutation!.length === 6));
});
