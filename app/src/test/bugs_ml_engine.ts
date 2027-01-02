// The comparison of models: one plan for all, nothing of a test sample in a fit, metrics against hand and scikit-learn / glm values,
// stability and the sets, and fields that give the outcome away.
import assert from 'node:assert/strict';
import { processDataset } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';
import { aucDeLong, crossValidate, forestTrainTest, prCurve, trainTest } from '../lib/methods/ml';
import { applyPlatt, platt } from '../lib/ml/calibrate';
import { bestCut, compareSources, evaluate, evaluationTables, manifest, metadataTables, timeSources } from '../lib/ml/evaluate';
import { forest } from '../lib/ml/learners/forest';
import { enet, lasso, ridge } from '../lib/ml/learners/penalised';
import { calibration, confusion, difference, estimate, interval, resamples, scorer } from '../lib/ml/metrics';
import { checkPlan, makePlan, planWarnings, type PlanOptions } from '../lib/ml/plan';
import { codeMetadata, metadataQuestion, screenPredictors } from '../lib/ml/screen';
import { agreement, foldRanks, runAgreement, stability, topSet } from '../lib/ml/stability';
import type { Design, FitContext, Learner, ModelRun } from '../lib/ml/types';
import { mulberry32, randNormal } from '../lib/stats/stats';

const near = (x: number, z: number, tol = 1e-9, what = '') => assert.ok(Math.abs(x - z) <= tol, `${what} ${x} is not ${z}`);
const places = (n: number) => Array.from({ length: n }, (_, i) => i);

