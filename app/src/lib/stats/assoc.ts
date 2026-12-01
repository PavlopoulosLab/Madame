// Community-level association tests on distance matrices.
//  - ANOSIM (Clarke 1993, Aust J Ecol 18:117; vegan::anosim): R = (mean rank of between-group distances − mean rank of
//    within-group distances) / (M / 2), M = n(n − 1)/2, with a label-permutation p-value.
//  - MiRKAT (Zhao et al. 2015, AJHG 96:797; MiRKAT::MiRKAT with method = "permutation", omnibus = "permutation"):
//    each distance becomes a kernel K = −½ J D² J (J = I − 11ᵀ/n) with negative eigenvalues set to 0 (MiRKAT::D2K);
//    the score statistic Q = rᵀ K r / s² uses residuals r of the null model y ~ covariates (linear for a continuous
//    outcome, logistic for a binary one, s² = 1). p-values come from permuting the residuals (one shared permutation
//    for all kernels); the omnibus test takes the minimum p over kernels and compares it with its permutation
//    distribution, exactly as MiRKAT does.
// assocTests runs both from one worker call and computes the distance matrices there too (only for the samples used),
// so pressing Run never builds a UniFrac or Bray–Curtis matrix on the main thread.
import type { Dataset, Processed } from '../core/types';
import { parseNewick, taxonomyTree, type PhyloTree } from '../core/newick';
import { reportProgress, subProgress } from '../progress';
import { distanceMatrix, type BasicDistance, type Distance } from './diversity';
import { logitFit } from './lm';
import { matchTree, PHYLO_DISTANCES, unifrac, type PhyloDistance, type TreeMatch } from './phylo';
import { mulberry32 } from './stats';

