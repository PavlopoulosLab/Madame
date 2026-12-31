// Machine learning for microbiome case/control prediction, following SIAMCAT (Wirbel et al. 2021, Genome Biol):
// log.std normalisation fitted inside each training fold, elastic-net logistic regression (glmnet's coordinate descent),
// lambda tuned by inner cross-validation, repeated stratified (optionally subject-blocked) outer CV, out-of-fold
// predictions averaged over repeats, AUROC with DeLong CI, AUPRC, feature weights and robustness.
import { chi2Upper, median, mulberry32, tTwoSided } from '../stats/stats';
import { isMissing, notRecorded } from '../core/missing';
import { reportProgress } from '../progress';

export type Norm = 'log.std' | 'clr.std';
export interface MLOptions { alpha: number; folds: number; repeats: number; innerFolds: number; nLambda: number; norm: Norm; seed: number; blocks?: string[] }

// ---------- elastic-net logistic regression (glmnet-style, features already standardised) ----------
export interface ENFit { b0: number; beta: Float64Array }
/**
 * Minimise −(1/n)·loglik + λ[(1−α)/2·‖β‖² + α‖β‖₁] by IRLS + cyclic coordinate descent (Friedman, Hastie & Tibshirani 2010).
 * X: n × p (rows = samples), y ∈ {0,1}. Warm start from `init`.
 * A step that raises the objective is halved until it does not: on nearly separable data full steps overshoot and never settle.
 */
export function enetLogistic(X: Float64Array[], y: number[], lambda: number, alpha: number, init?: ENFit, maxOuter = 100): ENFit {
  const n = X.length, p = X[0]?.length ?? 0;
  const beta = init ? Float64Array.from(init.beta) : new Float64Array(p);
  let b0 = init ? init.b0 : Math.log((y.reduce((a, b) => a + b, 0) + 1e-9) / (n - y.reduce((a, b) => a + b, 0) + 1e-9));
  const eta = new Float64Array(n);
  const recompute = () => { for (let i = 0; i < n; i++) { let s = b0; const xi = X[i]; for (let j = 0; j < p; j++) if (beta[j] !== 0) s += xi[j] * beta[j]; eta[i] = s; } };
  const objective = () => {
    let s = 0, pen = 0;
    for (let i = 0; i < n; i++) s += Math.max(eta[i], 0) + Math.log1p(Math.exp(-Math.abs(eta[i]))) - y[i] * eta[i];
    for (let j = 0; j < p; j++) pen += ((1 - alpha) / 2) * beta[j] ** 2 + alpha * Math.abs(beta[j]);
    return s / n + lambda * pen;
  };
  recompute();
  let current = objective();
  const w = new Float64Array(n), z = new Float64Array(n), r = new Float64Array(n);
  for (let outer = 0; outer < maxOuter; outer++) {
    for (let i = 0; i < n; i++) {
      const pr = 1 / (1 + Math.exp(-eta[i]));
      const pc = Math.min(1 - 1e-5, Math.max(1e-5, pr));
      w[i] = pc * (1 - pc);
      z[i] = eta[i] + (y[i] - pr) / w[i];
      r[i] = z[i] - eta[i]; // working residual
    }
    let maxDelta = 0;
    const b0Old = b0, betaOld = Float64Array.from(beta);
    let full = true; // sweep all features, then only the non-zero ones until they settle, then all again
    for (let inner = 0; inner < 1000; inner++) {
      let dMax = 0;
      // intercept
      let sw = 0, swr = 0;
      for (let i = 0; i < n; i++) { sw += w[i]; swr += w[i] * r[i]; }
      const d0 = swr / sw;
      if (d0 !== 0) { b0 += d0; for (let i = 0; i < n; i++) r[i] -= d0; dMax = Math.max(dMax, Math.abs(d0) * Math.sqrt(sw / n)); }
      for (let j = 0; j < p; j++) {
        if (!full && beta[j] === 0) continue;
        let num = 0, den = 0;
        for (let i = 0; i < n; i++) { const x = X[i][j]; num += w[i] * x * r[i]; den += w[i] * x * x; }
        num = num / n + (den / n) * beta[j];
        const v = den / n;
        const st = Math.sign(num) * Math.max(0, Math.abs(num) - lambda * alpha);
        const nb = st / (v + lambda * (1 - alpha));
        const d = nb - beta[j];
        if (d !== 0) { beta[j] = nb; for (let i = 0; i < n; i++) r[i] -= d * X[i][j]; dMax = Math.max(dMax, v * d * d); }
      }
      maxDelta = dMax;
      if (dMax >= 1e-7) full = false;
      else if (full) break;
      else full = true;
    }
    const old = Float64Array.from(eta);
    recompute();
    let next = objective();
    for (let half = 0; half < 40 && !(next <= current + 1e-12); half++) {
      b0 = (b0 + b0Old) / 2;
      for (let j = 0; j < p; j++) beta[j] = (beta[j] + betaOld[j]) / 2;
      recompute();
      next = objective();
    }
    current = next;
    let ch = 0;
    for (let i = 0; i < n; i++) ch = Math.max(ch, Math.abs(eta[i] - old[i]));
    if (ch < 1e-6 && maxDelta < 1e-7) break;
  }
  return { b0, beta };
}

