// What the pages "Compare models" and "Biomarkers" say and draw: curves, groups of predictions, sentences, the sets of a rule, and the
// files for the R and Python scripts. Small tables whose answers can be worked out by hand.
import assert from 'node:assert/strict';
import { calibrationGroups, callsAt, confusion, meanPr, meanRoc } from '../features/compare/ml/curves';
import { measureFor, modelSets, percentile, ruleText } from '../features/compare/ml/agreement';
import { addedText, between, schemeText, verdict } from '../features/compare/ml/sentences';
import { measuredText, optionsOf, START, workload } from '../features/compare/ml/setup';
import { changedText, choiceKey, effort, fitsOf, noteTried, numbersOf, paramsOf, parametersText, readParams, SHARED, startText, triedOn, triedText, usable, withChoice, type Typed } from '../features/compare/ml/choices';
import { secondsFor } from '../features/compare/ml/CrossText';
import { CROSS_DEFAULTS } from '../lib/ml/crossStudy';
import { checkParams, PARAMS } from '../lib/ml/params';
import { fitted } from '../lib/io/sessionParts';
import { mlScripts, mlScriptTables, ML_FILES } from '../lib/io/mlScripts';
import { aucDeLong, prCurve } from '../lib/methods/ml';
import { DEFAULT_OPTIONS, evaluate } from '../lib/ml/evaluate';
import { LEARNERS } from '../lib/ml/learners';
import { makePlan } from '../lib/ml/plan';
import type { Difference, Estimate, Evaluation, FoldFit, ModelRun } from '../lib/ml/types';
import { mulberry32 } from '../lib/stats/stats';

const check = async (name: string, f: () => void | Promise<void>) => { await f(); console.log(`ok  ${name}`); };
const near = (a: number, b: number, what = '') => assert.ok(Math.abs(a - b) < 1e-9, `${what} ${a} is not ${b}`);
const area = (p: [number, number][]) => p.slice(1).reduce((s, [x, y], i) => s + ((x - p[i][0]) * (y + p[i][1])) / 2, 0);

await check('the area of the drawn curves is the mean AUROC and the mean average precision, also with ties', () => {
  const rng = mulberry32(4), y = Array.from({ length: 40 }, (_, i) => Number(i % 3 === 0)), prob = [1, 2, 3].map(() => y.map((v) => Math.round(10 * (0.5 * rng() + 0.3 * v)) / 10));
  near(area(meanRoc(prob, y)), prob.reduce((s, p) => s + aucDeLong(p, y).auc, 0) / 3, 'ROC');
  near(area(meanPr(prob, y)), prob.reduce((s, p) => s + prCurve(p, y).ap, 0) / 3, 'precision and recall');
  assert.deepEqual(meanRoc([[0.1, 0.9]], [0, 1]), [[0, 0], [0, 1], [1, 1]]);
});

await check('calibration groups: few in small data, every sample once, equal predictions together', () => {
  const pred = Array.from({ length: 50 }, (_, i) => i / 50), y = pred.map((p) => Number(p >= 0.5)), two = calibrationGroups(pred, y);
  assert.deepEqual(two.map((g) => [g.n, g.rate]), [[25, 0], [25, 1]]);
  assert.equal(calibrationGroups(Array.from({ length: 1000 }, (_, i) => i / 1000), Array(1000).fill(1)).length, 10);
  const tied = calibrationGroups(pred.map((p) => (p < 0.8 ? 0.3 : 0.9)), y);
  assert.deepEqual(tied.map((g) => g.n), [40, 10]);
});

await check('right and wrong calls are means over the repeats', () => {
  assert.deepEqual(confusion([[0, 1, 1, 1], [0, 0, 1, 0]], [0, 0, 1, 1]), [[1.5, 0.5], [0.5, 1.5]]);
  assert.deepEqual(callsAt([[0.2, 0.5, 0.7]], 0.5), [[0, 1, 1]]);
});

