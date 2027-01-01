// Association between two categorical variables in a contingency table (for example community types by group).
// The chi-square approximation needs expected counts of about five. With small or very uneven groups it is far too
// liberal (8% of tests below 0.05 where nothing is associated), so the p-value then comes from permuting the labels:
// with both margins fixed, that is the exact conditional test of Fisher, sampled (as chisq.test(simulate.p.value) in R).
import { chi2Upper, mulberry32 } from './stats';

export interface Association {
  chi: number;
  df: number;
  p: number;
  /** smallest expected count: below about 5 the approximation is unreliable */
  minExpected: number;
  /** the p-value comes from permuted labels, not from the chi-square distribution */
  permuted: boolean;
  draws: number;
}

/** Pearson chi-square of a table, over the cells whose expected count is above zero. */
function chiSquare(tab: number[][], rs: number[], cs: number[], n: number): number {
  let chi = 0;
  tab.forEach((row, i) => row.forEach((o, k) => { const e = (rs[i] * cs[k]) / n; if (e > 0) chi += (o - e) ** 2 / e; }));
  return chi;
}

export function association(tab: number[][], draws = 2000, seed = 1): Association {
  const cols = tab[0]?.length ?? 0;
  const rs = tab.map((r) => r.reduce((a, b) => a + b, 0));
  const cs = Array.from({ length: cols }, (_, k) => tab.reduce((s, r) => s + r[k], 0));
  const n = rs.reduce((a, b) => a + b, 0);
  const df = Math.max(0, rs.filter((r) => r > 0).length - 1) * Math.max(0, cs.filter((c) => c > 0).length - 1);
  const chi = n > 0 ? chiSquare(tab, rs, cs, n) : NaN;
  const expected = rs.flatMap((r) => cs.map((c) => (r * c) / n));
  const minExpected = expected.length ? Math.min(...expected) : NaN;
  if (!(df > 0) || !(n > 0)) return { chi, df, p: NaN, minExpected, permuted: false, draws: 0 };
  const approx = chi2Upper(chi, df);
  if (minExpected >= 5) return { chi, df, p: approx, minExpected, permuted: false, draws: 0 };
  // one label per observation, both margins kept: shuffling the column labels gives the conditional distribution
  const group: number[] = [], type: number[] = [];
  rs.forEach((r, i) => { for (let t = 0; t < r; t++) group.push(i); });
  cs.forEach((c, k) => { for (let t = 0; t < c; t++) type.push(k); });
  const rng = mulberry32(seed);
  const counts = tab.map(() => new Array(cols).fill(0));
  let atLeast = 0;
  for (let s = 0; s < draws; s++) {
    for (let i = type.length - 1; i > 0; i--) { const k = Math.floor(rng() * (i + 1)); [type[i], type[k]] = [type[k], type[i]]; }
    for (const row of counts) row.fill(0);
    for (let i = 0; i < group.length; i++) counts[group[i]][type[i]]++;
    if (chiSquare(counts, rs, cs, n) >= chi - 1e-9) atLeast++;
  }
  return { chi, df, p: (atLeast + 1) / (draws + 1), minExpected, permuted: true, draws };
}