/** glmnet's default lambda path for logistic regression: λmax = max|x'(y−ȳ)|/(n·α), down to ratio·λmax, log-spaced (0.01, or 1e-4 when n > p). */
export function lambdaPath(X: Float64Array[], y: number[], alpha: number, nLambda: number, ratio = X.length > X[0].length ? 1e-4 : 1e-2): number[] {
  const n = X.length, p = X[0].length;
  const ybar = y.reduce((a, b) => a + b, 0) / n;
  let mx = 0;
  for (let j = 0; j < p; j++) { let s = 0; for (let i = 0; i < n; i++) s += X[i][j] * (y[i] - ybar); mx = Math.max(mx, Math.abs(s) / n); }
  const lmax = mx / Math.max(alpha, 1e-3);
  return Array.from({ length: nLambda }, (_, k) => lmax * Math.pow(ratio, k / (nLambda - 1)));
}

export const predictProb = (f: ENFit, x: Float64Array) => { let s = f.b0; for (let j = 0; j < x.length; j++) s += x[j] * f.beta[j]; return 1 / (1 + Math.exp(-s)); };

// ---------- metrics ----------
/** AUROC (= Mann–Whitney U / n1n0) with DeLong (1988) standard error and 95% CI, as pROC::ci.auc(method = "delong"). */
export function aucDeLong(pred: number[], y: number[]): { auc: number; se: number; ci: [number, number] } {
  const pos = pred.filter((_, i) => y[i] === 1), neg = pred.filter((_, i) => y[i] === 0);
  const m = pos.length, n = neg.length;
  const psi = (a: number, b: number) => (a > b ? 1 : a === b ? 0.5 : 0);
  const V10 = pos.map((a) => neg.reduce((s, b) => s + psi(a, b), 0) / n);
  const V01 = neg.map((b) => pos.reduce((s, a) => s + psi(a, b), 0) / m);
  const auc = V10.reduce((a, b) => a + b, 0) / m;
  const v10 = V10.reduce((s, v) => s + (v - auc) ** 2, 0) / Math.max(1, m - 1);
  const v01 = V01.reduce((s, v) => s + (v - auc) ** 2, 0) / Math.max(1, n - 1);
  const se = Math.sqrt(v10 / m + v01 / n);
  return { auc, se, ci: [Math.max(0, auc - 1.959964 * se), Math.min(1, auc + 1.959964 * se)] };
}
/** ROC curve points (FPR, TPR) over all thresholds. */
export function rocCurve(pred: number[], y: number[]): [number, number][] {
  const o = pred.map((p, i) => [p, y[i]] as [number, number]).sort((a, b) => b[0] - a[0]);
  const P = y.filter((v) => v === 1).length, N = y.length - P;
  const pts: [number, number][] = [[0, 0]];
  let tp = 0, fp = 0;
  for (let k = 0; k < o.length; k++) {
    if (o[k][1] === 1) tp++; else fp++;
    if (k === o.length - 1 || o[k + 1][0] !== o[k][0]) pts.push([fp / N, tp / P]);
  }
  return pts;
}
/** Precision–recall curve and average precision (step-wise AUPRC, as PRROC's "integral" for discrete curves). */
export function prCurve(pred: number[], y: number[]): { pts: [number, number][]; ap: number } {
  const o = pred.map((p, i) => [p, y[i]] as [number, number]).sort((a, b) => b[0] - a[0]);
  const P = y.filter((v) => v === 1).length;
  const pts: [number, number][] = [];
  let tp = 0, fp = 0, ap = 0, lastRecall = 0;
  for (let k = 0; k < o.length; k++) {
    if (o[k][1] === 1) tp++; else fp++;
    if (k === o.length - 1 || o[k + 1][0] !== o[k][0]) {
      const rec = tp / P, prec = tp / (tp + fp);
      ap += (rec - lastRecall) * prec; lastRecall = rec;
      pts.push([rec, prec]);
    }
  }
  return { pts, ap };
}

