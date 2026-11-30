// Structure of bipartite (e.g. phage × host) networks, as in vegan and bipartite:
//  - NODF nestedness (Almeida-Neto et al. 2008; vegan::nestednodf, order = TRUE, binary)
//  - Barber's bipartite modularity Q, maximised with LPAwb+ (Beckett 2016; bipartite::computeModules default method)
//  - null models: curveball (fixed row and column totals; Strona et al. 2014) and r00 (fixed fill)
import { mulberry32 } from './stats';
import { reportProgress } from '../progress';

export interface Nodf { nodf: number; rows: number; cols: number; fill: number }

/** vegan::nestednodf(comm, order = TRUE, weighted = FALSE): rows and columns sorted by decreasing totals. */
export function nodf(M: number[][]): Nodf {
  const A0: number[][] = M.map((r) => r.map((v) => (v > 0 ? 1 : 0)));
  const nr = A0.length, nc = A0[0]?.length ?? 0;
  const rf0 = A0.map((r) => r.reduce((a, b) => a + b, 0));
  const cf0 = Array.from({ length: nc }, (_, j) => A0.reduce((s, r) => s + r[j], 0));
  // R's order(decreasing = TRUE) is stable for ties
  const ro = rf0.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]);
  const co = cf0.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).map((x) => x[1]);
  const A = ro.map((i) => co.map((j) => A0[i][j]));
  const rf = ro.map((i) => rf0[i]), cf = co.map((j) => cf0[j]);
  let sumR = 0, sumC = 0;
  for (let i = 0; i < nr - 1; i++) for (let j = i + 1; j < nr; j++) {
    if (rf[i] <= rf[j] || rf[i] === 0 || rf[j] === 0) continue;
    let s = 0; for (let k = 0; k < nc; k++) s += A[i][k] & A[j][k];
    sumR += s / rf[j];
  }
  for (let i = 0; i < nc - 1; i++) for (let j = i + 1; j < nc; j++) {
    if (cf[i] <= cf[j] || cf[i] === 0 || cf[j] === 0) continue;
    let s = 0; for (let k = 0; k < nr; k++) s += A[k][i] & A[k][j];
    sumC += s / cf[j];
  }
  const pr = (nr * (nr - 1)) / 2, pc = (nc * (nc - 1)) / 2;
  return { nodf: ((sumR + sumC) * 100) / (pr + pc), rows: pr ? (sumR * 100) / pr : 0, cols: pc ? (sumC * 100) / pc : 0, fill: rf.reduce((a, b) => a + b, 0) / (nr * nc) };
}

/** Curveball randomisation (fixed row and column totals). */
export function curveball(M: number[][], rng: () => number, swaps?: number): number[][] {
  const rows = M.map((r) => r.map((v, j) => (v > 0 ? j : -1)).filter((j) => j >= 0));
  const n = rows.length;
  const reps = swaps ?? 5 * n;
  for (let t = 0; t < reps && n > 1; t++) {
    const a = Math.floor(rng() * n); let b = Math.floor(rng() * (n - 1)); if (b >= a) b++;
    const A = new Set(rows[a]), B = new Set(rows[b]);
    const onlyA = rows[a].filter((x) => !B.has(x)), onlyB = rows[b].filter((x) => !A.has(x));
    const shared = rows[a].filter((x) => B.has(x));
    const pool = [...onlyA, ...onlyB];
    for (let i = pool.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [pool[i], pool[k]] = [pool[k], pool[i]]; }
    rows[a] = [...shared, ...pool.slice(0, onlyA.length)];
    rows[b] = [...shared, ...pool.slice(onlyA.length)];
  }
  const nc = M[0].length;
  return rows.map((r) => { const out = new Array(nc).fill(0); r.forEach((j) => (out[j] = 1)); return out; });
}

/** Fixed-fill null (r00): the same number of links placed at random. */
export function r00(M: number[][], rng: () => number): number[][] {
  const flat: number[] = M.flat().map((v) => (v > 0 ? 1 : 0));
  for (let i = flat.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [flat[i], flat[k]] = [flat[k], flat[i]]; }
  const nc = M[0].length;
  return M.map((_, i) => flat.slice(i * nc, (i + 1) * nc));
}

export interface NullTest { observed: number; nullMean: number; nullSd: number; z: number; p: number; sims: number }
/** One-sided test (greater) of a statistic against a null model, as vegan::oecosimu(alternative = "greater"). */
export function nullTest(M: number[][], stat: (A: number[][]) => number, model: 'curveball' | 'r00', sims = 499, seed = 1): NullTest {
  const rng = mulberry32(seed);
  const obs = stat(M);
  const vals: number[] = [];
  let A: number[][] = M.map((r) => r.map((v) => (v > 0 ? 1 : 0)));
  // the curveball chain starts at the observed matrix: burn in before sampling (vegan's default has no burn-in)
  if (model === 'curveball') A = curveball(A, rng, Math.max(1000, 20 * A.length));
  for (let s = 0; s < sims; s++) {
    if ((s & 3) === 0) reportProgress(s / sims);
    A = model === 'curveball' ? curveball(A, rng) : r00(M, rng); // curveball is a Markov chain: keep walking
    vals.push(stat(A));
  }
  const mean = vals.reduce((a, b) => a + b, 0) / sims;
  const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (sims - 1));
  return { observed: obs, nullMean: mean, nullSd: sd, z: sd > 0 ? (obs - mean) / sd : NaN, p: (vals.filter((v) => v >= obs - 1e-12).length + 1) / (sims + 1), sims };
}

