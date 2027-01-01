// Total richness (seen and unseen taxa) from ratios of neighbouring frequency counts, and a mixed
// model that compares richness between samples.
// Written from the papers below and general statistics, not from the R package.
//   Willis & Bunge 2015, Biometrics 71:1042, doi:10.1111/biom.12332 (ratio model, its weights and errors)
//   Rocchetti, Bunge & Böhning 2011, Ann Appl Stat 5:1512, doi:10.1214/10-AOAS436 (straight lines through the ratios)
//   Chao & Bunge 2002, Biometrics 58:531, doi:10.1111/j.0006-341X.2002.00531.x (negative binomial estimator)
//   Chao 1987, Biometrics 43:783, doi:10.2307/2531532 (lower bound and log-normal interval)
//   Willis, Bunge & Whitman 2017, J R Stat Soc C 66:963, doi:10.1111/rssc.12206 (betta)
import { chi2Upper, goldenMin, zTwoSided } from './stats';

export interface RichnessEstimate { estimate: number; se: number; lower: number; upper: number; model: string; observed: number; warning?: string }

/** f = number of taxa with exactly j reads; c = observed taxa; run = f_1, f_2, … up to the first empty frequency. */
export interface Frequencies { f: Map<number, number>; c: number; run: number[] }
export interface Fit { model: string; C: number; variance: number }

// A run this long says all there is to say about f_0; the limit only bounds the time for artificial input.
const MAX_RUN = 1000;

export function frequencies(f: Map<number, number>): Frequencies {
  let c = 0;
  for (const n of f.values()) c += n;
  const run: number[] = [];
  for (let n = f.get(1); n && run.length < MAX_RUN; n = f.get(run.length + 1)) run.push(n);
  return { f, c, run };
}

