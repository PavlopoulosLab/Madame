// Richness estimation with standard errors, ported from the R package breakaway (Willis & Bunge 2015; v4.8):
// breakaway() = Kemp-type rational models of the frequency-count ratios f(x+1)/f(x), fitted by weighted nonlinear
// least squares (R's nls Gauss–Newton, ported below) with iterative reweighting, and the package's fallback chain
// (wlrm_untransformed → chao_bunge → poisson_model → wlrm_transformed → chao1 → sample richness).
// betta() tests richness differences between groups, accounting for each estimate's standard error.
import { zTwoSided } from './stats';

export interface RichnessEstimate { estimate: number; se: number; lower: number; upper: number; model: string; observed: number; warning?: string }

/** Frequency counts: index = abundance j, frequency = number of taxa seen exactly j times (zeros removed). */
export function frequencyCounts(counts: number[]): { index: number[]; frequency: number[] } {
  const m = new Map<number, number>();
  for (const c of counts) { if (c > 0) m.set(c, (m.get(c) ?? 0) + 1); }
  const index = [...m.keys()].sort((a, b) => a - b);
  return { index, frequency: index.map((i) => m.get(i)!) };
}

function cutoffWrap(index: number[], requested?: number): number {
  let cutoff = index.length;
  for (let k = 1; k < index.length; k++) if (index[k] - index[k - 1] > 1) { cutoff = k; break; }
  if (requested !== undefined && Number.isFinite(requested) && requested <= cutoff) cutoff = requested;
  return cutoff;
}

/** R's round(): IEC 60559 round half to even. */
const roundHalfEven = (x: number) => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; };

// ---------- small linear algebra ----------
interface QR { qr: number[][]; tau: number[]; n: number; p: number; rank: number }
/** Householder QR of an n × p matrix (columns), with a dqrdc2-style rank check (tolerance 1e-7). */
function qrDecomp(A: number[][]): QR {
  const n = A.length, p = A[0].length;
  const a = A.map((r) => [...r]);
  const tau: number[] = [];
  const colNorm0 = Array.from({ length: p }, (_, j) => Math.sqrt(a.reduce((s, r) => s + r[j] * r[j], 0)));
  let rank = Math.min(n, p);
  for (let j = 0; j < Math.min(n, p); j++) {
    let norm = 0;
    for (let i = j; i < n; i++) norm += a[i][j] * a[i][j];
    norm = Math.sqrt(norm);
    if (norm < 1e-7 * (colNorm0[j] || 1)) { rank = Math.min(rank, j); tau.push(0); continue; }
    const alpha = a[j][j] > 0 ? -norm : norm;
    const v0 = a[j][j] - alpha;
    for (let i = j + 1; i < n; i++) a[i][j] /= v0;
    const t = -v0 / alpha;
    a[j][j] = alpha;
    for (let k = j + 1; k < p; k++) {
      let s = a[j][k];
      for (let i = j + 1; i < n; i++) s += a[i][j] * a[i][k];
      s *= t;
      a[j][k] -= s;
      for (let i = j + 1; i < n; i++) a[i][k] -= s * a[i][j];
    }
    tau.push(t);
  }
  return { qr: a, tau, n, p, rank };
}
function qrQty(Q: QR, y: number[]): number[] {
  const out = [...y];
  for (let j = 0; j < Q.tau.length; j++) {
    if (!Q.tau[j]) continue;
    let s = out[j];
    for (let i = j + 1; i < Q.n; i++) s += Q.qr[i][j] * out[i];
    s *= Q.tau[j];
    out[j] -= s;
    for (let i = j + 1; i < Q.n; i++) out[i] -= s * Q.qr[i][j];
  }
  return out;
}
function qrCoef(Q: QR, y: number[]): number[] {
  const qty = qrQty(Q, y);
  const b = new Array(Q.p).fill(0);
  for (let j = Q.p - 1; j >= 0; j--) { let s = qty[j]; for (let k = j + 1; k < Q.p; k++) s -= Q.qr[j][k] * b[k]; b[j] = s / Q.qr[j][j]; }
  return b;
}
/** (R'R)^-1 from the R factor. */
function chol2inv(Q: QR): number[][] {
  const p = Q.p;
  const Rinv = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let j = 0; j < p; j++) {
    Rinv[j][j] = 1 / Q.qr[j][j];
    for (let i = j - 1; i >= 0; i--) { let s = 0; for (let k = i + 1; k <= j; k++) s += Q.qr[i][k] * Rinv[k][j]; Rinv[i][j] = -s / Q.qr[i][i]; }
  }
  return Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => { let s = 0; for (let k = Math.max(i, j); k < p; k++) s += Rinv[i][k] * Rinv[j][k]; return s; }));
}
/** Weighted least squares y ~ X (X with an intercept column): coefficients and their standard errors, as lm(). */
function wls(X: number[][], y: number[], w: number[]): { coef: number[]; se: number[] } {
  const sw = w.map(Math.sqrt);
  const Q = qrDecomp(X.map((r, i) => r.map((v) => v * sw[i])));
  const yw = y.map((v, i) => v * sw[i]);
  const coef = qrCoef(Q, yw);
  const fit = X.map((r) => r.reduce((s, v, k) => s + v * coef[k], 0));
  const rss = y.reduce((s, v, i) => s + w[i] * (v - fit[i]) ** 2, 0);
  const sigma2 = rss / (y.length - X[0].length);
  const V = chol2inv(Q);
  return { coef, se: V.map((r, i) => Math.sqrt(r[i] * sigma2)) };
}