// ---------- metrics: scikit-learn 1.9 on the same ten samples, glm for the calibration ----------
{
  const y = [1, 1, 0, 0, 1, 0, 0, 1, 0, 0], p = [0.9, 0.7, 0.7, 0.4, 0.4, 0.3, 0.6, 0.2, 0.1, 0.5], call = p.map((v) => Number(v >= 0.5)), m = scorer(p, call, y)();
  near(m.auroc, 0.625); near(m.ap, 0.6349206349206349); near(m.accuracy, 0.5); near(m.balanced, 0.5); near(m.precision, 0.4); near(m.f1, 4 / 9); near(m.mcc, 0); near(m.brier, 0.246);
  near(m.sensitivity, 0.5); near(m.specificity, 0.5);
  assert.deepEqual(confusion(call, y), { tp: 2, fn: 2, tn: 3, fp: 3 });
  const c = calibration(p, y); near(c.intercept, -0.4182615675, 1e-8); near(c.slope, 0.5141523573, 1e-8);
  const score = [2.1, 0.4, -0.3, -1.2, -0.5, 0.1, -2, 1.4, -0.7, 0.9], f = platt(score, y)!;
  near(f.slope, 0.82080076, 1e-6); near(f.shift, -0.456312, 1e-6);
  // the units of a score do not matter, and samples without an inner score are left out
  const g = platt([...score.map((s) => 1000 * s + 5), NaN], [...y, 1])!;
  applyPlatt(g, score.map((s) => 1000 * s + 5)).forEach((v, i) => near(v, applyPlatt(f, score)[i], 1e-7));
  // scores that point the wrong way keep their order and get the share of class 1
  const back = applyPlatt(platt(score.map((s) => -s), y)!, score.map((s) => -s));
  assert.ok(back.every((v) => Math.abs(v - 0.4167) < 0.01)); assert.ok(back[0] < back[6]);
  assert.equal(platt([1, 2, NaN], [0, 0, 1]), null);
}
{ // weights are repeated samples; ties as in the existing curves
  const rng = mulberry32(4), y = places(40).map(() => Number(rng() < 0.4)), p = y.map((v) => Math.round(8 * (rng() + 0.3 * v)) / 10), call = p.map((v) => Number(v > 0.5)), w = y.map(() => Math.floor(3 * rng()));
  near(scorer(p, call, y)().auroc, aucDeLong(p, y).auc); near(scorer(p, call, y)().ap, prCurve(p, y).ap);
  const long = y.flatMap((_, i) => new Array<number>(w[i]).fill(i)), a = scorer(p, call, y)(w), b = scorer(long.map((i) => p[i]), long.map((i) => call[i]), long.map((i) => y[i]))();
  for (const k in a) near(a[k as 'auroc'], b[k as 'auroc'], 1e-12, k);
  near(calibration(p, y, w).slope, calibration(long.map((i) => p[i]), long.map((i) => y[i])).slope, 1e-7);
}
{ // not defined is NaN, never 0
  const none = scorer([0.1, 0.2, 0.3], [0, 0, 0], [0, 1, 1])();
  assert.ok(Number.isNaN(none.precision) && Number.isNaN(none.mcc)); assert.equal(none.f1, 0); assert.equal(none.sensitivity, 0);
  const one = scorer([0.1, 0.2], [0, 1], [1, 1])();
  assert.ok([one.auroc, one.ap, one.specificity, one.balanced].every(Number.isNaN)); near(one.sensitivity, 0.5);
  assert.ok(Number.isNaN(scorer([NaN, 0.2], [0, 1], [0, 1])().brier));
  const flat = scorer([0.3, 0.3, 0.3, 0.3], [0, 0, 0, 0], [0, 1, 0, 1])(); assert.equal(flat.auroc, 0.5); near(flat.ap, 0.5);
  assert.ok(Number.isNaN(calibration([0.3, 0.3, 0.3], [0, 1, 1]).slope)); assert.ok(Number.isFinite(calibration([0.3, 0.3, 0.3], [0, 1, 1]).intercept));
  // one repeat without a value: the mean has none; a few undefined resamples are tolerated, many are not
  const y = [0, 0, 1, 1], e = estimate([[0.1, 0.2, 0.8, 0.9], [0.1, 0.2, 0.3, 0.4]], [[0, 0, 1, 1], [0, 0, 0, 0]], y, resamples(y, undefined, 50, 1));
  assert.ok(Number.isNaN(e.metrics.precision.value)); assert.equal(e.metrics.precision.repeats[0], 1); assert.equal(e.metrics.auroc.value, 1);
  assert.deepEqual(interval([NaN, 1, 1, 1]), [NaN, NaN]); assert.deepEqual(interval([NaN, ...new Array(99).fill(2)]), [2, 2]);
}
{ // whole subjects, and as many of each kind as there are
  const y = [0, 0, 0, 1, 1, 1, 0, 1], who = ['a', 'a', 'b', 'c', 'c', 'd', 'm', 'm'];
  for (const w of resamples(y, who, 200, 3)) { assert.ok(w[0] === w[1] && w[3] === w[4] && w[6] === w[7] && w[6] === 1); assert.equal(w[0] + w[2], 2); assert.equal(w[3] + w[5], 2); }
  const s = estimate([[0.2, 0.3, 0.1, 0.8, 0.9, 0.4, 0.5, 0.6]], [[0, 0, 0, 1, 1, 0, 1, 1]], y, resamples(y, who, 100, 3));
  assert.ok(difference('a', 'b', s, s).every((d) => d.value === 0 && d.ci[0] === 0 && d.ci[1] === 0)); // the same predictions, draw by draw
}
assert.equal(bestCut([0.1, 0.2, 0.3, 0.9], [0, 0, 1, 1]), 0.25); assert.equal(bestCut([0.1, 0.9], [0, 1]), 0.5); assert.equal(bestCut([0.3, NaN, 0.3], [0, 1, 1]), 0.5);

