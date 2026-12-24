// SparCC (Friedman & Alm 2012), following SpiecEasi::sparcc / sparccinner line by line:
// for each of `iter` Dirichlet draws of the fractions, estimate basis variances from the variation matrix,
// iteratively exclude the most strongly correlated pair (|r| > th) and re-solve; the result is the median over draws.
// Two-sided pseudo p-values come from shuffling each taxon independently across samples (as in the original SparCC).
import { mulberry32, randGamma } from '../stats/stats';
import { reportProgress, subProgress } from '../progress';

/** Solve A x = b (Gaussian elimination with partial pivoting); returns null when singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / M[r][r]; }
  return x;
}

/** Variation matrix T_ij = var(log x_i − log x_j), from fractions (samples × taxa, all > 0). */
export function variationMatrix(frac: number[][]): number[][] {
  const n = frac.length, p = frac[0].length;
  // centred log-ratios stored taxon by taxon, so each pair reads two contiguous runs
  const clr = Array.from({ length: p }, () => new Float64Array(n));
  frac.forEach((row, k) => {
    let m = 0;
    for (let i = 0; i < p; i++) m += clr[i][k] = Math.log(row[i]);
    m /= p;
    for (let i = 0; i < p; i++) clr[i][k] -= m;
  });
  for (const x of clr) { const m = x.reduce((a, b) => a + b, 0) / n; for (let k = 0; k < n; k++) x[k] -= m; }
  const cov = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let i = 0; i < p; i++)
    for (let j = i; j < p; j++) {
      const x = clr[i], y = clr[j];
      let s = 0;
      for (let k = 0; k < n; k++) s += x[k] * y[k];
      cov[i][j] = cov[j][i] = s / (n - 1);
    }
  return cov.map((r, i) => r.map((c, j) => cov[i][i] + cov[j][j] - 2 * c));
}

/**
 * Basis variances: solves M x = t, where M = (p−2)·I + 1·1ᵀ minus 1 at every pair of taxa within each excluded group.
 * Outside those groups x_i = (t_i − s)/(p−2) with s = Σ x, so only the excluded taxa and s need a (small) linear system.
 */
function basisVariances(t: Float64Array, groups: number[][]): Float64Array {
  const p = t.length, V = new Float64Array(p).fill(1e-4);
  if (p < 3) return V; // M is singular
  const taxa = [...new Set(groups.flat())], r = taxa.length, at = new Map(taxa.map((i, a) => [i, a]));
  const A = Array.from({ length: r + 1 }, (_, a) => Array.from({ length: r + 1 }, (_, b) => (a === b ? p - 2 : 0) + (b === r ? (a === r ? p : 1) : 0)));
  for (const g of groups) for (const i of g) for (const j of g) { A[at.get(i)!][at.get(j)!] -= 1; A[r][at.get(j)!] -= 1; }
  const x = solve(A, [...taxa.map((i) => t[i]), t.reduce((a, b) => a + b, 0)]);
  if (!x) return V;
  for (let i = 0; i < p; i++) V[i] = (t[i] - x[r]) / (p - 2);
  taxa.forEach((i, a) => (V[i] = x[a]));
  return V.map((v) => (v < 1e-4 ? 1e-4 : v));
}

/** One SparCC estimate from a variation matrix (SpiecEasi::sparccinner). Returns the correlation matrix. */
export function sparccInner(T: number[][], iter = 10, th = 0.1): number[][] {
  const p = T.length;
  const excluded = new Uint8Array(p * p); // linear column-major indices, as in R
  const groups: number[][] = []; // taxa of each exclusion step
  const rowSum = (i: number) => { let s = 0; for (let j = 0; j < p; j++) if (!excluded[i + j * p]) s += T[i][j]; return s; };
  const Ti = Float64Array.from(T, (_, i) => rowSum(i));
  const Cor = Array.from({ length: p }, () => new Array<number>(p).fill(0)); // symmetric
  const update = () => {
    const V = basisVariances(Ti, groups);
    const sd = V.map((v, i) => 0.5 * (v + v - T[i][i]));
    for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) {
      const v = 0.5 * (V[i] + V[j] - T[i][j]) / Math.sqrt(sd[i] * sd[j]);
      Cor[i][j] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
  };
  update();
  for (let it = 0; it < iter; it++) {
    // largest off-diagonal |r| among pairs not yet excluded; take the first two cells in column-major order that reach it
    let mx = 0;
    for (let j = 0; j < p; j++) for (let i = 0; i < p; i++) if (i !== j && !excluded[i + j * p]) { const v = Math.abs(Cor[j][i]); if (v > mx) mx = v; }
    if (!(mx > th)) break;
    const hits: number[] = [];
    for (let j = 0; j < p && hits.length < 2; j++)
      for (let i = 0; i < p && hits.length < 2; i++) {
        const v = i === j || excluded[i + j * p] ? 0 : Math.abs(Cor[j][i]);
        if (Math.abs(v - mx) < 2.220446e-14) hits.push(i + j * p);
      }
    const rows = [...new Set(hits.map((h) => h % p))];
    groups.push(rows);
    hits.forEach((h) => (excluded[h] = 1));
    for (const i of rows) Ti[i] = rowSum(i);
    update();
  }
  return Cor;
}