// ---------- R's nls (Gauss–Newton), ported ----------
interface NlsFit { coef: number[]; vcov: number[][]; sigma: number; fitted: number[]; predict: (x: number) => number }
/** nls(y ~ f(x, θ), start, weights): returns null where R would throw (singular gradient, step factor, max iterations). */
function nls(f: (x: number, th: number[]) => number, xs: number[], ys: number[], w: number[], start: number[], tol = 1e-5, maxIter = 50, minFactor = 1 / 1024): NlsFit | null {
  const n = xs.length, p = start.length;
  if (n <= p || start.some((v) => !Number.isFinite(v))) return null;
  const sw = w.map(Math.sqrt);
  const eps = Math.sqrt(2.220446049250313e-16);
  const state = (th: number[]) => {
    const fit = xs.map((x) => f(x, th));
    const resid = fit.map((v, i) => sw[i] * (ys[i] - v));
    const dev = resid.reduce((s, v) => s + v * v, 0);
    const grad = xs.map((x, i) => th.map((t, k) => {
      const d = t === 0 ? eps : Math.abs(t) * eps;
      const th2 = [...th]; th2[k] = t + d;
      return sw[i] * (f(x, th2) - fit[i]) / d;
    }));
    return { fit, resid, dev, grad };
  };
  let th = [...start];
  let s = state(th);
  if (!Number.isFinite(s.dev) || s.grad.some((r) => r.some((v) => !Number.isFinite(v)))) return null;
  let Q = qrDecomp(s.grad);
  if (Q.rank < Math.min(n, p)) return null; // singular gradient at the start
  let fac = 1;
  let converged = false;
  for (let it = 0; it < maxIter; it++) {
    const rr = qrQty(Q, s.resid);
    const num = rr.slice(0, p).reduce((a, v) => a + v * v, 0), den = rr.slice(p).reduce((a, v) => a + v * v, 0);
    const conv = Math.sqrt(num / den);
    if (conv <= tol) { converged = true; break; }
    const incr = qrCoef(Q, s.resid);
    let accepted = false;
    while (fac >= minFactor) {
      const nt = th.map((v, k) => v + fac * incr[k]);
      const ns = state(nt);
      if (ns.grad.some((r) => r.some((v) => !Number.isFinite(v)))) return null;
      const nQ = qrDecomp(ns.grad);
      if (nQ.rank < Math.min(n, p)) return null; // singular gradient
      if (ns.dev <= s.dev) { th = nt; s = ns; Q = nQ; fac = Math.min(2 * fac, 1); accepted = true; break; }
      fac /= 2;
    }
    if (!accepted) return null; // step factor reduced below minFactor
  }
  if (!converged) return null; // number of iterations exceeded maximum
  const sigma = Math.sqrt(s.dev / (n - p));
  const V = chol2inv(Q).map((r) => r.map((v) => v * sigma * sigma));
  return { coef: th, vcov: V, sigma, fitted: s.fit, predict: (x) => f(x, th) };
}

