// Indicator species analysis (Dufrêne & Legendre 1997, Ecol Monogr; De Cáceres & Legendre 2009, Ecology; De Cáceres,
// Legendre & Moretti 2010, Oikos), reproducing indicspecies::multipatt(x, cluster, func = "IndVal.g").
//   A (specificity) = sum of the taxon's group-mean abundances over the groups in a combination / sum over all groups
//                     (group-equalised: every group weighs the same whatever its size).
//   B (fidelity)    = share of the samples in the combination where the taxon is present (> 0).
//   IndVal          = sqrt(A·B). Each taxon is assigned to the combination with the largest IndVal (first on ties).
// Single groups only (duleg = TRUE) or every combination of 1 … maxOrder groups (duleg = FALSE). By default, as in
// multipatt, the combination of all groups is included and a taxon assigned to it gets no p-value; maxOrder = k − 1
// (multipatt max.order) leaves it out. The p-value permutes samples between groups and compares the permuted maximum
// IndVal over all combinations with the observed maximum: (1 + #{perm ≥ obs}) / (1 + nperm).
// MADAME adds Benjamini–Hochberg q-values across the taxa with a p-value.
import { bh, mulberry32 } from '../stats/stats';
import { reportProgress } from '../progress';

export interface IndValOptions {
  /** group order (ties and combination names follow it); default: sorted distinct labels */
  levels?: string[];
  /** test combinations of groups as well as single groups (multipatt duleg = FALSE) */
  combinations?: boolean;
  /** with combinations: largest combination size (multipatt max.order); default k, i.e. including all groups */
  maxOrder?: number;
  perms?: number;
  seed?: number;
}

export interface IndValResult {
  levels: string[];
  /** combination names ("CD", "CD+UC", …), in multipatt's order: by size, then lexicographic */
  combos: string[];
  /** group indices of each combination */
  members: number[][];
  /** taxa × combinations */
  A: number[][];
  B: number[][];
  stat: number[][];
  /** per taxon: index of the best combination (−1 when the taxon is absent everywhere) */
  best: number[];
  /** per taxon: permutation p of the best combination (NaN for the all-groups combination or an absent taxon) */
  p: number[];
  q: number[];
  perms: number;
  /** samples used per group */
  n: number[];
}

/** Combinations of k groups of sizes 1 … maxOrder, as R's combn (lexicographic within each size). */
function combinations(k: number, maxOrder: number): number[][] {
  const out: number[][] = [];
  const rec = (start: number, size: number, cur: number[]) => {
    if (cur.length === size) { out.push([...cur]); return; }
    for (let i = start; i < k; i++) { cur.push(i); rec(i + 1, size, cur); cur.pop(); }
  };
  for (let s = 1; s <= maxOrder; s++) rec(0, s, []);
  return out;
}

/**
 * X: taxa × samples abundances (relative abundances in MADAME); cluster: the group of every sample (same length as
 * the columns of X). Samples whose label is not in `levels` are left out. X must be finite and non-negative: a row with
 * a NaN gets a NaN group sum and is treated as absent (best = −1).
 */
