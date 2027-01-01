// Which taxa a model relies on, under one rule that is said in words, and how the models agree. Importance values of different models
// have no common scale, so only ranks and the sets that a rule gives are compared.
import { within } from '../../../app/kept';
import type { EntitySet } from '../../../lib/core/sets';
import { basisOf, stability, topSet, type Basis, type Criterion } from '../../../lib/ml/stability';
import type { FeatureStability, ModelRun } from '../../../lib/ml/types';
import { LEARNS_FEW, modelInfo } from './models';

/** own: the weight of a linear model, and the fall of the test AUROC for the others; shuffle: that fall for every model. */
export type Measure = 'own' | 'shuffle';
export const MEASURES: Record<Basis, string> = { weight: 'size of the standardised weight', permutation: 'fall of the test AUROC when the taxon is shuffled', native: 'impurity of the trees' };
/** The impurity that trees report is calculated on training samples, so it stands in only when nothing was shuffled. */
export const measureFor = (run: ModelRun, measure: Measure): Basis | null => {
  const shuffled = run.folds.some((f) => f.permutation);
  return measure === 'shuffle' ? (shuffled ? 'permutation' : null) : run.folds.every((f) => f.weights) ? 'weight' : shuffled ? 'permutation' : basisOf(run);
};

/** The rule as it is chosen on the tab Biomarkers; every kind keeps its own value. */
export interface Rule { kind: Criterion['kind']; n: number; percent: number; frequency: number; fall: number; measure: Measure }
export const START: Rule = { kind: 'top', n: 10, percent: 10, frequency: 0.5, fall: 0, measure: 'own' };
/** a session file can bring anything */
export const knownRule = (r: Rule) => ['top', 'percent', 'frequency', 'permutation'].includes(r.kind) && ['own', 'shuffle'].includes(r.measure) && Number.isInteger(r.n) && within(1, 500)(r.n) && within(1, 100)(r.percent) && within(0, 1)(r.frequency) && within(0, 0.5)(r.fall);
export const criterionOf = (r: Rule): Criterion => (r.kind === 'top' ? { kind: 'top', n: r.n } : r.kind === 'percent' ? { kind: 'percent', percent: r.percent } : r.kind === 'frequency' ? { kind: 'frequency', min: r.frequency } : { kind: 'permutation', min: r.fall });

/** The rule as a sentence that starts with "A taxon counts for a model when". */
export function ruleText(c: Criterion, fits: number, noun: (n: number) => string = (n) => (n === 1 ? 'taxon' : 'taxa')): string {
  const sets = `${fits} training sets`;
  return c.kind === 'top' ? `it is among the ${c.n} ${noun(c.n)} with the best median rank over the ${sets}`
    : c.kind === 'percent' ? `it is in the best ${c.percent}% of all ${noun(2)} by its median rank over the ${sets}`
      : c.kind === 'frequency' ? `the model gave it a weight in at least ${Math.round(100 * c.min)}% of the ${sets}`
        : `shuffling it among the test samples lowers the AUROC${c.min ? ` by more than ${c.min}` : ''}, in the median of the ${sets}`;
}

export interface ModelSet extends EntitySet { rows: FeatureStability[]; by: Basis | null }
/** One set per model, and the models that the rule says nothing about with the reason. `total`: taxa offered to the models. */
export function modelSets(runs: ModelRun[], rule: Criterion, measure: Measure, total: number, colour: (id: string) => string): { sets: ModelSet[]; without: { name: string; why: string }[] } {
  const sets: ModelSet[] = [], without: { name: string; why: string }[] = [];
  for (const run of runs) {
    const name = modelInfo(run.id)!.name, by = rule.kind === 'permutation' ? 'permutation' : measureFor(run, measure);
    if (rule.kind === 'frequency' && !LEARNS_FEW.includes(run.id)) { without.push({ name, why: 'gives every taxon that passes the filter a part in the prediction, so it selects none' }); continue; }
    const members = topSet(run, rule, total, by);
    if (!members) { without.push({ name, why: 'has no importance without shuffling; set “Shuffles for importance” in the model settings' }); continue; }
    sets.push({ id: run.id, name, members: new Set(members), color: colour(run.id), rows: stability(run, { by, top: rule.kind === 'top' ? rule.n : undefined }), by,
      // never offered to this model: nothing is known about it, which is not the same as a model that did not want it
      unknown: undefined });
  }
  const seen = new Map(sets.map((s) => [s.id, new Set(s.rows.map((r) => r.feature))])), all = new Set(sets.flatMap((s) => [...s.members]));
  return { sets: sets.map((s) => ({ ...s, unknown: new Map([...all].filter((t) => !seen.get(s.id)!.has(t)).map((t) => [t, 'filtered' as const])) })), without };
}

/** 1 for the most important taxon of a model and 0 for the last, so that models that saw different numbers of taxa can stand side by side. */
export const percentile = (rank: number, of: number) => (of > 1 ? 1 - (rank - 1) / (of - 1) : 1);