/** Real roots of a polynomial (coefficients in increasing degree), Durand–Kerner, as polyroot() then |Im| < 1e-5. */
function realRoots(c: number[]): number[] {
  const co = [...c];
  while (co.length > 1 && co[co.length - 1] === 0) co.pop();
  const deg = co.length - 1;
  if (deg < 1) return [];
  const lead = co[deg];
  const a = co.map((v) => v / lead);
  type C = [number, number];
  const mul = (x: C, y: C): C => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
  const div = (x: C, y: C): C => { const d = y[0] * y[0] + y[1] * y[1]; return [(x[0] * y[0] + x[1] * y[1]) / d, (x[1] * y[0] - x[0] * y[1]) / d]; };
  const evalP = (z: C): C => { let r: C = [1, 0]; for (let k = deg - 1; k >= 0; k--) { r = mul(r, z); r = [r[0] + a[k], r[1]]; } return r; };
  let z: C[] = Array.from({ length: deg }, (_, k) => { const ang = (2 * Math.PI * k) / deg + 0.4; const rad = 1 + Math.max(...a.map(Math.abs)); return [rad * Math.cos(ang), rad * Math.sin(ang)]; });
  for (let it = 0; it < 500; it++) {
    let delta = 0;
    z = z.map((zi, i) => {
      let den: C = [1, 0];
      z.forEach((zj, j) => { if (j !== i) den = mul(den, [zi[0] - zj[0], zi[1] - zj[1]]); });
      const step = div(evalP(zi), den);
      delta = Math.max(delta, Math.hypot(step[0], step[1]));
      return [zi[0] - step[0], zi[1] - step[1]];
    });
    if (delta < 1e-14) break;
  }
  return z.filter((r) => Math.abs(r[1]) < 1e-5).map((r) => r[0]);
}

// ---------- breakaway's minibreak_all and kemp ----------
type Model = { name: string; fit: NlsFit; np: number };
const STRUCT: Record<string, (x: number, t: number[]) => number> = {
  model_1_0: (x, t) => (t[0] + t[1] * x) / (1 + x),
  model_1_1: (x, t) => (t[0] + t[1] * x) / (1 + t[2] * x),
  model_2_1: (x, t) => (t[0] + t[1] * x + t[3] * x * x) / (1 + t[2] * x),
  model_2_2: (x, t) => (t[0] + t[1] * x + t[3] * x * x) / (1 + t[2] * x + t[4] * x * x),
  model_3_2: (x, t) => (t[0] + t[1] * x + t[3] * x ** 2 + t[5] * x ** 3) / (1 + t[2] * x + t[4] * x ** 2),
  model_3_3: (x, t) => (t[0] + t[1] * x + t[3] * x ** 2 + t[5] * x ** 3) / (1 + t[2] * x + t[4] * x ** 2 + t[6] * x ** 3),
  model_4_3: (x, t) => (t[0] + t[1] * x + t[3] * x ** 2 + t[5] * x ** 3 + t[7] * x ** 4) / (1 + t[2] * x + t[4] * x ** 2 + t[6] * x ** 3),
  model_4_4: (x, t) => (t[0] + t[1] * x + t[3] * x ** 2 + t[5] * x ** 3 + t[7] * x ** 4) / (1 + t[2] * x + t[4] * x ** 2 + t[6] * x ** 3 + t[8] * x ** 4),
};
const ORDER = ['model_1_0', 'model_1_1', 'model_2_1', 'model_2_2', 'model_3_2', 'model_3_3', 'model_4_3', 'model_4_4'];
/** indices of the alpha (denominator) coefficients in the parameter vector (beta0, beta1, alpha1, beta2, alpha2, …) */
const ALPHA_IDX = [2, 4, 6, 8];

