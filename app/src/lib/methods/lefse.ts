// LEfSe (Segata et al. 2011, Genome Biol): Kruskal–Wallis on every clade (all ranks up to the analysed one), then a
// linear discriminant analysis on the significant clades to estimate effect sizes. As in the reference implementation:
// abundances scaled to 10^6 per sample, 30 bootstrap fits on 2/3 of the samples, LDA score =
// log10(1 + mean of (|w_unit × effect| + |mean_A − mean_B|) / 2), where w_unit is the unit-length discriminant and
// effect is the distance between the class means along it; the sign is the class with the higher mean. Two classes; no subclass step.
// A small ridge keeps the within-class scatter invertible (LEfSe adds jitter for the same reason).
import { kruskalWallis, mulberry32 } from '../stats/stats';
import { invert } from './dynamics';

export interface LefseRow { clade: string; rank: number; p: number; lda: number; higher: 'A' | 'B'; meanA: number; meanB: number }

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
  return [...m.entries()].filter(([k]) => !/(^|\|)(Unassigned|unclassified)?$/i.test(k.split('|').pop() ?? '')).map(([clade, e]) => ({ clade, ...e }));
}

export function lefse(paths: string[][], rel: number[][], idxA: number[], idxB: number[], opts: { alpha?: number; boots?: number; seed?: number } = {}): LefseRow[] {
  const alpha = opts.alpha ?? 0.05, boots = opts.boots ?? 30;
  const clades = cladeTable(paths, rel);
  const mean = (r: number[], idx: number[]) => idx.reduce((s, j) => s + r[j], 0) / Math.max(1, idx.length);
  const tested = clades.map((c) => ({ ...c, p: kruskalWallis([idxA.map((j) => c.row[j]), idxB.map((j) => c.row[j])]).p }));
  // the discriminant is fitted on at most 200 clades (the most significant) to keep the matrix inversion fast
  const sig = tested.filter((c) => c.p < alpha && c.row.some((v) => v > 0)).sort((a, b) => a.p - b.p).slice(0, 200);
  if (!sig.length) return [];
  const X = sig.map((c) => c.row.map((v) => v * 1e6));
  const rng = mulberry32(opts.seed ?? 1982);
  const sum = new Array(sig.length).fill(0);
  let fits = 0;
  const sub = (idx: number[]) => { const a = [...idx]; for (let k = a.length - 1; k > 0; k--) { const r = Math.floor(rng() * (k + 1)); [a[k], a[r]] = [a[r], a[k]]; } return a.slice(0, Math.max(2, Math.round((a.length * 2) / 3))); };
  for (let b = 0; b < boots; b++) {
    const A = sub(idxA), B = sub(idxB);
    const p = sig.length;
    const mA = X.map((r) => mean(r, A)), mB = X.map((r) => mean(r, B));
    const S = Array.from({ length: p }, () => new Array(p).fill(0));
    for (const [idx, m] of [[A, mA], [B, mB]] as const) for (const j of idx) for (let u = 0; u < p; u++) { const du = X[u][j] - m[u]; if (!du) continue; for (let v = u; v < p; v++) S[u][v] += du * (X[v][j] - m[v]); }
    for (let u = 0; u < p; u++) for (let v = 0; v < u; v++) S[u][v] = S[v][u];
    const tr = S.reduce((s, r, u) => s + r[u], 0) / Math.max(1, p);
    for (let u = 0; u < p; u++) S[u][u] += 1e-6 * tr + 1e-9;
    const inv = invert(S);
    if (!inv) continue;
    const d = mA.map((v, u) => v - mB[u]);
    const w = inv.map((r) => r.reduce((s, x, k) => s + x * d[k], 0));
    const norm = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
    const wu = w.map((x) => x / norm);
    const ld = (j: number) => X.reduce((s, r, u) => s + r[j] * wu[u], 0);
    const effect = Math.abs(mean(A.map(ld), A.map((_, k) => k)) - mean(B.map(ld), B.map((_, k) => k)));
    // as in lefse.py: average of the scaled discriminant coefficient and the difference of class means
    wu.forEach((x, u) => (sum[u] += (Math.abs(x * effect) + Math.abs(mA[u] - mB[u])) / 2));
    fits++;
  }
  return sig.map((c, u) => {
    const a = mean(c.row, idxA), b = mean(c.row, idxB);
    return { clade: c.clade, rank: c.rank, p: c.p, lda: fits ? Math.log10(1 + sum[u] / fits) : NaN, higher: (b > a ? 'B' : 'A') as 'A' | 'B', meanA: a, meanB: b };
  }).sort((x, y) => y.lda - x.lda);
}