/** Inverse of a symmetric positive definite matrix, or null when it is singular. */
function invert(M: number[][]): number[][] | null {
  const n = M.length, d = M.map((row, i) => Math.sqrt(row[i]));
  if (!d.every((v) => v > 0 && isFinite(v))) return null;
  // Scaled to a unit diagonal, so that a pivot is the part of a column the earlier ones do not explain.
  const A = M.map((row, i) => [...row.map((v, j) => v / d[i] / d[j]), ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let k = 0; k < n; k++) {
    const pivot = A[k][k];
    if (!(pivot > 1e-12)) return null;
    for (let j = 0; j < 2 * n; j++) A[k][j] /= pivot;
    for (let i = 0; i < n; i++) {
      const m = A[i][k];
      if (i !== k) for (let j = 0; j < 2 * n; j++) A[i][j] -= m * A[k][j];
    }
  }
  return A.map((row, i) => row.slice(n).map((v, j) => v / d[i] / d[j]));
}

// ---------- ratio curve (Willis & Bunge 2015) ----------

/**
 * Weighted fit of r(j) = (b0 + b1 x + … + bp x^p) / (1 + a x), x = j - mean(j), to the ratios F_j = f_{j+1}/f_j.
 * For a given a the curve is linear in b, so only a is searched, over all values that keep the denominator
 * positive on [0, J]. This finds the global minimum without starting values. Null: no minimum inside that range.
 */
export function fitRatioCurve(F: number[], w: number[], p: number): { a: number; b: number[] } | null {
  const J = F.length, mid = (J + 1) / 2, lo = -1 / (J - mid), W = 1 / mid - lo;
  const solve = (a: number): { b: number[]; S: number } => {
    const M = new Array<number>(2 * p + 1).fill(0), T = new Array<number>(p + 1).fill(0);
    for (let j = 1; j <= J; j++) {
      const x = j - mid, D = 1 + a * x;
      let m = w[j - 1] / (D * D), t = (w[j - 1] * F[j - 1]) / D;
      for (let k = 0; k <= 2 * p; k++, m *= x) M[k] += m;
      for (let k = 0; k <= p; k++, t *= x) T[k] += t;
    }
    const inv = invert(T.map((_, i) => T.map((_, k) => M[i + k])));
    if (!inv) return { b: [], S: Infinity };
    const b = inv.map((row) => row.reduce((s, v, k) => s + v * T[k], 0));
    let S = 0;
    for (let j = 1; j <= J; j++) S += w[j - 1] * (F[j - 1] - curve(a, b, j - mid)) ** 2;
    return { b, S };
  };
  const at = (i: number) => lo + (W * (1 - Math.cos((Math.PI * i) / 64))) / 2;
  const grid = Array.from({ length: 65 }, (_, i) => (i % 64 ? solve(at(i)).S : Infinity));
  let a = NaN, best = Infinity;
  for (let i = 1; i < 64; i++) {
    // About one sample in twenty has more than one valley, so each is followed to its lowest point.
    if (!(grid[i] < Infinity) || grid[i] > grid[i - 1] || grid[i] > grid[i + 1]) continue;
    const [x, S] = goldenMin((v) => solve(v).S, Math.max(at(i - 1), lo + 1e-9 * W), Math.min(at(i + 1), lo + W * (1 - 1e-9)));
    if (Math.min(S, grid[i]) < best) { best = Math.min(S, grid[i]); a = S < grid[i] ? x : at(i); }
  }
  if (isNaN(a)) return null;
  if (a - lo < 5e-4 * W || lo + W - a < 5e-4 * W) return null;
  return { a, b: solve(a).b };
}

const curve = (a: number, b: number[], x: number) => b.reduceRight((s, v) => s * x + v, 0) / (1 + a * x);

/**
 * Variance of each ratio f_{j+1}/f_j (Willis & Bunge eq. 5): expected counts f_j and f_j r(j). The expected count is
 * not built up from r(1) r(2) …: where the last, noisy ratios exceed 1 that product grows without limit, all
 * the weight moves to the end of the run, and the next curve misses the first ratios, which decide the estimate.
 */
function ratioVariances(r: number[], run: number[]): number[] {
  // Mean and variance of a zero-truncated Poisson. At least 1 is expected, because every frequency of the run was
  // seen; otherwise the variance goes to 0 and a frequency that is hardly expected gets all the weight.
  const moments = (expected: number) => {
    const l = Math.max(expected, 1), seen = -Math.expm1(-l), mean = l / seen;
    return [mean, mean * (1 - (l * Math.exp(-l)) / seen)];
  };
  return run.slice(0, -1).map((f, i) => {
    const [m1, v1] = moments(f), [m2, v2] = moments(f * r[i + 1]);
    return (m2 * m2 * v1) / m1 ** 4 + v2 / (m1 * m1);
  });
}

/** One ratio model with the given weights; null unless it gives a usable curve, estimate and error. */
function ratioModel({ c, run }: Frequencies, F: number[], w: number[], p: number): (Fit & { V: number[] }) | null {
  const J = F.length, mid = (J + 1) / 2, k = p + 2;
  if (J <= k) return null;
  const fit = fitRatioCurve(F, w, p);
  if (!fit) return null;
  const { a, b } = fit, r: number[] = [];
  for (let j = 0; j <= J; j++) r.push(curve(a, b, j - mid));
  if (!r.every((v) => v > 0 && isFinite(v))) return null;
  const V = ratioVariances(r, run);
  const gradient = (j: number) => {
    const x = j - mid, D = 1 + a * x;
    return [...b.map((_, i) => x ** i / D), (-r[j] * x) / D];
  };
  // Sandwich covariance: weights w, true variances V. A poor fit enlarges the error; a lucky one does not
  // shrink it, because V is the known sampling variance.
  const zeros = () => Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const A = zeros(), B = zeros();
  let chi = 0;
  for (let j = 1; j <= J; j++) {
    const g = gradient(j), wj = w[j - 1], v = V[j - 1];
    chi += (F[j - 1] - r[j]) ** 2 / v;
    for (let s = 0; s < k; s++) for (let t = 0; t < k; t++) { A[s][t] += wj * g[s] * g[t]; B[s][t] += wj * wj * v * g[s] * g[t]; }
  }
  const inv = invert(A);
  if (!inv) return null;
  const g0 = gradient(0), h = inv.map((row) => row.reduce((s, v, i) => s + v * g0[i], 0));
  const varB0 = Math.max(1, chi / (J - k)) * h.reduce((s, hs, i) => s + hs * B[i].reduce((q, v, t) => q + v * h[t], 0), 0);
  const C = c + run[0] / r[0], variance = ratioVariance(c, run[0], run[0] / r[0], varB0 / (r[0] * r[0]));
  return isFinite(C) && isFinite(variance) ? { model: `Kemp ${p}/1`, C, variance, V } : null;
}

/** Variance of c + f_0 with f_0 = f_1 / b (Willis & Bunge eqs 9 and 10, n read as the observed taxa c); relVar = Var(b)/b². */
const ratioVariance = (c: number, f1: number, f0: number, relVar: number) => (c * f0) / (c + f0) + ((f0 * f0) / f1) * (1 - f1 / c + f1 * relVar);

/** Ratio model 1/1, else 2/1; weights 1/j first, then 1/variance under the last curve until the estimate settles. */
function kemp(s: Frequencies): Fit | null {
  const F = s.run.slice(1).map((v, i) => v / s.run[i]);
  const choose = (w: number[]) => ratioModel(s, F, w, 1) ?? ratioModel(s, F, w, 2);
  let fit = choose(F.map((_, i) => 1 / (i + 1)));
  for (let round = 0; fit && round < 30; round++) {
    const next = choose(fit.V.map((v) => 1 / v));
    if (!next) break;
    const settled = Math.abs(next.C - fit.C) <= 1e-6 * next.C;
    fit = next;
    if (settled) break;
  }
  return fit;
}

// ---------- simpler estimators, used when no ratio curve fits ----------

/** Straight line through y_j = (j+1) f_{j+1}/f_j (exact for a negative binomial) or through its logarithm (Rocchetti et al. 2011). */
function line(s: Frequencies, log: boolean): Fit | null {
  const { c, run } = s;
  const J = run.length - 1;
  if (J < 3) return null;
  const y: number[] = [], w: number[] = [];
  let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, rss = 0;
  for (let j = 1; j <= J; j++) {
    const ratio = ((j + 1) * run[j]) / run[j - 1], v = 1 / run[j - 1] + 1 / run[j];
    y.push(log ? Math.log(ratio) : ratio);
    w.push(log ? 1 / v : 1 / (ratio * ratio * v));
    sw += w[j - 1]; sx += w[j - 1] * j; sy += w[j - 1] * y[j - 1];
  }
  const mx = sx / sw, my = sy / sw;
  for (let j = 1; j <= J; j++) { sxx += w[j - 1] * (j - mx) ** 2; sxy += w[j - 1] * (j - mx) * (y[j - 1] - my); }
  const slope = sxy / sxx, at0 = my - slope * mx;
  for (let j = 1; j <= J; j++) rss += w[j - 1] * (y[j - 1] - at0 - slope * j) ** 2;
  const v0 = Math.max(1, rss / (J - 2)) * (1 / sw + (mx * mx) / sxx);
  // A distribution needs a positive intercept and a slope below 1; an intercept within one error of 0 says nothing about f_0.
  if (!log && !(at0 > Math.sqrt(v0) && slope < 1)) return null;
  const f0 = log ? run[0] * Math.exp(-at0) : run[0] / at0;
  // The ratios of a mixture bend below this line towards 0, so it tends to be too low. Below Chao's lower bound it
  // contradicts the data: in simulations 95% intervals of such fits held the true richness in 3% of samples.
  if (log && c + f0 < chao1(s).C) return null;
  return { model: log ? 'WLRM (transformed)' : 'WLRM (untransformed)', C: c + f0, variance: ratioVariance(c, run[0], f0, log ? v0 : v0 / (at0 * at0)) };
}

/** Chao & Bunge: taxa with 2 to 10 reads, divided by the probability of two reads or more, plus the abundant taxa. */
function chaoBunge(s: Frequencies): Fit | null {
  const { f } = s, f1 = f.get(1) ?? 0;
  let S1 = 0, S2 = 0, D = 0, H = 0;
  for (const [j, n] of f) if (j > 10) H += n; else { S1 += j * n; S2 += j * j * n; if (j > 1) D += n; }
  const theta = 1 - (f1 * S2) / (S1 * S1), C = D / theta + H;
  if (!(D > 0 && f.get(2) && theta > 0 && C >= chao1(s).C)) return null;
  // Delta method for multinomial frequencies: sum of (dC/df_j)² f_j, minus C.
  let variance = H - C;
  for (const [j, n] of f) {
    if (j > 10) continue;
    const dTheta = (2 * f1 * S2 * j) / S1 ** 3 - (f1 * j * j) / (S1 * S1) - (j === 1 ? S2 / (S1 * S1) : 0);
    variance += n * ((j > 1 ? 1 / theta : 0) - (D / (theta * theta)) * dTheta) ** 2;
  }
  return variance <= C * C ? { model: 'Chao–Bunge', C, variance } : null;
}

/** All taxa equally abundant (zero-truncated Poisson), only where the counts do not contradict it. */
function poisson({ f, c }: Frequencies): Fit | null {
  let reads = 0, ss = 0;
  for (const [j, n] of f) reads += j * n;
  const mean = reads / c;
  if (c < 10 || !(mean > 1)) return null;
  let lo = 0, hi = mean;
  for (let i = 0; i < 100; i++) { const l = (lo + hi) / 2; if (l / -Math.expm1(-l) < mean) lo = l; else hi = l; }
  const lambda = (lo + hi) / 2;
  for (const [j, n] of f) ss += n * (j - mean) ** 2;
  if (!(chi2Upper(ss / (mean * (1 + lambda - mean)), c - 1) > 0.05)) return null;
  const C = c / -Math.expm1(-lambda);
  return { model: 'Poisson', C, variance: C / (Math.expm1(lambda) - lambda) };
}

function chao1({ f, c }: Frequencies): Fit {
  const f1 = f.get(1) ?? 0, f2 = f.get(2) ?? 0, q = f1 / f2;
  if (f2) return { model: 'Chao1', C: c + (f1 * f1) / (2 * f2), variance: f2 * (q ** 2 / 2 + q ** 3 + q ** 4 / 4) };
  const C = c + (f1 * (f1 - 1)) / 2;
  return { model: 'Chao1', C, variance: Math.max(0, (f1 * (2 * f1 - 1) ** 2) / 4 + (f1 * (f1 - 1)) / 2 - f1 ** 4 / (4 * C)) };
}

/**
 * In the order in which they are tried. The plain line comes before its logarithm, which is only a tangent at 0;
 * the last three need no unbroken run of frequencies and go from the most general model to a lower bound.
 */
export const ESTIMATORS: ((s: Frequencies) => Fit | null)[] = [kemp, (s) => line(s, false), (s) => line(s, true), chaoBunge, poisson, chao1];

/** Richness of one sample from its read counts (one number per taxon, zeros allowed). Never throws. */
export function breakaway(counts: number[]): RichnessEstimate {
  const f = new Map<number, number>();
  for (const x of counts) { const j = isFinite(x) ? Math.round(x) : 0; if (j > 0) f.set(j, (f.get(j) ?? 0) + 1); }
  const s = frequencies(f), { c } = s, f1 = f.get(1) ?? 0;
  const observed = (warning: string): RichnessEstimate => ({ estimate: c, se: 0, lower: c, upper: c, model: 'Observed', observed: c, warning });
  if (!c) return observed('The sample has no reads, so richness cannot be estimated.');
  if (!f1) return observed('No taxon was seen exactly once, so unseen taxa cannot be estimated; the observed number is given.');

  let fit: Fit = chao1(s);
  for (const estimator of ESTIMATORS) {
    const e = estimator(s);
    if (e && isFinite(e.C) && e.C >= c && e.variance >= 0 && isFinite(e.variance)) { fit = e; break; }
  }
  const { model, C, variance } = fit, se = Math.sqrt(variance), unseen = C - c;
  // The logarithm of the unseen taxa is taken as normal, so the interval never goes below the observed number (Chao 1987).
  const spread = unseen > 0 ? Math.exp(1.96 * Math.sqrt(Math.log1p(variance / (unseen * unseen)))) : 1;
  const warning =
    f1 === c ? 'Every taxon was seen only once, so the estimate is a rough lower bound.'
    : model === 'Chao1' ? 'No ratio model fitted these data; this is a lower bound.'
    : model === 'Chao–Bunge' || model === 'Poisson' ? 'No ratio model fitted these data; a simpler model was used.'
    : se > unseen ? 'The uncertainty is larger than the estimated number of unseen taxa.'
    : unseen > 3 * c ? 'More than three quarters of the estimated taxa were never seen, so the estimate depends strongly on the model.'
    : model.startsWith('WLRM') ? 'No ratio curve fitted these data; a straight-line model was used.'
    : undefined;
  return { estimate: C, se, lower: Math.min(C, c + unseen / spread), upper: unseen > 0 ? Math.max(C, c + unseen * spread) : c + 1.96 * se, model, observed: c, ...(warning && { warning }) };
}

// ---------- richness between samples (Willis, Bunge & Whitman 2017) ----------

export interface BettaResult { beta: number[]; se: number[]; p: number[]; ssqU: number; globalP: number; homogeneityP: number }

interface Wls { beta: number[]; cov: number[][]; rss: number; logDet: number; pivot: number }

/**
 * Weighted least squares by Householder QR, with the heaviest rows first and the longest remaining column next.
 * In that order the light rows keep their digits even when the weights differ by a factor of 1e20, where the
 * normal equations would be singular. logDet = log det(X'WX); pivot = smallest diagonal element of R.
 */
function wls(y: number[], X: number[][], w: number[]): Wls {
  const r = X[0].length, rows = w.map((_, i) => i).sort((a, b) => w[b] - w[a]);
  const A = rows.map((i) => [...X[i], y[i]].map((v) => v * Math.sqrt(w[i]))), m = A.length;
  const col = X[0].map((_, j) => j);
  let logDet = 0, pivot = Infinity;
  for (let k = 0; k < r; k++) {
    const norm = (j: number) => { let s = 0; for (let i = k; i < m; i++) s += A[i][j] ** 2; return Math.sqrt(s); };
    let q = k, len = norm(k);
    for (let j = k + 1; j < r; j++) { const n = norm(j); if (n > len) { len = n; q = j; } }
    for (const row of A) [row[k], row[q]] = [row[q], row[k]];
    [col[k], col[q]] = [col[q], col[k]];
    pivot = Math.min(pivot, len);
    logDet += 2 * Math.log(len);
    if (!len) break;
    const d = A[k][k] > 0 ? -len : len, v = A.map((row, i) => (i < k ? 0 : i === k ? row[k] - d : row[k])), h = len * (len + Math.abs(A[k][k]));
    for (let j = k; j <= r; j++) {
      let t = 0;
      for (let i = k; i < m; i++) t += v[i] * A[i][j];
      for (let i = k; i < m; i++) A[i][j] -= (t / h) * v[i];
    }
  }
  // Back substitution for the coefficients and for the inverse of R, both in the original order of the columns.
  const back = (rhs: (i: number) => number) => {
    const z = new Array<number>(r).fill(0), out = new Array<number>(r).fill(0);
    for (let i = r - 1; i >= 0; i--) {
      let t = rhs(i);
      for (let j = i + 1; j < r; j++) t -= A[i][j] * z[j];
      z[i] = t / A[i][i];
      out[col[i]] = z[i];
    }
    return out;
  };
  const beta = back((i) => A[i][r]), inv = X[0].map((_, k) => back((i) => (i === k ? 1 : 0)));
  const cov = X[0].map((_, i) => X[0].map((_, j) => inv.reduce((s, u) => s + u[i] * u[j], 0)));
  const rss = y.reduce((s, v, i) => s + w[i] * (v - X[i].reduce((t, x, j) => t + x * beta[j], 0)) ** 2, 0);
  return { beta, cov, rss, logDet, pivot };
}

/**
 * Richness estimates with their errors, explained by covariates: C_i = x_i'beta + u_i + e_i, Var(u) = ssqU, Var(e_i) = ses_i².
 * ssqU maximises the restricted likelihood, searched over its whole range because there can be several maxima.
 */
export function betta(chats: number[], ses: number[], X: number[][]): BettaResult {
  const r = X[0]?.length ?? 0;
  if (!r || ses.length !== chats.length || X.length !== chats.length || X.some((row) => row.length !== r)) throw new Error('The numbers of estimates, errors and design rows differ.');
  const use = chats.map((_, i) => i).filter((i) => isFinite(chats[i]) && ses[i] >= 0 && isFinite(ses[i]) && X[i].every(isFinite));
  const m = use.length, df = m - r;
  if (df < 1) throw new Error('Too few samples with a richness estimate for this many covariates.');

  // Common scale for the estimates, unit length for the covariates; undone at the end.
  const unit = use.reduce((s, i) => Math.max(s, Math.abs(chats[i])), 0) || 1;
  const size = X[0].map((_, j) => { const top = use.reduce((s, i) => Math.max(s, Math.abs(X[i][j])), 0) || 1; return top * (Math.sqrt(use.reduce((s, i) => s + (X[i][j] / top) ** 2, 0)) || 1); });
  const y = use.map((i) => chats[i] / unit), Z = use.map((i) => X[i].map((v, j) => v / size[j]));
  // An error of 0 comes from a sample with nothing to extrapolate from. It does not mean certainty, and would
  // take all the weight, so it gets the smallest positive error. Errors below the rounding of the estimates
  // (1e-15 of the largest) are raised to it, so that their squares cannot become 0.
  const error = (i: number) => Math.max(ses[i] / unit, 1e-15);
  const least = use.reduce((s, i) => (ses[i] > 0 ? Math.min(s, error(i)) : s), Infinity);
  const s2 = use.map((i) => (ses[i] > 0 ? error(i) : least) ** 2);

  const ols = wls(y, Z, y.map(() => 1)), v = ols.rss / df > 1e-28 ? ols.rss / df : 0;
  if (!(ols.pivot > 1e-10)) throw new Error('The covariates are linearly dependent, so their effects cannot be separated.');

  let fit: Wls, w: number[], ssq = 0, homogeneityP: number;
  if (least === Infinity) { // all errors 0: ordinary least squares
    ssq = v;
    w = y.map(() => 1 / (v || 1));
    fit = wls(y, Z, w);
    if (!v) fit.cov = fit.cov.map((row) => row.map(() => 0));
    homogeneityP = v ? 0 : 1;
  } else {
    const at = (u: number) => wls(y, Z, s2.map((e) => 1 / (u + e)));
    const logLik = (u: number) => { const { rss, logDet } = at(u); return -(s2.reduce((s, e) => s + Math.log(u + e), 0) + rss + logDet) / 2; };
    // Cochran's Q with the coefficients estimated under ssqU = 0, chi-square with m - r df. The errors are themselves
    // estimates, so the test rejects slightly too often (7.2% at a nominal 5% in the paper).
    homogeneityP = chi2Upper(at(0).rss, df);
    if (v) {
      // The slope of the likelihood is negative above (v + sqrt(v² + 4 v max(s2)))/2; the search goes to twice that.
      const lo = Math.log(1e-6 * Math.min(...s2)), hi = Math.log(v + Math.sqrt(v * v + 4 * v * Math.max(...s2)));
      const n = Math.max(200, Math.ceil((10 * (hi - lo)) / Math.LN10)), step = (hi - lo) / n;
      const grid = Array.from({ length: n + 1 }, (_, i) => logLik(Math.exp(lo + i * step)));
      let best = logLik(0) + 1e-9;
      for (let i = 1; i < n; i++) {
        if (grid[i] < grid[i - 1] || grid[i] < grid[i + 1]) continue;
        const [x, g] = goldenMin((t) => -logLik(Math.exp(t)), lo + (i - 1) * step, lo + (i + 1) * step);
        if (-g > best) { best = -g; ssq = Math.exp(x); }
      }
    }
    w = s2.map((e) => 1 / (ssq + e));
    fit = wls(y, Z, w);
  }

  const beta = fit.beta.map((b, j) => (b * unit) / size[j]);
  const se = fit.cov.map((row, j) => (Math.sqrt(row[j]) * unit) / size[j]);
  // Normal reference, as in the paper. With few samples it rejects too often: in simulations 6 to 13% at a nominal
  // 5% for 8 samples that differ beyond their errors, 5 to 7% for 40.
  const p = beta.map((b, j) => (se[j] > 0 ? zTwoSided(b / se[j]) : Math.abs(b) > 1e-12 * unit ? 0 : 1));
  // Wald statistic of all slopes, computed as the rise of the weighted residual sum when only the intercept is kept.
  const wald = r > 1 ? wls(y, Z.map((row) => [row[0]]), w).rss - fit.rss : 0;
  const globalP = r < 2 ? 1 : least === Infinity && !v ? (wald > 1e-24 ? 0 : 1) : chi2Upper(Math.max(0, wald), r - 1);
  return { beta, se, p, ssqU: ssq * unit * unit, globalP, homogeneityP };
}
