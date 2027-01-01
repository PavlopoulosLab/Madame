// Elastic-net logistic regression, the model of glmnet (Friedman, Hastie & Tibshirani 2010), for many fits on one table. Newton steps on the
// logistic loss; inside a step, coordinate descent over the columns in play. Their products are kept (the "covariance updates" of glmnet), so a
// sweep does not touch the samples. Each fit ends when the conditions of the optimum hold, not when the steps get small, so the numbers do not
// depend on the way there. bugs_hunt2_ml.ts checks the conditions; validation/ml compares with glmnet.
import type { ENFit } from '../../methods/ml';

/** how far the conditions of the optimum may be missed, as a share of the largest gradient of the empty model */
const MISS = 1e-9;
/** a step that leaves more of the miss than this asks for a new curvature */
const SLOW = 0.3;
/** smallest curvature of a sample, as in glmnet: probabilities closer than 1e-5 to 0 or 1 */
const LEAST = 1e-5 * (1 - 1e-5);

/** Σ aᵢbᵢ over the first k places */
function dot(a: Float64Array, b: Float64Array, k = a.length): number { let s = 0; for (let i = 0; i < k; i++) s += a[i] * b[i]; return s; }
/** The rows of the lower Cholesky root of an m × m matrix. A row that the rows before it explain becomes zero. */
function root(m: number, entry: (a: number, b: number) => number): Float64Array[] {
  const L: Float64Array[] = [];
  for (let a = 0; a < m; a++) {
    const row = new Float64Array(m);
    for (let b = 0; b < a; b++) row[b] = L[b][b] ? (entry(a, b) - dot(row, L[b], b)) / L[b][b] : 0;
    const whole = entry(a, a), rest = whole - dot(row, row, a);
    row[a] = rest > 1e-11 * whole ? Math.sqrt(rest) : 0;
    L.push(row);
  }
  return L;
}
/** L x = h, and L' x = h; zero rows give zero. */
const forward = (L: Float64Array[], h: ArrayLike<number>) => { const x = new Float64Array(L.length); L.forEach((row, a) => { x[a] = row[a] ? (h[a] - dot(row, x, a)) / row[a] : 0; }); return x; };
const backward = (L: Float64Array[], h: ArrayLike<number>) => { const x = Float64Array.from(h); for (let a = L.length - 1; a >= 0; a--) { const row = L[a], v = x[a] = row[a] ? x[a] / row[a] : 0; if (v) for (let c = 0; c < a; c++) x[c] -= row[c] * v; } return x; };

/** Minimise ½·b'Hb − h'b + l1·‖b‖₁ + l2/2·‖b‖² from b. Coordinate descent finds which weights are zero and the signs of the others; with these
 * known the rest is a linear system, whose root is kept for the next step: often nothing but h changes (`names`: the columns). Where that fails (signs not settled, repeated columns) the sweeps go on. */
function descend(H: Float64Array, h: Float64Array, b: Float64Array, l1: number, l2: number, names: number[], kept: { key?: string; root?: Float64Array[] }): Float64Array {
  const m = h.length, q = Float64Array.from(h), all = Array.from({ length: m }, (_, j) => j).filter((j) => H[j * m + j] > 0);
  for (let j = 0; j < m; j++) if (b[j]) for (let i = 0; i < m; i++) q[i] -= b[j] * H[j * m + i];
  const exact = () => {
    const at = l1 ? all.filter((j) => b[j]) : all, key = `${at.map((j) => names[j])} ${l2}`;
    const L = kept.key === key ? kept.root! : root(at.length, (i, j) => H[at[i] * m + at[j]] + (i === j ? l2 : 0));
    kept.key = key; kept.root = L;
    if (L.some((row, i) => !row[i])) return null;
    const x = backward(L, forward(L, at.map((j) => h[j] - l1 * Math.sign(b[j])))), out = new Float64Array(m);
    if (l1 && at.some((j, k) => Math.sign(x[k]) !== Math.sign(b[j]))) return null;
    at.forEach((j, k) => { out[j] = x[k]; });
    return l1 && all.some((j) => { if (b[j]) return false; let s = h[j]; for (const i of at) s -= H[j * m + i] * out[i]; return Math.abs(s) > l1 * (1 + MISS); }) ? null : out;
  };
  const direct = l1 && all.some((j) => !b[j]) ? null : exact(); // no column without a weight: perhaps nothing changes sign
  if (direct) return direct;
  for (let small = 1e-7; small > 1e-22; small /= 1000) {
    for (let sweep = 0; sweep < 5000; sweep++) {
      let most = 0;
      for (const j of all) {
        const v = H[j * m + j], u = q[j] + v * b[j], next = (Math.sign(u) * Math.max(0, Math.abs(u) - l1)) / (v + l2), d = next - b[j];
        if (d !== 0) { b[j] = next; for (let i = 0, k = j * m; i < m; i++, k++) q[i] -= d * H[k]; most = Math.max(most, v * d * d); }
      }
      if (most <= small) break;
    }
    const x = l1 ? exact() : null;
    if (x) return x;
  }
  return b;
}

