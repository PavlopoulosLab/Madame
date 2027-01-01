// How well predictions fit the truth, and how sure that is. A value that is not defined is NaN, never 0: a model that calls nobody a case
// has no precision, and a test set of one class has no AUROC.
import { mulberry32, quantile } from '../stats/stats';
import type { Difference, Estimate, MetricId } from './types';

export const METRICS: MetricId[] = ['auroc', 'ap', 'sensitivity', 'specificity', 'accuracy', 'balanced', 'precision', 'f1', 'mcc', 'brier'];
export const METRIC_NAME: Record<MetricId, string> = {
  auroc: 'AUROC', ap: 'Average precision', sensitivity: 'Sensitivity', specificity: 'Specificity', accuracy: 'Accuracy', balanced: 'Balanced accuracy',
  precision: 'Precision', f1: 'F1 score', mcc: 'Matthews correlation', brier: 'Brier score',
};
export const LOWER_IS_BETTER: ReadonlySet<MetricId> = new Set<MetricId>(['brier']);

export type Values = Record<MetricId, number>;
export const NOTHING: Values = Object.fromEntries(METRICS.map((m) => [m, NaN])) as Values;
/** An estimate for what could not be calculated. */
export const noEstimate = (repeats = 0): Estimate => ({ value: NaN, ci: [NaN, NaN], repeats: new Array<number>(repeats).fill(NaN) });

export interface Confusion { tp: number; fn: number; tn: number; fp: number }
export function confusion(call: number[], y: number[], w?: ArrayLike<number>): Confusion {
  const c = { tp: 0, fn: 0, tn: 0, fp: 0 };
  y.forEach((v, i) => { c[v ? (call[i] ? 'tp' : 'fn') : call[i] ? 'fp' : 'tn'] += w ? w[i] : 1; });
  return c;
}

/** Prepared once per set of predictions, so that a thousand resamples need no sorting. `w`: how often each sample was drawn. */
export function scorer(prob: number[], call: number[], y: number[]): (w?: ArrayLike<number>) => Values {
  if (!prob.length || prob.some((p) => !Number.isFinite(p))) return () => NOTHING;
  const order = prob.map((_, i) => i).sort((a, b) => prob[b] - prob[a]), one = new Uint8Array(y.length).fill(1);
  return (w = one) => {
    const { tp, fn, tn, fp } = confusion(call, y, w), P = tp + fn, N = tn + fp, n = P + N;
    let above = 0, seen = 0, area = 0, ap = 0, brier = 0;
    for (let k = 0; k < order.length;) {
      const at = prob[order[k]];
      let p = 0, q = 0;
      for (; k < order.length && prob[order[k]] === at; k++) { const i = order[k]; if (y[i]) p += w[i]; else q += w[i]; brier += w[i] * (at - y[i]) ** 2; }
      area += q * (above + p / 2); above += p; seen += p + q;
      if (p) ap += (p / P) * (above / seen);
    }
    const sensitivity = tp / P, specificity = tn / N, both = P > 0 && N > 0; // 0 / 0 is NaN by itself
    return {
      auroc: both ? area / (P * N) : NaN, ap: both ? ap : NaN, sensitivity, specificity, accuracy: (tp + tn) / n, balanced: (sensitivity + specificity) / 2,
      precision: tp / (tp + fp), f1: (2 * tp) / (2 * tp + fp + fn), mcc: (tp * tn - fp * fn) / Math.sqrt((tp + fp) * P * N * (tn + fn)), brier: brier / n,
    };
  };
}

/** How often each sample is drawn: whole subjects, as many as there are, separately among those of the one group, the other, and both. */
export function resamples(y: number[], blocks: string[] | undefined, draws: number, seed: number): Uint16Array[] {
  const subjects = new Map<string, number[]>();
  y.forEach((_, i) => { const id = blocks ? blocks[i].trim() : String(i), own = subjects.get(id); if (own) own.push(i); else subjects.set(id, [i]); });
  const strata: number[][][] = [[], [], []];
  for (const at of subjects.values()) strata[at.every((i) => y[i] === y[at[0]]) ? y[at[0]] : 2].push(at);
  const rng = mulberry32(seed);
  return Array.from({ length: draws }, () => {
    const w = new Uint16Array(y.length);
    for (const s of strata) for (let k = 0; k < s.length; k++) for (const i of s[Math.floor(rng() * s.length)]) w[i]++;
    return w;
  });
}

/** Share of the resamples in which a value may be undefined before its interval is withheld. */
const UNDEFINED = 0.05;
export function interval(draws: number[]): [number, number] {
  const ok = draws.filter(Number.isFinite);
  return ok.length && ok.length >= (1 - UNDEFINED) * draws.length ? [quantile(ok, 0.025), quantile(ok, 0.975)] : [NaN, NaN];
}
/** The mean over the repeats. A repeat without a value leaves the mean without one: dropping it would hide the repeats in which a model called nobody. */
const over = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

