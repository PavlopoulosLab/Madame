// node run.mjs OUTDIR metrics | probes | folds SCHEME MODEL | null FIRST LAST | subjects FIRST LAST | single FIRST LAST | panel FIRST LAST | reference MODEL
// Built and run from validation/; the commands are in REPORT.md.
import { strict as assert } from 'node:assert';
import { LEARNERS } from '../../app/src/lib/ml/learners';
import { applyPlatt, platt } from '../../app/src/lib/ml/calibrate';
import { evaluate } from '../../app/src/lib/ml/evaluate';
import { calibration, isClear, METRICS, scorer } from '../../app/src/lib/ml/metrics';
import { screen } from '../../app/src/lib/ml/prep';
import { makePlan, type PlanOptions } from '../../app/src/lib/ml/plan';
import type { Evaluation, ModelId } from '../../app/src/lib/ml/types';
import { unfiltered } from '../cross_cohort/data';
import { cohorts, community, mulberry32, randNormal, save, shuffle, shuffleWithin } from './common';

const [out, what, a = '', b = ''] = process.argv.slice(2), ALL = Object.keys(LEARNERS) as ModelId[], models = ALL.map((m) => LEARNERS[m]);
const places = (n: number) => Array.from({ length: n }, (_, i) => i);
const range = () => places(Number(b) - Number(a) + 1).map((k) => k + Number(a));
const prep = { norm: 'log.std' as const, minMax: 0.001, minPrevalence: 0, top: 0 };
/** AUROC of every model, of the rule inside the training folds, and of the best row of the table */
const aurocs = (e: Evaluation) => { const v = e.runs.map((r) => { if (r.error) throw Error(`${r.name}: ${r.error}`); return e.metrics[r.id].auroc.value; }); return [...v, e.chosen!.metrics.auroc.value, Math.max(...v)]; };
const HEAD = [...ALL, 'chosen inside', 'best row'];

if (what === 'metrics') {
  // random predictions: 300 sets, with ties, uneven classes, and repeated samples as weights
  const long: (string | number)[][] = [], own: (string | number)[][] = [], num = (v: number) => (Number.isFinite(v) ? v : 'NA');
  for (let k = 0; k < 300; k++) {
    const rng = mulberry32(k + 1), n = 20 + Math.floor(180 * rng()), share = 0.1 + 0.8 * rng(), digits = 1 + (k % 4), y = places(n).map((i) => (i < 2 ? i : Number(rng() < share))), effect = 2 * rng();
    const s = y.map((v) => Number((randNormal(rng) + effect * v).toFixed(digits))), p = s.map((v) => 1 / (1 + Math.exp(-v))), call = p.map((v) => Number(v >= 0.5)), w = y.map((_, i) => (i < 2 ? 1 : Math.floor(3 * rng())));
    const c = calibration(p, y), cw = calibration(p, y, w), f = platt(s, y)!, cal = applyPlatt(f, s);
    [scorer(p, call, y)(), scorer(p, call, y)(w)].forEach((m, q) => own.push([k, q, ...METRICS.map((id) => num(m[id])), num((q ? cw : c).intercept), num((q ? cw : c).slope), f.slope, f.shift]));
    y.forEach((v, i) => long.push([k, v, s[i], p[i], call[i], w[i], cal[i]]));
  }
  save(out, 'metrics_in', ['set', 'y', 'score', 'p', 'call', 'w', 'platt'], long); save(out, 'metrics_madame', ['set', 'weighted', ...METRICS, 'intercept', 'slope', 'a', 'b'], own);
}