// ---------- a made-up study: 30 taxa, 3 carry the group ----------
function study(n: number, seed: number, effect = 1.2, zeros = 0.3, p = 30) {
  const rng = mulberry32(seed), y = places(n).map((i) => i % 2);
  const rows = y.map((v) => { const r = Float64Array.from({ length: p }, (_, j) => (rng() < zeros ? 0 : Math.exp(randNormal(rng) + (j < 3 ? effect * v : 0)))), t = r.reduce((a, b) => a + b, 0); return r.map((x) => x / t); });
  return { y, rows, names: places(p).map((j) => `taxon ${j}`), samples: places(n).map((i) => `s${i}`) };
}
const s = study(60, 11), design: Design = { rows: s.rows, names: s.names, taxa: 30 }, who = s.y.map((_, i) => `p${Math.floor(i / 4)}`), sites = s.y.map((_, i) => `site ${Math.floor(i / 20)}`);
const kfold: PlanOptions = { scheme: 'kfold', folds: 5, repeats: 2, innerFolds: 5, seed: 3 };

// ---------- the plan ----------
for (const o of [kfold, { ...kfold, blocks: who }, { ...kfold, scheme: 'subject', blocks: who }, { ...kfold, scheme: 'study', studies: sites, blocks: who }] as PlanOptions[]) {
  const plan = makePlan(s.y, o), id = o.blocks ?? s.samples;
  assert.deepEqual(makePlan(s.y, o), plan);
  for (const splits of plan.repeats) {
    assert.deepEqual(splits.flatMap((x) => x.test).sort((a, b) => a - b), places(60));
    for (const { train, test, inner } of splits) {
      assert.equal(train.length + test.length, 60); assert.ok(!train.some((i) => test.some((j) => id[i] === id[j])));
      assert.deepEqual(inner.flatMap((f) => f.test).sort((a, b) => a - b), places(train.length));
      for (const f of inner) assert.ok(!f.train.some((a) => f.test.some((b) => id[train[a]] === id[train[b]])) && new Set(f.test.map((i) => s.y[train[i]])).size === 2);
    }
  }
}
assert.deepEqual(makePlan(s.y, { ...kfold, scheme: 'study', studies: sites }).repeats[0].map((x) => x.name), ['site 0', 'site 1', 'site 2']);
assert.throws(() => makePlan([0, 0, 0, 1, 1], kfold), /at least 5 independent/); assert.throws(() => makePlan([1, 1, 1], kfold), /both groups/);
assert.throws(() => makePlan(s.y, { ...kfold, scheme: 'study', studies: s.y.map((v) => (v ? 'x' : 'z')) }), /Without z .* one group/);
assert.throws(() => makePlan(s.y, { ...kfold, scheme: 'study', studies: s.y.map(() => 'x') }), /one study only/);
assert.match(checkPlan(s.y, { ...kfold, blocks: who.map((w, i) => (i ? w : 'unknown')) }, { features: 30, groups: ['healthy', 'ill'] }).error, /subject ID/);

// ---------- warnings ----------
{
  const c = { features: 30, groups: ['healthy', 'ill'] as [string, string] }, text = (y: number[], o: PlanOptions, more = {}) => planWarnings(y, makePlan(y, o), { ...c, ...more }).join('\n');
  assert.equal(text(places(200).map((i) => i % 2), kfold), '');
  assert.match(text(s.y.slice(0, 20), kfold), /Few samples: 10 in healthy and 10 in ill.*0\.24 and 0\.76/); // 1.96 √(21/1200) = 0.259
  assert.match(text(places(200).map((i) => Number(i % 10 === 0)), kfold), /Uneven groups: ill holds 10%/);
  assert.match(text(s.y, kfold, { features: 300 }), /more features \(300\) than training samples \(48\)/);
  assert.match(text(s.y, kfold, { repeats: { field: 'person', subjects: 15, samples: 60 } }), /60 samples come from 15 subjects/);
  const batch = (values: string[]) => text(s.y, kfold, { batches: [{ field: 'batch', values }] });
  assert.match(batch(s.y.map((v, i) => (v && i < 30 ? 'b1' : 'b2'))), /mixed up with batch: b1 has samples of one group only/); assert.ok(!/mixed/.test(batch(sites)));
  const alone = places(40).map((i) => Number(i < 20)); // each site has one group in the test set of site 0 and 1
  assert.match(text(alone, { ...kfold, scheme: 'study', studies: alone.map((_, i) => `site ${Math.floor(i / 10)}`) }), /4 of 4 test sets hold samples of one group only/);
  assert.match(text(s.y, { ...kfold, scheme: 'subject' }), /pulls the AUROC of a weak model below 0\.5/);
}

