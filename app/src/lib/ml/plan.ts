// Which samples train and which test. One plan is made for all models: the outer splits and, inside every training set, the inner ones.
// A subject is never on both sides of a split, neither outside nor inside.
import { isMissing } from '../core/missing';
import { ONE, sayer, type SplitKind } from '../core/studyIdentity';
import { foldWarning, makeFolds } from '../methods/ml';
import { mulberry32 } from '../stats/stats';
import type { Inner, Plan, Split } from './types';

export interface PlanOptions {
  scheme: Plan['scheme']; /** k-fold only */ folds: number; /** k-fold only */ repeats: number; innerFolds: number; seed: number;
  /** subject of each sample */ blocks?: string[]; /** study of each sample, or domain or subgroup, see `unit` */ studies?: string[]; unit?: SplitKind;
}

const places = (n: number) => Array.from({ length: n }, (_, i) => i);
const classes = (y: number[], at: number[]) => new Set(at.map((i) => y[i])).size;
/** Whole subjects, or the samples themselves. */
const units = (y: number[], blocks?: string[]) => y.map((_, i) => (blocks ? blocks[i].trim() : String(i)));

/** The inner folds of one training set, drawn as trainModel (ml.ts) draws them: fewer folds when a class would be missing from one. */
export function innerSplits(y: number[], k: number, rng: () => number, blocks?: string[]): Inner[] {
  for (let f = Math.min(k, Math.floor(y.length / 2)); f >= 2; f--) {
    const fold = makeFolds(y, f, rng, blocks), all = places(y.length);
    const inner = places(f).map((q) => ({ train: all.filter((i) => fold[i] !== q), test: all.filter((i) => fold[i] === q) }));
    if (inner.every(({ test }) => classes(y, test) === 2)) return inner;
  }
  throw Error('A training set has too few independent samples of one group to tune a model in it. Use fewer folds, or groups with more samples.');
}

/** The splits for these samples. Throws, in plain words, when the design does not allow them.
 * For k-fold the numbers are drawn in the order of crossValidate (ml.ts), so the LASSO of a comparison is the LASSO of the two-group classifier.
 * When a study or a subject is left out, each training set starts from the seed, as in the cross-study analysis. */
export function makePlan(y: number[], o: PlanOptions): Plan {
  const all = places(y.length), take = <T,>(v: T[] | undefined, at: number[]) => v && at.map((i) => v[i]);
  if (!all.length || classes(y, all) < 2) throw Error('Prediction needs samples in both groups.');
  if (o.scheme === 'kfold') {
    const problem = foldWarning(y, o.folds, o.blocks);
    if (problem) throw Error(problem);
  }
  const split = (test: number[], rng: () => number, name?: string): Split => {
    const out = new Set(test), train = all.filter((i) => !out.has(i));
    if (classes(y, train) < 2) throw Error(name === undefined ? 'A training set has one group only. Use fewer folds.' : `Without ${name} the training samples are all from one group, so no model can learn the difference.`);
    return { train, test, inner: innerSplits(take(y, train)!, o.innerFolds, rng, take(o.blocks, train)), ...(name === undefined ? {} : { name }) };
  };
  if (o.scheme === 'kfold') {
    const rng = mulberry32(o.seed);
    return { scheme: o.scheme, folds: o.folds, seed: o.seed, repeats: places(o.repeats).map(() => { const fold = makeFolds(y, o.folds, rng, o.blocks); return places(o.folds).map((f) => split(all.filter((i) => fold[i] === f), rng)); }) };
  }
  const key = o.scheme === 'study' ? o.studies : o.blocks ?? units(y), say = sayer(o.unit);
  if (!key || key.length !== y.length) throw Error(say`Choose the field that names the study of each sample.`);
  const names = [...new Set(key.map((k) => k.trim()))];
  if (names.length < 2) throw Error(`There is one ${o.scheme === 'study' ? ONE[o.unit ?? 'study'] : 'subject'} only, so none can be left out.`);
  return { scheme: o.scheme, folds: names.length, seed: o.seed, ...(o.scheme === 'study' && o.unit && { unit: o.unit }), repeats: [names.map((name) => split(all.filter((i) => key[i].trim() === name), mulberry32(o.seed), name))] };
}

// ---------- warnings ----------
export interface PlanContext {
  blocks?: string[]; /** for the words */ subjectField?: string;
  /** fields that split the samples (studies, batches, sex), each with its value per sample and what it is */ batches?: { field: string; values: string[]; kind?: SplitKind }[];
  /** repeated samples found in the metadata (core/repeats) */ repeats?: { field: string; subjects: number; samples: number } | null;
  /** features offered to the models, before the screens */ features: number; /** [reference, compared] */ groups: [string, string];
}
/** Half the width of the 95% range of the AUROC of a model that knows nothing (Mann-Whitney variance), above which it is mentioned. */
export const WIDE = 0.15;
/** share of the smaller group below which the groups are called very uneven */
export const UNEVEN = 0.2;
/** Cramér's V between the groups and a study or batch above which they are called mixed up */
export const MIXED = 0.3;

