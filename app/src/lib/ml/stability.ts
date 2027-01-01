// How much the features that a model uses depend on which samples trained it. Everything here is read from the fits of an evaluation; no
// share or rank from all samples ever goes back into a model. Ranks are comparable between models, the importance values are not.
// A feature that returns in most fits is steady in these samples. That is no proof of a signal: chance patterns return as well, because the fits share samples.
import { median, quantile } from '../stats/stats';
import type { FeatureStability, FoldFit, ModelRun } from './types';

/** weight: size of the standardised weight; native: impurity, for trees; permutation: fall of the test AUROC. */
export type Basis = 'weight' | 'native' | 'permutation';
/** What the model says by itself, or the permutation importance where it says nothing (RBF SVM). Null: there is nothing to rank by. */
export const basisOf = (run: ModelRun): Basis | null => {
  const f = run.folds;
  return !f.length ? null : f.every((x) => x.weights) ? 'weight' : f.every((x) => x.native) ? 'native' : f.some((x) => x.permutation) ? 'permutation' : null;
};
/** One value per feature of a fit: signed for weights. Undefined when this fit has none. */
const valuesOf = (f: FoldFit, by: Basis) => (by === 'weight' ? f.weights : by === 'native' ? f.native : f.permutation ?? undefined);

/** Ranks of all features in one fit; 1 is the most important. Features that the model did not use share the mean of the last ranks. */
function ranks(value: number[]): number[] {
  const order = value.map((_, i) => i).sort((a, b) => value[b] - value[a]), out = new Array<number>(value.length);
  for (let i = 0, j = 0; i < order.length; i = j) { while (j < order.length && value[order[j]] === value[order[i]]) j++; for (let k = i; k < j; k++) out[order[k]] = (i + j + 1) / 2; }
  return out;
}

export interface FoldRanks { features: string[]; folds: { repeat: number; split: number }[]; /** features × folds: rank; NaN where the fold has no value for any feature */ rank: number[][]; /** the signed weight or importance; 0 where the feature was not used */ value: number[][]; /** the fit used it: it passed the screen and its weight is not zero */ used: boolean[][] }
/** For a heatmap, and for everything below. Features that no fit has seen are not listed. */
export function foldRanks(run: ModelRun, by: Basis | null = basisOf(run)): FoldRanks {
  const features = [...new Set(run.folds.flatMap((f) => f.features))], place = new Map(features.map((f, i) => [f, i]));
  const columns = run.folds.map((f) => {
    const v = by && valuesOf(f, by), value = new Array<number>(features.length).fill(0), used = new Array<boolean>(features.length).fill(false);
    f.features.forEach((g, k) => { const i = place.get(g)!; value[i] = v?.[k] ?? 0; used[i] = f.weights ? f.weights[k] !== 0 : true; });
    return { value: v ? value : value.map(() => NaN), used, rank: v ? ranks(by === 'weight' ? value.map(Math.abs) : value) : value.map(() => NaN) };
  });
  const turn = <T,>(of: (c: (typeof columns)[number]) => T[]) => features.map((_, i) => columns.map((c) => of(c)[i]));
  return { features, folds: run.folds.map(({ repeat, split }) => ({ repeat, split })), rank: turn((c) => c.rank), value: turn((c) => c.value), used: turn((c) => c.used) };
}

/** Number of leading features that count as "the top" in one fit. */
export const TOP = 20;
/** The features of one fit that are among its N most important ones. A feature without weight or importance never is. Ties at the edge: all or none. */
const isTop = (rank: number, value: number, n: number, by: Basis | null) => rank <= n && (by === 'weight' ? value !== 0 : value > 0);

/** One row per feature that entered at least one fit, the steadiest and most important first. */
export function stability(run: ModelRun, { by = basisOf(run), top = TOP }: { by?: Basis | null; top?: number } = {}): FeatureStability[] {
  const r = foldRanks(run, by), share = (v: boolean[]) => v.filter(Boolean).length / v.length;
  const signed = run.folds.length > 0 && run.folds.every((f) => f.weights), weights = signed ? (by === 'weight' ? r : foldRanks(run, 'weight')).value : null;
  return r.features.map((feature, i): FeatureStability => {
    const known = r.rank[i].filter(Number.isFinite), values = r.value[i].filter(Number.isFinite), up = weights?.[i].filter((w) => w > 0).length ?? 0, down = weights?.[i].filter((w) => w < 0).length ?? 0;
    return {
      feature, selected: share(r.used[i]), medianRank: median(known), rankQ1: quantile(known, 0.25), rankQ3: quantile(known, 0.75), median: median(values),
      direction: up + down ? Math.max(up, down) / (up + down) : NaN, sign: up > down ? 1 : down > up ? -1 : 0,
      inTop: known.length ? share(r.rank[i].flatMap((k, f) => (Number.isFinite(k) ? [isTop(k, r.value[i][f], top, by)] : []))) : NaN,
    };
  }).sort(byRank);
}
const last = (x: number) => (Number.isFinite(x) ? x : Infinity);
const byRank = (a: FeatureStability, b: FeatureStability) => last(a.medianRank) - last(b.medianRank) || b.selected - a.selected || Math.abs(b.median) - Math.abs(a.median) || a.feature.localeCompare(b.feature, 'en');

