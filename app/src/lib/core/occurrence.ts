// In how many samples of a group a taxon is found, and how much of it there is. Numbers of samples stay beside every share, so
// that groups of different size are never read as one.
import type { Design } from '../stats/lm';
import { median } from '../stats/stats';

export interface Occurrence { /** samples in which its share exceeds the threshold */ n: number; of: number; mean: number; median: number }
export const occurrence = (row: number[], idx: number[], detection = 0): Occurrence => {
  const v = idx.map((j) => row[j]);
  return { n: v.filter((x) => x > detection).length, of: v.length, mean: v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN, median: v.length ? median(v) : NaN };
};
export const share = (o: Occurrence) => (o.of ? o.n / o.of : NaN);

/** 95% Wilson score interval of a share. Stays within 0 and 1 and is usable for small groups, unlike the plain normal interval. */
export function wilson(n: number, of: number, z = 1.959964): [number, number] {
  if (!of) return [NaN, NaN];
  const p = n / of, d = 1 + z * z / of, mid = (p + z * z / (2 * of)) / d, half = (z / d) * Math.sqrt(p * (1 - p) / of + z * z / (4 * of * of));
  return [n ? Math.max(0, mid - half) : 0, n === of ? 1 : Math.min(1, mid + half)];
}

/** The samples on the two sides of a comparison. With a design formula only the samples of the model: the reference has 0 in every
 * column of the compared field, the other group has 1 in its own, as for the group means of the results table. */
export function comparedSamples(idxA: number[], idxB: number[], design: { d: Pick<Design, 'X' | 'samples' | 'mainCols'>; col: number } | null): [number[], number[]] {
  if (!design) return [idxA, idxB];
  const { d, col } = design;
  return [d.samples.filter((_, k) => d.mainCols.every((m) => d.X[k][m.col] === 0)), d.samples.filter((_, k) => d.X[k][col] === 1)];
}

/** per taxon, the share of these samples in which it exceeds the detection threshold */
export const prevalences = (rel: number[][], idx: number[], detection: number): number[] =>
  rel.map((r) => { let n = 0; for (const j of idx) if (r[j] > detection) n++; return idx.length ? n / idx.length : 0; });

export interface GroupCore { group: string; of: number; /** per taxon */ shares: number[]; core: ReadonlySet<string> }
/** The core of every group, worked out from its own samples alone. */
export const groupCores = (taxa: string[], rel: number[][], groups: [string, number[]][], detection: number, least: number): GroupCore[] =>
  groups.map(([group, idx]) => { const shares = prevalences(rel, idx, detection); return { group, of: idx.length, shares, core: new Set(taxa.filter((_, i) => shares[i] >= least)) }; });
