// Multi-omics integration: a microbiome table (CLR) with a second numeric table on the same samples
// (metabolites, host transcripts, proteins, cytokines…).
//  - pairwise associations: Spearman (R cor.test, exact = FALSE) or Pearson (cor.test), BH over all pairs
//  - Mantel test between the two sample-distance matrices (vegan::mantel)
//  - Procrustes / PROTEST between the two ordinations (vegan::protest, symmetric)
//  - sparse PLS, canonical mode (mixOmics::spls): SVD start, soft-thresholded alternating updates, canonical deflation
import { leftOutNote, numberColumns, numberReader } from '../core/numbers';
import { transposeGrid, type Grid } from '../core/parse';
import type { OmicsLayer } from '../core/types';
import { bh, maxOf, minOf, mulberry32, tTwoSided } from '../stats/stats';
import { reportProgress } from '../progress';

// ---------- reading a second table ----------
/** The second table, with rows = features and columns = the loaded samples, whichever way the file has them. `leftOut`
 *  lists the features that are not used, such as a row or column of remarks. */
export function layerFromGrid(g: Grid, name: string, sampleIds: string[]): { layer: OmicsLayer; leftOut: string[] } {
  const known = new Set(sampleIds);
  const inColumns = g.header.slice(1).filter((h) => known.has(h)).length, inRows = g.rows.filter((r) => known.has(r[0])).length;
  const all = inColumns >= inRows ? transposeGrid(g) : g; // samples in rows, so that a feature is a column
  const t: Grid = { ...all, rows: all.rows.filter((r) => known.has(r[0])) }; // columns of a class or a mass are no samples
  if (t.rows.length < 3) throw new Error(`Only ${t.rows.length} sample IDs of this table match the loaded microbiome samples: check that both use the same IDs.`);
  const num = numberReader(t);
  const { numbers, leftOut } = numberColumns(t, t.header.map((_, c) => c).slice(1));
  const features: string[] = [], values: number[][] = [];
  for (const c of numbers) {
    const v = t.rows.map((r) => num(r, c) ?? NaN);
    if (v.filter(Number.isFinite).length < 3) { leftOut.push(`${t.header[c]} (fewer than 3 values)`); continue; }
    features.push(t.header[c]); values.push(v);
  }
  if (!features.length) throw new Error(`This table has no feature with numbers for the loaded samples. ${leftOutNote(leftOut, 'they hold too few numbers')}`.trim());
  return { layer: { name, features, samples: t.rows.map((r) => r[0]), values }, leftOut };
}

export type Transform = 'log' | 'none' | 'clr';
/** Transform a layer's features × samples values: log10 with half-minimum pseudocount, CLR, or none. */
export function transformLayer(values: number[][], how: Transform): number[][] {
  if (how === 'none') return values;
  const pos = values.flat().filter((v) => Number.isFinite(v) && v > 0);
  const half = pos.length ? minOf(pos) / 2 : 1;
  if (how === 'log') return values.map((r) => r.map((v) => (Number.isFinite(v) ? Math.log10(Math.max(v, 0) + half) : NaN)));
  const n = values[0]?.length ?? 0;
  const logs = values.map((r) => r.map((v) => (Number.isFinite(v) ? Math.log(Math.max(v, 0) + half) : NaN)));
  const means = Array.from({ length: n }, (_, j) => { const c = logs.map((r) => r[j]).filter(Number.isFinite); return c.reduce((a, b) => a + b, 0) / Math.max(1, c.length); });
  return logs.map((r) => r.map((v, j) => v - means[j]));
}