// ---------- agreement of the chosen sets ----------
/**
 * Stability index of Nogueira, Sechidis & Brown (2018, JMLR 18:174), eq. 4: 1 − mean variance of the selection of a feature, over its value for
 * sets of the same size drawn at random: 1 − (1/d) Σ M/(M−1) p(1−p) / ((k/d)(1−k/d)), with M sets, d features, p the share of sets with the
 * feature and k the mean size. 1: always the same set; about 0: sets drawn independently at random. NaN when it is not defined: one set, no feature or all features.
 * The training sets of cross-validation overlap (two of five folds share three quarters of their samples), so sets agree also when there is nothing
 * to find: 0.2 to 0.45 on simulated noise in validation/feature_stability. No interval is given. `total`: all features that could have been chosen.
 */
export function agreement(sets: Iterable<string>[], total: number): number {
  const M = sets.length, count = new Map<string, number>();
  let size = 0;
  for (const s of sets) for (const f of new Set(s)) { count.set(f, (count.get(f) ?? 0) + 1); size++; }
  const q = size / M / total;
  if (M < 2 || !size || !(q < 1)) return NaN;
  let spread = 0;
  for (const n of count.values()) spread += (M / (M - 1)) * (n / M) * (1 - n / M);
  return 1 - spread / total / (q * (1 - q));
}
/** The index for the features a model used, and for its N most important ones. The first says nothing for a model that uses everything. */
export function runAgreement(run: ModelRun, total: number, { by = basisOf(run), top = TOP }: { by?: Basis | null; top?: number } = {}): { used: number; top: number } {
  const r = foldRanks(run, by), sets = (of: (i: number, f: number) => boolean) => r.folds.map((_, f) => r.features.filter((_, i) => of(i, f))), ranked = r.folds.flatMap((_, f) => (Number.isFinite(r.rank[0]?.[f]) ? [f] : []));
  return { used: agreement(sets((i, f) => r.used[i][f]), total), top: by ? agreement(ranked.map((f) => r.features.filter((_, i) => isTop(r.rank[i][f], r.value[i][f], top, by))), total) : NaN };
}

// ---------- the features of a model, under a stated rule ----------
export type Criterion = { kind: 'top'; n: number } | { kind: 'percent'; percent: number } | { kind: 'frequency'; min: number } | { kind: 'permutation'; min: number };
export const criterionText = (c: Criterion): string => (
  c.kind === 'top' ? `the ${c.n} features with the best median rank over the folds`
  : c.kind === 'percent' ? `the ${c.percent}% of features with the best median rank over the folds`
  : c.kind === 'frequency' ? `features used in at least ${Math.round(100 * c.min)}% of the fitted models`
  : `features whose shuffling lowers the test AUROC by more than ${c.min} (median over the folds)`);
/** Names, best first. A feature whose median weight or importance over the fits is 0, because most of them did not use it, is never
 * among the best, so a set can be shorter than asked for.
 * `total`: features offered to the models, for the percentage. Null: the run has not got what the rule needs. */
export function topSet(run: ModelRun, c: Criterion, total: number, by: Basis | null = basisOf(run)): string[] | null {
  if (c.kind === 'permutation') { if (!run.folds.some((f) => f.permutation)) return null; const min = Math.max(0, c.min); return stability(run, { by: 'permutation' }).filter((s) => s.median > min).map((s) => s.feature); }
  if (!by && c.kind !== 'frequency') return null;
  const rows = stability(run, { by }).filter((s) => s.selected > 0 && (c.kind === 'frequency' || (by === 'weight' ? s.median !== 0 : s.median > 0)));
  return (c.kind === 'frequency' ? rows.filter((s) => s.selected >= c.min - 1e-12) : rows.slice(0, c.kind === 'top' ? c.n : Math.ceil((c.percent / 100) * total))).map((s) => s.feature);
}