// ---------- normalisation (fitted on training samples only) ----------
interface NormParams { mean: Float64Array; sd: Float64Array }
/** rel: samples × taxa relative abundances. log.std: log10(x + 1e-5), then z-score (SIAMCAT "log.std", sd.min.q = 0.1). */
function transform(rel: Float64Array[], norm: Norm): Float64Array[] {
  return rel.map((r) => {
    if (norm === 'log.std') return r.map((v) => Math.log10(v + 1e-5));
    const logs = r.map((v) => Math.log(v + 1e-5));
    const g = logs.reduce((a, b) => a + b, 0) / logs.length;
    return logs.map((v) => v - g);
  });
}
function fitNorm(T: Float64Array[]): NormParams {
  const p = T[0].length, n = T.length;
  const mean = new Float64Array(p), sd = new Float64Array(p);
  for (let j = 0; j < p; j++) { let s = 0; for (let i = 0; i < n; i++) s += T[i][j]; mean[j] = s / n; let v = 0; for (let i = 0; i < n; i++) v += (T[i][j] - mean[j]) ** 2; sd[j] = Math.sqrt(v / Math.max(1, n - 1)); }
  // SIAMCAT adds the 10% quantile of feature SDs to every SD so near-constant features are not inflated
  const q = [...sd].sort((a, b) => a - b)[Math.floor(0.1 * (p - 1))] || 1e-6;
  for (let j = 0; j < p; j++) sd[j] = sd[j] + q;
  return { mean, sd };
}
const applyNorm = (T: Float64Array[], np: NormParams) => T.map((r) => r.map((v, j) => (v - np.mean[j]) / np.sd[j]));

// ---------- cross-validation ----------
const NO_SUBJECT = 'Every sample needs a nonempty subject ID for blocked validation. “unknown”, “NA” or “none” is not an ID.';
export function foldWarning(y: number[], k: number, blocks?: string[]): string {
  if (blocks && (blocks.length !== y.length || blocks.some(notRecorded)))
    return NO_SUBJECT;
  const units = [new Set<string | number>(), new Set<string | number>()];
  y.forEach((v, i) => units[v].add(blocks ? blocks[i].trim() : i));
  const minimum = Math.min(units[0].size, units[1].size);
  return minimum < k
    ? 'Both classes need at least ' + k + ' independent ' + (blocks ? 'blocks' : 'samples') +
      ' for ' + k + ' folds. The smaller class has ' + minimum + '. Reduce folds or review the study design.'
    : '';
}

/** Stratified fold assignment; with blocks (subject IDs) all samples of a block go to the same fold. */
export function makeFolds(y: number[], k: number, rng: () => number, blocks?: string[]): number[] {
  const n = y.length, fold = new Array(n).fill(0);
  const units: { idx: number[]; label: number }[] = [];
  if (blocks) {
    if (blocks.length !== n || blocks.some(notRecorded)) throw Error(NO_SUBJECT);
    const m = new Map<string, number[]>();
    blocks.forEach((b, i) => { const id = b.trim(); if (!m.has(id)) m.set(id, []); m.get(id)!.push(i); });
    m.forEach((idx) => units.push({ idx, label: idx.every(i => y[i] === y[idx[0]]) ? y[idx[0]] : 2 }));
  } else for (let i = 0; i < n; i++) units.push({ idx: [i], label: y[i] });
  // Mixed blocks cover both classes. Allocate pure blocks to the remaining folds first.
  const mixed = units.filter(u => u.label === 2).length;
  for (const lab of [2, 0, 1]) {
    const offset = lab === 2 ? 0 : mixed;
    const us = units.filter((u) => u.label === lab);
    for (let i = us.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [us[i], us[j]] = [us[j], us[i]]; }
    us.forEach((u, k2) => u.idx.forEach((i) => (fold[i] = (offset + k2) % k)));
  }
  return fold;
}

// Fit the abundance screen before CLR centring. Never inspect a validation sample.
export function trainingFeatures(rows: Float64Array[]) {
  const columns = Array.from(rows[0].keys()).filter(j => rows.some(r => r[j] >= 0.001));
  if (!columns.length) throw Error('No feature reaches 0.1% in this training fold. Review feature filters.');
  return columns;
}