// ---------- pairwise correlations ----------
function rank(v: number[]): number[] {
  const idx = v.map((x, i) => [x, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const r = new Array(v.length);
  for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1; i = j + 1; }
  return r;
}
function pearson(x: number[], y: number[]): number {
  // a constant has no correlation; its rounded mean would leave a tiny spread to correlate with
  if (x.every((v) => v === x[0]) || y.every((v) => v === y[0])) return NaN;
  const n = x.length; const mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** Correlation with R's cor.test p-value (Pearson: t test; Spearman with exact = FALSE: t approximation). */
export function corTest(x: number[], y: number[], method: 'spearman' | 'pearson'): { r: number; p: number; n: number } {
  const ok = x.map((v, i) => Number.isFinite(v) && Number.isFinite(y[i]));
  const xs = x.filter((_, i) => ok[i]), ys = y.filter((_, i) => ok[i]);
  const n = xs.length;
  if (n < 4) return { r: NaN, p: NaN, n };
  if (method === 'pearson') {
    const r = pearson(xs, ys);
    const t = (r * Math.sqrt(n - 2)) / Math.sqrt(Math.max(1e-300, 1 - r * r));
    return { r, p: Number.isFinite(r) ? tTwoSided(t, n - 2) : NaN, n };
  }
  const r = pearson(rank(xs), rank(ys));
  if (!Number.isFinite(r)) return { r, p: NaN, n };
  // R (≥ 4.x) with exact = FALSE: t approximation on r with n − 2 df, two-sided
  const t = r / Math.sqrt(Math.max(1e-300, (1 - r * r) / (n - 2)));
  return { r, p: Math.min(1, tTwoSided(t, n - 2)), n };
}

export interface AssocPair { taxon: number; feature: number; r: number; p: number; q: number; n: number }
/** All taxon × feature correlations over the shared samples. X: taxa × samples, Y: features × samples (same sample order). */
export function crossCorrelation(X: number[][], Y: number[][], method: 'spearman' | 'pearson'): AssocPair[] {
  const out: AssocPair[] = [];
  for (let i = 0; i < X.length; i++) for (let k = 0; k < Y.length; k++) { const c = corTest(X[i], Y[k], method); out.push({ taxon: i, feature: k, r: c.r, p: c.p, q: 1, n: c.n }); }
  const ps = out.map((o) => (Number.isFinite(o.p) ? o.p : 1));
  const q = bh(ps);
  out.forEach((o, k) => (o.q = Number.isFinite(o.p) ? q[k] : NaN));
  return out;
}

// ---------- distances, Mantel, Procrustes ----------
export function euclideanSamples(Y: number[][]): number[][] {
  const n = Y[0]?.length ?? 0;
  const D = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { let s = 0; for (const r of Y) { const d = r[a] - r[b]; if (Number.isFinite(d)) s += d * d; } D[a][b] = D[b][a] = Math.sqrt(s); }
  return D;
}

/**
 * Mantel statistic (Pearson or Spearman on the lower triangles) with a permutation p-value (rows and columns permuted
 * together). Permuting a matrix only reorders its off-diagonal values, so ranks, mean and norm are computed once and
 * each permutation is a single pass over the triangle (no re-ranking, no allocation).
 */
export function mantel(D1: number[][], D2: number[][], method: 'pearson' | 'spearman' = 'pearson', perms = 999, seed = 3): { r: number; p: number } {
  const n = D1.length;
  const tri = (D: number[][]) => { const v: number[] = []; for (let j = 0; j < n; j++) for (let i = j + 1; i < n; i++) v.push(D[i][j]); return v; };
  const std = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; const c = v.map((x) => x - m); const s = Math.sqrt(c.reduce((a, b) => a + b * b, 0)) || 1; return c.map((x) => x / s); };
  const x = std(method === 'spearman' ? rank(tri(D1)) : tri(D1));
  const yv = std(method === 'spearman' ? rank(tri(D2)) : tri(D2));
  // standardised D2 values back in matrix form, so a permutation just reads Y[perm[i]][perm[j]]
  const Y = Array.from({ length: n }, () => new Float64Array(n));
  let k = 0;
  for (let j = 0; j < n; j++) for (let i = j + 1; i < n; i++) { Y[i][j] = Y[j][i] = yv[k++]; }
  const X = Array.from({ length: n }, () => new Float64Array(n));
  k = 0;
  for (let j = 0; j < n; j++) for (let i = j + 1; i < n; i++) X[i][j] = x[k++];
  const stat = (perm: Int32Array) => { let s = 0; for (let j = 0; j < n; j++) { const pj = perm[j]; for (let i = j + 1; i < n; i++) s += X[i][j] * Y[perm[i]][pj]; } return s; };
  const id = Int32Array.from({ length: n }, (_, i) => i);
  const r = stat(id);
  const rng = mulberry32(seed);
  let ge = 0;
  const perm = Int32Array.from(id);
  for (let t = 0; t < perms; t++) {
    if ((t & 15) === 0) reportProgress(t / perms);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const tmp = perm[i]; perm[i] = perm[j]; perm[j] = tmp; }
    if (stat(perm) >= r - 1e-12) ge++;
  }
  return { r, p: (ge + 1) / (perms + 1) };
}

