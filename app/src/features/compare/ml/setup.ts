// The choices of a comparison of models and its one run, which the tabs "Compare models" and "Candidate biomarkers" share. Choices that only
// change a drawing are not in here, so that changing them never trains again.
import { useEffect, useMemo, useState } from 'react';
import { useKept } from '../../../app/kept';
import { useStudyIdentity, type StudyIdentity } from '../../../app/studyIdentity';
import type { Ctx } from '../../../app/context';
import type { Dataset, Processed } from '../../../lib/core/types';
import { isMissing } from '../../../lib/core/missing';
import { repeatedSubjects } from '../../../lib/core/repeats';
import { kindByName } from '../../../lib/core/studyIdentity';
import type { EvaluateOptions } from '../../../lib/ml/evaluate';
import { checkPlan, type PlanContext, type PlanOptions } from '../../../lib/ml/plan';
import type { ModelId, Plan } from '../../../lib/ml/types';
import { useTask } from '../../../workers/useTask';
import { choiceKey, effort, fitSeconds, fitsOf, noteTried, paramsOf, SHARED, thresholdOf, triedOn, usable, type Shared } from './choices';
import { MODELS } from './models';
import { useStale } from './Task';
import { noteCompared } from './seen';

/** The samples of the two groups, before any filter on taxa: the models choose taxa inside their training samples. */
export interface Base {
  ds: Dataset; proc: Processed; /** places in proc.samples */ samples: number[]; ids: string[]; y: number[];
  /** the field that keeps samples together, '' for none, and its value per sample */ block: string; blocks?: string[]; setBlock: (field: string) => void; blockFields: string[]; /** what was chosen other than the field that the page starts with, in words */ blockNote: string;
  /** what was left out, in words */ leftOut: string;
}

export interface Setup extends Shared { models: ModelId[]; scheme: Plan['scheme']; /** only in files of older versions, where the field was chosen here; now app/studyIdentity has it */ study: string; folds: number; repeats: number }
export const START: Setup = { ...SHARED, models: ['lasso', 'enet', 'ridge', 'forest'], scheme: 'kfold', study: '', folds: 5, repeats: 3 };
const known = (s: Setup) => usable(s) && s.models.every((id) => MODELS.some((m) => m.id === id)) && ['kfold', 'subject', 'study'].includes(s.scheme) && [s.folds, s.repeats].every((v) => Number.isInteger(v) && v > 0 && v <= 20);

/** `ids`: the models that are trained; a list that is not finished in another one does not matter. */
export const optionsOf = (s: Setup, ids: ModelId[] = s.models): Partial<EvaluateOptions> => ({
  prep: { norm: s.norm, minMax: s.minMax, minPrevalence: s.minPrevalence, top: s.top }, classWeight: s.classWeight, threshold: thresholdOf(s), calibration: s.calibration, tuneBy: s.tuneBy, params: paramsOf(s.params, ids).params, shuffles: s.shuffles, draws: s.draws, choose: ids.length > 1,
});
export const planOptions = (s: Setup, blocks?: string[], studies?: string[]): PlanOptions => ({ scheme: s.scheme, folds: s.folds, repeats: s.repeats, innerFolds: s.innerFolds, seed: s.seed, blocks, studies });

/** Every field that splits the samples can be mixed up with the groups, whether it is a study or not; the kind only chooses the words. */
export const batchesOf = (ds: Dataset, samples: string[], { fields, now }: StudyIdentity) => fields.map((f) => ({ field: f, kind: now?.field === f ? now.kind : kindByName(f), values: samples.map((s) => ds.metadata[s]?.[f] ?? '') }));

/** Plan, warnings and samples for these choices, without training anything. Without a known or confirmed study there is no plan for left-out studies. */
export function useChecked(ctx: Ctx, base: Base, setup: Setup, id: StudyIdentity) {
  const { ds, proc, y, ids, blocks, block } = base, byStudy = setup.scheme === 'study', study = id.now?.field ?? '', unit = id.now?.kind ?? 'study';
  return useMemo(() => {
    const at = ids.flatMap((s, i) => (byStudy && isMissing(ds.metadata[s]?.[study]) ? [] : [i])), take = <T,>(v: T[]) => at.map((i) => v[i]), own = take(ids), labels = take(y);
    const value = (f: string) => own.map((s) => ds.metadata[s]?.[f] ?? ''), kept = blocks && take(blocks);
    const plan = { ...planOptions(setup, kept, byStudy && study ? value(study) : undefined), ...(byStudy && { unit }) };
    const context: PlanContext = { blocks: kept, subjectField: block, batches: batchesOf(ds, own, id), repeats: repeatedSubjects(ds, own, ctx.st.groupField), features: proc.taxa.length, groups: [ctx.contrast.a, ctx.contrast.b] };
    return { at, samples: own, y: labels, blocks: kept, study, unit, options: plan, ...(byStudy && !study ? { plan: null, error: '', warnings: [] } : checkPlan(labels, plan, context)), lost: byStudy && !study ? 0 : ids.length - at.length };
  }, [base, setup.scheme, setup.folds, setup.repeats, setup.innerFolds, setup.seed, byStudy, id]);
}

