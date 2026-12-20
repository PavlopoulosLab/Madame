import { mulberry32 } from '../stats/stats';

/** Rarefy columns to depth `d` without replacement (seeded). */
export function rarefy(counts: number[][], d: number | number[], seed = 42): number[][] {
  const rng = mulberry32(seed);
  const out = counts.map((r) => r.map(() => 0));
  const nS = counts[0]?.length ?? 0;
  // A sum tree selects a uniformly random remaining read in O(log taxa)
  // time with O(taxa) scratch space. Draw the smaller of kept/discarded sets.
  const n = counts.length;
  const tree = new Float64Array(2 * n);
  for (let j = 0; j < nS; j++) {
    for (let i = 0; i < n; i++) tree[n + i] = Math.ceil(counts[i][j]);
    for (let i = n - 1; i > 0; i--) tree[i] = tree[2 * i] + tree[2 * i + 1];
    const total = tree[1];
    const take = Math.max(0, Math.min(Math.ceil(typeof d === "number" ? d : d[j]), total));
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
