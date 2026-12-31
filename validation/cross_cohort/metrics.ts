// The panel chosen on the training cohorts alone as a full analysis, and metrics beyond AUROC for it and for the panel of the app.
// node metrics.mjs OUTDIR fit RANK PANEL MODEL | seeds MODEL | source MODEL | proof MODEL | control | metrics    (PANEL shared|training, MODEL lasso|enet|ridge|forest)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { aucDeLong, forestTrainTest, prCurve, trainModel, trainTest } from '../../app/src/lib/methods/ml';
import { mulberry32 } from '../../app/src/lib/stats/stats';
import { COHORTS, all, cohorts, opts, others, panel, studies, unfiltered, type Cohort } from './data';

const [out, what, ...args] = process.argv.slice(2);
const save = (name: string, rows: (string | number)[][]) => writeFileSync(`${out}/${name}.tsv`, rows.map((r) => r.join('\t')).join('\n') + '\n');
const ALPHA: Record<string, number> = { lasso: 1, enet: 0.5, ridge: 0 };
const rel = (d: Cohort[]) => d.flatMap((c) => c.rel), lab = (d: Cohort[]) => d.flatMap((c) => c.y);
const pick = (c: Cohort, cols: number[]): Cohort => ({ ...c, rel: c.rel.map((r) => Float64Array.from(cols, (j) => r[j])) });
const predict = (model: string, tr: Cohort[], te: Cohort, seed = 1) =>
  model === 'forest' ? forestTrainTest(rel(tr), lab(tr), te.rel, te.y, { seed: 122 + seed }) : trainTest(rel(tr), lab(tr), te.rel, te.y, opts(ALPHA[model], seed));
/** species found in at least 10% of the training samples; sees nothing but the training cohorts */
const trainingPanel = (tr: Cohort[]) => { const X = rel(tr); return [...X[0].keys()].filter((j) => X.filter((r) => r[j] > 0).length / X.length >= 0.1); };

if (what === 'fit') {
  const [rank, rule, model] = args;
  const data = rule === 'shared' ? panel(rank).data : unfiltered(out);
  const rows: (string | number)[][] = [];
  const run = (scheme: string, name: string, tr: Cohort[], te: Cohort) => {
    const cols = rule === 'shared' ? [...te.rel[0].keys()] : trainingPanel(tr);
    // 12 digits: 250 of 500 votes, added up in steps of 0.002, must be 0.5
    predict(model, tr.map((c) => pick(c, cols)), pick(te, cols)).pred.forEach((p, i) => rows.push([rank, rule, model, scheme, name, te.name, cols.length, te.samples[i], te.y[i], Number(p.toPrecision(12))]));
  };
  data.forEach((te, b) => run('loso', 'others', others(data, b), te));
  data.forEach((tr, a) => data.forEach((te, b) => { if (a !== b) run('transfer', tr.name, [tr], te); }));
  save(`mpred_${rank}_${rule}_${model}`, rows);
}

if (what === 'seeds') {
  const [model] = args, data = unfiltered(out);
  save('tseeds_' + model, data.flatMap((te, b) => {
    const tr = others(data, b), cols = trainingPanel(tr);
    return [1, 2, 3, 4, 5].map((seed) => [model, te.name, seed, predict(model, tr.map((c) => pick(c, cols)), pick(te, cols), seed).auc.auc.toFixed(4)]);
  }));
}

if (what === 'source') {
  // MMUPHin kept species that reach 1e-5 in at least five of all 551 samples. Here that rule is repeated on the training samples alone.
  const [model] = args, data = unfiltered(out);
  const total = (r: Float64Array) => r.reduce((s, v) => s + v, 0);
  save('source_' + model, data.map((te, b) => {
    const X = rel(others(data, b)), keep = [...X[0].keys()].filter((j) => X.filter((r) => r[j] >= 1e-5).length >= 5);
    const again = data.map((c) => pick(c, keep)).map((c) => ({ ...c, rel: c.rel.map((r) => { const t = total(r); return r.map((v) => v / t); }) }));
    const one = (d: Cohort[], cols: number[]) => predict(model, others(d, b).map((c) => pick(c, cols)), pick(d[b], cols));
    const a = one(data, trainingPanel(others(data, b))), z = one(again, trainingPanel(others(again, b)));
    return [model, te.name, keep.length, trainingPanel(others(again, b)).length, a.auc.auc.toFixed(6), z.auc.auc.toFixed(6), Math.max(...a.pred.map((p, i) => Math.abs(p - z.pred[i]))).toFixed(6)];
  }));
}