function project(rows: Float64Array[], columns: number[], norm: Norm) {
  return transform(rows.map(r => Float64Array.from(columns, j => r[j])), norm);
}

function checkSplit(tr: number[], te: number[], labels: number[]) {
  if ([tr,te].some(ids => new Set(ids.map(i=>labels[i])).size !== 2))
    throw Error('Both classes must be represented in each training and validation fold. Check independent subjects or reduce folds.');
}

/** Train on (relTrain, yTrain): normalise, pick λ by inner CV (max mean AUROC), refit on all training data. */
export function trainModel(relTrain: Float64Array[], yTrain: number[], o: MLOptions, rng: () => number, blocks?: string[]) {
  const columns = trainingFeatures(relTrain);
  const T = project(relTrain, columns, o.norm);
  const np = fitNorm(T);
  const X = applyNorm(T, np);
  const lams = lambdaPath(X, yTrain, o.alpha, o.nLambda);
  let splits: {tr:number[]; te:number[]}[] = [];
  for (let k = Math.min(o.innerFolds, Math.floor(yTrain.length/2)); k >= 2; k--) {
    const fold = makeFolds(yTrain, k, rng, blocks);
    const ids = yTrain.map((_, i) => i);
    const candidate = Array.from({length:k}, (_, f) => ({
      tr: ids.filter(i => fold[i] !== f), te: ids.filter(i => fold[i] === f)
    }));
    if (candidate.every(({te})=>new Set(te.map(i=>yTrain[i])).size === 2)) {
      splits = candidate;
      break;
    }
  }
  if (!splits.length) throw Error('Too few independent observations per class for nested validation.');
  const score = new Float64Array(lams.length);
  for (const {tr,te} of splits) {
    const training = tr.map(i=>relTrain[i]);
    const cols = trainingFeatures(training);
    const Ti = project(training,cols,o.norm), npi = fitNorm(Ti);
    const Xi = applyNorm(Ti,npi), Xt = applyNorm(project(te.map(i=>relTrain[i]),cols,o.norm),npi);
    const labels = tr.map(i=>yTrain[i]), truth = te.map(i=>yTrain[i]);
    // Tune by path position. Each split computes its own penalty scale, but spans the range of the final path:
    // a split can have fewer samples than taxa when the whole training set has more.
    const path = lambdaPath(Xi, labels, o.alpha, o.nLambda, lams[lams.length - 1] / lams[0]);
    let fit: ENFit | undefined;
    path.forEach((l,k) => {
      fit = enetLogistic(Xi, labels, l, o.alpha, fit);
      score[k] += aucDeLong(Xt.map(x=>predictProb(fit!, x)), truth).auc;
    });
  }
  let best = 0;
  score.forEach((s, k) => { if (s > score[best] + 1e-12) best = k; });
  let fit: ENFit | undefined;
  for (let k = 0; k <= best; k++) fit = enetLogistic(X, yTrain, lams[k], o.alpha, fit);
  return { fit: fit!, np, columns, lambda: lams[best] };
}

export interface CVResult {
  pred: number[]; // out-of-fold probability averaged over repeats
  perRepeat: number[][]; // out-of-fold probabilities per repeat
  auc: ReturnType<typeof aucDeLong>; aucRepeats: number[]; ap: number; prevalence: number;
  weights: { feature: number; median: number; robustness: number; meanAbs: number }[];
  models: number;
}

/** Repeated k-fold CV. rel: samples × taxa; y ∈ {0,1}. Progress callback for UI chunking.
 * The DeLong interval of `auc` is approximate here: it treats the averaged predictions as if one fixed model had made them.
 * It describes the sampling of the test cases only, not the variation from the overlapping training sets. */