/** Average ranks (1-based, ties get their mean rank), as R's rank(). */
function rankAvg(x: ArrayLike<number>): Float64Array {
  const n = x.length, o = Array.from({ length: n }, (_, i) => i).sort((a, b) => x[a] - x[b]);
  const r = new Float64Array(n);
  for (let i = 0; i < n;) {
    let j = i;
    while (j + 1 < n && x[o[j + 1]] === x[o[i]]) j++;
    for (let k = i; k <= j; k++) r[o[k]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}

function shuffle(a: Int32Array, rng: () => number) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
}

/** boxplot.stats(x)$stats: lower whisker, Tukey hinges and median (fivenum), upper whisker (most extreme points
 *  within 1.5 IQR of the hinges), plus the number of points beyond the whiskers. */
export function boxStats(v: ArrayLike<number>): { q: [number, number, number, number, number]; out: number } {
  const x = Float64Array.from(v).sort(), n = x.length;
  if (!n) return { q: [NaN, NaN, NaN, NaN, NaN], out: 0 };
  const n4 = Math.floor((n + 3) / 2) / 2;
  const f = [1, n4, (n + 1) / 2, n + 1 - n4, n].map((t) => 0.5 * (x[Math.floor(t) - 1] + x[Math.ceil(t) - 1]));
  const c = 1.5 * (f[3] - f[1]);
  let lo = Infinity, hi = -Infinity, out = 0;
  for (const z of x) { if (z < f[1] - c || z > f[3] + c) out++; else { if (z < lo) lo = z; if (z > hi) hi = z; } }
  return { q: [lo, f[1], f[2], f[3], hi], out };
}

// ---------------- ANOSIM ----------------
/** q = boxplot.stats of the distance ranks (whiskers, hinges, median), out = ranks beyond the whiskers */
export interface AnosimClass { cls: string; n: number; q: [number, number, number, number, number]; out: number }
export interface AnosimResult {
  R: number; p: number; permutations: number;
  /** mean rank of between- and within-group distances */
  meanBetween: number; meanWithin: number;
  /** Tukey box statistics of the distance ranks per class ("Between" and each group), as plot.anosim's boxes */
  classes: AnosimClass[];
}

/**
 * ANOSIM as vegan::anosim. `perms` = number of random permutations, or an explicit matrix of permutations (rows of
 * 0-based sample indices: permuted label i = labels[perm[i]], vegan's `grouping[take]`) for exact comparisons.
 */
export function anosim(D: number[][], labels: string[], perms: number | number[][] = 999, seed = 1): AnosimResult {
  const n = D.length, M = (n * (n - 1)) / 2;
  const levels = [...new Set(labels)].sort();
  const g = Int32Array.from(labels, (l) => levels.indexOf(l));
  const I = new Int32Array(M), J = new Int32Array(M), d = new Float64Array(M);
  for (let j = 0, k = 0; j < n; j++) for (let i = j + 1; i < n; i++, k++) { I[k] = i; J[k] = j; d[k] = D[i][j]; }
  const rk = rankAvg(d);
  const total = (M * (M + 1)) / 2, div = M / 2;
  const stat = (lab: Int32Array) => {
    let sw = 0, nw = 0;
    for (let k = 0; k < M; k++) if (lab[I[k]] === lab[J[k]]) { sw += rk[k]; nw++; }
    return nw === 0 || nw === M ? NaN : ((total - sw) / (M - nw) - sw / nw) / div;
  };
  const R = stat(g);
  let sw = 0, nw = 0;
  for (let k = 0; k < M; k++) if (g[I[k]] === g[J[k]]) { sw += rk[k]; nw++; }
  const classes: AnosimClass[] = ['Between', ...levels].map((cls, c) => {
    const v: number[] = [];
    for (let k = 0; k < M; k++) { const w = g[I[k]] === g[J[k]]; if (c === 0 ? !w : w && g[I[k]] === c - 1) v.push(rk[k]); }
    return { cls, n: v.length, ...boxStats(v) };
  });
  const EPS = Math.sqrt(2.220446049250313e-16);
  const P = typeof perms === 'number' ? perms : perms.length;
  let ge = 0;
  if (isFinite(R)) {
    const rng = mulberry32(seed), lab = new Int32Array(n), ord = Int32Array.from({ length: n }, (_, i) => i);
    for (let b = 0; b < P; b++) {
      if ((b & 31) === 0) reportProgress(b / P);
      if (typeof perms === 'number') { shuffle(ord, rng); for (let i = 0; i < n; i++) lab[i] = g[ord[i]]; }
      else for (let i = 0; i < n; i++) lab[i] = g[perms[b][i]];
      if (stat(lab) >= R - EPS) ge++;
    }
  }
  return { R, p: isFinite(R) && P > 0 ? (1 + ge) / (1 + P) : NaN, permutations: P, meanBetween: (total - sw) / (M - nw), meanWithin: sw / nw, classes };
}

// ---------------- kernels ----------------
/** Symmetric eigen-decomposition by Householder tridiagonalisation + implicit QL (JAMA tred2/tql2). A is n×n
 *  row-major; returns eigenvalues d and eigenvectors as the columns of V (row-major, unsorted). O(n³). */
export function symEigen(A: Float64Array, n: number): { d: Float64Array; V: Float64Array } {
  const V = Float64Array.from(A), d = new Float64Array(n), e = new Float64Array(n);
  const v = (i: number, j: number) => i * n + j;
  for (let j = 0; j < n; j++) d[j] = V[v(n - 1, j)];
  for (let i = n - 1; i > 0; i--) {
    let scale = 0, h = 0;
    for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
    if (scale === 0) {
      e[i] = d[i - 1];
      for (let j = 0; j < i; j++) { d[j] = V[v(i - 1, j)]; V[v(i, j)] = 0; V[v(j, i)] = 0; }
    } else {
      for (let k = 0; k < i; k++) { d[k] /= scale; h += d[k] * d[k]; }
      let f = d[i - 1], g = Math.sqrt(h);
      if (f > 0) g = -g;
      e[i] = scale * g; h -= f * g; d[i - 1] = f - g;
      for (let j = 0; j < i; j++) e[j] = 0;
      for (let j = 0; j < i; j++) {
        f = d[j]; V[v(j, i)] = f; g = e[j] + V[v(j, j)] * f;
        for (let k = j + 1; k <= i - 1; k++) { g += V[v(k, j)] * d[k]; e[k] += V[v(k, j)] * f; }
        e[j] = g;
      }
      f = 0;
      for (let j = 0; j < i; j++) { e[j] /= h; f += e[j] * d[j]; }
      const hh = f / (h + h);
      for (let j = 0; j < i; j++) e[j] -= hh * d[j];
      for (let j = 0; j < i; j++) {
        f = d[j]; g = e[j];
        for (let k = j; k <= i - 1; k++) V[v(k, j)] -= f * e[k] + g * d[k];
        d[j] = V[v(i - 1, j)]; V[v(i, j)] = 0;
      }
    }
    d[i] = h;
  }
  for (let i = 0; i < n - 1; i++) {
    V[v(n - 1, i)] = V[v(i, i)]; V[v(i, i)] = 1;
    const h = d[i + 1];
    if (h !== 0) {
      for (let k = 0; k <= i; k++) d[k] = V[v(k, i + 1)] / h;
      for (let j = 0; j <= i; j++) {
        let g = 0;
        for (let k = 0; k <= i; k++) g += V[v(k, i + 1)] * V[v(k, j)];
        for (let k = 0; k <= i; k++) V[v(k, j)] -= g * d[k];
      }
    }
    for (let k = 0; k <= i; k++) V[v(k, i + 1)] = 0;
  }
  for (let j = 0; j < n; j++) { d[j] = V[v(n - 1, j)]; V[v(n - 1, j)] = 0; }
  if (n) V[v(n - 1, n - 1)] = 1;
  e[0] = 0;
  // tql2
  for (let i = 1; i < n; i++) e[i - 1] = e[i];
  if (n) e[n - 1] = 0;
  let f = 0, tst1 = 0;
  const eps = 2 ** -52;
  for (let l = 0; l < n; l++) {
    tst1 = Math.max(tst1, Math.abs(d[l]) + Math.abs(e[l]));
    let m = l;
    while (m < n) { if (Math.abs(e[m]) <= eps * tst1) break; m++; }
    if (m > l) {
      let iter = 0;
      do {
        if (++iter > 200) throw new Error('Eigen-decomposition did not converge.');
        let g = d[l], p = (d[l + 1] - g) / (2 * e[l]), r = Math.hypot(p, 1);
        if (p < 0) r = -r;
        d[l] = e[l] / (p + r); d[l + 1] = e[l] * (p + r);
        const dl1 = d[l + 1];
        let h = g - d[l];
        for (let i = l + 2; i < n; i++) d[i] -= h;
        f += h;
        p = d[m];
        let c = 1, c2 = c, c3 = c, s = 0, s2 = 0;
        const el1 = e[l + 1];
        for (let i = m - 1; i >= l; i--) {
          c3 = c2; c2 = c; s2 = s;
          g = c * e[i]; h = c * p; r = Math.hypot(p, e[i]);
          e[i + 1] = s * r; s = e[i] / r; c = p / r;
          p = c * d[i] - s * g;
          d[i + 1] = h + s * (c * g + s * d[i]);
          for (let k = 0; k < n; k++) { h = V[v(k, i + 1)]; V[v(k, i + 1)] = s * V[v(k, i)] + c * h; V[v(k, i)] = c * V[v(k, i)] - s * h; }
        }
        p = (-s * s2 * c3 * el1 * e[l]) / dl1;
        e[l] = s * p; d[l] = c * p;
      } while (Math.abs(e[l]) > eps * tst1);
    }
    d[l] += f; e[l] = 0;
  }
  return { d, V };
}

export interface Kernel { K: Float64Array; n: number; negEigen: number; negShare: number }

/** MiRKAT::D2K: K = −½ J D² J, then negative eigenvalues set to 0 (K made positive semi-definite). Row-major n×n. */
export function d2k(D: number[][]): Kernel {
  const n = D.length, B = new Float64Array(n * n), rm = new Float64Array(n);
  let all = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = -0.5 * D[i][j] * D[i][j]; B[i * n + j] = a; rm[i] += a / n; }
  for (let i = 0; i < n; i++) all += rm[i] / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) B[i * n + j] += all - rm[i] - rm[j];
  const { d, V } = symEigen(B, n);
  const neg: number[] = [], pos: number[] = [];
  let sNeg = 0, sAbs = 0;
  for (let k = 0; k < n; k++) { (d[k] < 0 ? neg : pos).push(k); if (d[k] < 0) sNeg -= d[k]; sAbs += Math.abs(d[k]); }
  // K = Σ_{λ>0} λ v vᵀ; equivalently B − Σ_{λ<0} λ v vᵀ, whichever needs fewer terms
  const useNeg = neg.length < pos.length, set = useNeg ? neg : pos;
  const K = useNeg ? Float64Array.from(B) : new Float64Array(n * n);
  const sg = useNeg ? -1 : 1;
  for (let i = 0; i < n; i++) for (let j = i; j < n; j++) {
    let s = 0;
    for (const k of set) s += d[k] * V[i * n + k] * V[j * n + k];
    const val = (useNeg ? (B[i * n + j] + B[j * n + i]) / 2 : 0) + sg * s;
    K[i * n + j] = val; K[j * n + i] = val;
  }
  return { K, n, negEigen: neg.length, negShare: sAbs > 0 ? sNeg / sAbs : 0 };
}