/** SparCC correlations between taxa. counts: taxa × samples. */
export function sparcc(counts: number[][], o: { iter?: number; innerIter?: number; th?: number; seed?: number } = {}): number[][] {
  const iter = o.iter ?? 20, inner = o.innerIter ?? 10, th = o.th ?? 0.1;
  const p = counts.length, n = counts[0]?.length ?? 0;
  const rng = mulberry32(o.seed ?? 11);
  const draws: number[][][] = [];
  for (let r = 0; r < iter; r++) {
    reportProgress(r / iter);
    // one Dirichlet(x + 1) draw per sample
    const frac = Array.from({ length: n }, (_, k) => {
      const g = counts.map((row) => randGamma(row[k] + 1, rng));
      const s = g.reduce((a, b) => a + b, 0);
      return g.map((x) => x / s);
    });
    draws.push(sparccInner(variationMatrix(frac), inner, th));
  }
  const v = new Float64Array(iter), h = iter >> 1;
  const median = (i: number, j: number) => { for (let r = 0; r < iter; r++) v[r] = draws[r][i][j]; v.sort(); return iter % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
  return Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => (i === j ? 1 : median(i, j))));
}

/**
 * Two-sided permutation p-values. Each taxon is shuffled independently across samples (as in the original SparCC
 * pseudo p-values), which makes every pair exchangeable under the null, so the null |r| of all pairs and all shuffles
 * are pooled: p = (#{null |r| ≥ |r_obs|} + 1) / (N + 1), N = shuffles × pairs. Pooling gives the resolution that
 * an FDR over thousands of pairs needs (100 shuffles × 1,000 pairs → p down to 1e-5).
 */
export async function sparccPermutation(counts: number[][], observed: number[][], o: { perms?: number; iter?: number; seed?: number; onProgress?: (f: number) => void } = {}): Promise<number[][]> {
  const R = o.perms ?? 100;
  const p = counts.length;
  const rng = mulberry32(o.seed ?? 5);
  const nPairs = (p * (p - 1)) / 2;
  const nullAbs = new Float64Array(R * nPairs);
  let k = 0;
  for (let r = 0; r < R; r++) {
    reportProgress(r / R);
    const shuffled = counts.map((row) => { const x = [...row]; for (let a = x.length - 1; a > 0; a--) { const m = Math.floor(rng() * (a + 1)); [x[a], x[m]] = [x[m], x[a]]; } return x; });
    const C = subProgress(r / R, (r + 1) / R, () => sparcc(shuffled, { iter: o.iter ?? 5, seed: 1000 + r }));
    for (let i = 0; i < p; i++) for (let j = i + 1; j < p; j++) nullAbs[k++] = Math.abs(C[i][j]);
    o.onProgress?.((r + 1) / R);
    if (r % 2 === 1) await new Promise((res) => setTimeout(res, 0));
  }
  nullAbs.sort();
  const N = nullAbs.length;
  // number of null values ≥ x, by binary search on the sorted array
  const atLeast = (x: number) => { let lo = 0, hi = N; while (lo < hi) { const mid = (lo + hi) >> 1; if (nullAbs[mid] < x - 1e-12) lo = mid + 1; else hi = mid; } return N - lo; };
  return Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => (i === j ? 0 : (atLeast(Math.abs(observed[i][j])) + 1) / (N + 1))));
}
