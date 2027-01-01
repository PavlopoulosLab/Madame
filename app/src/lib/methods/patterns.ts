// Pattern search: the correlation of every taxon with one row of values, strongest first, Benjamini–Hochberg over the taxa.
import { bh } from '../stats/stats';
import { corTest } from './integration';

/** skip: the row that the values come from, which is not compared with itself (-1 for none) */
export function correlateAll({ X, y, method, skip }: { X: number[][]; y: number[]; method: 'spearman' | 'pearson'; skip: number }) {
  const rows = X.map((x, i) => ({ i, ...corTest(x, y, method) })).filter((r) => r.i !== skip && Number.isFinite(r.r));
  const q = bh(rows.map((r) => r.p));
  return rows.map((r, k) => ({ ...r, q: q[k] })).sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
}