/** The table for these samples: every taxon as measured, no filter. */
export const designOf = (base: Base, at: number[]) => ({ rows: at.map((i) => Float64Array.from(base.proc.rel, (r) => r[base.samples[i]])), names: base.proc.taxa, taxa: base.proc.taxa.length });

export function useComparison(ctx: Ctx, base: Base) {
  const [setup, set] = useKept<Setup>('compare models', START, known), change = (patch: Partial<Setup>) => set((s) => ({ ...s, ...patch }));
  const identity = useStudyIdentity(ctx.ds, ctx.st), split = setup.scheme === 'study' ? identity.key : '';
  const check = useChecked(ctx, base, setup, identity), models = MODELS.filter((m) => setup.models.includes(m.id)), ids = models.map((m) => m.id), options = optionsOf(setup, ids), { problem } = paramsOf(setup.params, ids);
  const key = JSON.stringify([ctx.analysisKey, check.samples, check.y, check.options, split, ids, options, problem]);
  const task = useTask('mlCompare', () => (check.plan && ids.length && !problem ? { design: designOf(base, check.at), y: check.y, samples: check.samples, plan: check.options, models: ids, options } : null), key, { auto: false, cache: true });
  useEffect(() => noteCompared(ctx, key, base.proc, split), [key, base.proc]);
  const stale = useStale(task, key), [, recount] = useState(0);
  useEffect(() => { if (task.data) { noteTried(ctx.ds.name, base.ids, choiceKey(setup, ids)); recount((n) => n + 1); } }, [task.data, key]);
  return { setup, change, identity, check, models, key, task, run: task.data, options, /** why the values of the parameters cannot be used */ problem, /** nothing stands in the way of a start */ ready: !!check.plan && !!ids.length && !problem,
    /** different choices whose results were seen for these samples in this visit */ tried: triedOn(ctx.ds.name, base.ids), /** the card about the metadata saw a result */ recount: () => recount((n) => n + 1), /** the choices changed since the last result */ stale };
}
// ---------- what a run costs ----------
/** Seconds to predict one sample with a shuffled taxon. */
const SCORING: Record<ModelId, number> = { lasso: 2e-6, enet: 2e-6, ridge: 2e-6, forest: 1.1e-4, svm_linear: 2e-6, svm_rbf: 3e-5, boosting: 5e-6 };
/** The number of fits of a run, and how long it may take. `taxa`: about how many pass the filter. */
export function workload(plan: Plan | null, models: ModelId[], taxa: number, { shuffles, innerFolds, params }: Pick<Setup, 'shuffles' | 'innerFolds' | 'params'>): { fits: number; text: string; heavy: boolean } {
  const splits = plan?.repeats.flat() ?? [], p = Math.max(1, taxa), chosen = paramsOf(params, models).params;
  let seconds = 0;
  for (const m of models) { const more = effort(m, chosen[m], innerFolds, p); for (const { train, test } of splits) seconds += fitSeconds(m, train.length, p) * more + SCORING[m] * shuffles * p * test.length; }
  return { fits: splits.length * models.reduce((n, m) => n + fitsOf(m, chosen[m], innerFolds), 0), heavy: seconds > 300,
    text: seconds < 30 ? 'less than a minute on most computers' : seconds < 300 ? 'probably a few minutes' : seconds < 1800 ? 'probably more than five minutes' : 'probably more than half an hour' };
}
/** The time of the three models with and without the metadata. `measured`: seconds of one training set with one inner fold (timeSources). The training sets
 * differ by a factor of two and more, so this is a range and never a promise. */
export function measuredText(measured: number, splits: number, model: ModelId, { innerFolds, params }: Pick<Setup, 'innerFolds' | 'params'>): string {
  const own = paramsOf(params, [model]).params?.[model], minutes = (measured * splits * fitsOf(model, own, innerFolds)) / fitsOf(model, own, 1) / 60, low = Math.floor(0.7 * minutes), high = Math.ceil(2.2 * minutes);
  return high <= 1 ? 'less than a minute on this computer' : low >= 60 ? 'more than an hour on this computer' : low < 1 ? `up to ${high} minutes on this computer` : `${low} to ${high} minutes on this computer`;
}
/** Taxa that pass the filter on all samples, close to what each training set keeps. Only for the estimate above. */
export const passingTaxa = (base: Base, setup: Pick<Setup, 'minMax' | 'minPrevalence' | 'top'>) => Math.min(setup.top || Infinity, base.proc.rel.filter((r) => {
  let most = 0, seen = 0;
  for (const i of base.samples) { if (r[i] > most) most = r[i]; if (r[i] > 0) seen++; }
  return most >= setup.minMax && seen / base.samples.length >= setup.minPrevalence;
}).length);

export type Comparison = ReturnType<typeof useComparison>;