/** Symmetric eigen-decomposition (Jacobi), for small matrices. */
function jacobi(A: number[][]): { values: number[]; vectors: number[][] } {
  const n = A.length;
  const a = A.map((r) => [...r]);
  const V: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < n; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < n; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
    }
  }
  return { values: a.map((r, i) => r[i]), vectors: V };
}

/** Procrustes correlation of two configurations (n × k), symmetric as in vegan::protest, with a permutation p-value. */
export function protest(X: number[][], Y: number[][], perms = 999, seed = 5): { r: number; ss: number; p: number; rotated: number[][]; Xs: number[][] } {
  const n = X.length;
  const prep = (M: number[][]) => {
    const k = M[0].length;
    const mu = Array.from({ length: k }, (_, c) => M.reduce((s, r) => s + r[c], 0) / n);
    const C = M.map((r) => r.map((v, c) => v - mu[c]));
    const norm = Math.sqrt(C.reduce((s, r) => s + r.reduce((a, v) => a + v * v, 0), 0)) || 1;
    return C.map((r) => r.map((v) => v / norm));
  };
  const Xs = prep(X), Ys = prep(Y);
  const traceSV = (A: number[][], B: number[][]) => {
    // sum of singular values of A'B = trace(sqrt((A'B)'(A'B)))
    const p = A[0].length, q = B[0].length;
    const M = Array.from({ length: p }, (_, i) => Array.from({ length: q }, (_, j) => A.reduce((s, r, t) => s + r[i] * B[t][j], 0)));
    const MtM = Array.from({ length: q }, (_, i) => Array.from({ length: q }, (_, j) => M.reduce((s, r) => s + r[i] * r[j], 0)));
    return { sv: jacobi(MtM).values.reduce((s, v) => s + Math.sqrt(Math.max(0, v)), 0), M };
  };
  const { sv: r, M } = traceSV(Xs, Ys);
  // rotation of Y onto X: R = V U' from the SVD of X'Y = U S V'
  const q = Ys[0].length;
  const MtM = Array.from({ length: q }, (_, i) => Array.from({ length: q }, (_, j) => M.reduce((s, row) => s + row[i] * row[j], 0)));
  const ev = jacobi(MtM);
  const order = ev.values.map((v, i) => [v, i] as [number, number]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  const Vm = ev.vectors, p = Xs[0].length;
  const U = order.map((c) => { const s = Math.sqrt(Math.max(1e-300, ev.values[c])); return Array.from({ length: p }, (_, i) => M[i].reduce((acc, m, j) => acc + m * Vm[j][c], 0) / s); });
  const rot = Array.from({ length: q }, (_, i) => Array.from({ length: p }, (_, j) => order.reduce((s, c, k) => s + Vm[i][c] * U[k][j], 0)));
  const rotated = Ys.map((row) => Array.from({ length: p }, (_, j) => row.reduce((s, v, i) => s + v * rot[i][j], 0)));
  const rng = mulberry32(seed);
  let ge = 0;
  const perm = Array.from({ length: n }, (_, i) => i);
  for (let k = 0; k < perms; k++) {
    if ((k & 15) === 0) reportProgress(k / perms);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
    if (traceSV(Xs, perm.map((i) => Ys[i])).sv >= r - 1e-12) ge++;
  }
  return { r, ss: 1 - r * r, p: (ge + 1) / (perms + 1), rotated, Xs };
}

/** PCA scores (n × k) of a samples × variables matrix (already centred/scaled), via the n × n Gram matrix. */
export function pcaScores(Z: number[][], k: number): number[][] {
  const n = Z.length;
  const G = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => Z[i].reduce((s, v, c) => s + v * Z[j][c], 0)));
  const e = jacobi(G);
  const order = e.values.map((v, i) => [v, i] as [number, number]).sort((a, b) => b[0] - a[0]).slice(0, k).map((x) => x[1]);
  return Array.from({ length: n }, (_, i) => order.map((c) => e.vectors[i][c] * Math.sqrt(Math.max(0, e.values[c]))));
}

/** Centre and scale columns (sd with n − 1, as R's scale); missing values become 0 after centring. */
export function scaleColumns(M: number[][]): number[][] {
  const n = M.length, p = M[0]?.length ?? 0;
  const out = M.map((r) => [...r]);
  for (let c = 0; c < p; c++) {
    const v = M.map((r) => r[c]).filter(Number.isFinite);
    const m = v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1)) || 1;
    for (let i = 0; i < n; i++) out[i][c] = Number.isFinite(M[i][c]) ? (M[i][c] - m) / sd : 0;
  }
  return out;
}