if (what === 'probes') {
  // one outer split of the real data; the test labels and the other test samples have no way in
  const d = cohorts([], ['FengQ_2015', 'VogtmannE_2016', 'ZellerG_2014']), plan = makePlan(d.y, { scheme: 'study', folds: 0, repeats: 1, innerFolds: 5, seed: 1, studies: d.study });
  const turned = d.y.map((v, i) => (d.study[i] === 'ZellerG_2014' ? 1 - v : v)), rng = mulberry32(1), noise = d.design.rows.map((r, i) => (d.study[i] === 'ZellerG_2014' ? r.map(() => rng() / r.length) : r));
  const k = plan.repeats[0].findIndex((s) => s.name === 'ZellerG_2014'), { train, test } = plan.repeats[0][k], o = { draws: 2, threshold: 'balanced' as const };
  const split = (y: number[]) => ({ ...plan, repeats: [[plan.repeats[0][k], { ...plan.repeats[0][k], train: test, test: train, inner: makePlan(test.map((i) => y[i]), { scheme: 'kfold', folds: 5, repeats: 1, innerFolds: 2, seed: 1 }).repeats[0].map(({ train, test }) => ({ train, test })) }]] });
  for (const m of a ? [LEARNERS[a as ModelId]] : models) {
    const go = async (rows: Float64Array[], y: number[]) => { const e = await evaluate({ ...d.design, rows }, y, d.samples, split(y), [m], o); assert.equal(e.runs[0].error, ''); return e.runs[0]; };
    const base = await go(d.design.rows, d.y), labels = await go(d.design.rows, turned), table = await go(noise, d.y);
    assert.deepEqual(test.map((i) => labels.prob[0][i]), test.map((i) => base.prob[0][i])); assert.deepEqual(labels.folds[0], base.folds[0]); assert.deepEqual(table.folds[0], base.folds[0]);
    assert.notDeepEqual(labels.folds[1], base.folds[1]); // the probe can fail: where these samples train, they matter
    const f = m.fit(train.map((i) => d.design.rows[i]), train.map((i) => d.y[i]), d.design.taxa, { inner: plan.repeats[0][k].inner, prep, seed: 123, classWeight: 'none' }), rows = test.map((i) => d.design.rows[i]), whole = f.score(rows);
    for (const i of [0, 40, 90, test.length - 1]) assert.equal(f.score([rows[i]])[0], whole[i]);
    console.log(`${m.name}: reversed test labels give the same model and predictions; replaced test abundances give the same model; a sample alone gets the same score`);
  }
}

if (what === 'folds') {
  // the five cohorts; table and splits for the same analysis in scikit-learn
  const d = cohorts(), o: PlanOptions = { scheme: a as 'kfold', folds: 5, repeats: 2, innerFolds: 5, seed: 1, studies: d.study }, plan = makePlan(d.y, o);
  if (b === 'table') {
    save(out, 'table', ['sample', 'study', 'y', ...d.design.names], d.samples.map((s, i) => [s, d.study[i], d.y[i], ...d.design.rows[i]]));
    for (const scheme of ['kfold', 'study'] as const) save(out, `splits_${scheme}`, ['repeat', 'split', 'inner', 'i'], makePlan(d.y, { ...o, scheme }).repeats.flatMap((splits, r) => splits.flatMap((s, k) => [...s.test.map((i) => [r, k, -1, i]), ...s.inner.flatMap((f, q) => f.test.map((i) => [r, k, q, s.train[i]]))])));
  } else {
    const e = await evaluate(d.design, d.y, d.samples, plan, [LEARNERS[b as ModelId]], { draws: 1000 }), r = e.runs[0];
    if (r.error) throw Error(r.error);
    save(out, `pred_${a}_${b}`, ['repeat', 'i', 'score', 'prob'], r.score.flatMap((v, k) => v.map((s, i) => [k, i, s, r.prob[k][i]])));
    save(out, `own_${a}_${b}`, ['scheme', 'model', 'metric', 'value', 'lo', 'hi'], [...METRICS.map((m) => { const x = e.metrics[b][m]; return [a, b, m, x.value, x.ci[0], x.ci[1]]; }), [a, b, 'seconds', r.fitMs / 1000, NaN, NaN]]);
    console.log(a, b, e.metrics[b].auroc.value.toFixed(3), Math.round(r.fitMs / 1000) + ' s');
  }
}

if (what === 'null') {
  // labels moved within each cohort; two cohorts, 211 samples
  const d = cohorts([], ['FengQ_2015', 'VogtmannE_2016']);
  const rows: (string | number)[][] = [];
  for (const k of range()) { const y = shuffleWithin(d.y, d.study, mulberry32(1000 + k)); const e = await evaluate(d.design, y, d.samples, makePlan(y, { scheme: 'kfold', folds: 5, repeats: 1, innerFolds: 5, seed: k }), models, { draws: 500, choose: true }); rows.push([k, ...aurocs(e), ...e.runs.map((r) => { const c = e.metrics[r.id].auroc.ci; return Number(c[0] > 0.5 || c[1] < 0.5); }), e.differences.filter((x) => x.metric === 'auroc' && isClear(x)).length]); }
  save(out, `null_${a}`, ['run', ...HEAD, ...ALL.map((m) => `${m} excludes 0.5`), 'clear differences of 21'], rows);
}