function minibreakAll(lhsx: number[], lhsy: number[], xs: number[], ys: number[], f1: number, w: number[]) {
  const polyStart = (deg: number) => wls(lhsx.map((x) => Array.from({ length: deg + 1 }, (_, k) => x ** k)), lhsy, w).coef;
  const fits: Record<string, NlsFit | null> = {};
  const lm10 = wls(xs.map((x) => [1, x]), ys, w).coef;
  fits.model_1_0 = nls(STRUCT.model_1_0, xs, lhsy, w, lm10);
  const c10 = fits.model_1_0 ? fits.model_1_0.coef : lm10;
  const xbar = xs.reduce((a, b) => a + b, 0) / xs.length;
  fits.model_1_1 = nls(STRUCT.model_1_1, lhsx, lhsy, w, [(c10[0] + c10[1] * xbar) / (1 + xbar), c10[1] / (1 + xbar), 1 / (1 + xbar)]);
  const tl2 = () => polyStart(2), tl3 = () => polyStart(3), tl4 = () => polyStart(4);
  const s21 = fits.model_1_1 ? [...fits.model_1_1.coef, 0] : (() => { const t = tl2(); return [t[0], t[1], 0, t[2]]; })();
  fits.model_2_1 = nls(STRUCT.model_2_1, lhsx, lhsy, w, s21);
  // as in breakaway, a failed 2_1 gives 2_2 an unnamed start value, which makes nls fail too
  fits.model_2_2 = fits.model_2_1 ? nls(STRUCT.model_2_2, lhsx, lhsy, w, [...fits.model_2_1.coef, 0]) : null;
  const s32 = fits.model_2_2 ? [...fits.model_2_2.coef, 0] : (() => { const t = tl3(); return [t[0], t[1], 0, t[2], 0, t[3]]; })();
  fits.model_3_2 = nls(STRUCT.model_3_2, lhsx, lhsy, w, s32);
  const s33 = fits.model_3_2 ? [...fits.model_3_2.coef, 0] : (() => { const t = tl3(); return [t[0], t[1], 0, t[2], 0, t[3], 0]; })();
  fits.model_3_3 = nls(STRUCT.model_3_3, lhsx, lhsy, w, s33);
  const s43 = fits.model_3_3 ? [...fits.model_3_3.coef, 0] : (() => { const t = tl4(); return [t[0], t[1], 0, t[2], 0, t[3], 0, t[4]]; })();
  fits.model_4_3 = nls(STRUCT.model_4_3, lhsx, lhsy, w, s43);
  const s44 = fits.model_4_3 ? [...fits.model_4_3.coef, 0] : (() => { const t = tl4(); return [t[0], t[1], 0, t[2], 0, t[3], 0, t[4], 0]; })();
  fits.model_4_4 = nls(STRUCT.model_4_4, lhsx, lhsy, w, s44);
  const minX = Math.min(...lhsx) - 1, maxX = Math.max(...lhsx);
  const models: (Model & { f0: number; useful: boolean })[] = [];
  for (const name of ORDER) {
    const fit = fits[name];
    if (!fit) continue;
    const b0 = name === 'model_1_0' ? fit.predict(0) : fit.predict(-xbar);
    const f0 = f1 / b0;
    const roots = fit.coef.length === 2 ? [-fit.coef[0] / fit.coef[1]] : realRoots([1, ...ALPHA_IDX.filter((k) => k < fit.coef.length).map((k) => fit.coef[k])]);
    const rootOk = roots.length === 0 || roots.filter((r) => r > minX && r < maxX).length === 0;
    models.push({ name, fit, np: fit.coef.length, f0, useful: rootOk && f0 > 0 });
  }
  return { models, xbar };
}

function kemp(index: number[], frequency: number[]): RichnessEstimate | { warning: string } {
  if (index[0] !== 1 || frequency[0] === 0) return { warning: 'no singleton count' };
  const n = frequency.reduce((a, b) => a + b, 0), f1 = frequency[0];
  const cutoff = cutoffWrap(index);
  if (cutoff < 6) return { warning: 'insufficient contiguous frequencies' };
  const fr = frequency.slice(0, cutoff);
  const ratios = fr.slice(1).map((v, k) => v / fr[k]);
  const xs = Array.from({ length: cutoff - 1 }, (_, k) => k + 1);
  const ys = xs.map((x, k) => (x + 1) * ratios[k]);
  const xbar = xs.reduce((a, b) => a + b, 0) / xs.length;
  const lhsx = xs.map((x) => x - xbar);
  const wInv = xs.map((x) => 1 / x);
  let run = minibreakAll(lhsx, ratios, xs, ys, f1, wInv);
  const first = run.models.find((m) => m.useful);
  if (!first) return { warning: 'no kemp models converged' };
  let choice: { outcome: boolean; model?: (typeof run.models)[number] } = { outcome: true, model: first };
  let oldest = first.f0, est = 0, its = 0;
  while (choice.outcome && Math.abs(oldest - est) > 1 && its < 30) {
    oldest = est;
    const C = roundHalfEven(n + oldest);
    const fitted = choice.model!.fit.fitted;
    const unscaled = [1]; for (const v of fitted) unscaled.push(unscaled[unscaled.length - 1] * v);
    const tot = unscaled.reduce((a, b) => a + b, 0);
    const p = unscaled.map((v) => v / tot);
    const pa = p.slice(1), pb = p.slice(0, -1);
    let ratiovars = pa.map((pi, k) => {
      const q = pb[k];
      const as = (pi ** 2 / q ** 3) * (1 - Math.exp(-C * q)) ** 3 / (1 - Math.exp(-C * pi)) ** 2 * (1 - (C * q) / (Math.exp(C * q) - 1));
      const bs = (pi / q ** 2) * (1 - Math.exp(-C * q)) ** 2 / (1 - Math.exp(-C * pi)) * (1 - (C * pi) / (Math.exp(C * pi) - 1));
      return (as + bs) / C;
    });
    let failed = false;
    if (ratiovars.some((v) => !Number.isFinite(v))) {
      ratiovars = pa.map((pi, k) => (pi ** 2 / pb[k] ** 3 + pi / pb[k] ** 2) / C);
      if (ratiovars.some((v) => !Number.isFinite(v))) failed = true;
    }
    if (!failed) run = minibreakAll(lhsx, ratios, xs, ys, f1, ratiovars.map((v) => 1 / v));
    const chosen = failed ? undefined : run.models.find((m) => m.useful);
    if (failed || !chosen || ratiovars.some((v) => !Number.isFinite(v) || v < 0) || ratiovars[0] > 1e20) choice = { outcome: false };
    else { choice = { outcome: true, model: chosen }; est = chosen.f0; its++; }
  }
  if (!choice.outcome) {
    run = minibreakAll(lhsx, ratios, xs, ys, f1, wInv);
    choice = { outcome: true, model: run.models.find((m) => m.useful)! };
  }
  const m = choice.model!;
  let b0: number, b0var: number;
  if (m.name === 'model_1_0') { b0 = m.fit.coef[0]; b0var = m.fit.vcov[0][0]; }
  else {
    const e = [...m.fit.coef, ...new Array(9 - m.fit.coef.length).fill(0)];
    const b = e[0] - e[1] * xbar + e[3] * xbar ** 2 - e[5] * xbar ** 3 + e[7] * xbar ** 4;
    const a = 1 - e[2] * xbar + e[4] * xbar ** 2 - e[6] * xbar ** 3 + e[8] * xbar ** 4;
    const nabla = [1 / a, -xbar / a, (b * xbar) / a ** 2, xbar ** 2 / a, (-b * xbar ** 2) / a ** 2, -(xbar ** 3) / a, (b * xbar ** 3) / a ** 2, xbar ** 4 / a, (-b * xbar ** 4) / a ** 2].slice(0, m.np);
    b0 = b / a;
    b0var = nabla.reduce((s, ni, i) => s + ni * nabla.reduce((t, nj, j) => t + m.fit.vcov[i][j] * nj, 0), 0);
  }
  const f0 = run.models.find((x) => x.name === m.name)!.f0;
  const f0var = f1 * b0 ** -2 * (1 - f1 / n + f1 * b0 ** -2 * b0var);
  const diversity = f0 + n;
  const se = Math.sqrt((n * f0) / diversity + f0var);
  const d = Math.exp(1.96 * Math.sqrt(Math.log(1 + se ** 2 / f0)));
  return { estimate: diversity, se, lower: n + f0 / d, upper: n + f0 * d, model: `Kemp ${m.name.replace('model_', '').replace('_', '/')}`, observed: n };
}