// ---------------- MiRKAT ----------------
/** Orthonormal basis of the column space of X (modified Gram–Schmidt, re-orthogonalised); dependent columns are
 *  dropped, as MiRKAT drops aliased columns after a pivoted QR. Returns the kept column indices too. */
function colBasis(X: number[][]): { Q: Float64Array[]; keep: number[] } {
  const n = X.length, p = X[0]?.length ?? 0, Q: Float64Array[] = [], keep: number[] = [];
  for (let c = 0; c < p; c++) {
    const v = Float64Array.from(X, (r) => r[c]);
    const orig = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    for (let pass = 0; pass < 2; pass++) for (const q of Q) { let dt = 0; for (let i = 0; i < n; i++) dt += v[i] * q[i]; for (let i = 0; i < n; i++) v[i] -= dt * q[i]; }
    const nr = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    if (nr > 1e-7 * Math.max(orig, 1e-300)) { for (let i = 0; i < n; i++) v[i] /= nr; Q.push(v); keep.push(c); }
  }
  return { Q, keep };
}

export interface MirkatKernelResult { name: string; Q: number; p: number; R2: number; negEigen: number; negShare: number }
export interface MirkatResult { kernels: MirkatKernelResult[]; omnibusP: number; n: number; covariateDf: number; type: 'C' | 'D'; permutations: number; s2: number }

