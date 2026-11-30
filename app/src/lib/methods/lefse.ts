// LEfSe (Segata et al. 2011, Genome Biol): Kruskal–Wallis on every clade (all ranks up to the analysed one), then a
// linear discriminant analysis on the significant clades to estimate effect sizes. As in the reference implementation:
// abundances scaled to 10^6 per sample, 30 bootstrap fits on 2/3 of the samples, LDA score =
// log10(1 + mean of (|w_unit × effect| + |mean_A − mean_B|) / 2), where w_unit is the unit-length discriminant and
// effect is the distance between the class means along it; the sign is the class with the higher mean. Two classes; no subclass step.
// A small ridge keeps the within-class scatter invertible (LEfSe adds jitter for the same reason).
// Every KW-significant clade is returned. The discriminant is fitted on blocks of at most LDA_MAX clades ranked by p
// (a p × p inversion per block and bootstrap; with ≤ LDA_MAX significant clades this is the usual single fit). Past
// LDA_BLOCKS blocks a clade is scored with its own one-clade discriminant on the same bootstrap subsamples (w_unit = ±1,
// so the score reduces to the mean |mean_A − mean_B|) and flagged with joint = false.
import { kruskalWallis, mulberry32 } from '../stats/stats';
import { invert } from './dynamics';
import { reportProgress } from '../progress';

export const LDA_MAX = 200, LDA_BLOCKS = 10;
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
  // identical row to its parent (a lone child) is kept, as LEfSe does; the ridge copes with the collinear columns.
  return [...m.entries()].filter(([k]) => !/^(Unassigned|unclassified( .*)?)?$/i.test(k.split('|').pop() ?? '')).map(([clade, e]) => ({ clade, ...e }));
}

export function lefse(paths: string[][], rel: number[][], idxA: number[], idxB: number[], opts: { alpha?: number; boots?: number; seed?: number } = {}): LefseRow[] {
  const alpha = opts.alpha ?? 0.05, boots = opts.boots ?? 30;
  const clades = cladeTable(paths, rel);
  const mean = (r: number[], idx: number[]) => idx.reduce((s, j) => s + r[j], 0) / Math.max(1, idx.length);
  const tested = clades.map((c) => ({ ...c, p: kruskalWallis([idxA.map((j) => c.row[j]), idxB.map((j) => c.row[j])]).p }));
  const all = tested.filter((c) => c.p < alpha && c.row.some((v) => v > 0)).sort((a, b) => a.p - b.p);
  if (!all.length) return [];
  // blocks of at most LDA_MAX clades (by p); the first LDA_BLOCKS are fitted jointly, the rest one clade at a time
  const X = all.map((c) => c.row.map((v) => v * 1e6)), nJoint = Math.min(all.length, LDA_MAX * LDA_BLOCKS);
  const rng = mulberry32(opts.seed ?? 1982);
  const sum = new Array(all.length).fill(0), fits = new Array(all.length).fill(0);
  const sub = (idx: number[]) => { const a = [...idx]; for (let k = a.length - 1; k > 0; k--) { const r = Math.floor(rng() * (k + 1)); [a[k], a[r]] = [a[r], a[k]]; } return a.slice(0, Math.max(2, Math.round((a.length * 2) / 3))); };
  for (let b = 0; b < boots; b++) {
    reportProgress(b / boots);
    const A = sub(idxA), B = sub(idxB);
    for (let u = nJoint; u < all.length; u++) { sum[u] += Math.abs(mean(X[u], A) - mean(X[u], B)); fits[u]++; }
    for (let o = 0; o < nJoint; o += LDA_MAX) {
      const Xb = X.slice(o, Math.min(nJoint, o + LDA_MAX)), p = Xb.length;
      const mA = Xb.map((r) => mean(r, A)), mB = Xb.map((r) => mean(r, B));
      const S = Array.from({ length: p }, () => new Array(p).fill(0));
      for (const [idx, m] of [[A, mA], [B, mB]] as const) for (const j of idx) for (let u = 0; u < p; u++) { const du = Xb[u][j] - m[u]; if (!du) continue; for (let v = u; v < p; v++) S[u][v] += du * (Xb[v][j] - m[v]); }
      for (let u = 0; u < p; u++) for (let v = 0; v < u; v++) S[u][v] = S[v][u];
      const tr = S.reduce((s, r, u) => s + r[u], 0) / Math.max(1, p);
      for (let u = 0; u < p; u++) S[u][u] += 1e-6 * tr + 1e-9;
      const inv = invert(S);
      if (!inv) continue;
      const d = mA.map((v, u) => v - mB[u]);
      const w = inv.map((r) => r.reduce((s, x, k) => s + x * d[k], 0));
      const norm = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
      const wu = w.map((x) => x / norm);
      const ld = (j: number) => Xb.reduce((s, r, u) => s + r[j] * wu[u], 0);
      const effect = Math.abs(mean(A.map(ld), A.map((_, k) => k)) - mean(B.map(ld), B.map((_, k) => k)));
      // as in lefse.py: average of the scaled discriminant coefficient and the difference of class means
      wu.forEach((x, u) => { sum[o + u] += (Math.abs(x * effect) + Math.abs(mA[u] - mB[u])) / 2; fits[o + u]++; });
    }
  }
  return all.map((c, u) => {
    const a = mean(c.row, idxA), b = mean(c.row, idxB);
    return { clade: c.clade, rank: c.rank, p: c.p, lda: fits[u] ? Math.log10(1 + sum[u] / fits[u]) : NaN, higher: (b > a ? 'B' : 'A') as 'A' | 'B', meanA: a, meanB: b, joint: u < nJoint };
  }).sort((x, y) => y.lda - x.lda);
}