export async function crossValidate(rel: Float64Array[], y: number[], o: MLOptions, onProgress?: (done: number, total: number) => void): Promise<CVResult> {
  const rng = mulberry32(o.seed);
  if (!Number.isInteger(o.folds) || o.folds<2 || !Number.isInteger(o.repeats) || o.repeats<1 ||
      !Number.isInteger(o.innerFolds) || o.innerFolds<2 || !Number.isInteger(o.nLambda) || o.nLambda<2 ||
      y.length!==rel.length || !rel[0]?.length || y.some(v=>v!==0 && v!==1) ||
      [0,1].some(v=>y.filter(t=>t===v).length<o.folds)) throw Error('Both classes need at least one observation per fold and valid model settings.');
  const warning = foldWarning(y, o.folds, o.blocks);
  if (warning) throw Error(warning);
  const n = y.length, p = rel[0].length;
  const perRepeat: number[][] = [];
  const W: number[][] = Array.from({ length: p }, () => []);
  const total = o.repeats * o.folds;
  let done = 0;
  for (let r = 0; r < o.repeats; r++) {
    const fold = makeFolds(y, o.folds, rng, o.blocks);
    const pred = new Array(n).fill(NaN);
    for (let f = 0; f < o.folds; f++) {
      const tr = [...Array(n).keys()].filter((i) => fold[i] !== f), te = [...Array(n).keys()].filter((i) => fold[i] === f);
      checkSplit(tr,te,y);
      const m = trainModel(tr.map((i) => rel[i]), tr.map((i) => y[i]), o, rng, o.blocks ? tr.map((i) => o.blocks![i]) : undefined);
      const Xt = applyNorm(project(te.map((i) => rel[i]), m.columns, o.norm), m.np);
      te.forEach((i, k) => (pred[i] = predictProb(m.fit, Xt[k])));
      // relative weights (SIAMCAT: coefficients divided by the sum of absolute coefficients)
      const sa = m.fit.beta.reduce((a, b) => a + Math.abs(b), 0) || 1;
      const weights = new Float64Array(W.length);
      m.fit.beta.forEach((b, j) => { weights[m.columns[j]] = b / sa; });
      weights.forEach((w,j)=>W[j].push(w));
      done++;
      onProgress?.(done, total);
      reportProgress(done / total);
      await new Promise((res) => setTimeout(res, 0));
    }
    if (!pred.every(p=>Number.isFinite(p) && p>=0 && p<=1))
      throw Error('A fold returned invalid probabilities. Review the features and class balance.');
    perRepeat.push(pred);
  }
  const avg = y.map((_, i) => perRepeat.reduce((a, pr) => a + pr[i], 0) / perRepeat.length);
  return {
    pred: avg, perRepeat, auc: aucDeLong(avg, y), aucRepeats: perRepeat.map((pr) => aucDeLong(pr, y).auc), ap: prCurve(avg, y).ap, prevalence: y.filter((v) => v === 1).length / n,
    weights: W.map((ws, j) => ({ feature: j, median: median(ws), robustness: ws.filter((v) => v !== 0).length / ws.length, meanAbs: ws.reduce((a, b) => a + Math.abs(b), 0) / ws.length })).sort((a, b) => b.meanAbs - a.meanAbs),
    models: W[0]?.length ?? 0,
  };
}

/** Train on one dataset, predict another (features aligned by the caller). */
export function trainTest(relTrain: Float64Array[], yTrain: number[], relTest: Float64Array[], yTest: number[], o: MLOptions) {
  const rng = mulberry32(o.seed);
  const m = trainModel(relTrain, yTrain, o, rng, o.blocks);
  const Xt = applyNorm(project(relTest, m.columns, o.norm), m.np);
  const pred = Xt.map((x) => predictProb(m.fit, x));
  return { pred, auc: aucDeLong(pred, yTest) };
}

/**
 * Random forest trained on one dataset and tested on another: bootstrap samples, √p features tried per split (Gini),
 * trees grown to pure leaves. The score is the share of trees that vote for class 1. Same algorithm and random draws as
 * randomForest() in rf.ts, which keeps out-of-bag votes only. Taxa are screened on the training samples, as in trainModel.
 */