const est = (value: number): Estimate => ({ value, ci: [value - 0.05, value + 0.05], repeats: [value] });
const named = (ids: string[]) => ids.map((id) => ({ id, name: id.toUpperCase() })), metricsOf = (v: Record<string, number>, metric = 'auroc') => Object.fromEntries(Object.entries(v).map(([id, x]) => [id, { [metric]: est(x) }])) as unknown as Evaluation['metrics'];
const diff = (a: string, b: string, value: number, ci: [number, number], metric: Difference['metric'] = 'auroc'): Difference => ({ a, b, value, ci, metric });
await check('no model is called better while the interval of a difference includes 0', () => {
  const m = metricsOf({ x: 0.8, z: 0.82, w: 0.6 }), same = diff('x', 'z', -0.02, [-0.05, 0.01]), far = diff('z', 'w', 0.22, [0.1, 0.3]);
  const v = verdict(named(['x', 'z', 'w']), m, [same, far], 'auroc');
  assert.equal(v.top!.id, 'z'); assert.deepEqual(v.same.map((s) => s.id), ['x']); assert.deepEqual(v.worse.map((s) => s.id), ['w']);
  assert.match(v.text, /W has a lower AUROC: the interval/); // not "worse": for ridge a note beside it says that a lower AUROC need not mean a worse model
  assert.match(verdict(named(['x', 'z']), m, [same], 'auroc').text, /do not show that it differs from X: the interval of the difference includes 0/);
  assert.match(verdict(named(['x', 'z']), m, [], 'auroc').text, /do not show/); // without an interval nothing is clear
  assert.deepEqual(between([same], 'z', 'x', 'auroc')!.ci, [-0.01, 0.05]);
});
await check('for the Brier score lower is better, in the comparison and in the question about the microbiome', () => {
  const v = verdict(named(['x', 'z']), metricsOf({ x: 0.1, z: 0.2 }, 'brier'), [diff('x', 'z', -0.1, [-0.15, -0.05], 'brier')], 'brier');
  assert.equal(v.top!.id, 'x'); assert.match(v.text, /lowest Brier score/);
  const three = verdict(named(['x', 'z', 'w']), metricsOf({ x: 0.1, z: 0.11, w: 0.2 }, 'brier'), [diff('x', 'z', -0.01, [-0.05, 0.03], 'brier'), diff('x', 'w', -0.1, [-0.15, -0.05], 'brier')], 'brier');
  assert.match(three.text, /W has a higher Brier score/);
  assert.match(addedText(diff('both', 'metadata', -0.05, [-0.08, -0.02], 'brier'), 'brier'), /^The microbiome adds to the metadata: Brier score falls by 0\.050/);
  assert.match(addedText(diff('both', 'metadata', 0.05, [-0.01, 0.11]), 'auroc'), /do not show that the microbiome adds.*includes 0/);
  assert.match(addedText(diff('both', 'metadata', -0.05, [-0.08, -0.02]), 'auroc'), /gets worse/);
});

await check('words and number of fits before a start', () => {
  const y = Array.from({ length: 40 }, (_, i) => i % 2), plan = makePlan(y, { scheme: 'kfold', folds: 5, repeats: 3, innerFolds: 5, seed: 1 });
  assert.equal(schemeText(plan), '5-fold cross-validation, repeated 3 times');
  assert.equal(schemeText({ scheme: 'study', folds: 4, repeats: plan.repeats }, 'cohort'), 'leaving out one of the 4 studies at a time (cohort)');
  assert.equal(workload(plan, ['lasso', 'forest'], 20, SHARED).fits, 15 * (30 * 5 + 1 + 1));
  assert.equal(workload(null, ['lasso'], 20, SHARED).fits, 0);
  // the metadata question: timed with one inner fold (31 × 1 fits become 31 × 5), and a range, because training sets differ
  assert.equal(measuredText(0.02, 15, 'lasso', SHARED), 'less than a minute on this computer');
  assert.equal(measuredText(7.2, 15, 'lasso', SHARED), '6 to 20 minutes on this computer');
  assert.equal(measuredText(0.6, 15, 'lasso', SHARED), 'up to 2 minutes on this computer');
  assert.equal(measuredText(600, 15, 'forest', SHARED), 'more than an hour on this computer');
});