/** Minimise −(1/n)·Σ wᵢ·loglikᵢ + λ[(1−α)/2·‖β‖² + α‖β‖₁]. X: standardised rows. The result fits one λ from a warm start. */
export function logistic(X: Float64Array[], y: number[], alpha: number, weight?: number[]): (lambda: number, init?: ENFit) => ENFit {
  const n = X.length, p = X[0]?.length ?? 0;
  if (!alpha && p > n) return wideRidge(X, y, weight);
  const column = Array.from({ length: p }, (_, j) => Float64Array.from(X, (r) => r[j])), prior = Float64Array.from(weight ?? y.map(() => 1));
  const ones = y.reduce((s, v, i) => s + v * prior[i], 0), all = prior.reduce((a, b) => a + b, 0);
  const centred = Float64Array.from(y, (v, i) => prior[i] * (v - ones / all)), limit = MISS * Math.max(1e-9, ...column.map((x) => Math.abs(dot(x, centred)) / n));
  // the curvature at some point of the path: weights of the samples and, for the columns that came into play, their weighted means and products
  let w: Float64Array | null = null, sw = 0, kept = {}, entered: number[] = [], product: Float64Array[] = [];
  const place = new Int32Array(p), mean = new Float64Array(p);
  const renew = (eta: Float64Array) => { w = Float64Array.from(eta, (v, i) => { const q = 1 / (1 + Math.exp(-v)); return prior[i] * Math.max(LEAST, q * (1 - q)); }); sw = w.reduce((a, b) => a + b, 0); kept = {}; entered = []; product = []; place.fill(-1); };
  const enter = (j: number) => {
    const x = column[j], wx = new Float64Array(n);
    mean[j] = dot(w!, x) / sw;
    for (let i = 0; i < n; i++) wx[i] = w![i] * (x[i] - mean[j]);
    place[j] = entered.push(j) - 1;
    product.push(Float64Array.from(entered, (k) => dot(wx, column[k]) / n));
  };
  return (lambda, init) => {
    const beta = init ? Float64Array.from(init.beta) : new Float64Array(p), eta = new Float64Array(n), error = new Float64Array(n), slope = new Float64Array(p), l1 = lambda * alpha, l2 = lambda * (1 - alpha);
    let b0 = init ? init.b0 : Math.log((ones || 1e-9) / (all - ones || 1e-9)); // exact, so that empty models of folds with the same share of cases tie
    /** the linear predictor and the value of the objective */
    const look = () => {
      eta.fill(b0);
      let s = 0, pen = 0;
      for (let j = 0; j < p; j++) { const b = beta[j], x = column[j]; if (b !== 0) { for (let i = 0; i < n; i++) eta[i] += x[i] * b; pen += (l2 / 2) * b * b + l1 * Math.abs(b); } }
      for (let i = 0; i < n; i++) s += prior[i] * (Math.max(eta[i], 0) + Math.log1p(Math.exp(-Math.abs(eta[i]))) - y[i] * eta[i]);
      return s / n + pen;
    };
    let now = look(), before = Infinity;
    for (let step = 0; step < 200; step++) {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += error[i] = prior[i] * (y[i] - 1 / (1 + Math.exp(-eta[i])));
      let miss = Math.abs(sum) / n;
      const at: number[] = []; // the columns with a weight, and those that want one
      for (let j = 0; j < p; j++) {
        const b = beta[j], s = slope[j] = dot(column[j], error) / n, gap = b !== 0 ? Math.abs(s - l2 * b - l1 * Math.sign(b)) : Math.abs(s) - l1;
        miss = Math.max(miss, gap);
        if (b !== 0 || gap > limit) at.push(j);
      }
      if (miss <= limit) break;
      // the curvature changes little along the path: a new one is made only when the last step with the old one did not help much
      if (!w || miss > SLOW * before) renew(eta);
      before = miss;
      for (const j of at) if (place[j] < 0) enter(j);
      const m = at.length, H = new Float64Array(m * m), h = new Float64Array(m);
      for (let a = 0; a < m; a++) {
        const q = place[at[a]];
        h[a] = slope[at[a]] - (mean[at[a]] * sum) / n;
        for (let b = 0; b < m; b++) { const r = place[at[b]], v = q > r ? product[q][r] : product[r][q]; H[a * m + b] = v; h[a] += v * beta[at[b]]; }
      }
      const old = at.map((j) => beta[j]), next = descend(H, h, Float64Array.from(old), l1, l2, at, kept);
      let move = sum / sw;
      at.forEach((j, a) => { beta[j] = next[a]; move -= mean[j] * (next[a] - old[a]); });
      b0 += move;
      let value = look();
      // on nearly separable data a full step can overshoot: it is halved until the objective does not rise
      for (let half = 0; half < 40 && !(value <= now + 1e-12); half++) {
        move /= 2; b0 -= move;
        at.forEach((j, a) => { beta[j] = (beta[j] + old[a]) / 2; });
        value = look();
      }
      now = value;
    }
    return { b0, beta };
  };
}

/** Ridge with more columns than samples. The fit is the same in any rotation of the columns, and in one of them the n × n root of XX' takes the
 * place of the table, which is far smaller. */
function wideRidge(X: Float64Array[], y: number[], weight?: number[]): (lambda: number, init?: ENFit) => ENFit {
  const L = root(X.length, (a, b) => dot(X[a], X[b])), fit = logistic(L, y, 0, weight);
  return (lambda, init) => {
    const r = fit(lambda, init && { b0: init.b0, beta: forward(L, X.map((x) => dot(x, init.beta))) }), v = backward(L, r.beta), beta = new Float64Array(X[0].length);
    X.forEach((x, i) => { for (let j = 0; j < x.length; j++) beta[j] += x[j] * v[i]; });
    return { b0: r.b0, beta };
  };
}