// ---------- the engine gives what the validated code gives ----------
const all = await evaluate(design, s.y, s.samples, makePlan(s.y, kfold), [lasso, ridge, forest], { shuffles: 3, draws: 200, choose: true });
for (const [id, alpha] of [['lasso', 1], ['ridge', 0]] as const) {
  const old = await crossValidate(s.rows, s.y, { alpha, folds: 5, repeats: 2, innerFolds: 5, nLambda: 30, norm: 'log.std', seed: 3 }), run = all.runs.find((r) => r.id === id)!;
  run.prob.forEach((p, r) => p.forEach((v, i) => near(v, old.perRepeat[r][i], 1e-9))); all.metrics[id].auroc.repeats.forEach((v, r) => near(v, old.aucRepeats[r]));
}
{
  const out = await evaluate(design, s.y, s.samples, makePlan(s.y, { ...kfold, scheme: 'study', studies: sites, seed: 1 }), [enet, forest], { draws: 20 });
  for (const [k, site] of ['site 0', 'site 1', 'site 2'].entries()) {
    const inside = places(60).filter((i) => sites[i] === site), rest = places(60).filter((i) => sites[i] !== site), x = (v: number[]) => v.map((i) => s.rows[i]), t = (v: number[]) => v.map((i) => s.y[i]);
    const e = trainTest(x(rest), t(rest), x(inside), t(inside), { alpha: 0.5, folds: 5, repeats: 1, innerFolds: 5, nLambda: 30, norm: 'log.std', seed: 1 }), f = forestTrainTest(x(rest), t(rest), x(inside), t(inside));
    inside.forEach((i, q) => { near(out.runs[0].prob[0][i], e.pred[q], 1e-9); near(out.runs[1].score[0][i], f.pred[q], 1e-9, `forest ${k}`); });
    near(aucDeLong(inside.map((i) => out.runs[1].prob[0][i]), t(inside)).auc, f.auc.auc); // Platt scaling keeps the order within a split
  }
}
{ // everything about one site is replaced, groups included: the model that leaves it out is the same
  const plan = makePlan(s.y, { ...kfold, scheme: 'study', studies: sites }), rng = mulberry32(8), wild = s.rows.map((r, i) => (sites[i] === 'site 1' ? r.map(() => rng() / 15) : r)), turned = s.y.map((v, i) => (sites[i] === 'site 1' ? 1 - v : v));
  const again = makePlan(turned, { ...kfold, scheme: 'study', studies: sites }), models = [lasso, forest], o = { draws: 5, threshold: 'balanced' as const };
  const a = await evaluate(design, s.y, s.samples, plan, models, o), b = await evaluate({ ...design, rows: wild }, turned, s.samples, again, models, o);
  models.forEach((_, m) => { const { permutation: _a, ...x } = a.runs[m].folds[1], { permutation: _b, ...z } = b.runs[m].folds[1]; assert.deepEqual(x, z); assert.notDeepEqual(a.runs[m].folds[0].tuned.lambda ?? a.runs[m].folds[0].native, b.runs[m].folds[0].tuned.lambda ?? b.runs[m].folds[0].native); });
}

