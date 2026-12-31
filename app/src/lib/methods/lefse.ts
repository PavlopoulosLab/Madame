// LEfSe (Segata et al. 2011, Genome Biol 12:R60): Kruskal–Wallis on every clade (all ranks up to the analysed one), then a
// linear discriminant analysis on the significant clades to estimate effect sizes. Two classes, no subclasses; the
// Wilcoxon step of the original then compares the same two groups again at p < 2 alpha and removes nothing.
// The effect sizes follow lefse.py (github.com/SegataLab/lefse, commit ff93a8b) with its default settings:
// abundances scaled to 10^6 per sample; a little noise on clades with few distinct values in a class; 30 bootstrap rounds, each
// 0.67 n samples drawn with replacement from all samples; the discriminant of MASS::lda (pseudo-inverse of the within-class
// correlation, tolerance 1e-10); score = log10(1 + mean of (|w_unit × effect| + |mean_A − mean_B|) / 2), where w_unit is the unit-length
// discriminant and effect the distance between the class means along it. Comparison with R: validation/lefse/REPORT.md.
// Every KW-significant clade is returned. All of them share one discriminant, as in the original, while the clades or the
// samples of a round number at most LDA_MAX. Beyond that they are fitted in blocks of LDA_MAX clades ranked by p. Past
// LDA_MAX × LDA_BLOCKS clades each clade is scored by the mean |mean_A − mean_B| alone and flagged with joint = false.
import { kruskalWallis, mulberry32, randNormal } from '../stats/stats';
import { reportProgress } from '../progress';

export const LDA_MAX = 200, LDA_BLOCKS = 10;
const FRACTION = 0.67, TOL = 1e-10;
/** Samples drawn in each bootstrap round. */
export const drawSize = (n: number) => Math.max(3, Math.floor(n * FRACTION));
export interface LefseRow { clade: string; rank: number; p: number; lda: number; higher: 'A' | 'B'; meanA: number; meanB: number; joint: boolean }

/** Clade abundances at every rank 0..depth from per-taxon paths and relative abundances. */
export function cladeTable(paths: string[][], rel: number[][]) {
  const m = new Map<string, { rank: number; row: number[] }>();
  paths.forEach((p, i) => {
    for (let d = 0; d < p.length; d++) {
      const key = p.slice(0, d + 1).join('|');
      const e = m.get(key) ?? m.set(key, { rank: d, row: new Array(rel[i].length).fill(0) }).get(key)!;
      rel[i].forEach((v, j) => (e.row[j] += v));
    }
  });
  // drop placeholders: empty, 'Unassigned', 'unclassified' and labelAt's 'unclassified <parent>'. A named clade with an
  // identical row to its parent (a lone child) is kept, as LEfSe does; the pseudo-inverse copes with the collinear columns.
  return [...m.entries()].filter(([k]) => !/^(Unassigned|unclassified( .*)?)?$/i.test(k.split('|').pop() ?? '')).map(([clade, e]) => ({ clade, ...e }));
}

const mean = (r: ArrayLike<number>, idx: number[]) => { let s = 0; for (const j of idx) s += r[j]; return s / Math.max(1, idx.length); };

/** Householder QR in place: the rows of Y (more rows than columns) become the rows of R; returns the first p rows. */
function qrR(Y: Float64Array[], p: number): Float64Array[] {
  const n = Y.length, acc = new Float64Array(p);
  for (let k = 0; k < p; k++) {
    let ss = 0; for (let i = k; i < n; i++) ss += Y[i][k] * Y[i][k];
    if (!ss) continue;
    const a = Y[k][k] > 0 ? -Math.sqrt(ss) : Math.sqrt(ss), v = Float64Array.from({ length: n - k }, (_, i) => Y[k + i][k]);
    v[0] -= a;
    const vv = ss - Y[k][k] * Y[k][k] + v[0] * v[0];
    acc.fill(0);
    for (let i = k; i < n; i++) { const f = v[i - k], y = Y[i]; if (f) for (let c = k; c < p; c++) acc[c] += f * y[c]; }
    for (let i = k; i < n; i++) { const f = (2 * v[i - k]) / vv, y = Y[i]; if (f) for (let c = k; c < p; c++) y[c] -= f * acc[c]; }
  }
  return Y.slice(0, p);
}

/** One-sided Jacobi: rotates the rows of Y until they are orthogonal. Row k is then (singular value k) × (right singular vector k). */
function orthogonalRows(Y: Float64Array[]): void {
  const n = Y.length, p = Y[0].length;
  for (let sweep = 0, moved = true; moved && sweep < 40; sweep++) {
    moved = false;
    for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
      const x = Y[i], y = Y[j]; let a = 0, b = 0, c = 0;
      for (let k = 0; k < p; k++) { a += x[k] * x[k]; b += y[k] * y[k]; c += x[k] * y[k]; }
      if (a < 1e-26 || b < 1e-26 || Math.abs(c) <= 1e-14 * Math.sqrt(a * b)) continue; // far below TOL², or orthogonal already
      moved = true;
      const z = (b - a) / (2 * c), t = (z >= 0 ? 1 : -1) / (Math.abs(z) + Math.sqrt(1 + z * z)), co = 1 / Math.sqrt(1 + t * t), si = co * t;
      for (let k = 0; k < p; k++) { const u = x[k]; x[k] = co * u - si * y[k]; y[k] = si * u + co * y[k]; }
    }
  }
}

/** Effect of each clade (rows of X) in one bootstrap round: (|w_unit × effect| + |mean_A − mean_B|) / 2 with the
 *  discriminant w of MASS::lda. A and B list the drawn samples of each class; a sample may occur more than once. */