if (what === 'proof') {
  // The table is changed in the held-out samples only and goes through every step again: totals, panel, screen, scaling, penalty, fit.
  const [model] = args;
  const [head, ...lines] = readFileSync(`${out}/unfiltered.tsv`, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
  const samples = head.slice(1), table = lines.map((l) => l.slice(1).map(Number));
  const study = samples.map((s) => all.metadata[s].study);
  const change = (hit: (cohort: string) => boolean) => { const rng = mulberry32(7); return table.map((r) => r.map((v, j) => (hit(study[j]) ? (rng() < 0.3 ? 0 : 10 ** (-6 * rng())) : v))); };
  const model_ = (tr: Cohort[], original: Cohort) => {
    const cols = trainingPanel(tr), d = tr.map((c) => pick(c, cols));
    // a forest is compared by its out-of-bag votes and by its votes for the unchanged held-out samples
    if (model === 'forest') { const f = predict(model, d, pick(original, cols)) as ReturnType<typeof forestTrainTest>; return { cols, oob: f.oob, votes: f.pred }; }
    const { fit, np, columns, lambda } = trainModel(rel(d), lab(d), opts(ALPHA[model]), mulberry32(1));
    return { cols, columns, lambda, b0: fit.b0, beta: fit.beta, mean: np.mean, sd: np.sd };
  };
  const base = cohorts(samples, table);
  COHORTS.forEach((name, b) => {
    const now = cohorts(samples, change((c) => c === name));
    assert.notDeepEqual(now[b].rel, base[b].rel);
    assert.deepEqual(model_(others(now, b), base[b]), model_(others(base, b), base[b]));
    const alone = cohorts(samples, change((c) => c !== name)), far = base[(b + 1) % 5];
    assert.deepEqual(model_([alone[b]], far), model_([base[b]], far));
  });
  console.log(`${model}: training-derived panel and model identical after new abundances in the held-out cohort (5 fits) and in the four cohorts not used for a transfer (5 fits)`);
}

if (what === 'control') {
  // The same kind of change must reach the model through the panel of the app: one species that the LASSO uses is set to 0 in the held-out cohort alone.
  const app = panel('Species').data, b = 1, taxa = panel('Species').taxa, model = (d: Cohort[]) => trainModel(rel(others(d, b)), lab(others(d, b)), opts(1), mulberry32(1));
  const base = model(app), n = (j: number) => app[b].rel.filter((r) => r[j] > 0).length;
  const j = base.columns.filter((_, k) => base.fit.beta[k] !== 0).sort((p, q) => n(p) - n(q))[0];
  const row = all.features.findIndex((f) => f.replace(/^s__/, '').replace(/_/g, ' ') === taxa[j]);
  const counts = all.counts.map((r, i) => (i === row ? r.map((v, s) => (all.metadata[all.samples[s]].study === COHORTS[b] ? 0 : v)) : r));
  const less = panel('Species', studies({ ...all, counts })), now = model(less.data);
  assert.equal(less.taxa.length, taxa.length - 1);
  const coef = (m: typeof base, names: string[]) => new Map(m.columns.map((c, k) => [names[c], m.fit.beta[k]]));
  const was = coef(base, taxa), is = coef(now, less.taxa);
  console.log(`control, panel of the app, LASSO: ${taxa[j]} (in ${n(j)} of ${app[b].y.length} samples) set to 0 in ${COHORTS[b]} alone: ${taxa.length} to ${less.taxa.length} species, its coefficient ${was.get(taxa[j])!.toFixed(3)} is lost, largest change of another coefficient ${Math.max(...[...is].map(([t, v]) => Math.abs(v - was.get(t)!))).toFixed(3)}`);
}

if (what === 'metrics') {
  const Z = 1.959964, NA = 'NA';
  const logit = (p: number) => { const c = Math.min(0.999, Math.max(0.001, p)); return Math.log(c / (1 - c)); };
  /** y ~ a + b * x by Newton steps; with slope = false b stays 1. Returns estimate and standard error of the last coefficient. */
  const logistic = (x: number[], y: number[], slope: boolean): [number, number] => {
    let a = 0, b = slope ? 0 : 1, se = NaN;
    for (let it = 0; it < 100; it++) {
      let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
      x.forEach((v, i) => { const q = 1 / (1 + Math.exp(-a - b * v)), w = q * (1 - q); g0 += y[i] - q; g1 += (y[i] - q) * v; h00 += w; h01 += w * v; h11 += w * v * v; });
      const det = h00 * h11 - h01 * h01, da = slope ? (h11 * g0 - h01 * g1) / det : g0 / h00, db = slope ? (h00 * g1 - h01 * g0) / det : 0;
      a += da; b += db; se = Math.sqrt(slope ? h00 / det : 1 / h00);
      if (Math.abs(da) + Math.abs(db) < 1e-10) return [slope ? b : a, se];
    }
    return [NaN, NaN];
  };
  const quantile = (v: number[], q: number) => { const s = [...v].sort((a, b) => a - b), h = (s.length - 1) * q, k = Math.floor(h); return s[k] + (h - k) * ((s[k + 1] ?? s[k]) - s[k]); };
  const rows: (string | number)[][] = [];
  const order = (f: string) => ['lasso', 'enet', 'ridge', 'forest'].findIndex((m) => f.includes(m)) + (f.includes('Genus') ? 20 : 0) + (f.includes('shared') ? 10 : 0);
  for (const file of readdirSync(out).filter((f) => f.startsWith('mpred_')).sort((a, b) => order(a) - order(b))) {
    const sets = new Map<string, string[][]>();
    for (const l of readFileSync(`${out}/${file}`, 'utf8').trimEnd().split('\n')) { const c = l.split('\t'), k = c.slice(0, 7).join('\t'); if (!sets.has(k)) sets.set(k, []); sets.get(k)!.push(c); }
    for (const [key, s] of sets) {
      const y = s.map((c) => Number(c[8])), p = s.map((c) => Number(c[9])), n = y.length, cases = y.reduce((a, b) => a + b, 0), flat = new Set(p).size === 1;
      const auc = aucDeLong(p, y), rng = mulberry32(1);
      const pos = p.filter((_, i) => y[i] === 1), neg = p.filter((_, i) => y[i] === 0), yb = [...pos.map(() => 1), ...neg.map(() => 0)];
      const draw = (v: number[]) => v.map(() => v[Math.floor(rng() * v.length)]);
      const boot = Array.from({ length: 2000 }, () => prCurve([...draw(pos), ...draw(neg)], yb).ap);
      const tp = pos.filter((v) => v >= 0.5).length, fp = neg.filter((v) => v >= 0.5).length, fn = cases - tp, tn = neg.length - fp;
      const sens = tp / cases, spec = tn / neg.length, den = Math.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn));
      const x = p.map(logit), [citl, se0] = logistic(x, y, false), [slope, se1] = flat ? [NaN, NaN] : logistic(x, y, true);
      const f = (v: number) => (Number.isFinite(v) ? v.toFixed(6) : NA), ci = (v: number, se: number) => [f(v), f(v - Z * se), f(v + Z * se)];
      rows.push([...key.split('\t'), n, cases, f(auc.auc), ...(flat ? [NA, NA] : auc.ci.map(f)), f(prCurve(p, y).ap), ...(flat ? [NA, NA] : [f(quantile(boot, 0.025)), f(quantile(boot, 0.975))]), f(cases / n),
        0.5, tp, fn, tn, fp, f(sens), f(spec), f((sens + spec) / 2), f((tp * tn - fp * fn) / den),
        f(p.reduce((a, v, i) => a + (v - y[i]) ** 2, 0) / n), f((cases / n) * (1 - cases / n)), f(p.reduce((a, b) => a + b, 0) / n), ...ci(citl, se0), ...ci(slope, se1)]);
    }
  }
  save('metrics', [['rank', 'panel', 'model', 'scheme', 'train', 'cohort', 'features', 'n', 'cases', 'auroc', 'auroc_lo', 'auroc_hi', 'ap', 'ap_lo', 'ap_hi', 'ap_chance', 'threshold', 'tp', 'fn', 'tn', 'fp',
    'sensitivity', 'specificity', 'balanced_accuracy', 'mcc', 'brier', 'brier_constant', 'mean_probability', 'citl', 'citl_lo', 'citl_hi', 'slope', 'slope_lo', 'slope_hi'], ...rows]);
  console.log(rows.length, 'rows');
}
