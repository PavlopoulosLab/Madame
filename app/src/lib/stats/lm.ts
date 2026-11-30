// Linear-model engine for design formulas: design matrices (treatment contrasts), QR least squares shared
// across all features, coefficient t-tests, term F-tests, and logistic regression by IRLS (as R's glm).
import { chi2Upper, fUpper, tTwoSided } from './stats';

export type VarType = 'categorical' | 'numeric';
export interface Term { name: string; type: VarType; levels?: string[]; reference?: string }
export interface DesignSpec {
  main: Term;
  covariates: Term[];
  block?: string; // pairing / subject variable, fitted as a fixed blocking factor
  standardise: boolean; // scale numeric variables to unit SD (effects per SD)
}
export interface Design {
  X: number[][]; // n × p, first column = intercept
  colNames: string[];
  terms: { name: string; cols: number[]; type: VarType | 'block' }[];
  samples: number[]; // indices (into the processed sample list) kept after dropping missing values
  dropped: number;
  mainCols: { col: number; label: string }[]; // coefficients of the variable of interest
  sd: Record<string, number>; // SD used for standardised numeric terms
  formula: string;
}

const isMissing = (v: string | undefined) => v === undefined || v === '' || /^(na|nan|null|none|missing|unknown)$/i.test(v.trim());

/** Classify a metadata field: numeric when every non-missing value parses as a number and there are > 2 distinct values. */
export function fieldType(values: string[]): VarType {
  const v = values.filter((x) => !isMissing(x));
  if (!v.length) return 'categorical';
  const nums = v.every((x) => x.trim() !== '' && !isNaN(Number(x)));
  return nums && new Set(v).size > 2 ? 'numeric' : 'categorical';
}

/** Build the model matrix: intercept + main term + covariates (+ block), treatment (reference) coding like R. */
export function buildDesign(samples: string[], meta: Record<string, Record<string, string>>, spec: DesignSpec): Design {
  const terms: Term[] = [spec.main, ...spec.covariates];
  if (spec.block) terms.push({ name: spec.block, type: 'categorical' });
  const keep = samples.map((_, j) => j).filter((j) => terms.every((t) => !isMissing(meta[samples[j]]?.[t.name])));
  const val = (j: number, t: string) => meta[samples[j]][t];
  const X: number[][] = keep.map(() => [1]);
  const colNames = ['(Intercept)'];
  const out: Design['terms'] = [];
  const sd: Record<string, number> = {};
  let mainCols: Design['mainCols'] = [];
  for (const t of terms) {
    const isBlock = !!spec.block && t.name === spec.block && t !== spec.main && !spec.covariates.includes(t);
    if (t.type === 'numeric') {
      const v = keep.map((j) => Number(val(j, t.name)));
      const m = v.reduce((a, b) => a + b, 0) / v.length;
      const s = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1)) || 1;
      sd[t.name] = s;
      const col = colNames.length;
      keep.forEach((_, r) => X[r].push(spec.standardise ? (v[r] - m) / s : v[r]));
      colNames.push(t.name);
      out.push({ name: t.name, cols: [col], type: 'numeric' });
      if (t === spec.main) mainCols = [{ col, label: spec.standardise ? `per SD of ${t.name}` : `per unit of ${t.name}` }];
    } else {
      const present = [...new Set(keep.map((j) => val(j, t.name)))];
      const levels = (t.levels ?? present.sort()).filter((l) => present.includes(l));
      const ref = t.reference && levels.includes(t.reference) ? t.reference : levels[0];
      const others = levels.filter((l) => l !== ref);
      const cols: number[] = [];
      for (const l of others) {
        const col = colNames.length;
        keep.forEach((j, r) => X[r].push(val(j, t.name) === l ? 1 : 0));
        colNames.push(`${t.name}${l}`);
        cols.push(col);
        if (t === spec.main) mainCols.push({ col, label: `${l} vs ${ref}` });
      }
      out.push({ name: t.name, cols, type: isBlock ? 'block' : 'categorical' });
    }
  }
  const parts = [spec.main.name, ...spec.covariates.map((c) => c.name), ...(spec.block ? [spec.block] : [])];
  return { X, colNames, terms: out, samples: keep, dropped: samples.length - keep.length, mainCols, sd, formula: `~ ${parts.join(' + ')}` };
}

// ---------------- least squares ----------------
export interface OLSBasis { n: number; p: number; XtXinv: number[][]; proj: number[][]; df: number; rank: number }

/** Precompute (X'X)^-1 and (X'X)^-1 X' once; fitting many responses is then a matrix product. */
export function olsBasis(X: number[][]): OLSBasis {
  const n = X.length, p = X[0].length;
  const XtX = Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_, b) => X.reduce((s, r) => s + r[a] * r[b], 0)));
  const XtXinv = invertSPD(XtX);
  const proj = XtXinv.map((row) => X.map((xr) => row.reduce((s, v, k) => s + v * xr[k], 0))); // p × n
  return { n, p, XtXinv, proj, df: n - p, rank: p };
}