const typed = (...v: [Parameters<typeof withChoice>[1], string, 'search' | 'fixed', string][]) => v.reduce<Typed>((t, [id, p, mode, text]) => withChoice(t, id, p, mode, text), {});
await check('typed values: commas, semicolons, spaces and fractions; what is no number is named', () => {
  assert.deepEqual(numbersOf(' 0.1, 1;10\n1e-3 1/16 .5 '), { values: [0.1, 1, 10, 0.001, 0.0625, 0.5], bad: '' });
  assert.equal(numbersOf('1, abc, 2').bad, 'abc'); assert.equal(numbersOf('1/0').bad, '1/0'); assert.equal(numbersOf('0x10').bad, '0x10'); assert.deepEqual(numbersOf(' , ').values, []);
  assert.deepEqual(readParams(typed(['svm_linear', 'C', 'search', '10, 1, 1, 0.1']), 'svm_linear'), { params: { C: [0.1, 1, 10] }, problem: '' });
  const bad = (id: 'lasso' | 'forest' | 'svm_rbf' | 'enet' | 'boosting', p: string, mode: 'search' | 'fixed', text: string) => readParams(typed([id, p, mode, text]), id).problem;
  assert.match(bad('lasso', 'lambda', 'search', ''), /enter at least one number, or go back to automatic/);
  assert.match(bad('lasso', 'lambda', 'search', '0.1, x'), /Penalty \(lambda\): “x” is not a number/);
  assert.match(bad('enet', 'alpha', 'fixed', '0.5 0.6'), /enter one number/);
  assert.deepEqual([readParams(typed(['enet', 'alpha', 'fixed', '0,5']), 'enet').params, numbersOf('0,1; 1; 2,5').values, numbersOf('0,1').values], [{ alpha: [0.5] }, [0.1, 1, 2.5], [0, 1]]); // the page shows what it understood
  assert.match(bad('forest', 'trees', 'fixed', '100.5'), /not a whole number/); assert.match(bad('forest', 'mtry', 'fixed', '0'), /outside the range/);
  assert.match(readParams(typed(['lasso', 'lambda', 'fixed', '0.1'], ['lasso', 'penalties', 'fixed', '50']), 'lasso').problem, /not both/);
  assert.match(readParams(typed(['boosting', 'rate', 'search', '0.01 0.03 0.1'], ['boosting', 'depth', 'search', '1 2 3 4'], ['boosting', 'l2', 'search', '0 1']), 'boosting').problem, /240 combinations/);
});
await check('what a mode starts with can be used at once, and one value is the same fixed or listed', () => {
  for (const [id, all] of Object.entries(PARAMS)) for (const p of all) for (const mode of p.single ? ['fixed'] as const : ['search', 'fixed'] as const) assert.equal(readParams(typed([id as 'lasso', p.id, mode, startText(p, mode)]), id as 'lasso').problem, '', `${id} ${p.id} ${mode}`);
  const one = (mode: 'search' | 'fixed') => paramsOf(typed(['ridge', 'lambda', mode, '0.10']), ['ridge']).params;
  assert.deepEqual(one('search'), one('fixed')); assert.deepEqual(one('fixed'), { ridge: { lambda: [0.1] } });
  assert.deepEqual(withChoice(typed(['ridge', 'lambda', 'fixed', '1']), 'ridge', 'lambda', 'auto'), {});
});
await check('without a choice the page asks for what the engine does by itself', () => {
  assert.deepEqual({ ...DEFAULT_OPTIONS, ...optionsOf(START) }, { ...DEFAULT_OPTIONS, prep: { norm: 'log.std', minMax: 0.001, minPrevalence: 0.1, top: 0 }, shuffles: 5, params: {}, choose: true });
  for (const k of ['norm', 'minMax', 'minPrevalence', 'top', 'classWeight', 'threshold', 'calibration', 'tuneBy', 'innerFolds', 'draws', 'seed'] as const) assert.equal(SHARED[k], CROSS_DEFAULTS[k], k);
  assert.equal(optionsOf({ ...START, threshold: 'own', cut: 0.3 }).threshold, 0.3); assert.equal(optionsOf({ ...START, cut: 0.3 }).threshold, 'half'); assert.equal(optionsOf({ ...START, threshold: 'own' }).threshold, 'half'); // the same choice in other words
});
await check('a model that is not chosen does not hold up the others, and its parameters do not count', () => {
  const t = typed(['forest', 'trees', 'fixed', 'many'], ['lasso', 'lambda', 'fixed', '0.1']);
  assert.match(paramsOf(t, ['lasso', 'forest']).problem, /^Random forest\. Number of trees: “many”/); assert.equal(paramsOf(t, ['lasso']).problem, '');
  assert.equal(choiceKey({ ...SHARED, params: t }, ['lasso']), choiceKey({ ...SHARED, params: typed(['lasso', 'lambda', 'search', '0.10']) }, ['lasso', 'ridge']));
  assert.equal(changedText(t, 'lasso'), 'lambda 0.1'); assert.equal(changedText(t, 'forest'), 'number of trees needs a correction'); assert.equal(changedText(t, 'ridge'), '');
  assert.equal(changedText(typed(['svm_rbf', 'C', 'search', '1, 10, 10'], ['svm_rbf', 'gammaScale', 'fixed', '1/4']), 'svm_rbf'), 'C from 2 values, relative gamma 0.25');
});
await check('fits and waiting time follow the parameters', () => {
  assert.equal(fitsOf('forest', undefined, 5), 1); assert.equal(fitsOf('forest', { trees: [100, 500] }, 5), 11); assert.equal(fitsOf('forest', { trees: [100] }, 5), 1);
  assert.equal(fitsOf('lasso', { lambda: [0.1] }, 5), 6); // the inner folds are fitted for the calibration and the cut
  for (const id of ['lasso', 'enet', 'ridge', 'forest', 'svm_linear', 'svm_rbf', 'boosting'] as const) assert.ok(Math.abs(effort(id, undefined, 5, 90) - 1) < 1e-9, id);
  assert.equal(effort('forest', { trees: [1000] }, 5, 90), 2); assert.ok(effort('svm_linear', { C: [100] }, 5, 90) > 30);
  const o = { schemes: ['loso' as const], folds: 5, repeats: 2, innerFolds: 5, params: {} };
  assert.ok(secondsFor([100, 100, 100], 90, ['forest'], { ...o, params: { forest: { trees: [1000] } } }) > 1.9 * secondsFor([100, 100, 100], 90, ['forest'], o));
});
await check('different choices on the same samples are counted once each', () => {
  const key = (t: Typed) => choiceKey({ ...SHARED, params: t }, ['ridge']);
  noteTried('study', ['a', 'b'], key({})); noteTried('study', ['b', 'a'], key({}));
  assert.equal(triedOn('study', ['a', 'b']), 1); assert.equal(triedText(1), '');
  noteTried('study', ['a', 'b'], key(typed(['ridge', 'lambda', 'fixed', '1'])));
  assert.equal(triedOn('study', ['a', 'b']), 2); assert.equal(triedOn('other', ['a', 'b']), 0); assert.match(triedText(2), /evaluated 2 different choices/);
});
await check('choices survive a session file, and those that the page could not have made do not', () => {
  const own = { ...START, threshold: 'own' as const, cut: 0.3, params: typed(['svm_rbf', 'C', 'search', '1, 10']) }, back = (v: unknown) => fitted(JSON.parse(JSON.stringify(v)), START, usable);
  assert.deepEqual(back(own), own);
  const { params: _, cut: __, innerFolds: ___, ...old } = { ...START, seed: 7 }; assert.deepEqual(back(old), { ...START, seed: 7 }); // written before there were parameters
  for (const wrong of [{ draws: 1e9 }, { innerFolds: 2.5 }, { calibration: 'x' }, { params: { 'ridge lambda': { a: 1 } } }]) assert.equal(back({ ...START, ...wrong }), START, JSON.stringify(wrong));
  assert.equal(checkParams('ridge', paramsOf({ nonsense: 'fixed 1', 'ridge lambda': 'twice 2' }, ['ridge']).params.ridge), ''); // texts that name nothing are automatic
});
await check('the text names every model with its parameters', () => {
  const text = parametersText(['forest', 'svm_linear'], { forest: { trees: [200, 800] } });
  assert.match(text, /^Random forest: 2 settings: 200 or 800 trees/); assert.match(text, /Linear SVM: 9 values of C/);
});

