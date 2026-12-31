// Leakage probes and sensitivity checks, species level.
// node probes.mjs OUTDIR leak | panels MODEL | seeds MODEL | null MODEL FIRST LAST | mix | pairs | penalty    (MODEL lasso|forest)
import { writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { crossValidate, forestTrainTest, trainModel, trainTest, trainingFeatures } from '../../app/src/lib/methods/ml';
import { randomForest } from '../../app/src/lib/methods/rf';
import { mulberry32 } from '../../app/src/lib/stats/stats';
import { COHORTS, all, cohorts, opts, others, panel, studies, unfiltered, type Cohort } from './data';

const [out, what, model = '', from = '1', to = '10'] = process.argv.slice(2);
const fitTest = (tr: Cohort[], te: Cohort, seed = 1, y = tr.flatMap((d) => d.y), yTest = te.y) => {
  const X = tr.flatMap((d) => d.rel);
  return model === 'forest' ? forestTrainTest(X, y, te.rel, yTest, { seed: 122 + seed }) : trainTest(X, y, te.rel, yTest, opts(1, seed));
};
const save = (name: string, rows: (string | number)[][]) => writeFileSync(`${out}/${name}.tsv`, rows.map((r) => r.join('\t')).join('\n') + '\n');
const shuffle = <T,>(v: T[], rng: () => number) => { const a = [...v]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

if (what === 'leak') {
  const { data } = panel('Species');
  // 1. the forest of ml.ts is the forest of rf.ts: same out-of-bag votes, sample by sample
  for (const d of data) {
    const cols = trainingFeatures(d.rel), names = d.y.map(String);
    const ref = randomForest(d.rel.map((r) => cols.map((j) => r[j])), names, { trees: 500, seed: 123 });
    assert.deepEqual(forestTrainTest(d.rel, d.y, d.rel.slice(0, 1), [1]).oob, ref.votes);
  }
  console.log('forest: out-of-bag votes identical to rf.ts in 5 cohorts');
  // 2. reversed test labels: the same predictions. 3. test samples predicted alone: the same predictions
  const flip = (y: number[]) => y.map((v) => 1 - v);
  for (const [name, fit] of [['lasso', trainTest], ['forest', forestTrainTest]] as const) {
    const b = 1, tr = others(data, b), te = data[b], X = tr.flatMap((d) => d.rel), y = tr.flatMap((d) => d.y);
    const run = (rel: Float64Array[], yt: number[]) => (fit === trainTest ? trainTest(X, y, rel, yt, opts(1)) : forestTrainTest(X, y, rel, yt)).pred;
    const base = run(te.rel, te.y);
    assert.deepEqual(run(te.rel, flip(te.y)), base);
    for (const i of [0, 27, 54]) assert.equal(run([te.rel[i]], [te.y[i]])[0], base[i]);
    console.log(name + ': predictions do not depend on the test labels or on the other test samples');
  }
  // 4. swapped labels in the metadata of one cohort leave the shared panel unchanged
  const ds = { ...all, metadata: Object.fromEntries(Object.entries(all.metadata).map(([s, m]) => [s, m.study === COHORTS[1] ? { ...m, study_condition: m.study_condition === 'CRC' ? 'control' : 'CRC' } : m])) };
  assert.deepEqual(panel('Species', studies(ds)).taxa, panel('Species').taxa);
  console.log('panel: does not depend on the labels');
}

if (what === 'panels') {
  const app = panel('Species');
  const shipped = cohorts(all.samples, all.counts);
  const full = unfiltered(out);
  const p = (d: Cohort[]) => [...d[0].rel[0].keys()];
  const found = (d: Cohort, j: number) => d.rel.some((r) => r[j] > 0);
  const prevalence = (d: Cohort[], j: number) => d.reduce((s, c) => s + c.rel.filter((r) => r[j] > 0).length, 0) / d.reduce((s, c) => s + c.rel.length, 0);
  const pick = (d: Cohort[], cols: number[]) => d.map((c) => ({ ...c, rel: c.rel.map((r) => Float64Array.from(cols, (j) => r[j])) }));
  const every = pick(shipped, p(shipped).filter((j) => shipped.every((d) => found(d, j))));
  const gap = Math.max(...every.flatMap((d, s) => d.rel.flatMap((r, i) => [...r].map((v, j) => Math.abs(v - app.data[s].rel[i][j])))));
  assert(gap < 1e-12, 'the rebuilt panel is not the panel of the app: ' + gap);
  const rows: (string | number)[][] = [];
  COHORTS.forEach((name, b) => {
    const rules: [string, Cohort[]][] = [
      ['app', app.data],
      ['train_present', pick(shipped, p(shipped).filter((j) => others(shipped, b).every((d) => found(d, j))))],
      ['train_prev10', pick(full, p(full).filter((j) => prevalence(others(full, b), j) >= 0.1))],
      ['no_filter', full],
    ];
    for (const [rule, d] of rules) { const a = fitTest(others(d, b), d[b]).auc; rows.push([model, rule, name, d[0].rel[0].length, a.auc.toFixed(4), a.ci[0].toFixed(4), a.ci[1].toFixed(4)]); console.log(rows.at(-1)!.join(' ')); }
  });
  save('panels_' + model, rows);
}

if (what === 'seeds') {
  const { data } = panel('Species');
  save('seeds_' + model, data.flatMap((d, b) => [1, 2, 3, 4, 5].map((seed) => [model, d.name, seed, fitTest(others(data, b), d, seed).auc.auc.toFixed(4)])));
}

if (what === 'null') {
  // training labels shuffled within each training cohort: the held-out AUROC must scatter around 0.5
  const { data } = panel('Species'), rows: (string | number)[][] = [];
  for (let k = Number(from); k <= Number(to); k++) data.forEach((d, b) => {
    const rng = mulberry32(1000 * k + b), tr = others(data, b);
    rows.push([model, d.name, k, fitTest(tr, d, k, tr.flatMap((t) => shuffle(t.y, rng))).auc.auc.toFixed(4)]);
  });
  save(`null_${model}_${from}`, rows);
}

if (what === 'mix') {
  // FengQ_2015 left out, forest, 60 shuffles: labels shuffled within each training cohort (its share of cases stays) or over all of them
  const { data } = panel('Species'), tr = others(data, 0), X = tr.flatMap((d) => d.rel);
  const auc: Record<string, number[]> = { 'within each cohort': [], 'over all cohorts': [] };
  for (let k = 101; k <= 160; k++) for (const how in auc) {
    const rng = mulberry32(7777 * k), y = how === 'over all cohorts' ? shuffle(tr.flatMap((d) => d.y), rng) : tr.flatMap((d) => shuffle(d.y, rng));
    auc[how].push(forestTrainTest(X, y, data[0].rel, data[0].y, { seed: k }).auc.auc);
  }
  for (const [how, v] of Object.entries(auc)) {
    const m = v.reduce((a, b) => a + b, 0) / v.length, se = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1) / v.length);
    console.log(`FengQ_2015, forest, labels shuffled ${how}: mean AUROC ${m.toFixed(3)}, standard error ${se.toFixed(3)}`);
  }
}

