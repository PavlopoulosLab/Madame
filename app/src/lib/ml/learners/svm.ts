// Support vector machines (Cortes & Vapnik 1995): C-SVC with a linear or a radial kernel. The dual problem is solved by sequential minimal
// optimisation with the second-order choice of the working pair of Fan, Chen & Lin (2005), the method of LIBSVM, without its
// shrinking and with kernels in double precision. Checked against e1071 and scikit-learn in validation/svm.
import { demandParams, LINEAR_C, PARAMS, RADIAL_C, RADIAL_GAMMA, searchText, valuesOf } from '../params';
import { classWeights, fitScaler, prevalent, tune } from '../prep';
import type { Learner, ModelId } from '../types';

/** All pairs of samples are kept in memory: 5,000 training samples need 200 MB for the linear kernel and 400 MB for the radial one. */
const MOST = 5000;
const STEPS = 2_000_000;

export interface Solution { /** yᵢ·αᵢ */ coef: Float64Array; b: number; objective: number; steps: number; converged: boolean }

/** Minimise ½·αᵀQα − Σα with Qᵢⱼ = sᵢsⱼKᵢⱼ, 0 ≤ αᵢ ≤ capᵢ and Σ sᵢαᵢ = 0. K: n × n by rows; sign: ±1; start: a feasible α. */
export function solveDual(K: Float64Array, sign: Int8Array, cap: Float64Array, tolerance = 1e-3, start?: Float64Array): Solution {
  const n = sign.length, alpha = start ? Float64Array.from(start) : new Float64Array(n);
  // F = sign − Σⱼ sⱼαⱼKᵢⱼ: what the intercept would have to be for sample i to lie on its margin
  const F = Float64Array.from(sign), diag = Float64Array.from({ length: n }, (_, i) => K[i * n + i]);
  for (let j = 0; j < n; j++) if (alpha[j]) { const c = sign[j] * alpha[j], at = j * n; for (let k = 0; k < n; k++) F[k] -= c * K[at + k]; }
  // 0 where sᵢαᵢ can still rise (fall), infinite where it cannot: added to F, this takes the sample out of the search without a branch
  const rise = new Float64Array(n), fall = new Float64Array(n);
  const mark = (i: number) => { const below = alpha[i] < cap[i], above = alpha[i] > 0; rise[i] = (sign[i] > 0 ? below : above) ? 0 : -Infinity; fall[i] = (sign[i] > 0 ? above : below) ? 0 : Infinity; };
  let i = -1, top = -Infinity, bottom = Infinity, steps = 0, converged = false;
  for (let k = 0; k < n; k++) { mark(k); if (F[k] + rise[k] > top) { top = F[k]; i = k; } }
  for (; ; steps++) {
    const at = i * n, self = i < 0 ? 0 : diag[i];
    let j = -1, gain = 0;
    bottom = Infinity;
    for (let k = 0; k < n; k++) {
      const f = F[k] + fall[k], d = Math.max(0, top - f), g = (d * d) / Math.max(self + diag[k] - 2 * K[at + k], 1e-12);
      if (f < bottom) bottom = f;
      if (g > gain) { gain = g; j = k; }
    }
    converged = i < 0 || j < 0 || top - bottom < tolerance;
    if (converged || steps === STEPS) break;
    const to = j * n, roomI = sign[i] > 0 ? cap[i] - alpha[i] : alpha[i], roomJ = sign[j] > 0 ? alpha[j] : cap[j] - alpha[j];
    const t = Math.min((top - F[j]) / Math.max(self + diag[j] - 2 * K[at + j], 1e-12), roomI, roomJ);
    // a bound that is reached is set, not computed, so that no rounding error keeps a sample just off it
    alpha[i] = t === roomI ? (sign[i] > 0 ? cap[i] : 0) : alpha[i] + sign[i] * t;
    alpha[j] = t === roomJ ? (sign[j] > 0 ? 0 : cap[j]) : alpha[j] - sign[j] * t;
    mark(i); mark(j);
    top = -Infinity; i = -1;
    for (let k = 0; k < n; k++) { const f = F[k] - t * (K[at + k] - K[to + k]); F[k] = f; if (f + rise[k] > top) { top = f; i = k; } }
  }
  let free = 0, sum = 0, objective = 0;
  for (let i = 0; i < n; i++) { if (alpha[i] > 0 && alpha[i] < cap[i]) { free++; sum += F[i]; } objective -= (alpha[i] * (1 + sign[i] * F[i])) / 2; }
  return { coef: alpha.map((a, i) => a * sign[i]), b: free ? sum / free : (top + bottom) / 2, objective, steps, converged };
}

/** Inner products of the rows of A with those of B. */
export function gram(A: Float64Array[], B: Float64Array[]): Float64Array {
  const m = B.length, out = new Float64Array(A.length * m);
  A.forEach((a, i) => { for (let j = A === B ? i : 0; j < m; j++) { const b = B[j]; let s = 0; for (let k = 0; k < a.length; k++) s += a[k] * b[k]; out[i * m + j] = s; if (A === B) out[j * m + i] = s; } });
  return out;
}
const norms = (A: Float64Array[]) => Float64Array.from(A, (a) => a.reduce((s, v) => s + v * v, 0));
/** exp(−gamma·distance²) from inner products; `out` is filled. */
export function radial(G: Float64Array, a: Float64Array, b: Float64Array, gamma: number, out = new Float64Array(G.length)): Float64Array {
  const m = b.length;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < m; j++) out[i * m + j] = Math.exp(-gamma * Math.max(0, a[i] + b[j] - 2 * G[i * m + j]));
  return out;
}