export interface Scored { metrics: Record<MetricId, Estimate>; /** mean over the repeats in every resample */ draws: Record<MetricId, number[]> }
/** repeat × sample. The resamples must be the same for everything that is compared. */
export function estimate(prob: number[][], call: number[][], y: number[], w: ArrayLike<number>[]): Scored {
  const score = prob.map((p, r) => scorer(p, call[r], y)), whole = score.map((s) => s()), drawn = w.map((x) => score.map((s) => s(x)));
  const draws = Object.fromEntries(METRICS.map((m) => [m, drawn.map((v) => over(v.map((x) => x[m])))])) as Scored['draws'];
  return { draws, metrics: Object.fromEntries(METRICS.map((m) => { const repeats = whole.map((v) => v[m]), value = over(repeats); return [m, { value, ci: Number.isFinite(value) ? interval(draws[m]) : [NaN, NaN], repeats }]; })) as Scored['metrics'] };
}

/** a minus b, for every metric, from the same resamples. */
export function difference(a: string, b: string, x: Scored, z: Scored): Difference[] {
  return METRICS.map((metric) => {
    const value = x.metrics[metric].value - z.metrics[metric].value;
    return { a, b, metric, value, ci: Number.isFinite(value) ? interval(x.draws[metric].map((v, k) => v - z.draws[metric][k])) : [NaN, NaN] };
  });
}
/** Every pair, in the order given. */
export const differences = (s: [string, Scored][]): Difference[] => s.flatMap(([a, x], i) => s.slice(i + 1).flatMap(([b, z]) => difference(a, b, x, z)));
/** The interval leaves out 0. Anything else is "no clear difference", also when the value looks large. */
export const isClear = (d: Pick<Difference, 'ci'>) => d.ci[0] > 0 || d.ci[1] < 0;

// ---------- calibration ----------
/** intercept: calibration in the large, the shift on the logit scale with the slope held at 1 (0 is right; below 0 the probabilities are too high).
 * slope: of a logistic regression on the logit of the probability (1 is right; below 1 the probabilities are too extreme). */
export interface Calibration { intercept: number; slope: number }
const EDGE = 0.001; // a probability of 0 or 1 has no logit
export function calibration(prob: number[], y: number[], w?: ArrayLike<number>): Calibration {
  const at = prob.flatMap((_, i) => (!w || w[i] ? [i] : [])), c = at.map((i) => (w ? w[i] : 1));
  if (!at.length || at.some((i) => !Number.isFinite(prob[i])) || new Set(at.map((i) => y[i])).size < 2) return { intercept: NaN, slope: NaN };
  const l = at.map((i) => { const p = Math.min(1 - EDGE, Math.max(EDGE, prob[i])); return Math.log(p / (1 - p)); }), t = at.map((i) => y[i]);
  const p = (z: number) => 1 / (1 + Math.exp(-z));
  let shift = 0;
  for (let k = 0; k < 100; k++) { let g = 0, h = 0; l.forEach((x, i) => { const q = p(shift + x); g += c[i] * (t[i] - q); h += c[i] * q * (1 - q); }); const d = g / h; shift += Math.max(-2, Math.min(2, d)); if (Math.abs(d) < 1e-10) break; }
  const loss = (a: number, b: number) => l.reduce((s, x, i) => { const z = a + b * x; return s + c[i] * (Math.max(z, 0) + Math.log1p(Math.exp(-Math.abs(z))) - t[i] * z); }, 0);
  let a = shift, b = 1, settled = false, now = loss(a, b);
  for (let k = 0; k < 100; k++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    l.forEach((x, i) => { const q = p(a + b * x), d = c[i] * (t[i] - q), v = c[i] * q * (1 - q); g0 += d; g1 += d * x; h00 += v; h01 += v * x; h11 += v * x * x; });
    const det = h00 * h11 - h01 * h01;
    if (!(det > 1e-10 * h00 * h11) || now < 1e-6) break; // one probability for all, or complete separation: no slope
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det;
    let size = 1, next = loss(a + da, b + db);
    while (!(next <= now + 1e-12) && size > 1e-6) { size /= 2; next = loss(a + size * da, b + size * db); }
    a += size * da; b += size * db; now = next;
    if (Math.abs(da) + Math.abs(db) < 1e-9 * (1 + Math.abs(b))) { settled = true; break; }
  }
  return { intercept: shift, slope: settled ? b : NaN };
}
export type CalibrationId = keyof Calibration;
export interface CalibrationScored { value: Record<CalibrationId, Estimate>; draws: Record<CalibrationId, number[]> }
export function estimateCalibration(prob: number[][], y: number[], w: ArrayLike<number>[]): CalibrationScored {
  const whole = prob.map((p) => calibration(p, y)), drawn = w.map((x) => prob.map((p) => calibration(p, y, x))), ids: CalibrationId[] = ['intercept', 'slope'];
  const draws = Object.fromEntries(ids.map((m) => [m, drawn.map((v) => over(v.map((x) => x[m])))])) as CalibrationScored['draws'];
  return { draws, value: Object.fromEntries(ids.map((m) => { const repeats = whole.map((v) => v[m]), value = over(repeats); return [m, { value, ci: Number.isFinite(value) ? interval(draws[m]) : [NaN, NaN], repeats }]; })) as CalibrationScored['value'] };
}