if (what === 'pairs') {
  // two pairs of near-identical profiles in YuJ_2015, kept in one fold
  const { data } = panel('Species'), d = data[COHORTS.indexOf('YuJ_2015')];
  const pair: Record<string, string> = { 'SZAXPI003435-11': 'SZAXPI015250-39', 'SZAXPI017582-94': 'SZAXPI015237-23' };
  const blocks = d.samples.map((s) => { const id = s.split(':')[1]; return pair[id] ?? id; });
  assert.equal(new Set(blocks).size, d.samples.length - 2);
  const a = [], b = [];
  for (const seed of [1, 2, 3, 4, 5]) { a.push((await crossValidate(d.rel, d.y, opts(1, seed))).auc.auc); b.push((await crossValidate(d.rel, d.y, { ...opts(1, seed), blocks })).auc.auc); }
  const f = (v: number[]) => v.map((x) => x.toFixed(3)).join(' ') + ' mean ' + (v.reduce((s, x) => s + x, 0) / v.length).toFixed(3);
  console.log('YuJ_2015 lasso cross-validation, seeds 1 to 5\n  as in the app: ' + f(a) + '\n  pairs kept together: ' + f(b));
}

if (what === 'penalty') {
  // how weak a penalty does the inner cross-validation choose? (lasso, seed 1)
  for (const [name, d] of [['app', panel('Species').data], ['no_filter', unfiltered(out)]] as const) d.forEach((c, b) => {
    const X = others(d, b).flatMap((t) => t.rel), y = others(d, b).flatMap((t) => t.y);
    const { fit, lambda } = trainModel(X, y, opts(1), mulberry32(1));
    console.log(name, c.name, 'penalty', lambda.toFixed(5), 'taxa used', fit.beta.filter((v) => v !== 0).length);
  });
}
