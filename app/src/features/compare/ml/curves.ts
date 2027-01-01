// What the charts of a model are drawn from: curves averaged over the repeats, groups of similar predictions, counts of right and
// wrong calls. A sample is predicted once in every repeat, so repeats are averaged and never pooled as if they were more samples.
import { wilson } from '../../../lib/core/occurrence';
import { prCurve, rocCurve } from '../../../lib/methods/ml';
import { mean } from '../../../lib/stats/stats';

type Point = [x: number, y: number];

/** ROC curve: the mean sensitivity of the repeats at every false positive rate. Its area is the mean of their AUROCs. */
export function meanRoc(prob: number[][], y: number[]): Point[] {
  const n = y.filter((v) => !v).length, curves = prob.map((p) => rocCurve(p, y));
  const at = (c: Point[], x: number): Point => { // the lowest and the highest sensitivity at x
    const here = c.filter((p) => p[0] === x);
    if (here.length) return [here[0][1], here[here.length - 1][1]];
    const k = c.findIndex((p) => p[0] > x), [x0, y0] = c[k - 1], [x1, y1] = c[k], v = y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    return [v, v];
  };
  return Array.from({ length: n + 1 }, (_, k) => k / n).flatMap((x): Point[] => {
    const both = curves.map((c) => at(c, x)), low = mean(both.map((b) => b[0])), high = mean(both.map((b) => b[1]));
    return low === high ? [[x, low]] : [[x, low], [x, high]];
  });
}

/** Precision and recall: the mean precision of the repeats at every recall, in steps. Its area is the mean average precision. */
export function meanPr(prob: number[][], y: number[]): Point[] {
  const p = y.filter(Boolean).length, curves = prob.map((v) => prCurve(v, y).pts);
  return Array.from({ length: p }, (_, k) => (k + 1) / p).flatMap((recall, k): Point[] => {
    const v = mean(curves.map((c) => c.find((q) => q[0] >= recall - 1e-12)![1]));
    return [[k / p, v], [recall, v]];
  });
}

/** One probability per sample: the mean of its repeats. */
export const meanProb = (prob: number[][]) => (prob[0] ?? []).map((_, i) => mean(prob.map((r) => r[i])));

export interface CalibrationGroup { n: number; /** mean probability */ prob: number; /** share that is in the compared group */ rate: number; ci: [number, number]; from: number; to: number }
/** Groups of about equal size along the predicted probability: 20 samples or more in each where the data allow it, ten groups at
 * most, so that no point rests on a few samples. Equal probabilities stay together. */
export function calibrationGroups(pred: number[], y: number[]): CalibrationGroup[] {
  const order = pred.map((_, i) => i).sort((a, b) => pred[a] - pred[b]), n = order.length, k = Math.max(2, Math.min(10, Math.floor(n / 20)));
  const groups: number[][] = [];
  for (let g = 0, from = 0; g < k && from < n; g++) {
    let to = Math.max(from + 1, Math.round(((g + 1) * n) / k));
    while (to < n && pred[order[to]] === pred[order[to - 1]]) to++;
    groups.push(order.slice(from, to)); from = to;
  }
  return groups.map((ids) => {
    const hits = ids.filter((i) => y[i]).length;
    return { n: ids.length, prob: mean(ids.map((i) => pred[i])), rate: hits / ids.length, ci: wilson(hits, ids.length), from: pred[ids[0]], to: pred[ids[ids.length - 1]] };
  });
}

/** Samples by true group (rows: reference, compared) and called group, as the mean over the repeats. */
export function confusion(call: number[][], y: number[]): number[][] {
  return [0, 1].map((truth) => [0, 1].map((called) => mean(call.map((c) => c.filter((v, i) => y[i] === truth && v === called).length))));
}
/** The calls that another cut of the probability would give. */
export const callsAt = (prob: number[][], cut: number) => prob.map((r) => r.map((p) => Number(p >= cut)));