// ---------- what a model is given: a spy in the place of a model ----------
const spy = (id: 'lasso' | 'ridge', seen: { rows: Float64Array[]; y: number[]; c: FitContext }[], feature = 0): Learner => ({
  id, name: id, sparse: false, params: [], search: () => '',
  fit(rows, y, _taxa, c) { seen.push({ rows, y, c }); return { score: (x) => x.map((r) => r[feature]), scale: 'decision', innerScore: rows.map((r) => r[feature]), columns: [0, 1], tuned: {}, tried: 1, searched: {} }; },
});
{
  const a: Parameters<typeof spy>[1] = [], b: typeof a = [], plan = makePlan(s.y, { ...kfold, blocks: who });
  const broken: Learner = { ...lasso, id: 'enet', name: 'Broken', fit() { throw Error('no memory'); } };
  const e = await evaluate(design, s.y, s.samples, plan, [spy('lasso', a), broken, spy('ridge', b, 5)], { blocks: who, shuffles: 2, draws: 50, choose: true });
  assert.equal(a.length, 10); assert.deepEqual(a.map((x) => x.rows), b.map((x) => x.rows)); assert.deepEqual(a.map((x) => [x.y, x.c]), b.map((x) => [x.y, x.c]));
  plan.repeats.flat().forEach(({ train, test }, k) => { assert.deepEqual(a[k].rows, train.map((i) => s.rows[i])); assert.ok(!test.some((i) => a[k].rows.includes(s.rows[i]))); assert.deepEqual(a[k].c.blocks, train.map((i) => who[i])); });
  // one failure is reported and the others go on
  assert.equal(e.runs[1].error, 'no memory'); assert.ok(Number.isNaN(e.metrics.enet.auroc.value)); assert.match(e.warnings.join(), /Broken could not be fitted.*no memory/);
  assert.ok(Number.isFinite(e.metrics.ridge.auroc.value)); assert.deepEqual([...new Set(e.differences.map((d) => `${d.a} ${d.b}`))], ['lasso ridge']);
  assert.equal(e.runs[0].calibrated, 'platt');
  // the model of a fold is the one that did best inside: taxon 0 carries the group, taxon 5 does not
  for (const p of e.chosen!.picks) { assert.equal(p.id, p.inner.lasso! >= p.inner.ridge! ? 'lasso' : 'ridge'); const own = e.runs.find((r) => r.id === p.id)!; for (const i of plan.repeats[p.repeat][p.split].test) assert.equal(e.chosen!.prob[p.repeat][i], own.prob[p.repeat][i]); }
  // shuffling: a feature without a part in the score changes nothing
  assert.ok(e.runs[0].folds.every((f) => f.permutation![1] === 0)); assert.ok(e.runs[0].folds.reduce((t, f) => t + f.permutation![0], 0) / 10 > 0.05);
}
await assert.rejects(evaluate({ ...design, rows: s.rows.map((r, i) => (i ? r : r.map(() => NaN))) }, s.y, s.samples, makePlan(s.y, kfold), [lasso]), /missing values/);
{ const plan = makePlan(s.y, kfold); plan.repeats[0][0].train.push(plan.repeats[0][0].test[0]); await assert.rejects(evaluate(design, s.y, s.samples, plan, [lasso]), /in training and in test/); }
await assert.rejects(evaluate(design, s.y, s.samples, makePlan(s.y, kfold), [lasso], { blocks: who }), /a subject is in training and in test/);
{ // one group in a test set: no permutation importance there, and the pooled metrics exist
  const sorted = [...s.y].sort(), e = await evaluate({ ...design, rows: [...s.rows.filter((_, i) => !s.y[i]), ...s.rows.filter((_, i) => s.y[i])] }, sorted, s.samples, makePlan(sorted, { ...kfold, scheme: 'study', studies: sites.map((_, i) => `w${Math.floor(i / 15)}`) }), [lasso], { shuffles: 1, draws: 20 });
  assert.ok(e.runs[0].folds.every((f) => f.permutation === null)); assert.ok(Number.isFinite(e.metrics.lasso.auroc.value)); assert.match(e.warnings.join(), /no value in test sets with one group/);
}
{ // a constant taxon, no taxon at all, a rare group, balanced weights
  const flat = { ...design, rows: s.rows.map((r) => { const v = Float64Array.from(r); v[29] = 0.01; return v; }) }, plan = makePlan(s.y, { ...kfold, repeats: 1 }), e = await evaluate(flat, s.y, s.samples, plan, [lasso, forest], { shuffles: 2, draws: 20 });
  for (const r of e.runs) for (const f of r.folds) assert.equal(f.permutation![f.features.indexOf('taxon 29')], 0);
  const none = await evaluate({ ...design, rows: s.rows.map((r) => r.map(() => 0)) }, s.y, s.samples, plan, [lasso, forest], { draws: 20 }); assert.ok(none.runs.every((r) => /No feature is left/.test(r.error))); assert.equal(none.warnings.length, 2); assert.equal(none.differences.length, 0);
  const b = study(150, 4), rare = b.y.map((_, i) => Number(i % 15 === 0)), names = b.samples, r = await evaluate({ rows: b.rows, names: b.names, taxa: 30 }, rare, names, makePlan(rare, kfold), [lasso, ridge, forest], { draws: 50, classWeight: 'balanced' });
  for (const x of r.runs) { assert.equal(x.error, ''); assert.equal(x.calibrated, 'platt'); const mean = x.prob[0].reduce((t, v) => t + v, 0) / 150; assert.ok(Math.abs(mean - 1 / 15) < 0.05, `${x.name} ${mean}`); } // back on the scale of the real shares
}
{ // same seed, same result; times are the only thing that may differ
  const bare = (e: typeof all) => ({ ...e, runs: e.runs.map((r) => ({ ...r, fitMs: 0, predictMs: 0 })) });
  assert.deepEqual(bare(await evaluate(design, s.y, s.samples, makePlan(s.y, kfold), [lasso, ridge, forest], { shuffles: 3, draws: 200, choose: true })), bare(all));
  for (const id of ['lasso', 'ridge', 'forest']) { const a = all.metrics[id].auroc; assert.ok(a.ci[0] <= a.value && a.value <= a.ci[1]); }
}