export function ldaEffect(X: ArrayLike<number>[], A: number[], B: number[]): number[] {
  const p = X.length, n = A.length + B.length, df = n - 2;
  const d = new Float64Array(p), sd = new Float64Array(p);
  let Y = Array.from({ length: n }, () => new Float64Array(p));
  X.forEach((r, u) => {
    const a = mean(r, A), b = mean(r, B); let ss = 0;
    A.forEach((j, i) => { const e = r[j] - a; Y[i][u] = e; ss += e * e; });
    B.forEach((j, i) => { const e = r[j] - b; Y[A.length + i][u] = e; ss += e * e; });
    d[u] = a - b; sd[u] = df > 0 ? Math.sqrt(ss / df) : 0;
    // MASS::lda stops on a clade that is constant within both classes; here it only gets no weight
    const f = sd[u] >= TOL ? 1 / (sd[u] * Math.sqrt(df)) : 0;
    for (const y of Y) y[u] *= f;
  });
  if (n > p) Y = qrR(Y, p);
  orthogonalRows(Y);
  const w = new Float64Array(p);
  for (const y of Y) {
    let s2 = 0, dot = 0;
    for (let u = 0; u < p; u++) { s2 += y[u] * y[u]; if (sd[u] >= TOL) dot += (y[u] * d[u]) / sd[u]; }
    if (Math.sqrt(s2) > TOL) for (let u = 0; u < p; u++) w[u] += (y[u] * dot) / s2 / s2;
  }
  let norm = 0, eff = 0;
  for (let u = 0; u < p; u++) { w[u] = sd[u] >= TOL ? w[u] / sd[u] : 0; norm += w[u] * w[u]; }
  norm = Math.sqrt(norm) || 1;
  for (let u = 0; u < p; u++) eff += (w[u] / norm) * d[u];
  return Array.from(d, (v, u) => (Math.abs(v) + Math.abs((w[u] / norm) * eff)) / 2);
}

export function lefse(paths: string[][], rel: number[][], idxA: number[], idxB: number[], opts: { alpha?: number; boots?: number; seed?: number } = {}): LefseRow[] {
  const alpha = opts.alpha ?? 0.05, boots = opts.boots ?? 30;
  const clades = cladeTable(paths, rel);
  // sums of proportions carry rounding noise (a kingdom with every read is 1 or 0.9999999999999999); without this
  // rounding the noise would be ranked as if it were a difference
  const tidy = (v: number) => Math.round(v * 1e12);
  const tested = clades.map((c) => ({ ...c, p: kruskalWallis([idxA.map((j) => tidy(c.row[j])), idxB.map((j) => tidy(c.row[j]))]).p }));
  const all = tested.filter((c) => c.p < alpha && c.row.some((v) => v > 0)).sort((a, b) => a.p - b.p);
  if (!all.length) return [];
  const rng = mulberry32(opts.seed ?? 1982);
  // columns 0..nA-1 are class A, the others class B
  const nA = idxA.length, n = nA + idxB.length, both = [...idxA, ...idxB], classes = [[0, nA], [nA, n]] as const;
  const X = all.map((c) => {
    const x = Float64Array.from(both, (j) => c.row[j] * 1e6);
    for (const [from, to] of classes) {
      if (new Set(x.subarray(from, to)).size > Math.max((to - from) * 0.5, 4)) continue;
      for (let j = from; j < to; j++) x[j] = Math.abs(x[j] + randNormal(rng) * Math.max(x[j] * 0.05, 0.01));
    }
    return x;
  });
  // a round is drawn again (up to 1000 times) while a class has too few samples or a clade too few distinct values in a class
  const size = drawSize(n), minClass = Math.max(1, Math.floor(Math.min(nA, n - nA) * FRACTION * FRACTION * 0.5));
  const varied = (x: Float64Array, s: number[]) => { const seen = new Set<number>(); for (const j of s) { seen.add(x[j]); if (seen.size > minClass) return true; } return false; };
  const draw = () => {
    let last: [number[], number[]] | null = null;
    for (let t = 0; t < 1000; t++) {
      const A: number[] = [], B: number[] = [];
      for (let k = 0; k < size; k++) { const j = Math.floor(rng() * n); (j < nA ? A : B).push(j); }
      if (!A.length || !B.length) continue;
      last = [A, B];
      if (A.length >= minClass && B.length >= minClass && X.every((x) => varied(x, A) && varied(x, B))) break;
    }
    return last;
  };
  const nJoint = Math.min(all.length, LDA_MAX * LDA_BLOCKS), block = size <= LDA_MAX ? nJoint : LDA_MAX;
  const sum = new Array(all.length).fill(0);
  let fits = 0;
  for (let b = 0; b < boots; b++) {
    const s = draw();
    if (!s) continue;
    fits++;
    for (let o = 0; o < nJoint; o += block) {
      reportProgress((b + o / nJoint) / boots);
      ldaEffect(X.slice(o, Math.min(nJoint, o + block)), s[0], s[1]).forEach((v, u) => (sum[o + u] += v));
    }
    for (let u = nJoint; u < all.length; u++) sum[u] += Math.abs(mean(X[u], s[0]) - mean(X[u], s[1]));
  }
  return all.map((c, u) => {
    const a = mean(c.row, idxA), b = mean(c.row, idxB);
    return { clade: c.clade, rank: c.rank, p: c.p, lda: fits ? Math.log10(1 + sum[u] / fits) : NaN, higher: (b > a ? 'B' : 'A') as 'A' | 'B', meanA: a, meanB: b, joint: u < nJoint };
  }).sort((x, y) => y.lda - x.lda);
}