export function forestTrainTest(relTrain: Float64Array[], yTrain: number[], relTest: Float64Array[], yTest: number[], { trees = 500, seed = 123 } = {}) {
  const columns = trainingFeatures(relTrain), n = yTrain.length, p = columns.length, mtry = Math.max(1, Math.floor(Math.sqrt(p)));
  const pick = (rows: Float64Array[]) => rows.map((r) => Float64Array.from(columns, (j) => r[j]));
  const X = pick(relTrain), Xt = pick(relTest), rng = mulberry32(seed);
  type Tree = number | { f: number; t: number; l: Tree; r: Tree }; // a leaf is its class
  const gini = (ones: number, m: number) => 1 - ((m - ones) / m) ** 2 - (ones / m) ** 2;
  const grow = (idx: number[]): Tree => {
    const m = idx.length, ones = idx.reduce((s, i) => s + yTrain[i], 0), leaf = Number(ones > m - ones);
    if (!ones || ones === m) return leaf;
    const tried = new Set<number>();
    while (tried.size < mtry) tried.add(Math.floor(rng() * p));
    let best = { gain: 1e-12, f: -1, t: 0 };
    for (const f of tried) {
      const o = [...idx].sort((a, b) => X[a][f] - X[b][f]);
      let left = 0;
      for (let k = 1; k < m; k++) {
        left += yTrain[o[k - 1]];
        const lo = X[o[k - 1]][f], hi = X[o[k]][f];
        if (lo === hi) continue;
        const gain = gini(ones, m) - (k / m) * gini(left, k) - ((m - k) / m) * gini(ones - left, m - k);
        if (gain > best.gain) best = { gain, f, t: (lo + hi) / 2 };
      }
    }
    if (best.f < 0) return leaf;
    const { f, t } = best;
    return { f, t, l: grow(idx.filter((i) => X[i][f] <= t)), r: grow(idx.filter((i) => X[i][f] > t)) };
  };
  const vote = (tree: Tree, x: Float64Array) => { while (typeof tree !== 'number') tree = x[tree.f] <= tree.t ? tree.l : tree.r; return tree; };
  const pred = new Array<number>(Xt.length).fill(0), oob = yTrain.map(() => [0, 0]);
  for (let b = 0; b < trees; b++) {
    const bag = Array.from({ length: n }, () => Math.floor(rng() * n)), used = new Set(bag), tree = grow(bag);
    Xt.forEach((x, i) => { pred[i] += vote(tree, x) / trees; });
    X.forEach((x, i) => { if (!used.has(i)) oob[i][vote(tree, x)]++; });
  }
  return { pred, auc: aucDeLong(pred, yTest), oob };
}

/** Association of each metadata variable with the label (Welch t-test for numeric, χ² test for categorical): a confounder screen, as SIAMCAT's check.confounders. */
export function confounderScreen(values: string[][], fields: string[], y: number[]): { field: string; type: string; p: number; summary: string }[] {
  return fields.map((f, k) => {
    const v = values.map((r) => r[k]);
    const ok = v.map((x) => !isMissing(x));
    const nums = v.every((x, i) => !ok[i] || !isNaN(Number(x)));
    const idx = v.map((_, i) => i).filter((i) => ok[i]);
    if (idx.length < 6) return { field: f, type: '-', p: NaN, summary: 'too few values' };
    if (nums && new Set(idx.map((i) => v[i])).size > 5) {
      // Welch t-test of the variable between classes (normal approximation)
      const a = idx.filter((i) => y[i] === 0).map((i) => Number(v[i])), b = idx.filter((i) => y[i] === 1).map((i) => Number(v[i]));
      if (a.length < 2 || b.length < 2) return { field: f, type: 'numeric', p: NaN, summary: a.length && b.length ? 'one value in a class' : 'recorded in one class only' };
      const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length;
      const va = a.reduce((s, x) => s + (x - ma) ** 2, 0) / Math.max(1, a.length - 1), vb = b.reduce((s, x) => s + (x - mb) ** 2, 0) / Math.max(1, b.length - 1);
      const se2 = va / a.length + vb / b.length || 1;
      const t = (mb - ma) / Math.sqrt(se2);
      const df = se2 ** 2 / ((va / a.length) ** 2 / Math.max(1, a.length - 1) + (vb / b.length) ** 2 / Math.max(1, b.length - 1) || 1);
      return { field: f, type: 'numeric', p: tTwoSided(t, df), summary: `${ma.toFixed(1)} vs ${mb.toFixed(1)}` };
    }
    const levels = [...new Set(idx.map((i) => v[i]))];
    if (levels.length < 2 || levels.length > 20) return { field: f, type: 'categorical', p: NaN, summary: `${levels.length} levels` };
    // χ² test of independence (levels × class)
    let chi = 0;
    const N = idx.length, n1 = idx.filter((i) => y[i] === 1).length;
    if (!n1 || n1 === N) return { field: f, type: 'categorical', p: NaN, summary: 'recorded in one class only' };
    for (const l of levels) {
      const rowN = idx.filter((i) => v[i] === l).length;
      for (const c of [0, 1]) { const O = idx.filter((i) => v[i] === l && y[i] === c).length, E = (rowN * (c ? n1 : N - n1)) / N; if (E > 0) chi += (O - E) ** 2 / E; }
    }
    const df = levels.length - 1;
    return { field: f, type: 'categorical', p: chi2Upper(chi, df), summary: levels.slice(0, 4).join(', ') + (levels.length > 4 ? '…' : '') };
  });
}