// three fits of a linear model: A always first, B dropped once, C never used
const fold = (split: number, weights: number[]): FoldFit => ({ repeat: 0, split, features: ['A', 'B', 'C'], weights, tuned: {}, threshold: 0.5 });
const run = (id: ModelRun['id'], folds: FoldFit[]): ModelRun => ({ id, name: id, scale: 'probability', score: [], prob: [], calibrated: 'model', call: [], folds, fitMs: 0, predictMs: 0, error: '' });
const linear = run('lasso', [fold(0, [3, -1, 0]), fold(1, [2, -1, 0]), fold(2, [2, 0, 0])]), forest = run('forest', [0, 1].map((split) => ({ repeat: 0, split, features: ['A', 'B', 'D'], native: [0.1, 0.2, 0.7], permutation: [0.02, 0, 0.1], tuned: {}, threshold: 0.5 })));
await check('one rule gives one set per model, and says which models it cannot judge', () => {
  const of = (rule: Parameters<typeof modelSets>[1]) => modelSets([linear, forest], rule, 'own', 5, () => '');
  const top = of({ kind: 'top', n: 2 });
  assert.deepEqual(top.sets.map((s) => [...s.members]), [['A', 'B'], ['D', 'A']]);
  assert.deepEqual([...top.sets[0].unknown!.keys()], ['D']); // never offered to the first model: not known, which is not "no"
  const often = of({ kind: 'frequency', min: 0.9 });
  assert.deepEqual(often.sets.map((s) => [s.id, ...s.members]), [['lasso', 'A']]); assert.match(often.without[0].why, /selects none/);
  const shuffled = of({ kind: 'permutation', min: 0 });
  assert.deepEqual(shuffled.sets.map((s) => [s.id, ...s.members]), [['forest', 'D', 'A']]); assert.equal(shuffled.without[0].name, 'LASSO');
  assert.equal(measureFor(forest, 'own'), 'permutation'); assert.equal(measureFor(linear, 'shuffle'), null);
  assert.equal(percentile(1, 5), 1); assert.equal(percentile(5, 5), 0);
  assert.match(ruleText({ kind: 'frequency', min: 0.9 }, 15), /in at least 90% of the 15 training sets/);
});