const logNormalCI = (n: number, f0: number, se: number) => { const d = f0 === 0 ? 1 : Math.exp(1.96 * Math.sqrt(Math.log(1 + se ** 2 / f0))); return [n + f0 / d, n + f0 * d]; };

function wlrmUntransformed(index: number[], frequency: number[]): RichnessEstimate | { warning: string } {
  if (index[0] !== 1 || frequency[0] === 0) return { warning: 'no singleton count' };
  const n = frequency.reduce((a, b) => a + b, 0), f1 = frequency[0];
  const cutoff = cutoffWrap(index);
  if (cutoff < 4) return { warning: 'insufficient contiguous frequencies' };
  const I = index.slice(0, cutoff), F = frequency.slice(0, cutoff);
  const xs = Array.from({ length: cutoff - 1 }, (_, k) => k + 1);
  const ys = xs.map((_, k) => ((I[k] + 1) * F[k + 1]) / F[k]);
  const w = xs.map((_, k) => 1 / (I[k + 1] ** 2 * F[k + 1] * F[k] ** -2 * (F[k + 1] / F[k] + 1)));
  const fit = wls(xs.map((x) => [1, x]), ys, w);
  const b0 = fit.coef[0];
  if (!(b0 > 0)) return { warning: 'negative richness estimate' };
  const f0 = f1 / b0;
  const f0se = Math.sqrt(f1 * (1 - f1 / n) * b0 ** -2 + f1 ** 2 * b0 ** -4 * fit.se[0] ** 2);
  if (Number.isNaN(f0se)) return { warning: 'infinite std error' };
  const se = Math.sqrt(f0se ** 2 + (n * f0) / (n + f0));
  const [lo, hi] = logNormalCI(n, f0, se);
  return { estimate: f0 + n, se, lower: lo, upper: hi, model: 'WLRM (untransformed)', observed: n };
}