/**
 * MiRKAT permutation test. Ds: one n×n distance matrix per kernel; y: outcome (0/1 when type 'D'); X: covariates
 * without intercept (n × q, already dummy-coded) or null. `perms` = number of permutations, or an explicit matrix of
 * 0-based permutations (MiRKAT's `ind`) for exact comparisons.
 */
export function mirkat(Ds: number[][][], y: number[], X: number[][] | null, type: 'C' | 'D', perms: number | number[][] = 999, seed = 1, names?: string[]): MirkatResult {
  const n = y.length;
  if (Ds.some((D) => D.length !== n)) throw new Error('Each distance matrix must be n × n.');
  if (type === 'D' && y.some((v) => v !== 0 && v !== 1)) throw new Error('A binary outcome must be coded 0/1.');
  const X1 = y.map((_, i) => [1, ...(X ? X[i] : [])]);
  const { Q: basis, keep } = colBasis(X1);
  const px = keep.length;
  if (n - px < 2) throw new Error(`Too few samples (${n}) for ${px - 1} covariate column(s).`);
  let res: Float64Array, s2 = 1;
  if (type === 'C') {
    res = Float64Array.from(y);
    for (const q of basis) { let dt = 0; for (let i = 0; i < n; i++) dt += y[i] * q[i]; for (let i = 0; i < n; i++) res[i] -= dt * q[i]; }
    s2 = res.reduce((s, r) => s + r * r, 0) / (n - px);
    if (!(s2 > 0)) throw new Error('The covariates explain the outcome exactly; nothing is left to test.');
  } else {
    const Xk = X1.map((r) => keep.map((c) => r[c]));
    const fit = logitFit(Xk, y);
    const mu = Xk.map((r) => 1 / (1 + Math.exp(-r.reduce((s, v, k) => s + v * fit.beta[k], 0))));
    // MiRKAT runs glm with warnings as errors: non-convergence or fitted probabilities of 0/1 (separation) stop it
    if (!fit.converged || mu.some((m) => m < 10 * 2.220446049250313e-16 || m > 1 - 10 * 2.220446049250313e-16))
      throw new Error('The logistic null model did not converge: the covariates (almost) perfectly separate the two groups.');
    res = Float64Array.from(y, (v, i) => v - mu[i]);
  }
  const kern = Ds.map((D, k) => { reportProgress((0.3 * k) / Ds.length); return d2k(D); });
  const quad = (K: Float64Array, r: Float64Array) => {
    let s = 0;
    for (let i = 0; i < n; i++) { let t = 0; const o = i * n; for (let j = 0; j < n; j++) t += K[o + j] * r[j]; s += r[i] * t; }
    return s;
  };
  const P = typeof perms === 'number' ? perms : perms.length, nk = Ds.length;
  // Q_all[k][0] = observed, Q_all[k][b + 1] = permutation b (the same permutation for every kernel)
  const Qall = Array.from({ length: nk }, () => new Float64Array(P + 1));
  for (let k = 0; k < nk; k++) Qall[k][0] = quad(kern[k].K, res) / s2;
  const rng = mulberry32(seed), ord = Int32Array.from({ length: n }, (_, i) => i), sp = new Float64Array(n);
  for (let b = 0; b < P; b++) {
    if ((b & 15) === 0) reportProgress(0.3 + (0.7 * b) / P);
    let ind: ArrayLike<number>;
    if (typeof perms === 'number') { shuffle(ord, rng); ind = ord; } else ind = perms[b];
    // rᵀ K[ind, ind] r = sᵀ K s with s[ind[i]] = r[i]
    for (let i = 0; i < n; i++) sp[ind[i]] = res[i];
    for (let k = 0; k < nk; k++) Qall[k][b + 1] = quad(kern[k].K, sp) / s2;
  }
  // p_all = 1 − (rank − 1)/(nperm + 1) within each kernel (average ranks), as MiRKAT
  const pAll = Qall.map((q) => { const r = rankAvg(q); return Float64Array.from(r, (x) => 1 - (x - 1) / (P + 1)); });
  let omnibusP = NaN;
  if (nk > 1) {
    const minP = new Float64Array(P + 1).map((_, b) => { let m = Infinity; for (let k = 0; k < nk; k++) if (pAll[k][b] < m) m = pAll[k][b]; return m; });
    omnibusP = rankAvg(minP)[0] / (P + 1);
  }
  // kernel R² (MiRKAT returnR2): squared correlation of vec(K) with vec(z zᵀ), z = standardised y (no covariates)
  const my = y.reduce((s, v) => s + v, 0) / n, sd = Math.sqrt(y.reduce((s, v) => s + (v - my) ** 2, 0) / (n - 1)) || 1;
  const z = y.map((v) => (v - my) / sd);
  const R2 = kern.map(({ K }) => {
    let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    const N = n * n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = K[i * n + j], l = z[i] * z[j]; sx += a; sy += l; sxx += a * a; syy += l * l; sxy += a * l; }
    const c = (sxy - (sx * sy) / N) / Math.sqrt((sxx - (sx * sx) / N) * (syy - (sy * sy) / N));
    return c * c;
  });
  reportProgress(1);
  return {
    kernels: kern.map((k, i) => ({ name: names?.[i] ?? `K${i + 1}`, Q: Qall[i][0], p: pAll[i][0], R2: R2[i], negEigen: k.negEigen, negShare: k.negShare })),
    omnibusP, n, covariateDf: px - 1, type, permutations: P, s2,
  };
}