await check('the files for R and Python hold every sample once per split, and the scripts name what was chosen', async () => {
  const rng = mulberry32(9), y = Array.from({ length: 30 }, (_, i) => Number(i >= 15)), rows = y.map((v) => Float64Array.from([0.2 + 0.2 * v * rng(), 0.3 * rng(), 0.1])), samples = y.map((_, i) => (i ? `s${i}` : '=s0'));
  const plan = makePlan(y, { scheme: 'kfold', folds: 3, repeats: 2, innerFolds: 3, seed: 1 }), design = { rows, names: ['a', 'b', '-c'], taxa: 3 };
  const options = { prep: { norm: 'clr.std' as const, minMax: 0.001, minPrevalence: 0.1, top: 0 }, classWeight: 'balanced' as const, threshold: 'half' as const }, e = await evaluate(design, y, samples, plan, [LEARNERS.ridge], { ...options, shuffles: 0, draws: 20 });
  const files = mlScriptTables(design, e, ['Control', 'Case']), splits = files[ML_FILES.splits].trim().split('\n').slice(1).map((l) => l.split('\t'));
  assert.equal(splits.length, 2 * 3 * 30);
  for (const r of ['1', '2']) {
    assert.equal(new Set(splits.filter((l) => l[0] === r && l[3] === 'test').map((l) => l[2])).size, 30, 'every sample is tested once in a repeat');
    for (const k of ['1', '2', '3']) assert.equal(new Set(splits.filter((l) => l[0] === r && l[1] === k).map((l) => l[2])).size, 30, 'training and test samples do not overlap');
  }
  assert.match(files[ML_FILES.table], /^feature\t'=s0\ts1/); // names that a spreadsheet would run are marked, and the scripts take the mark away
  const { R, Python } = mlScripts({ models: ['ridge', 'boosting'], options, seed: 7 });
  for (const t of [R, Python]) { assert.match(t, /CLOSE to those of MADAME, not identical/); assert.match(t, /Not a validated clinical diagnostic system/); }
  assert.match(R, /as\.numeric\(sum\(x\)\)/); // R multiplies whole numbers as 32-bit integers: the Matthews correlation was NA from about 400 samples
  assert.match(R, /models <- c\("ridge"\) {2}# gradient boosting/); assert.ok(!R.includes('library(randomForest)')); assert.match(R, /balanced <- TRUE/); assert.match(Python, /SEED = 7/); assert.match(Python, /MODELS = \["ridge", "boosting"\]/);
});
await check('the scripts for R and Python take the values of the parameters, the tuning measure and the threshold', () => {
  const options = { prep: { norm: 'log.std' as const, minMax: 0, minPrevalence: 0, top: 0 }, classWeight: 'none' as const, threshold: 0.37, tuneBy: 'ap' as const, params: { svm_linear: { C: [0.07, 0.7] }, forest: { trees: [321], minLeaf: [9] }, enet: { alpha: [0.15, 0.85] } } };
  const models = ['svm_linear', 'forest', 'enet'] as const, changed = mlScripts({ models: [...models], options, seed: 1 }), usual = mlScripts({ models: [...models], options: { ...options, threshold: 'half', tuneBy: undefined, params: undefined }, seed: 1 });
  for (const lang of ['R', 'Python'] as const) {
    for (const v of ['0.07', '321', '0.15', '0.85', '0.37', 'average precision']) assert.ok(changed[lang].includes(v), `${lang}: ${v}`);
    for (const v of ['0.07', '321', '0.15', '0.37']) assert.ok(!usual[lang].includes(v), `${lang} without changes: ${v}`);
  }
});
await check('the scripts search the settings that the learners search', () => {
  const { R } = mlScripts({ models: ['svm_linear', 'svm_rbf'], options: { prep: { norm: 'log.std', minMax: 0, minPrevalence: 0, top: 0 }, classWeight: 'none', threshold: 'half' }, seed: 1 });
  const C = /expand\.grid\(gamma = 1, cost = c\(([^)]*)\)/.exec(R)![1].split(', ');
  assert.ok(LEARNERS.svm_linear.search().startsWith(`${C.length} values of C from ${C[0]} to ${C[C.length - 1]}`), LEARNERS.svm_linear.search());
  const radial = /g \* c\(([^)]*)\), cost = c\(([^)]*)\)/.exec(R)!;
  assert.ok(LEARNERS.svm_rbf.search().includes(`C of ${radial[2].replace(/, (\d+)$/, ' or $1')},`), LEARNERS.svm_rbf.search()); assert.equal(radial[1], '0.0625, 0.25, 1, 4, 16');
});
