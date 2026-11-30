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
  const clr = frac.map((row) => { const l = row.map(Math.log); const m = l.reduce((a, b) => a + b, 0) / p; return l.map((x) => x - m); });
  const mean = Array.from({ length: p }, (_, i) => clr.reduce((s, r) => s + r[i], 0) / n);
  const cov = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < p; i++)
    for (let j = i; j < p; j++) {
      let s = 0;
      for (let k = 0; k < n; k++) s += (clr[k][i] - mean[i]) * (clr[k][j] - mean[j]);
      cov[i][j] = cov[j][i] = s / (n - 1);
    }
  return cov.map((r, i) => r.map((c, j) => cov[i][i] + cov[j][j] - 2 * c));
}

/** One SparCC estimate from a variation matrix (SpiecEasi::sparccinner). Returns the correlation matrix. */
export function sparccInner(T: number[][], iter = 10, th = 0.1): number[][] {
  const p = T.length;
  const M = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => (i === j ? p - 1 : 1)));
  const excluded = new Set<number>(); // linear column-major indices, as in R
  const basisVar = () => {
    const Ti = T.map((r, i) => r.reduce((s, x, j) => s + (excluded.has(i + j * p) ? 0 : x), 0));
    let V = solve(M, Ti);
    if (!V) V = new Array(p).fill(1e-4);
    return V.map((v) => (v < 1e-4 ? 1e-4 : v));
  };
  const corFromV = (V: number[]) => {
    const C = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => 0.5 * (V[i] + V[j] - T[i][j])));
    return C.map((r, i) => r.map((c, j) => { const v = c / Math.sqrt(C[i][i] * C[j][j]); return Math.abs(v) > 1 ? Math.sign(v) : v; }));
  };
  let Cor = corFromV(basisVar());
  for (let it = 0; it < iter; it++) {
    // largest off-diagonal |r| among pairs not yet excluded; take the first two cells in column-major order that reach it
    let mx = 0;
    for (let j = 0; j < p; j++) for (let i = 0; i < p; i++) if (i !== j && !excluded.has(i + j * p)) mx = Math.max(mx, Math.abs(Cor[i][j]));
    if (!(mx > th)) break;
    const hits: number[] = [];
    for (let j = 0; j < p && hits.length < 2; j++)
      for (let i = 0; i < p && hits.length < 2; i++) {
        const v = i === j || excluded.has(i + j * p) ? 0 : Math.abs(Cor[i][j]);
        if (Math.abs(v - mx) < 2.220446e-14) hits.push(i + j * p);
      }
    const rows = [...new Set(hits.map((h) => h % p))];
    for (const a of rows) for (const b of rows) M[a][b] -= 1;
    hits.forEach((h) => excluded.add(h));
    Cor = corFromV(basisVar());
  }
  return Cor;
}

function median(v: number[]) { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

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
  return Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => (i === j ? 1 : median(draws.map((d) => d[i][j])))));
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
