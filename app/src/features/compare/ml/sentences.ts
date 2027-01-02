// What a comparison of models shows, in words. No React in here, so the sentences can be tested in Node.
import { MANY } from '../../../lib/core/studyIdentity';
import { isClear } from '../../../lib/ml/metrics';
import type { Difference, Estimate, Evaluation, MetricId, ModelRun, Plan } from '../../../lib/ml/types';
import { metricInfo } from './models';

export const num = (v: number, digits = 3) => (Number.isFinite(v) ? v.toFixed(digits) : 'not available');
export const signed = (v: number, digits = 3) => (Number.isFinite(v) ? `${v > 0 ? '+' : ''}${num(v, digits)}` : 'not available');
export const range = (ci: [number, number], digits = 3) => (ci.every(Number.isFinite) ? `${num(ci[0], digits)} to ${num(ci[1], digits)}` : 'no interval');
export const listed = (v: string[]) => (v.length < 2 ? v[0] ?? '' : `${v.slice(0, -1).join(', ')} and ${v[v.length - 1]}`);
export const times = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** How the models were tested. `unit`: the field that names the studies (domains, subgroups) or subjects left out. */
export function schemeText(plan: Pick<Plan, 'scheme' | 'folds' | 'repeats' | 'unit'>, unit = ''): string {
  if (plan.scheme === 'study') return `leaving out one of the ${plan.folds} ${MANY[plan.unit ?? 'study']} at a time${unit && ` (${unit})`}`;
  if (plan.scheme === 'subject') return `leaving out one of the ${plan.folds} ${unit ? `subjects at a time (${unit})` : 'samples at a time'}`;
  return `${plan.folds}-fold cross-validation${plan.repeats.length > 1 ? `, repeated ${plan.repeats.length} times` : ''}`;
}

/** Probabilities of a ridge model stay near the overall share; nothing for other models, or after Platt scaling. */
export const ridgeText = (run: Pick<ModelRun, 'id' | 'calibrated'>) => (run.id === 'ridge' && run.calibrated === 'model' ? 'Ridge often gives probabilities that are too cautious, so its Brier score and its sensitivity at 0.5 can be low even where its AUROC is good. ' : '');

/** The difference of two models, turned so that it reads "a minus b". */
export function between(differences: Difference[], a: string, b: string, metric: MetricId): Difference | null {
  const d = differences.find((x) => x.metric === metric && ((x.a === a && x.b === b) || (x.a === b && x.b === a)));
  if (!d) return null;
  return d.a === a ? d : { a, b, metric, value: -d.value, ci: [-d.ci[1], -d.ci[0]] };
}
/** A difference without an interval is never clear. */
export const clear = (d: Pick<Difference, 'ci'> | null) => !!d && isClear(d);

type Named = { id: string; name: string };
const better = (metric: MetricId, a: Estimate, b: Estimate) => (metricInfo(metric).less ? a.value - b.value : b.value - a.value);
/** The models from the best value to the worst; those without a value last. */
export const ranked = <T extends Named>(models: T[], metrics: Evaluation['metrics'], metric: MetricId): T[] => [...models].sort((a, b) => {
  const x = metrics[a.id][metric], y = metrics[b.id][metric];
  return Number(!Number.isFinite(x.value)) - Number(!Number.isFinite(y.value)) || (Number.isFinite(x.value) ? better(metric, x, y) : 0);
});

/** Which differences the data show and which they do not. Never names a best model while an interval holds 0. */
export function verdict(models: Named[], metrics: Evaluation['metrics'], differences: Difference[], metric: MetricId): { top: Named | null; same: Named[]; worse: Named[]; text: string } {
  const label = metricInfo(metric).label, order = ranked(models.filter((m) => Number.isFinite(metrics[m.id][metric].value)), metrics, metric), top = order[0] ?? null;
  if (!top) return { top, same: [], worse: [], text: `${label} is not available for these models.` };
  const rest = order.slice(1), worse = rest.filter((m) => clear(between(differences, top.id, m.id, metric))), same = rest.filter((m) => !worse.includes(m)), end = metricInfo(metric).less ? 'lowest' : 'highest';
  const first = `${top.name} has the ${end} ${label} (${num(metrics[top.id][metric].value)})`;
  if (!rest.length) return { top, same, worse, text: `${first.replace(`has the ${end}`, 'has an')}. Choose more models to compare it.` };
  const text = !worse.length ? `${first}, but these data do not show that it differs from ${same.length === 1 ? same[0].name : 'any of the others'}: the interval of ${same.length === 1 ? 'the difference includes' : 'every difference includes'} 0.`
    : !same.length ? `${first}, and the interval of its difference to ${rest.length === 1 ? rest[0].name : 'every other model here'} leaves out 0.`
      : `${first}. The data do not tell it apart from ${listed(same.map((m) => m.name))}. ${listed(worse.map((m) => m.name))} ${worse.length === 1 ? 'has' : 'have'} a ${metricInfo(metric).less ? 'higher' : 'lower'} ${label}: the interval of the difference leaves out 0.`;
  return { top, same, worse, text };
}

/** "Does the microbiome add?" from the differences of the three tables of predictors. */
export function addedText(d: Difference | null, metric: MetricId): string {
  const { label, less } = metricInfo(metric);
  if (!d || !Number.isFinite(d.value)) return `${label} could not be compared.`;
  const gain = less ? -d.value : d.value, by = `${signed(d.value)}, 95% interval ${range(d.ci)}`;
  if (!clear(d)) return `These data do not show that the microbiome adds to the metadata: the change of ${label} is ${by}, and the interval includes 0. A small gain may need more samples to be seen.`;
  return gain > 0 ? `The microbiome adds to the metadata: ${label} ${less ? 'falls' : 'rises'} by ${num(Math.abs(d.value))} when it is included (${by}).`
    : `The prediction gets worse when the microbiome is added to the metadata (${label} ${by}). More predictors also bring more noise.`;
}