// ---------- sparse PLS (canonical) ----------
function softKeep(x: number[], keep: number): number[] {
  // mixOmics::soft_thresholding_L1 with nx = length − keep: keep the `keep` largest |x|, shrink them by the largest dropped |x|
  const nx = x.length - keep;
  if (nx <= 0) return x;
  const abs = x.map(Math.abs);
  const sorted = [...abs].sort((a, b) => a - b);
  // rank(abs, ties = "max") > nx  ⇔  abs > the nx-th smallest value (ties all dropped together)
  const thr = sorted[nx - 1];
  const sel = abs.map((a) => a > thr);
  if (sel.every(Boolean)) return x;
  const maxDrop = maxOf(abs.filter((_, i) => !sel[i]));
  return x.map((v, i) => (sel[i] ? Math.sign(v) * (abs[i] - maxDrop) : 0));
}
const l2 = (v: number[]) => { const s = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1; return v.map((x) => x / s); };
const mulT = (M: number[][], v: number[]) => M[0].map((_, c) => M.reduce((s, r, i) => s + r[c] * v[i], 0)); // M'v
const mul = (M: number[][], v: number[]) => M.map((r) => r.reduce((s, x, c) => s + x * v[c], 0)); // Mv

export interface SplsResult { loadingsX: number[][]; loadingsY: number[][]; variatesX: number[][]; variatesY: number[][]; iterations: number[] }
/** mixOmics::spls(X, Y, ncomp, keepX, keepY, mode = "canonical", scale = TRUE). X: n × p, Y: n × q (samples as rows). */
export function spls(Xraw: number[][], Yraw: number[][], ncomp: number, keepX: number[], keepY: number[], tol = 1e-6, maxIter = 100): SplsResult {
  let X = scaleColumns(Xraw), Y = scaleColumns(Yraw);
  const res: SplsResult = { loadingsX: [], loadingsY: [], variatesX: [], variatesY: [], iterations: [] };
  for (let h = 0; h < ncomp; h++) {
    // SVD start: first left singular vectors of X'Y and Y'X (power iteration on X'Y Y'X)
    const C = X[0].map((_, i) => Y[0].map((_, j) => X.reduce((s, r, t) => s + r[i] * Y[t][j], 0)));
    let u = l2(C.map((r) => r.reduce((a, b) => a + Math.abs(b), 0) + 1e-9));
    for (let it = 0; it < 1000; it++) {
      const w = C[0].map((_, j) => C.reduce((s, r, i) => s + r[j] * u[i], 0));
      const nu = l2(C.map((r) => r.reduce((s, x, j) => s + x * w[j], 0)));
      if (!it && !nu.some(Boolean)) { const top = u.indexOf(maxOf(u)); u = u.map((_, i) => Number(i === top)); continue; } // two taxa that mirror each other, as in every CLR of two taxa, cancel out: start from one of them
      const d = nu.reduce((s, x, i) => s + Math.abs(x - u[i]), 0);
      u = nu;
      if (d < 1e-14) break;
    }
    let a = u, b = l2(C[0].map((_, j) => C.reduce((s, r, i) => s + r[j] * a[i], 0)));
    let tX = mul(X, a), tY = mul(Y, b);
    let iter = 1;
    for (;;) {
      const aOld = a, bOld = b;
      a = l2(softKeep(mulT(X, tY), keepX[h] ?? X[0].length)); tX = mul(X, a);
      b = l2(softKeep(mulT(Y, tX), keepY[h] ?? Y[0].length)); tY = mul(Y, b);
      const diff = Math.max(a.reduce((s, v, i) => s + (v - aOld[i]) ** 2, 0), b.reduce((s, v, i) => s + (v - bOld[i]) ** 2, 0));
      if (diff < tol || iter > maxIter) break;
      iter++;
    }
    res.loadingsX.push(a); res.loadingsY.push(b); res.variatesX.push(tX); res.variatesY.push(tY); res.iterations.push(iter);
    // canonical deflation: each block on its own variate
    const defl = (M: number[][], t: number[]) => { const tt = t.reduce((s, v) => s + v * v, 0) || 1; const c = mulT(M, t).map((v) => v / tt); return M.map((r, i) => r.map((v, j) => v - t[i] * c[j])); };
    X = defl(X, tX); Y = defl(Y, tY);
  }
  return res;
}