const share = (x: number) => `${Math.round(100 * x)}%`;
const list = (v: string[], most = 4) => (v.length > most ? `${v.slice(0, most).join(', ')} and ${v.length - most} more` : v.length > 1 ? `${v.slice(0, -1).join(', ')} and ${v[v.length - 1]}` : v[0] ?? '');

/** What a reader must know before trusting the numbers of this plan, in plain words. None of it stops a run. */
export function planWarnings(y: number[], plan: Plan, c: PlanContext): string[] {
  const out: string[] = [], n = y.length, unit = units(y, c.blocks), what = c.blocks ? 'subjects' : 'samples';
  const size = [0, 1].map((g) => new Set(unit.filter((_, i) => y[i] === g)).size), small = size[1] < size[0] ? 1 : 0;
  const half = 1.96 * Math.sqrt((size[0] + size[1] + 1) / (12 * size[0] * size[1]));
  if (half > WIDE) out.push(`Few ${what}: ${size[0]} in ${c.groups[0]} and ${size[1]} in ${c.groups[1]}. With so few, a model that knows nothing would reach an AUROC anywhere between ${Math.max(0, 0.5 - half).toFixed(2)} and ${Math.min(1, 0.5 + half).toFixed(2)} by chance alone.`);
  const least = size[small] / (size[0] + size[1]);
  if (least < UNEVEN) out.push(`Uneven groups: ${c.groups[small]} holds ${share(least)} of the ${what}. Accuracy looks good for a model that always answers ${c.groups[1 - small]}. Look at balanced accuracy and average precision, and consider balanced class weights.`);

  const one = plan.repeats.flat().filter((s) => classes(y, s.test) < 2).length, tests = plan.repeats.flat().length;
  if (one) out.push(`${one} of ${tests} test sets hold samples of one group only. They count in the pooled results, but have no AUROC of their own.`);
  if (plan.scheme === 'subject') out.push(`One ${c.blocks ? 'subject' : 'sample'} is left out at a time. Each training set then has slightly fewer samples of the group of the one left out, which pulls the AUROC of a weak model below 0.5. Repeated k-fold cross-validation does not have this fault to the same degree.`);
  const wanted = Math.max(...plan.repeats.flat().map((s) => s.inner.length)), fewer = plan.repeats.flat().filter((s) => s.inner.length < wanted).length;
  if (fewer || wanted < 3) out.push(`Few independent ${what} of one group: ${wanted < 3 ? 'the settings of the models are chosen on two inner folds only' : `in ${fewer} of ${tests} training sets the settings are chosen on fewer inner folds than in the others`}.`);

  for (const b of c.batches ?? []) {
    const value = b.values.map((v) => (isMissing(v) ? 'samples without a value' : v.trim())), levels = [...new Set(value)], counts = levels.map((l) => [0, 1].map((g) => value.filter((v, i) => v === l && y[i] === g).length));
    if (levels.length < 2) continue;
    const total = [0, 1].map((g) => y.filter((v) => v === g).length), v = Math.sqrt(counts.reduce((s, r) => s + r.reduce((t, o, g) => { const e = ((r[0] + r[1]) * total[g]) / n; return t + (o - e) ** 2 / e; }, 0), 0) / n);
    const pure = levels.filter((_, k) => !counts[k][0] || !counts[k][1]);
    if (v < MIXED) continue;
    out.push(`The groups are mixed up with ${b.field}: ${pure.length ? `${list(pure)} ${pure.length === 1 ? 'has' : 'have'} samples of one group only` : `${c.groups[1]} makes up ${share(Math.min(...counts.map((r) => r[1] / (r[0] + r[1]))))} to ${share(Math.max(...counts.map((r) => r[1] / (r[0] + r[1]))))} of the samples, depending on ${b.field}`}. A model can then recognise ${b.field} instead of ${c.groups[1]}. ${plan.scheme === 'study' ? sayer(plan.unit)`Look at each left-out study by itself.` : sayer(b.kind)`Leave one study out at a time to test this.`}`);
  }
  if (c.repeats && !c.blocks) out.push(`${c.repeats.samples} samples come from ${c.repeats.subjects} subjects (${c.repeats.field}), but they are not kept together. The same person can be in training and in test, and the results look better than they are. Choose ${c.repeats.field} as the field to keep together.`);
  if (c.blocks && size[0] + size[1] > new Set(unit).size) out.push(`Some subjects have samples in both groups. They stay on one side of every split; the intervals resample whole subjects.`);
  const train = Math.min(...plan.repeats.flat().map((s) => s.train.length));
  if (c.features > train) out.push(`There are more features (${c.features}) than training samples (${train}). The models handle this by penalties or by random choice, but chance patterns are easy to find, and single features should be read with care.`);
  return out;
}
/** The plan with its warnings, or the reason why there is none: what a page needs before its button. */
export function checkPlan(y: number[], o: PlanOptions, c: PlanContext): { plan: Plan | null; error: string; warnings: string[] } {
  try { const plan = makePlan(y, o); return { plan, error: '', warnings: planWarnings(y, plan, c) }; }
  catch (e) { return { plan: null, error: (e as Error).message, warnings: [] }; }
}
