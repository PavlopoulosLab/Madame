// Linear-model engine for design formulas: design matrices (treatment contrasts), QR least squares shared
// across all features, coefficient t-tests, and logistic regression by IRLS (as R's glm).
import { chi2Upper, tTwoSided } from './stats';
import { isMissing, notRecorded } from '../core/missing';

export type VarType = 'categorical' | 'numeric';
export interface Term { name: string; type: VarType; levels?: string[]; reference?: string; /** groups named by numbers: "none" is no value, as for a number */ code?: boolean }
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

/** Classify a metadata field: numeric when every non-missing value parses as a number and there are > 2 distinct values. */
export function fieldType(values: string[]): VarType {
  const v = values.filter((x) => !notRecorded(x));
  if (!v.length) return 'categorical';
  const nums = v.every((x) => x.trim() !== '' && !isNaN(Number(x)));
  return nums && new Set(v).size > 2 ? 'numeric' : 'categorical';
}

const termsOf = (spec: DesignSpec): Term[] => [spec.main, ...spec.covariates, ...(spec.block ? [{ name: spec.block, type: 'categorical' as const }] : [])];
/** Whether a value can enter the model. */
const usable = (t: Term, v: string | undefined, block?: string) => !(t.type === 'numeric' || t.code || t.name === block ? notRecorded(v) : isMissing(v));
/** The fields of the model that a sample has no value for; a sample without any enters it. */
export const lackingFields = (meta: Record<string, string> | undefined, spec: DesignSpec): string[] => termsOf(spec).filter((t) => !usable(t, meta?.[t.name], spec.block)).map((t) => t.name);
/** Complete cases: the places of the samples that have a value for every field of the model. */
export const completeSamples = (samples: string[], meta: Record<string, Record<string, string>>, spec: DesignSpec): number[] => samples.flatMap((s, j) => (lackingFields(meta[s], spec).length ? [] : [j]));

/** Build the model matrix: intercept + main term + covariates (+ block), treatment (reference) coding like R. */
export function buildDesign(samples: string[], meta: Record<string, Record<string, string>>, spec: DesignSpec): Design {
  const terms = termsOf(spec), keep = completeSamples(samples, meta, spec);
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

const times = (A: number[][], B: number[][]) => A.map((r) => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0)));
const turn = (A: number[][]) => A[0].map((_, j) => A.map((r) => r[j]));

/** The design with its measured columns centred (beside an intercept) and scaled: so neither whether it counts as singular
 * nor the precision of the fit depends on the units of a covariate (reads or million reads, grams or nanograms).
 * Coefficients of X are T × coefficients of Z. */
function inStandardUnits(X: number[][]): { Z: number[][]; T: number[][] } {
  const intercept = X.every((r) => r[0] === 1);
  const unit = X[0].map((_, k) => {
    if (X.every((r) => r[k] === 0 || r[k] === 1)) return { mid: 0, sd: 1 };
    const m = X.reduce((s, r) => s + r[k], 0) / X.length;
    const sd = Math.sqrt(X.reduce((s, r) => s + (r[k] - m) ** 2, 0) / X.length);
    return { mid: intercept ? m : 0, sd: sd > 1e-12 * (1 + Math.abs(m)) ? sd : 1 }; // only rounding noise: the column is constant
  });
  return {
    Z: X.map((r) => r.map((v, k) => (v - unit[k].mid) / unit[k].sd)),
    T: unit.map((_, a) => unit.map((u, b) => (a === b ? 1 / u.sd : a ? 0 : -u.mid / u.sd))),
  };
}

/** Precompute (X'X)^-1 and (X'X)^-1 X' once; fitting many responses is then a matrix product. */
export function olsBasis(X: number[][]): OLSBasis {
  const n = X.length, p = X[0].length, { Z, T } = inStandardUnits(X);
  const half = times(T, invertSPD(times(turn(Z), Z))); // throws when the design is singular
  return { n, p, XtXinv: times(half, turn(T)), proj: times(half, turn(Z)), df: n - p, rank: p };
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
  // a response that is the same in every sample has no effects; its rounding noise must not be tested as if it had
  const first = y[0], size = 1e-12 * (1 + Math.abs(first));
  if (y.every((v) => Math.abs(v - first) < size)) return { beta: b.proj.map((_, k) => (k ? 0 : first)), se: b.proj.map(() => 0), rss: 0, sigma2: 0 };
  const beta = b.proj.map((row) => row.reduce((s, v, i) => s + v * y[i], 0));
  let rss = 0;
  for (let i = 0; i < y.length; i++) { const f = X[i].reduce((s, v, k) => s + v * beta[k], 0); rss += (y[i] - f) ** 2; }
  const sigma2 = rss / Math.max(1, b.df);
  return { beta, se: b.XtXinv.map((r, k) => Math.sqrt(sigma2 * r[k])), rss, sigma2 };
}
export const tP = (est: number, se: number, df: number) => (se > 0 && isFinite(se) ? tTwoSided(est / se, df) : 1);

// ---------------- logistic regression (IRLS, as glm(family = binomial)) ----------------
export interface LogitFit { beta: number[]; se: number[]; converged: boolean; iterations: number }
export function logitFit(design: number[][], y: number[], maxit = 25, eps = 1e-8): LogitFit {
  const { Z: X, T } = inStandardUnits(design);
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
  const own = cov.length ? times(times(T, cov), turn(T)) : [];
  return { beta: T.map((r) => r.reduce((s, v, k) => s + v * beta[k], 0)), se: own.map((r, k) => Math.sqrt(Math.max(0, r[k]))), converged, iterations: it };
}
export const waldP = (est: number, se: number) => (se > 0 && isFinite(se) && isFinite(est) ? chi2Upper((est / se) ** 2, 1) : 1);