// ---------------- distances + both tests in one worker call ----------------
/** What the worker needs to build the distance matrices of n samples (the columns below), and nothing more. */
export interface DistSource {
  n: number;
  /** relative abundances (taxa × samples), for Bray–Curtis and Jaccard */
  rel?: number[][];
  /** CLR values (taxa × samples), for Aitchison */
  clr?: number[][];
  /** for UniFrac: the tree the app uses (Newick text, or null = taxonomy tree) and the raw counts (features × samples;
   *  rows of removed features stay empty, as in the dataset) */
  phylo?: { newick: string | null; features: string[]; taxonomy: Record<string, string[]>; counts: number[][] };
}

/** Distance matrices for the samples of `src`, identical to the app's full matrices restricted to those samples. */
export function sampleDistances(src: DistSource, kinds: Distance[]): number[][][] {
  let tree: { t: PhyloTree; m: TreeMatch; ds: Dataset } | null = null;
  const idx = Array.from({ length: src.n }, (_, j) => j);
  return kinds.map((kind, k) => subProgress(k / kinds.length, (k + 1) / kinds.length, () => {
    reportProgress(0);
    if ((PHYLO_DISTANCES as readonly string[]).includes(kind)) {
      if (!tree) {
        const p = src.phylo;
        if (!p) throw new Error(`${kind} needs a tree.`);
        // matchTree and unifrac read only features and counts
        const ds = { features: p.features, counts: p.counts } as unknown as Dataset;
        const t = p.newick ? parseNewick(p.newick) : taxonomyTree(p.features, p.taxonomy);
        const m = matchTree(t, ds);
        if (m.matched < 2) throw new Error('Fewer than two features match the tree, so UniFrac is not available.');
        tree = { t, m, ds };
      }
      return unifrac(tree.t, tree.m, tree.ds, idx, kind as PhyloDistance);
    }
    const m = kind === 'Aitchison' ? src.clr : src.rel;
    if (!m) throw new Error(`No data was sent for ${kind}.`);
    // distanceMatrix reads only samples.length and the rel / clr columns
    return distanceMatrix({ samples: new Array(src.n), rel: m, clr: m } as unknown as Processed, kind as BasicDistance);
  }));
}

