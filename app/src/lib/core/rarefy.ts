import { lgamma, mulberry32 } from '../stats/stats';

// Up to this many single reads are drawn for a table, in about a second. Deeper tables draw the reads of a whole taxon at once: the same
// distribution, but other reads for the same seed, so ordinary tables keep the way in which earlier results were made.
const SINGLE_READS = 1e7;

/** Rarefy columns to depth `d` without replacement (seeded). */
export function rarefy(counts: number[][], d: number | number[], seed = 42): number[][] {
  const rng = mulberry32(seed);
  const out = counts.map((r) => r.map(() => 0));
  const nS = counts[0]?.length ?? 0;
  // A sum tree selects a uniformly random remaining read in O(log taxa)
  // time with O(taxa) scratch space. Draw the smaller of kept/discarded sets.
  const n = counts.length;
  const tree = new Float64Array(2 * n);
  const totals: number[] = new Array(nS).fill(0);
  for (const row of counts) for (let j = 0; j < nS; j++) totals[j] += Math.ceil(row[j]);
  const takes = totals.map((total, j) => Math.max(0, Math.min(Math.ceil(typeof d === "number" ? d : d[j]), total)));
  if (takes.reduce((s, take, j) => s + Math.min(take, totals[j] - take), 0) > SINGLE_READS) {
    for (let j = 0; j < nS; j++) for (let i = 0, left = takes[j], rest = totals[j]; i < n && left > 0; i++) {
      const own = Math.ceil(counts[i][j]);
      rest -= own;
      out[i][j] = rhyper(own, rest, left, rng);
      left -= out[i][j];
    }
    return out;
  }
  for (let j = 0; j < nS; j++) {
    for (let i = 0; i < n; i++) tree[n + i] = Math.ceil(counts[i][j]);
    for (let i = n - 1; i > 0; i--) tree[i] = tree[2 * i] + tree[2 * i + 1];
    const total = totals[j], take = takes[j];
    const discard = take > total / 2;
    if (discard) for (let i = 0; i < n; i++) out[i][j] = tree[n + i];
    const draws = discard ? total - take : take;
    for (let k = 0; k < draws; k++) {
      let target = Math.floor(rng() * tree[1]);
      let i = 1;
      while (i < n) {
        i *= 2;
        if (target >= tree[i]) {
          target -= tree[i];
          i++;
        }
      }
      out[i - n][j] += discard ? -1 : 1;
      for (; i > 0; i = Math.floor(i / 2)) tree[i]--;
    }
  }
  return out;
}

/** Number of "good" items in `sample` draws without replacement from good + bad (numpy Generator.hypergeometric:
 *  direct simulation for fewer than 10 draws from either end, otherwise HRUA ratio-of-uniforms). */
export function rhyper(good: number, bad: number, sample: number, rng: () => number): number {
  const total = good + bad;
  if (sample <= 0 || good <= 0) return 0;
  if (bad <= 0) return sample;
  if (sample >= total) return good;
  return sample >= 10 && sample <= total - 10 ? hrua(good, bad, sample, rng) : hypSmall(good, bad, sample, rng);
}
function hypSmall(good: number, bad: number, sample: number, rng: () => number) {
  const total = good + bad, flip = sample > total / 2;
  let k = flip ? total - sample : sample, rt = total, rg = good;
  while (k > 0 && rg > 0 && rt > rg) { rt--; if (Math.floor(rng() * (rt + 1)) < rg) rg--; k--; }
  if (rt === rg) rg -= k;
  return flip ? rg : good - rg;
}
const lfact = (k: number) => lgamma(k + 1);
function hrua(good: number, bad: number, sample: number, rng: () => number) {
  const D1 = 1.7155277699214135, D2 = 0.8989161620588988;
  const pop = good + bad, cs = Math.min(sample, pop - sample), mn = Math.min(good, bad), mx = Math.max(good, bad);
  const p = mn / pop, q = mx / pop, a = cs * p + 0.5, c = Math.sqrt((pop - cs) * cs * p * q / (pop - 1) + 0.5), h = D1 * c + D2;
  const m = Math.floor((cs + 1) * (mn + 1) / (pop + 2));
  const g = lfact(m) + lfact(mn - m) + lfact(cs - m) + lfact(mx - cs + m), b = Math.min(Math.min(cs, mn) + 1, Math.floor(a + 16 * c));
  let K: number;
  for (;;) {
    const U = rng(), V = rng(), X = a + h * (V - 0.5) / U;
    if (!(X >= 0 && X < b)) continue; // also rejects U = 0 (X infinite or NaN)
    K = Math.floor(X);
    const T = g - (lfact(K) + lfact(mn - K) + lfact(cs - K) + lfact(mx - cs + K));
    if (U * (4 - U) - 3 <= T) break;
    if (U * (U - T) >= 1) continue;
    if (2 * Math.log(U) <= T) break;
  }
  if (good > bad) K = cs - K;
  if (cs < sample) K = good - K;
  return K;
}