function chaoBunge(index: number[], frequency: number[]): RichnessEstimate | { warning: string } {
  let cutoff = cutoffWrap(index);
  const cc = frequency.reduce((a, b) => a + b, 0);
  const maxI = index[index.length - 1];
  const fi = new Array(maxI).fill(0);
  index.forEach((i, k) => (fi[i - 1] = frequency[k]));
  const f1 = fi[0];
  const warnings: string[] = [];
  if (index[0] > cutoff) { warnings.push('cutoff exceeds minimum frequency count index'); cutoff = maxI; }
  cutoff = Math.max(...index.filter((i) => i <= cutoff));
  const dA = index.reduce((s, i, k) => s + (i > cutoff ? frequency[k] : 0), 0);
  const m = Array.from({ length: cutoff }, (_, k) => k + 1);
  const fm = m.map((j) => fi[j - 1]);
  const denom = 1 - (f1 * m.reduce((s, j, k) => s + j * j * fm[k], 0)) / m.reduce((s, j, k) => s + j * fm[k], 0) ** 2;
  if (denom === 0 || denom === 1) return { warning: 'zero or one denominator in estimate for f0' };
  const diversity = dA + fm.slice(1).reduce((s, v) => s + v / denom, 0);
  const f0 = diversity - cc;
  if (!(diversity >= 0)) return { warning: 'negative richness estimate' };
  const nTau = m.reduce((s, j, k) => s + j * fm[k], 0), sTau = fm.reduce((a, b) => a + b, 0), H = m.reduce((s, j, k) => s + j * j * fm[k], 0);
  const der = m.map((j) => (nTau * (nTau ** 3 + f1 * nTau * j * j * sTau - nTau * f1 * H - f1 ** 2 * nTau * j * j - 2 * f1 * H * j * sTau + 2 * f1 ** 2 * H * j)) / (nTau ** 2 - f1 * H) ** 2);
  der[0] = (nTau * (sTau - f1) * (f1 * nTau - 2 * f1 * H + nTau * H)) / (nTau ** 2 - f1 * H) ** 2;
  let v = 0;
  for (let i = 0; i < cutoff; i++) for (let j = 0; j < cutoff; j++) v += der[i] * der[j] * (i === j ? fm[i] * (1 - fm[i] / diversity) : -fm[i] * fm[j] / diversity);
  const se = Math.sqrt(v);
  if (warnings.length) return { warning: warnings.join('; ') };
  const [lo, hi] = logNormalCI(cc, f0, se);
  return { estimate: diversity, se, lower: lo, upper: hi, model: 'Chao–Bunge', observed: cc };
}

/** R's uniroot (Brent's zeroin) with its default tolerance. */
function zeroin(f: (x: number) => number, ax: number, bx: number, tol = 2.220446049250313e-16 ** 0.25, maxit = 1000): number {
  let a = ax, b = bx, fa = f(a), fb = f(b), c = a, fc = fa;
  const EPS = 2.220446049250313e-16;
  for (let it = 0; it <= maxit; it++) {
    const prev = b - a;
    if (Math.abs(fc) < Math.abs(fb)) { a = b; b = c; c = a; fa = fb; fb = fc; fc = fa; }
    const tolAct = 2 * EPS * Math.abs(b) + tol / 2;
    let newStep = (c - b) / 2;
    if (Math.abs(newStep) <= tolAct || fb === 0) return b;
    if (Math.abs(prev) >= tolAct && Math.abs(fa) > Math.abs(fb)) {
      let p: number, q: number;
      const cb = c - b;
      if (a === c) { const t1 = fb / fa; p = cb * t1; q = 1 - t1; }
      else { const qq = fa / fc, t1 = fb / fc, t2 = fb / fa; p = t2 * (cb * qq * (qq - t1) - (b - a) * (t1 - 1)); q = (qq - 1) * (t1 - 1) * (t2 - 1); }
      if (p > 0) q = -q; else p = -p;
      if (p < 0.75 * cb * q - Math.abs(tolAct * q) / 2 && p < Math.abs((prev * q) / 2)) newStep = p / q;
    }
    if (Math.abs(newStep) < tolAct) newStep = newStep > 0 ? tolAct : -tolAct;
    a = b; fa = fb;
    b += newStep; fb = f(b);
    if ((fb > 0 && fc > 0) || (fb < 0 && fc < 0)) { c = a; fc = fa; }
  }
  return b;
}

function poissonModel(index: number[], frequency: number[], cutoff = 10): RichnessEstimate {
  const inc = index.map((i, k) => ({ i, f: frequency[k] })).filter((x) => x.i <= cutoff);
  const exc = index.map((i, k) => ({ i, f: frequency[k] })).filter((x) => x.i > cutoff);
  const use = inc.length ? inc : index.map((i, k) => ({ i, f: frequency[k] }));
  const ccEx = inc.length ? exc.reduce((s, x) => s + x.f, 0) : 0;
  const cc = use.reduce((s, x) => s + x.f, 0), nn = use.reduce((s, x) => s + x.i * x.f, 0);
  if (cc === nn) return { estimate: cc + ccEx, se: 0, lower: cc + ccEx, upper: cc + ccEx, model: 'Poisson', observed: cc + ccEx };
  const lam = zeroin((l) => (1 - Math.exp(-l)) / l - cc / nn, cc / (100 * nn), nn / cc + 100);
  const sub = cc / (1 - Math.exp(-lam));
  const se = Math.sqrt(sub / (Math.exp(lam) - 1 - lam));
  const f0 = sub - cc;
  const d = Math.exp(1.96 * Math.sqrt(Math.log(1 + se ** 2 / f0)));
  return { estimate: sub + ccEx, se, lower: cc + ccEx + f0 / d, upper: cc + ccEx + f0 * d, model: 'Poisson', observed: cc + ccEx };
}

