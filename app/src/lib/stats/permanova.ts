// Multi-term PERMANOVA (vegan::adonis2, by = "terms": sequential sums of squares) with optional strata. Covariates enter
// before the variable of interest, so its row is adjusted for them, as in the differential models of the same design.
// Also single-variable R² for every metadata variable ("variance explained" chart, as in Falony 2016 / Gacesa 2022).
import { mulberry32, reaches } from './stats';
import { invertSPD, type Design } from './lm';
import { reportProgress } from '../progress';

export interface PermTerm { term: string; df: number; ss: number; r2: number; F: number; p: number }
export interface PermResult {
  /** in testing order: covariates, then the variable of interest, then the block when it is tested */
  rows: PermTerm[];
  /** the variable of interest: the one row adjusted for every covariate */
  main: string;
  /** the terms in testing order, e.g. "~ site + group" */
  formula: string;
  residual: { df: number; ss: number; r2: number };
  total: { df: number; ss: number };
  permutations: number;
  strata?: string;
}

/** Gower-centred matrix G = −½ J D² J. */
function gower(D: number[][]): number[][] {
  const n = D.length;
  const A = D.map((r) => r.map((d) => -0.5 * d * d));
  const rm = A.map((r) => r.reduce((s, x) => s + x, 0) / n);
  const gm = rm.reduce((s, x) => s + x, 0) / n;
  return A.map((r, i) => r.map((x, j) => x - rm[i] - rm[j] + gm));
}
/** Hat matrix of the given columns of X. */
function hat(X: number[][], cols: number[]): number[][] {
  const Xs = X.map((r) => cols.map((c) => r[c]));
  const p = cols.length;
  const inv = invertSPD(Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_, b) => Xs.reduce((s, r) => s + r[a] * r[b], 0))));
  const XI = Xs.map((r) => inv.map((row) => row.reduce((s, v, k) => s + v * r[k], 0)));
  return Xs.map((ri) => XI.map((rj) => ri.reduce((s, v, k) => s + v * rj[k], 0)));
}
const trProd = (G: number[][], H: number[][], perm?: Int32Array) => {
  let s = 0;
  const n = G.length;
  if (perm) for (let i = 0; i < n; i++) { const Gi = G[perm[i]]; const Hi = H[i]; for (let j = 0; j < n; j++) s += Gi[perm[j]] * Hi[j]; }
  else for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) s += G[i][j] * H[i][j];
  return s;
};

/**
 * Sequential PERMANOVA for the terms of a design, on the distance matrix restricted to the design's samples.
 * `blocks` (optional, per sample) restricts permutations to within blocks (adonis2 strata / permute::how(blocks)).
 */
export function permanovaDesign(Dfull: number[][], d: Design, perms = 999, blocks?: string[], seed = 1, includeBlockTerm = false): PermResult {
  const S = d.samples;
  const D = S.map((i) => S.map((j) => Dfull[i][j]));
  const n = D.length;
  const G = gower(D);
  const [main, ...others] = d.terms;
  const terms = [...others.filter((t) => t.type !== 'block'), main, ...(includeBlockTerm ? others.filter((t) => t.type === 'block') : [])];
  const cum: number[][] = [];
  let cols = [0];
  for (const t of terms) { cols = [...cols, ...t.cols]; cum.push(cols); }
  const Hs = cum.map((c) => hat(d.X, c));
  const SST = G.reduce((s, r, i) => s + r[i], 0);
  // a sum of squares that is only rounding error is zero, so perfect separation gives F = Infinity and ties are seen
  const clean = (ss: number) => (Math.abs(ss) < 1e-12 * SST ? 0 : ss);
  const stats = (perm?: Int32Array) => {
    const tr = Hs.map((H) => trProd(G, H, perm));
    const ss = tr.map((t, k) => clean(t - (k ? tr[k - 1] : 0)));
    const res = clean(SST - tr[tr.length - 1]);
    return { ss, res };
  };
  const obs = stats();
  const dfs = terms.map((t) => t.cols.length);
  const dfRes = n - 1 - dfs.reduce((a, b) => a + b, 0);
  // no statistic exists when all samples are identical, no residual degrees of freedom are left, or a term has one level
  const varies = D.some((r) => r.some((v) => v > 1e-12));
  const testable = dfs.map((df) => varies && dfRes > 0 && df > 0);
  const Fobs = obs.ss.map((s, k) => (testable[k] ? (s / dfs[k]) / (obs.res / dfRes) : NaN));
  const ge = new Array(terms.length).fill(0);
  const rng = mulberry32(seed);
  const groups: number[][] = blocks ? [...new Set(blocks)].map((b) => blocks.map((x, i) => (x === b ? i : -1)).filter((i) => i >= 0)) : [S.map((_, i) => i)];
  const perm = new Int32Array(n);
  for (let p = 0; p < perms && testable.some(Boolean); p++) {
    if ((p & 15) === 0) reportProgress(p / perms);
    for (let i = 0; i < n; i++) perm[i] = i;
    for (const g of groups) for (let k = g.length - 1; k > 0; k--) { const r = Math.floor(rng() * (k + 1)); const a = g[k], b = g[r]; const t = perm[a]; perm[a] = perm[b]; perm[b] = t; }
    const st = stats(perm);
    st.ss.forEach((s, k) => { if (reaches((s / dfs[k]) / (st.res / dfRes), Fobs[k])) ge[k]++; });
  }
  return {
    rows: terms.map((t, k) => ({ term: t.name, df: dfs[k], ss: obs.ss[k], r2: varies ? obs.ss[k] / SST : NaN, F: Fobs[k], p: Number.isNaN(Fobs[k]) ? NaN : (ge[k] + 1) / (perms + 1) })),
    main: main.name, formula: `~ ${terms.map((t) => t.name).join(' + ')}`,
    residual: { df: dfRes, ss: obs.res, r2: varies ? obs.res / SST : NaN }, total: { df: n - 1, ss: SST }, permutations: perms, strata: blocks ? 'within blocks' : undefined,
  };
}