/** 1/(number of features × variance of all values), as scikit-learn's gamma = "scale". */
export function usualGamma(X: Float64Array[]): number {
  const all = X.length * X[0].length, mean = X.reduce((s, r) => s + r.reduce((a, b) => a + b, 0), 0) / all, v = X.reduce((s, r) => s + r.reduce((a, b) => a + (b - mean) ** 2, 0), 0) / all;
  return 1 / (X[0].length * (v || 1));
}

/** One solution per setting: for each gamma (one pass without a gamma for the linear kernel) every C, each from the solution before it. */
function solveAll(X: Float64Array[], y: number[], weight: number[], Cs: number[], gammas: number[] | null, use: (s: Solution, c: number, g: number) => void) {
  const G = gram(X, X), sign = Int8Array.from(y, (v) => (v ? 1 : -1)), size = norms(X), space = gammas ? new Float64Array(G.length) : G;
  (gammas ?? [0]).forEach((gamma, g) => {
    const K = gammas ? radial(G, size, size, gamma, space) : G;
    let before: Solution | undefined, full = new Float64Array(0);
    Cs.forEach((C, c) => {
      const cap = Float64Array.from(weight, (w) => C * w), grow = c ? C / Cs[c - 1] : 1;
      before = solveDual(K, sign, cap, undefined, before?.coef.map((a, i) => (Math.abs(a) === full[i] ? cap[i] : Math.abs(a) * grow)));
      full = cap;
      use(before, c, g);
    });
  });
}

const machine = (id: ModelId, name: string, curved: boolean): Learner => ({
  id, name, sparse: false, params: PARAMS[id], search: (params) => searchText(id, params),
  fit(rows, y, taxa, { inner, prep, classWeight, params, tuneBy }) {
    demandParams(id, params);
    if (rows.length > MOST) throw Error(`A support vector machine compares all pairs of samples. ${rows.length.toLocaleString('en-GB')} training samples are too many for a browser (at most ${MOST.toLocaleString('en-GB')}).`);
    const Cs = valuesOf(params, 'C', curved ? RADIAL_C : LINEAR_C), absolute = curved && !!params?.gamma, widths = !curved ? [] : absolute ? valuesOf(params, 'gamma', []) : valuesOf(params, 'gammaScale', RADIAL_GAMMA);
    const gammas = (X: Float64Array[]) => (!curved ? null : absolute ? widths : widths.map((g) => g * usualGamma(X)));
    const perC = widths.length || 1, settings = Cs.length * perC;
    const among = prevalent(rows, taxa, prep), { best, innerScore } = tune(rows.length, y, inner, settings, (f) => {
      const training = f.train.map((i) => rows[i]), labels = f.train.map((i) => y[i]), s = fitScaler(training, labels, taxa, prep, among);
      const X = s.apply(training), Xt = s.apply(f.test.map((i) => rows[i])), G = gram(Xt, X), a = norms(Xt), b = norms(X), values = gammas(X), out: number[][] = [];
      let K = G, at = -1;
      solveAll(X, labels, classWeights(labels, classWeight), Cs, values, (m, c, g) => {
        if (values && at !== g) { K = radial(G, a, b, values[g]); at = g; }
        out[c * perC + g] = Xt.map((_, i) => decide(K, i, m));
      });
      return out;
    }, tuneBy);
    const scaler = fitScaler(rows, y, taxa, prep), X = scaler.apply(rows), C = Cs[Math.floor(best / perC)], gamma = gammas(X)?.[best % perC];
    let model!: Solution;
    solveAll(X, y, classWeights(y, classWeight), [C], gamma === undefined ? null : [gamma], (m) => { model = m; });
    const support = X.filter((_, i) => model.coef[i]), held: Solution = { ...model, coef: model.coef.filter((c) => c !== 0) }, size = norms(support);
    const weights = new Float64Array(scaler.columns.length);
    if (!curved) support.forEach((x, i) => x.forEach((v, j) => { weights[j] += held.coef[i] * v; }));
    return {
      score: (r) => {
        const x = scaler.apply(r);
        if (gamma === undefined) return x.map((v) => v.reduce((s, q, j) => s + q * weights[j], model.b));
        const K = radial(gram(x, support), norms(x), size, gamma);
        return x.map((_, i) => decide(K, i, held));
      },
      scale: 'decision', innerScore, columns: scaler.columns, ...(curved ? {} : { weights: Array.from(weights) }),
      tuned: { C, ...(gamma === undefined ? {} : { gamma }), ...(curved && !absolute ? { gammaScale: widths[best % perC] } : {}), ...(model.converged ? {} : { converged: 0 }) }, tried: settings,
      searched: { ...(Cs.length > 1 ? { C: Cs } : {}), ...(widths.length > 1 ? { [absolute ? 'gamma' : 'gammaScale']: widths } : {}) },
    };
  },
});
/** The decision value of test row i. K: test × training samples. */
function decide(K: Float64Array, i: number, { coef, b }: Solution): number {
  let s = b;
  for (let j = 0, at = i * coef.length; j < coef.length; j++) if (coef[j]) s += coef[j] * K[at + j];
  return s;
}

export const svmLinear = machine('svm_linear', 'Linear SVM', false);
export const svmRadial = machine('svm_rbf', 'RBF SVM', true);