// ---------- stability, worked out by hand: three fits, features a to d ----------
{
  const fold = (features: string[], weights: number[], k: number) => ({ repeat: 0, split: k, features, weights, tuned: {}, threshold: 0.5, permutation: weights.map((w) => w / 10) });
  const run = { id: 'lasso', name: 'L', folds: [fold(['a', 'b', 'c'], [2, -1, 0], 0), fold(['a', 'b', 'd'], [1, 0, 3], 1), fold(['a', 'b', 'c'], [2, 1, 0], 2)] } as unknown as ModelRun;
  const r = foldRanks(run), rank = (f: string) => r.rank[r.features.indexOf(f)];
  assert.deepEqual(rank('a'), [1, 2, 1]); assert.deepEqual(rank('b'), [2, 3.5, 2]); assert.deepEqual(rank('c'), [3.5, 3.5, 3.5]); assert.deepEqual(rank('d'), [3.5, 1, 3.5]);
  const rows = Object.fromEntries(stability(run, { top: 1 }).map((x) => [x.feature, x]));
  assert.deepEqual(rows.a, { feature: 'a', selected: 1, medianRank: 1, rankQ1: 1, rankQ3: 1.5, median: 2, direction: 1, sign: 1, inTop: 2 / 3 });
  assert.equal(rows.b.selected, 2 / 3); assert.equal(rows.b.direction, 0.5); assert.equal(rows.b.sign, 0); assert.equal(rows.c.selected, 0); assert.ok(Number.isNaN(rows.c.direction)); assert.equal(rows.d.inTop, 1 / 3);
  assert.deepEqual(topSet(run, { kind: 'top', n: 3 }, 10), ['a']); // b and d have no weight in most fits
  assert.deepEqual(topSet(run, { kind: 'frequency', min: 2 / 3 }, 10), ['a', 'b']); assert.deepEqual(topSet(run, { kind: 'percent', percent: 10 }, 10), ['a']);
  assert.deepEqual(topSet(run, { kind: 'permutation', min: 0.05 }, 10), ['a']);
  // {a,b} {a,d} {a,b} of 5: mean variance (1/3 + 1/3)/5 = 2/15; 2/5 × 3/5 = 6/25; 1 − 5/9
  near(runAgreement(run, 5).used, 4 / 9); near(agreement([['a', 'b'], ['a', 'd'], ['a', 'b']], 5), 4 / 9);
  assert.equal(agreement([['a'], ['a']], 5), 1); near(agreement([['a'], ['b']], 2), -1); assert.ok([agreement([['a']], 5), agreement([[], []], 5), agreement([['a'], ['a']], 1)].every(Number.isNaN));
  const rng = mulberry32(2), random = Array.from({ length: 400 }, () => places(50).filter(() => rng() < 0.3).map(String)); near(agreement(random, 50), 0, 0.01);
  const silent = { ...run, folds: run.folds.map(({ weights: _w, permutation: _p, ...f }) => f) } as ModelRun; assert.equal(topSet(silent, { kind: 'top', n: 3 }, 10), null); assert.ok(Number.isNaN(stability(silent)[0].medianRank));
}
{ // the taxa that carry the group lead; without zeros at random, which a linear model on logarithms takes for very low values
  const b = study(200, 12, 2, 0), e = await evaluate({ rows: b.rows, names: b.names, taxa: 30 }, b.y, b.samples, makePlan(b.y, { ...kfold, repeats: 1 }), [lasso, forest], { draws: 20 });
  for (const run of e.runs) assert.deepEqual(topSet(run, { kind: 'top', n: 3 }, 30)!.sort(), ['taxon 0', 'taxon 1', 'taxon 2']);
}