if (what === 'subjects') {
  // 40 people with 4 samples each and a community of their own; the group of a person is drawn at random. Kept together, and not.
  const rows: (string | number)[][] = [];
  for (const k of range()) {
    const rng = mulberry32(k), person = places(160).map((i) => Math.floor(i / 4)), own = places(40).map(() => places(60).map(() => 1.5 * randNormal(rng))), design = community(160, 60, rng, (i, j) => own[person[i]][j]);
    const group = shuffle(places(40).map((i) => i % 2), rng), y = person.map((q) => group[q]), blocks = person.map((q) => `person ${q}`), o = { scheme: 'kfold' as const, folds: 5, repeats: 1, innerFolds: 5, seed: k };
    rows.push([k, 'kept together', ...aurocs(await evaluate(design, y, blocks, makePlan(y, { ...o, blocks }), models, { blocks, draws: 20, choose: true }))]);
    rows.push([k, 'not kept together', ...aurocs(await evaluate(design, y, blocks, makePlan(y, o), models, { draws: 20, choose: true }))]);
  }
  save(out, `subjects_${a}`, ['run', 'samples of a person', ...HEAD], rows);
}

if (what === 'single') {
  // one sample left out at a time, nothing to find: the known pull below 0.5
  const fast = (['lasso', 'ridge', 'svm_linear'] as const).map((m) => LEARNERS[m]), rows: (string | number)[][] = [];
  for (const k of range()) {
    const rng = mulberry32(k), design = community(40, 40, rng, () => 0), y = shuffle(places(40).map((i) => i % 2), rng), names = y.map((_, i) => `s${i}`), o = { folds: 5, repeats: 5, innerFolds: 5, seed: k };
    for (const scheme of ['subject', 'kfold'] as const) { const e = await evaluate(design, y, names, makePlan(y, { ...o, scheme }), fast, { draws: 2 }); rows.push([k, scheme, ...fast.map((m) => e.metrics[m.id].auroc.value)]); }
  }
  save(out, `single_${a}`, ['run', 'scheme', ...fast.map((m) => m.id)], rows);
}

if (what === 'panel') {
  // ten taxa out of 400 without any signal, 60 samples: chosen again in every training set, and chosen once with all samples (wrong)
  const fast = (['ridge', 'forest', 'svm_linear'] as const).map((m) => LEARNERS[m]), rows: (string | number)[][] = [];
  for (const k of range()) {
    const rng = mulberry32(k), design = community(60, 400, rng, () => 0), y = shuffle(places(60).map((i) => i % 2), rng), names = y.map((_, i) => `s${i}`), plan = makePlan(y, { scheme: 'kfold', folds: 5, repeats: 2, innerFolds: 5, seed: k });
    const p = { ...prep, top: 10 }, chosen = screen(design.rows, y, 400, p), before = { rows: design.rows.map((r) => Float64Array.from(chosen, (j) => r[j])), names: chosen.map((j) => design.names[j]), taxa: 10 };
    for (const [how, d, o] of [['in every training set', design, p], ['once, with all samples', before, prep]] as const) { const e = await evaluate(d, y, names, plan, fast, { prep: o, draws: 2 }); rows.push([k, how, ...fast.map((m) => e.metrics[m.id].auroc.value)]); }
  }
  save(out, `panel_${a}`, ['run', 'taxa chosen', ...fast.map((m) => m.id)], rows);
}

if (what === 'reference') {
  // the leave-one-study-out result of ../cross_cohort (training-derived panel) through this engine; needs unfiltered.tsv from cross_cohort/unfiltered.R
  const data = unfiltered(out), y = data.flatMap((d) => d.y), study = data.flatMap((d) => d.y.map(() => d.name)), rows = data.flatMap((d) => d.rel);
  const plan = makePlan(y, { scheme: 'study', folds: 0, repeats: 1, innerFolds: 5, seed: 1, studies: study });
  const e = await evaluate({ rows, names: places(rows[0].length).map(String), taxa: rows[0].length }, y, data.flatMap((d) => d.samples), plan, [LEARNERS[a as ModelId]], { prep: { ...prep, minPrevalence: 0.1 }, draws: 2 }), r = e.runs[0];
  if (r.error) throw Error(r.error);
  const each = data.map((d) => { const at = places(y.length).filter((i) => study[i] === d.name), v = at.map((i) => r.score[0][i]), t = at.map((i) => y[i]); return scorer(v, v.map(() => 0), t)().auroc; });
  save(out, `reference_${a}`, ['model', ...data.map((d) => d.name), 'mean'], [[a, ...each, each.reduce((s, v) => s + v, 0) / each.length]]);
}