function wlrmTransformed(index: number[], frequency: number[]): RichnessEstimate | { warning: string } {
  if (index[0] !== 1 || frequency[0] === 0) return { warning: 'no singleton count' };
  const n = frequency.reduce((a, b) => a + b, 0), f1 = frequency[0];
  const cutoff = cutoffWrap(index);
  if (cutoff < 4) return { warning: 'insufficient contiguous frequencies' };
  const I = index.slice(0, cutoff), F = frequency.slice(0, cutoff);
  const xs = Array.from({ length: cutoff - 1 }, (_, k) => k + 1);
  const ys = xs.map((_, k) => ((I[k] + 1) * F[k + 1]) / F[k]);
  const w = xs.map((_, k) => 1 / (1 / F[k + 1] + 1 / F[k]));
  const fit = wls(xs.map((x) => [1, x]), ys.map(Math.log), w);
  const f0 = f1 * Math.exp(-fit.coef[0]);
  const f0se = Math.sqrt(Math.exp(-fit.coef[0]) ** 2 * f1 * (fit.se[0] ** 2 * f1 + 1));
  if (Number.isNaN(f0se)) return { warning: 'infinite std error' };
  const se = Math.sqrt(f0se ** 2 + (n * f0) / (n + f0));
  const [lo, hi] = logNormalCI(n, f0, se);
  return { estimate: f0 + n, se, lower: lo, upper: hi, model: 'WLRM (transformed)', observed: n };
}

function chao1(index: number[], frequency: number[]): RichnessEstimate | { warning: string } {
  const n = frequency.reduce((a, b) => a + b, 0);
  const f = (j: number) => frequency[index.indexOf(j)] ?? 0;
  const f1 = f(1), f2 = f(2);
  if (!(f1 > 0)) return { warning: 'no singletons' };
  const f0 = f1 ** 2 / (2 * f2);
  const se = Math.sqrt(f2 * (0.5 * (f1 / f2) ** 2 + (f1 / f2) ** 3 + 0.25 * (f1 / f2) ** 4));
  const [lo, hi] = logNormalCI(n, f0, se);
  return { estimate: n + f0, se, lower: lo, upper: hi, model: 'Chao1', observed: n };
}

/** breakaway::breakaway() on one sample's counts. */
export function breakaway(counts: number[]): RichnessEstimate {
  if (counts.some((c) => c % 1 !== 0)) throw new Error('breakaway needs integer counts (not relative abundances or rarefied proportions).');
  const { index, frequency } = frequencyCounts(counts);
  const n = frequency.reduce((a, b) => a + b, 0);
  if (!index.length) return { estimate: 0, se: 0, lower: 0, upper: 0, model: 'Plug-in', observed: 0, warning: 'All counts are zero' };
  if (index.length === 1) return { estimate: n, se: 0, lower: n, upper: n, model: 'Plug-in', observed: n };
  const k = kemp(index, frequency);
  if (!('warning' in k) && !(k.se > k.estimate)) return k;
  for (const fn of [wlrmUntransformed, chaoBunge]) { const r = fn(index, frequency); if (!('warning' in r)) return r; }
  return poissonModel(index, frequency);
}

// ---------- betta ----------
export interface BettaResult { beta: number[]; se: number[]; p: number[]; ssqU: number; globalP: number; homogeneityP: number }
/**
 * breakaway::betta(): random-effects regression of richness estimates on a design matrix X (with intercept), each
 * estimate weighted by its own standard error. The REML-type likelihood is maximised exactly: for a given
 * heterogeneity σ²_u the coefficients are the GLS solution, leaving a one-dimensional search over σ²_u ≥ 0.
 */