export function indval(X: number[][], cluster: string[], opts: IndValOptions = {}): IndValResult {
  const levels = opts.levels ?? [...new Set(cluster)].sort();
  const perms = opts.perms ?? 999;
  const k = levels.length;
  if (k < 2) throw new Error('Indicator species analysis needs at least two groups.');
  if (opts.combinations && k > 8) throw new Error('Group combinations are limited to 8 groups (255 combinations).');
  const lvIdx = new Map(levels.map((l, i) => [l, i]));
  const cols = cluster.map((c, j) => (lvIdx.has(c) ? j : -1)).filter((j) => j >= 0);
  const g0 = Int32Array.from(cols, (j) => lvIdx.get(cluster[j])!);
  const n = cols.length, T = X.length;
  const nk = new Array(k).fill(0);
  for (const g of g0) nk[g]++;
  if (nk.some((v) => v === 0)) throw new Error('Every group needs at least one sample.');
  const maxOrder = opts.combinations ? Math.min(k, Math.max(1, Math.round(opts.maxOrder ?? k))) : 1;
  const members = combinations(k, maxOrder);
  const C = members.length;
  const combos = members.map((m) => m.map((g) => levels[g]).join('+'));
  const nC = members.map((m) => m.reduce((s, g) => s + nk[g], 0));
  // sparse copy of the used columns (CSR by taxon): microbiome tables are mostly zeros, and only non-zeros add to the
  // group sums and presence counts. Non-zeros keep their column order, so the sums are the same as a dense loop.
  const start = new Int32Array(T + 1);
  for (let t = 0; t < T; t++) { const r = X[t]; let m = 0; for (let a = 0; a < n; a++) if (r[cols[a]] !== 0) m++; start[t + 1] = start[t] + m; }
  const nzCol = new Int32Array(start[T]), nzVal = new Float64Array(start[T]);
  for (let t = 0, e = 0; t < T; t++) { const r = X[t]; for (let a = 0; a < n; a++) { const v = r[cols[a]]; if (v !== 0) { nzCol[e] = a; nzVal[e++] = v; } } }

  const S = new Float64Array(k), P = new Float64Array(k);
  // group sums and presence counts of taxon t under assignment g; returns false when the taxon is absent everywhere
  const tally = (t: number, g: Int32Array) => {
    S.fill(0); P.fill(0);
    for (let e = start[t], end = start[t + 1]; e < end; e++) { const q = g[nzCol[e]]; S[q] += nzVal[e]; P[q]++; }
    let asp = 0;
    for (let q = 0; q < k; q++) { S[q] /= nk[q]; asp += S[q]; }
    if (!(asp > 0)) return 0;
    return asp;
  };

  const A = Array.from({ length: T }, () => new Array(C).fill(NaN));
  const B = Array.from({ length: T }, () => new Array(C).fill(NaN));
  const stat = Array.from({ length: T }, () => new Array(C).fill(NaN));
  const best = new Array(T).fill(-1), obs = new Float64Array(T).fill(NaN);
  for (let t = 0; t < T; t++) {
    const asp = tally(t, g0);
    if (!asp) continue;
    let mx = -1;
    for (let c = 0; c < C; c++) {
      let sa = 0, sp = 0;
      for (const g of members[c]) { sa += S[g]; sp += P[g]; }
      const a = sa / asp, b = sp / nC[c], s = Math.sqrt(a * b);
      A[t][c] = a; B[t][c] = b; stat[t][c] = s;
      if (s > mx) { mx = s; best[t] = c; }
    }
    obs[t] = mx;
  }

  // permutation test of the maximum (the label vector is shuffled, as permute::shuffle does with free permutations)
  const rng = mulberry32(opts.seed ?? 1);
  const g = Int32Array.from(g0);
  const ge = new Uint32Array(T);
  const full = maxOrder === k ? C - 1 : -1; // the all-groups combination, which is the last one
  for (let it = 0; it < perms; it++) {
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); const tmp = g[i]; g[i] = g[j]; g[j] = tmp; }
    for (let t = 0; t < T; t++) {
      if (best[t] < 0) continue;
      const asp = tally(t, g);
      let mx = -1;
      for (let c = 0; c < C; c++) {
        let sa = 0, sp = 0;
        for (const q of members[c]) { sa += S[q]; sp += P[q]; }
        const s = Math.sqrt((sa / asp) * (sp / nC[c]));
        if (s > mx) mx = s;
      }
      // a tiny relative tolerance so that ties are not lost to rounding in a different summation order
      if (mx >= obs[t] * (1 - 1e-12)) ge[t]++;
    }
    if (it % 10 === 0) reportProgress(it / perms);
  }
  const p = best.map((b, t) => (b < 0 || b === full ? NaN : (1 + ge[t]) / (1 + perms)));
  const has = p.map((v, t) => (Number.isFinite(v) ? t : -1)).filter((t) => t >= 0);
  const qs = bh(has.map((t) => p[t]));
  const q = new Array(T).fill(NaN);
  has.forEach((t, i) => (q[t] = qs[i]));
  reportProgress(1);
  return { levels, combos, members, A, B, stat, best, p, q, perms, n: nk };
}