// ---------- modularity ----------
/** Barber's bipartite modularity of a partition (rows labelled r, columns labelled c). */
export function barberQ(M: number[][], r: number[], c: number[]): number {
  const A: number[][] = M.map((row) => row.map((v) => (v > 0 ? 1 : 0)));
  const m = A.flat().reduce((a, b) => a + b, 0);
  if (!m) return 0;
  const k = A.map((row) => row.reduce((a, b) => a + b, 0));
  const d = A[0].map((_, j) => A.reduce((s, row) => s + row[j], 0));
  let q = 0;
  for (let i = 0; i < A.length; i++) for (let j = 0; j < A[0].length; j++) if (r[i] === c[j]) q += A[i][j] - (k[i] * d[j]) / m;
  return q / m;
}

/**
 * LPAwb+ (Beckett 2016): weighted bipartite label propagation that increases Barber's Q, followed by
 * agglomeration of modules while Q increases, then propagation again; repeated from random starts (DIRT).
 */
export function modules(M: number[][], restarts = 20, seed = 7): { Q: number; rowModule: number[]; colModule: number[]; n: number } {
  const A: number[][] = M.map((row) => row.map((v) => (v > 0 ? 1 : 0)));
  const nr = A.length, nc = A[0]?.length ?? 0;
  const m = A.flat().reduce((a, b) => a + b, 0);
  const k = A.map((row) => row.reduce((a, b) => a + b, 0));
  const d = Array.from({ length: nc }, (_, j) => A.reduce((s, row) => s + row[j], 0));
  const rng = mulberry32(seed);
  const propagate = (r: number[], c: number[]) => {
    let best = barberQ(A, r, c);
    for (let it = 0; it < 200; it++) {
      // columns from rows, then rows from columns
      const sumKr = new Map<number, number>(); r.forEach((l, i) => sumKr.set(l, (sumKr.get(l) ?? 0) + k[i]));
      for (let j = 0; j < nc; j++) {
        const score = new Map<number, number>();
        for (let i = 0; i < nr; i++) if (A[i][j]) score.set(r[i], (score.get(r[i]) ?? 0) + 1);
        let bl = c[j], bs = -Infinity;
        for (const [l, s] of score) { const v = s - (d[j] * (sumKr.get(l) ?? 0)) / m; if (v > bs + 1e-12 || (Math.abs(v - bs) <= 1e-12 && l < bl)) { bs = v; bl = l; } }
        if (score.size) c[j] = bl;
      }
      const sumDc = new Map<number, number>(); c.forEach((l, j) => sumDc.set(l, (sumDc.get(l) ?? 0) + d[j]));
      for (let i = 0; i < nr; i++) {
        const score = new Map<number, number>();
        for (let j = 0; j < nc; j++) if (A[i][j]) score.set(c[j], (score.get(c[j]) ?? 0) + 1);
        let bl = r[i], bs = -Infinity;
        for (const [l, s] of score) { const v = s - (k[i] * (sumDc.get(l) ?? 0)) / m; if (v > bs + 1e-12 || (Math.abs(v - bs) <= 1e-12 && l < bl)) { bs = v; bl = l; } }
        if (score.size) r[i] = bl;
      }
      const q = barberQ(A, r, c);
      if (q <= best + 1e-12) { best = Math.max(best, q); break; }
      best = q;
    }
    return best;
  };
  const merge = (r: number[], c: number[]) => {
    // greedily merge the pair of modules that increases Q most, while it does
    for (;;) {
      const labels = [...new Set([...r, ...c])];
      const base = barberQ(A, r, c);
      let gain = 1e-12, pair: [number, number] | null = null;
      for (let a = 0; a < labels.length; a++) for (let b = a + 1; b < labels.length; b++) {
        const rr = r.map((l) => (l === labels[b] ? labels[a] : l)), cc = c.map((l) => (l === labels[b] ? labels[a] : l));
        const g = barberQ(A, rr, cc) - base;
        if (g > gain) { gain = g; pair = [labels[a], labels[b]]; }
      }
      if (!pair) return;
      for (let i = 0; i < nr; i++) if (r[i] === pair[1]) r[i] = pair[0];
      for (let j = 0; j < nc; j++) if (c[j] === pair[1]) c[j] = pair[0];
      propagate(r, c);
    }
  };
  let bestQ = -Infinity, bestR: number[] = [], bestC: number[] = [];
  for (let s = 0; s < restarts; s++) {
    // start: every row its own label (shuffled), columns unlabelled until propagated
    const perm = Array.from({ length: nr }, (_, i) => i);
    for (let i = nr - 1; i > 0; i--) { const t = Math.floor(rng() * (i + 1)); [perm[i], perm[t]] = [perm[t], perm[i]]; }
    const r = perm.slice();
    const c = new Array(nc).fill(-1);
    propagate(r, c);
    merge(r, c);
    const q = barberQ(A, r, c);
    if (q > bestQ + 1e-12) { bestQ = q; bestR = r.slice(); bestC = c.slice(); }
  }
  // renumber modules 0..n-1 by size
  const size = new Map<number, number>(); [...bestR, ...bestC].forEach((l) => size.set(l, (size.get(l) ?? 0) + 1));
  const order = [...size.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
  const ren = (l: number) => order.indexOf(l);
  return { Q: bestQ, rowModule: bestR.map(ren), colModule: bestC.map(ren), n: order.length };
}