export function betta(chats: number[], ses: number[], X: number[][]): BettaResult {
  const keep = chats.map((c, i) => Number.isFinite(c) && Number.isFinite(ses[i]) && ses[i] > 0);
  const y = chats.filter((_, i) => keep[i]), s = ses.filter((_, i) => keep[i]), Xe = X.filter((_, i) => keep[i]);
  const n = y.length, p = Xe[0].length;
  const solve = (A: number[][], b: number[]) => { const M = A.map((r, i) => [...r, b[i]]); const k = b.length; for (let c = 0; c < k; c++) { let pv = c; for (let r = c + 1; r < k; r++) if (Math.abs(M[r][c]) > Math.abs(M[pv][c])) pv = r; [M[c], M[pv]] = [M[pv], M[c]]; for (let r = 0; r < k; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let q = c; q <= k; q++) M[r][q] -= f * M[c][q]; } } return M.map((r, i) => r[k] / r[i]); };
  const gls = (u: number) => {
    const w = s.map((v) => 1 / (u + v * v));
    const XtWX = Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_, b) => Xe.reduce((t, r, i) => t + r[a] * w[i] * r[b], 0)));
    const XtWy = Array.from({ length: p }, (_, a) => Xe.reduce((t, r, i) => t + r[a] * w[i] * y[i], 0));
    const beta = solve(XtWX, XtWy);
    // log det of XtWX (small p): by elimination
    const L = XtWX.map((r) => [...r]); let logdet = 0;
    for (let c = 0; c < p; c++) { logdet += Math.log(Math.abs(L[c][c])); for (let r = c + 1; r < p; r++) { const f = L[r][c] / L[c][c]; for (let q = c; q < p; q++) L[r][q] -= f * L[c][q]; } }
    const ll = -0.5 * (y.reduce((t, yi, i) => { const e = yi - Xe[i].reduce((q, v, k) => q + v * beta[k], 0); return t + Math.log(1 / w[i]) + e * e * w[i]; }, 0) + logdet);
    return { beta, ll, XtWX, w };
  };
  // golden-section search on log(1 + σ²_u) over a wide bracket, refined
  const meanY = y.reduce((a, b) => a + b, 0) / n;
  const hi = Math.max(1, y.reduce((t, v) => t + (v - meanY) ** 2, 0)) * 10;
  const g = (t: number) => -gls(Math.expm1(t)).ll;
  let a = 0, b = Math.log1p(hi);
  const gr = (Math.sqrt(5) - 1) / 2;
  let c = b - gr * (b - a), d = a + gr * (b - a), fc = g(c), fd = g(d);
  for (let it = 0; it < 300 && b - a > 1e-12; it++) { if (fc < fd) { b = d; d = c; fd = fc; c = b - gr * (b - a); fc = g(c); } else { a = c; c = d; fc = fd; d = a + gr * (b - a); fd = g(d); } }
  let u = Math.expm1((a + b) / 2);
  if (g(0) <= g(Math.log1p(u))) u = 0;
  const fit = gls(u);
  const V = (() => { const k = p; const inv: number[][] = []; for (let j = 0; j < k; j++) { const e = new Array(k).fill(0); e[j] = 1; inv.push(solve(fit.XtWX, e)); } return inv; })();
  // breakaway's table uses 1 / diag(X'WX), which is too small as soon as two columns overlap (a group and the intercept);
  // its own covariance matrix, (X'WX)⁻¹, is the right one
  const se = fit.beta.map((_, k) => Math.sqrt(V[k][k]));
  const pv = fit.beta.map((bk, k) => zTwoSided(bk / se[k]));
  const global = fit.beta.reduce((t, bi, i) => t + bi * fit.beta.reduce((q, bj, j) => q + fit.XtWX[i][j] * bj, 0), 0);
  const Q = y.reduce((t, yi, i) => t + (yi - Xe[i].reduce((q, v, k) => q + v * fit.beta[k], 0)) ** 2 / s[i] ** 2, 0);
  return { beta: fit.beta, se, p: pv, ssqU: u, globalP: 1 - chisqCdf(global, p - 1), homogeneityP: 1 - chisqCdf(Q, n - p) };
}

function chisqCdf(x: number, df: number): number {
  if (df <= 0 || !(x > 0)) return df <= 0 ? 1 : 0;
  // regularised lower incomplete gamma P(df/2, x/2) by series / continued fraction
  const a = df / 2, z = x / 2;
  const lg = lgammaFn(a);
  if (z < a + 1) { let sum = 1 / a, term = sum; for (let n = 1; n < 500; n++) { term *= z / (a + n); sum += term; if (term < sum * 1e-15) break; } return sum * Math.exp(-z + a * Math.log(z) - lg); }
  let b = z + 1 - a, c = 1e300, d = 1 / b, h = d;
  for (let i = 1; i < 500; i++) { const an = -i * (i - a); b += 2; d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-15) break; }
  return 1 - Math.exp(-z + a * Math.log(z) - lg) * h;
}
function lgammaFn(x: number): number {
  const g = 7, c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgammaFn(1 - x);
  x -= 1; let a = c[0]; const t = x + g + 0.5;
  for (let i = 1; i < g + 2; i++) a += c[i] / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}