/** Gauss–Jordan inverse with partial pivoting (X'X is small: p × p). Throws on a singular design. */
export function invertSPD(A: number[][]): number[][] {
  const p = A.length;
  const M = A.map((r, i) => [...r, ...Array.from({ length: p }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < p; c++) {
    let piv = c;
    for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-10) throw new Error('The design is singular: a covariate is constant or completely confounded with another variable.');
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c];
    for (let k = 0; k < 2 * p; k++) M[c][k] /= d;
    for (let r = 0; r < p; r++) if (r !== c) { const f = M[r][c]; if (f) for (let k = 0; k < 2 * p; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r) => r.slice(p));
}

export interface OLSFit { beta: number[]; se: number[]; rss: number; sigma2: number }
export function olsFit(b: OLSBasis, X: number[][], y: number[]): OLSFit {
  const beta = b.proj.map((row) => row.reduce((s, v, i) => s + v * y[i], 0));
  let rss = 0;
  for (let i = 0; i < y.length; i++) { const f = X[i].reduce((s, v, k) => s + v * beta[k], 0); rss += (y[i] - f) ** 2; }
  const sigma2 = rss / Math.max(1, b.df);
  return { beta, se: b.XtXinv.map((r, k) => Math.sqrt(sigma2 * r[k])), rss, sigma2 };
}
export const tP = (est: number, se: number, df: number) => (se > 0 && isFinite(se) ? tTwoSided(est / se, df) : 1);

/** F-test of a term (several columns) by comparison with the model without those columns. */
export function termFTest(X: number[][], cols: number[], ys: number[][]): number[] {
  const full = olsBasis(X);
  const keep = X[0].map((_, k) => k).filter((k) => !cols.includes(k));
  const Xr = X.map((r) => keep.map((k) => r[k]));
  const red = olsBasis(Xr);
  const q = cols.length;
  return ys.map((y) => {
    const f = olsFit(full, X, y), r = olsFit(red, Xr, y);
    if (f.rss <= 0) return 1;
    const F = ((r.rss - f.rss) / q) / (f.rss / full.df);
    return F > 0 ? fUpper(F, q, full.df) : 1;
  });
}

// ---------------- logistic regression (IRLS, as glm(family = binomial)) ----------------
export interface LogitFit { beta: number[]; se: number[]; converged: boolean; iterations: number }
export function logitFit(X: number[][], y: number[], maxit = 25, eps = 1e-8): LogitFit {
  const n = X.length, p = X[0].length;
  // glm's starting values: mustart = (y + 0.5) / 2
  let mu = y.map((v) => (v + 0.5) / 2);
  let eta = mu.map((m) => Math.log(m / (1 - m)));
  let beta = new Array(p).fill(0);
  let devOld = Infinity, converged = false, it = 0, cov: number[][] = [];
  const dev = (m: number[]) => -2 * m.reduce((s, mi, i) => s + (y[i] ? Math.log(Math.max(mi, 1e-300)) : Math.log(Math.max(1 - mi, 1e-300))), 0);
  for (it = 1; it <= maxit; it++) {
    const w = mu.map((m) => Math.max(m * (1 - m), 1e-12));
    const z = eta.map((e, i) => e + (y[i] - mu[i]) / w[i]);
    const XtWX = Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_, b) => { let s = 0; for (let i = 0; i < n; i++) s += X[i][a] * w[i] * X[i][b]; return s; }));
    try { cov = invertSPD(XtWX); } catch { break; }
    const XtWz = Array.from({ length: p }, (_, a) => { let s = 0; for (let i = 0; i < n; i++) s += X[i][a] * w[i] * z[i]; return s; });
    beta = cov.map((r) => r.reduce((s, v, k) => s + v * XtWz[k], 0));
    eta = X.map((r) => r.reduce((s, v, k) => s + v * beta[k], 0));
    mu = eta.map((e) => 1 / (1 + Math.exp(-e)));
    const d = dev(mu);
    if (Math.abs(d - devOld) / (Math.abs(d) + 0.1) < eps) { converged = true; break; }
    devOld = d;
  }
  // as summary.glm: standard errors from the weights of the last IRLS solve (cov above), not re-evaluated at the final mu
  return { beta, se: cov.map((r, k) => Math.sqrt(Math.max(0, r?.[k] ?? Infinity))), converged, iterations: it };
}
export const waldP = (est: number, se: number) => (se > 0 && isFinite(se) && isFinite(est) ? chi2Upper((est / se) ** 2, 1) : 1);
