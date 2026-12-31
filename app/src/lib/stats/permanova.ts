// Multi-term PERMANOVA (vegan::adonis2, by = "terms": sequential sums of squares) with optional strata. Covariates enter
// before the variable of interest, so its row is adjusted for them, as in the differential models of the same design.
// Also single-variable R² for every metadata variable ("variance explained" chart, as in Falony 2016 / Gacesa 2022).
import { mulberry32, reaches } from './stats';
import { groupSquares, type Distance } from './diversity';
import { olsBasis, type Design } from './lm';
import { reportProgress } from '../progress';
import type { Settings } from '../core/types';

/** the numbers of permutations a user can choose */
export const PERMUTATIONS = [199, 999, 4999, 9999];
/** seed of PERMANOVA and of the dispersion test */
export const PERMANOVA_SEED = 1;
/** the comparison of the groups, the terms of a design, or each metadata field on its own */
export type PermTest = 'groups' | 'design' | 'fields';
/** What the app takes while the user has not chosen: fewer for many samples where several terms or fields are tested. */
export const autoPermutations = (test: PermTest, n: number) =>
  test === 'groups' ? 999 : test === 'design' ? (n > 300 ? 199 : 999) : n > 300 ? 99 : n > 120 ? 199 : 499;
export const permutationsFor = (st: Pick<Settings, 'permutations'>, test: PermTest, n: number) => st.permutations ?? autoPermutations(test, n);

/** In how many different ways a shuffle can arrange the rows, within blocks when there are some (Infinity: too many to
 * count). With few of them p can hardly fall below 1 divided by this number, whatever the number of permutations. */
export function arrangements(rows: string[], blocks: string[] = rows.map(() => '')): number {
  const size = new Map<string, number>(), same = new Map<string, number>();
  const count = (m: Map<string, number>, k: string) => { const v = (m.get(k) ?? 0) + 1; m.set(k, v); return v; };
  return rows.reduce((ways, r, i) => (ways * count(size, blocks[i])) / count(same, JSON.stringify([blocks[i], r])), 1);
}
/** The same for a comparison of groups, where groups of equal size can also trade their names without changing F. */
export function groupings(labels: string[]): number {
  const sizes = [...labels.reduce((m, l) => m.set(l, (m.get(l) ?? 0) + 1), new Map<string, number>()).values()], seen = new Map<number, number>();
  return sizes.reduce((ways, n) => { const k = (seen.get(n) ?? 0) + 1; seen.set(n, k); return ways / k; }, arrangements(labels));
}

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

/** Covariates in testing order, then the variable of interest, then the block when it is tested. */
function testOrder({ terms: [main, ...others] }: Design, includeBlockTerm = false) {
  return [...others.filter((t) => t.type !== 'block'), main, ...(includeBlockTerm ? others.filter((t) => t.type === 'block') : [])];
}
const formulaOf = (terms: Design['terms']) => `~ ${terms.map((t) => t.name).join(' + ')}`;
/** The terms that permanovaDesign tests, e.g. "~ site + group". */
export const permanovaFormula = (d: Design) => formulaOf(testOrder(d));

/** The comparison of groups as a table of one term. `F` and `p` come from `permanova` on the same distances. */
export function groupsTable(D: number[][], labels: string[], term: string, { F, p }: { F: number; p: number }, permutations: number): PermResult {
  const n = D.length, { total, within, levels } = groupSquares(D, labels), ss = total - within, r2 = 1 - within / total;
  return {
    rows: [{ term, df: levels - 1, ss, r2, F, p }], main: term, formula: `~ ${term}`,
    residual: { df: n - levels, ss: within, r2: 1 - r2 }, total: { df: n - 1, ss: total }, permutations,
  };
}

/** A result with everything needed to repeat it; numbers keep their full precision. Column names as in vegan::adonis2. */
export function permanovaRows(res: PermResult, o: { distance: Distance; samples: number; strata?: string }): { header: string[]; rows: (string | number)[][] } {
  const f = (x: number) => (x === Infinity ? 'Inf' : x); // the groups are perfectly separated
  const how = [res.permutations, PERMANOVA_SEED, o.distance, o.samples, o.strata || 'none'];
  return {
    header: ['term', 'Df', 'SumOfSqs', 'R2', 'F', 'p', 'permutations', 'seed', 'distance', 'samples', 'strata'],
    rows: [
      ...res.rows.map((r) => [r.term, r.df, r.ss, r.r2, f(r.F), r.p, ...how]),
      ['Residual', res.residual.df, res.residual.ss, res.residual.r2, '', '', ...how],
      ['Total', res.total.df, res.total.ss, 1, '', '', ...how],
    ],
  };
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
  const { proj } = olsBasis(Xs); // centred and scaled, so that the units of a covariate do not matter
  return Xs.map((ri) => Xs.map((_, j) => ri.reduce((s, v, k) => s + v * proj[k][j], 0)));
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
export function permanovaDesign(Dfull: number[][], d: Design, perms = 999, blocks?: string[], seed = PERMANOVA_SEED, includeBlockTerm = false): PermResult {
  const S = d.samples;
  const D = S.map((i) => S.map((j) => Dfull[i][j]));
  const n = D.length;
  const G = gower(D);
  const main = d.terms[0], terms = testOrder(d, includeBlockTerm);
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
    main: main.name, formula: formulaOf(terms),
    residual: { df: dfRes, ss: obs.res, r2: varies ? obs.res / SST : NaN }, total: { df: n - 1, ss: SST }, permutations: perms, strata: blocks ? 'within blocks' : undefined,
  };
}
