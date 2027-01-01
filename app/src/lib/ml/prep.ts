// What is fitted on training samples before a model sees them: which columns are kept, and the scale. Taxa and metadata share
// one table but not one rule: a screen on abundance makes no sense for age.
import { applyNorm, aucDeLong, fitNorm, prCurve, transform, type NormParams } from '../methods/ml';
import { reportProgress, subProgress } from '../progress';
import { mannWhitney } from '../stats/stats';
import type { Inner, PrepOptions, TuneBy } from './types';

/** Taxa found in enough of the samples. It is decided once per outer training set and used for its inner folds too, as in the
 * cross-cohort reference: the rule does not look at the outcome. Abundance, the best taxa and the scale are decided again in every inner fold. */
export function prevalent(rows: Float64Array[], taxa: number, o: PrepOptions): number[] {
  const all = Array.from({ length: taxa }, (_, j) => j);
  // a share against a share: 0.55 × 100 is a little more than 55
  return o.minPrevalence ? all.filter((j) => rows.filter((r) => r[j] > 0).length / rows.length >= o.minPrevalence) : all;
}

/** Columns kept, decided on the training rows alone; `among`: the taxa of the outer training set. Metadata stay unless they are constant. */
export function screen(rows: Float64Array[], y: number[], taxa: number, o: PrepOptions, among = prevalent(rows, taxa, o)): number[] {
  if (new Set(y).size < 2) throw Error('A training set holds samples of one group only. Reduce the folds or review the groups.');
  let kept = among.filter((j) => rows.some((r) => r[j] >= o.minMax));
  if (o.top > 0 && kept.length > o.top) {
    const p = new Map(kept.map((j) => [j, mannWhitney(rows.filter((_, i) => !y[i]).map((r) => r[j]), rows.filter((_, i) => y[i]).map((r) => r[j])).p]));
    const rank = (j: number) => { const v = p.get(j)!; return Number.isFinite(v) ? v : 1; };
    kept = [...kept].sort((a, b) => rank(a) - rank(b) || a - b).slice(0, o.top).sort((a, b) => a - b);
  }
  const meta = Array.from(rows[0].keys()).slice(taxa).filter((j) => rows.some((r) => r[j] !== rows[0][j]));
  if (!kept.length && !meta.length) throw Error(taxa ? 'No feature is left in this training set. Review the feature filters.' : 'The metadata have one value in this training set.');
  return [...kept, ...meta];
}

/** The kept columns as they are, for trees. */
export const pick = (rows: Float64Array[], columns: number[]) => rows.map((r) => Float64Array.from(columns, (j) => r[j]));

export interface Scaler { columns: number[]; apply(rows: Float64Array[]): Float64Array[] }
/** Screen, transform and standardise, as the existing classifier does for taxa (ml.ts); metadata are only standardised. */
export function fitScaler(rows: Float64Array[], y: number[], taxa: number, o: PrepOptions, among?: number[]): Scaler {
  const columns = screen(rows, y, taxa, o, among), own = columns.filter((j) => j < taxa), meta = columns.filter((j) => j >= taxa);
  const part = (x: Float64Array[]) => transform(pick(x, own), o.norm);
  const a: NormParams | null = own.length ? fitNorm(part(rows)) : null;
  const mean = meta.map((j) => rows.reduce((s, r) => s + r[j], 0) / rows.length), sd = meta.map((j, k) => Math.sqrt(rows.reduce((s, r) => s + (r[j] - mean[k]) ** 2, 0) / Math.max(1, rows.length - 1)) || 1);
  return {
    columns,
    apply: (x) => { const t = a ? applyNorm(part(x), a) : null; return x.map((r, i) => { const out = new Float64Array(columns.length); if (t) out.set(t[i]); meta.forEach((j, k) => { out[own.length + k] = (r[j] - mean[k]) / sd[k]; }); return out; }); },
  };
}

/** Weights that give both classes the same total; they add up to the number of samples. */
export const classWeights = (y: number[], mode: 'none' | 'balanced'): number[] => {
  const n1 = y.reduce((a, b) => a + b, 0), n0 = y.length - n1;
  return y.map((v) => (mode === 'none' || !n0 || !n1 ? 1 : y.length / (2 * (v ? n1 : n0))));
};

/** Mean AUROC (or average precision) over the inner folds for each setting, and the scores it gives to the left-out training samples. `run` fits on
 * one inner training set and returns the scores of its test samples for every setting. The first of equal settings wins, so settings go from simple to complex.
 * A fold whose training part has one class cannot be fitted; one whose left-out part has one class has neither and gives scores only. */
export function tune(n: number, y: number[], inner: Inner[], settings: number, run: (f: Inner) => number[][], by: TuneBy = 'auroc'): { best: number; mean: number[]; innerScore: number[] } {
  const mean = new Array<number>(settings).fill(0), scores = Array.from({ length: settings }, () => new Array<number>(n).fill(NaN));
  const both = (part: number[]) => new Set(part.map((i) => y[i])).size === 2;
  const value = (s: number[], truth: number[]) => (by === 'ap' ? prCurve(s, truth).ap : aucDeLong(s, truth).auc);
  let used = 0;
  inner.forEach((f, at) => {
    if (!both(f.train)) return;
    const ranked = both(f.test), truth = f.test.map((i) => y[i]);
    subProgress(at / (inner.length + 1), (at + 1) / (inner.length + 1), () => run(f)).forEach((s, k) => { f.test.forEach((i, q) => { scores[k][i] = s[q]; }); if (ranked) mean[k] += value(s, truth); });
    used += Number(ranked);
    reportProgress((at + 1) / (inner.length + 1));
  });
  if (!used && settings > 1) throw Error('Too few independent observations per class for nested validation.');
  let best = 0;
  mean.forEach((m, k) => { if (m > mean[best] + 1e-12) best = k; });
  return { best, mean: mean.map((m) => m / used), innerScore: scores[best] };
}