// ---------- metadata ----------
const n = 60, rng = mulberry32(5), meta = Object.fromEntries(s.samples.map((x, i) => { const ill = s.y[i]; return [x, {
  group: ill ? 'ill' : 'healthy', age: String(40 + Math.floor(30 * rng())), sex: rng() < 0.5 ? 'f' : 'm', subject_id: `p${i}`, site: sites[i], diagnosis_date: `day ${i}`, treatment: ill && i % 3 ? 'drug' : 'none', stage: ill ? ['I', 'II'][i % 4 > 1 ? 1 : 0] : '',
  tumour_size: ill ? String(5 + i) : String(i / 100), batch: '1', bmi: i < 6 ? 'NA' : String(20 + Math.floor(100 * rng()) / 10), patient_age: '30', smoker: i % 7 ? 'no' : i % 2 ? 'former' : 'yes', colour: i === 3 ? 'red' : i % 3 ? 'blue' : 'green',
}]; }));
const fields = Object.keys(meta.s0), ds = { name: 't', source: '', samples: s.samples, features: s.names, counts: s.names.map((_, j) => s.rows.map((r) => r[j])), taxonomy: {}, metadata: meta, metaFields: fields, isRelative: true, notes: [] } as unknown as Dataset;
{
  const p = Object.fromEntries(screenPredictors(ds, s.samples, s.y, { outcome: 'group', groups: ['healthy', 'ill'], split: { field: 'site', kind: 'domain' } }).map((x) => [x.field, x])), flags = (f: string) => p[f].flags.map((x) => x.id);
  for (const f of ['age', 'sex', 'bmi', 'smoker', 'colour']) assert.deepEqual(flags(f), [], f);
  assert.ok(!p.group.usable && !p.stage.usable && !p.batch.usable && !p.subject_id.usable && !p.diagnosis_date.usable);
  assert.deepEqual(flags('stage'), ['oneclass', 'name']); assert.deepEqual(flags('site'), ['study']); assert.deepEqual(flags('tumour_size'), ['separates', 'name']);
  assert.deepEqual(flags('treatment'), ['level', 'name']); assert.match(p.treatment.flags[0].text, /drug \(20 of ill\)/); assert.ok(p.treatment.suspicious && p.treatment.usable); assert.deepEqual(flags('subject_id'), ['unique', 'id']);
  assert.equal(p.bmi.recorded, 54); assert.deepEqual(flags('patient_age'), ['constant']);
  const c = codeMetadata(ds, s.samples, ['age', 'colour']);
  assert.deepEqual(c.names, ['age', 'colour: green', 'colour: red']); assert.deepEqual(c.rows[3], [Number(meta.s3.age), 0, 1]); assert.match(c.notes[0], /against blue.*red has fewer than 5/);
}
{
  const st = { rank: 'Species', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: 'healthy', groupB: 'ill' } as Settings, proc = processDataset(ds, st);
  const q = metadataQuestion(ds, ds, proc, st, ['age', 'bmi', 'colour'], { study: 'site' });
  assert.equal(q.samples.length, 54); assert.ok(!q.samples.includes('s0')); assert.equal(q.all.n.missing, 6); assert.deepEqual(q.byStudy.map((r) => [r.level, r.n.used, r.eligible]), [['site 0', 14, 20], ['site 1', 20, 20], ['site 2', 20, 20]]);
  q.samples.forEach((x, i) => { assert.equal(q.y[i], s.y[s.samples.indexOf(x)]); assert.equal(q.design.rows[i][q.design.taxa], Number(meta[x].age)); });
  const plan = makePlan(q.y, { ...kfold, repeats: 1 }), m = await compareSources(q.design, q.y, q.samples, plan, ridge, { draws: 100 });
  assert.deepEqual(m.sources.map((x) => x.source), ['metadata', 'microbiome', 'both']);
  // the microbiome model is the one that the comparison page trains on these samples
  const alone = await evaluate({ rows: q.design.rows.map((r) => r.slice(0, q.design.taxa)), names: q.design.names.slice(0, q.design.taxa), taxa: q.design.taxa }, q.y, q.samples, plan, [ridge], { draws: 100 });
  assert.deepEqual(m.sources[1].metrics, alone.metrics.ridge);
  const d = m.differences.find((x) => x.a === 'both' && x.b === 'metadata' && x.metric === 'auroc')!; near(d.value, m.sources[2].metrics.auroc.value - m.sources[0].metrics.auroc.value); assert.equal(m.calibrationDifferences.length, 6);
  assert.ok(metadataTables(m, ['healthy', 'ill']).differences.rows.some((r) => r[0] === 'Microbiome and metadata'));
  await assert.rejects(compareSources(design, s.y, s.samples, makePlan(s.y, kfold), ridge), /at least one metadata field/);
  const seconds = await timeSources(q.design, q.y, plan, ridge); // the time that the page promises is measured on real fits
  assert.ok(seconds > 0 && seconds < 5, `${seconds}`);
}

// ---------- the record ----------
{
  const t = evaluationTables(all, ['healthy', 'ill']); for (const x of Object.values(t)) assert.ok(x.rows.length && x.rows.every((r) => r.length === x.head.length && r.every((v) => v !== undefined && !Number.isNaN(v))));
  assert.equal(t.predictions.rows.length, 3 * 2 * n); assert.equal(t.splits.rows.length, 2 * n); assert.equal(t.models.rows.length, 30); assert.ok(t.differences.rows.some((r) => r[0] === 'Chosen in the training folds'));
  const m = manifest(all, [lasso, ridge, forest], { shuffles: 3 }, { software: 'MADAME test', groups: ['healthy', 'ill'], selection: {} }); assert.deepEqual(JSON.parse(JSON.stringify(m)), m); assert.equal(m.splits[1][0].inner.length, 5); assert.equal(m.models[0].id, 'lasso');
}
console.log('machine learning engine: all checks passed');