export interface AssocArgs {
  src: DistSource;
  kinds: Distance[];
  perms: number;
  /** ANOSIM on these samples (positions in src) with these group labels */
  anosim: { idx: number[]; labels: string[] } | null;
  /** MiRKAT on these samples (positions in src) */
  mirkat: { idx: number[]; y: number[]; X: number[][] | null; type: 'C' | 'D' } | null;
}
export interface AssocOut { anosim: AnosimResult[] | null; mirkat: MirkatResult | null; anosimError: string | null; mirkatError: string | null }

/** Distances (computed once, in the worker), then ANOSIM per distance and MiRKAT over all of them. A failure of one
 *  test (e.g. separation in the logistic null model) is returned as a message and does not stop the other. */
export function assocTests(a: AssocArgs, seed = 1): AssocOut {
  const D = subProgress(0, 0.4, () => sampleDistances(a.src, a.kinds));
  const sub = (M: number[][], idx: number[]) => idx.map((i) => idx.map((j) => M[i][j]));
  const mid = a.anosim && a.mirkat ? 0.6 : a.anosim ? 1 : 0.4;
  const out: AssocOut = { anosim: null, mirkat: null, anosimError: null, mirkatError: null };
  const an = a.anosim, mk = a.mirkat;
  if (an) {
    try { out.anosim = subProgress(0.4, mid, () => D.map((M, k) => subProgress(k / D.length, (k + 1) / D.length, () => anosim(sub(M, an.idx), an.labels, a.perms, seed)))); }
    catch (e) { out.anosimError = (e as Error).message; }
  }
  if (mk) {
    try { out.mirkat = subProgress(mid, 1, () => mirkat(D.map((M) => sub(M, mk.idx)), mk.y, mk.X, mk.type, a.perms, seed, a.kinds)); }
    catch (e) { out.mirkatError = (e as Error).message; }
  }
  return out;
}
