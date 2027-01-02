// Trains and judges models on one plan. Every model gets the same samples, the same outer splits and the same inner splits; the intervals
// and the differences come from the same resampled subjects. Test samples are used for two things only: their scores, and how much worse the
// scores get when a feature is shuffled among them.
import { aucDeLong, foldShift, prCurve, rocCurve, withinFolds } from '../methods/ml';
import { subProgress } from '../progress';
import { mulberry32 } from '../stats/stats';
import { applyPlatt, platt } from './calibrate';
import { METRICS, METRIC_NAME, confusion, difference, differences, estimate, estimateCalibration, interval, noEstimate, resamples, scorer, type CalibrationId, type Scored } from './metrics';
import { PARAMS, settingsOf, TUNE_BY } from './params';
import type { Chosen, Design, Difference, Estimate, Evaluation, FitContext, Fitted, FoldFit, Learner, MetricId, ModelId, ModelRun, Params, Plan, PrepOptions, Split, TuneBy } from './types';

export interface EvaluateOptions {
  prep: PrepOptions; classWeight: FitContext['classWeight'];
  /** subject of each sample, the same as in the plan */ blocks?: string[];
  /** 'half': class 1 from a probability of 0.5; 'balanced': the cut with the best balanced accuracy on the inner training scores; a number: that probability, chosen before the run */ threshold: 'half' | 'balanced' | number;
  /** 'auto': Platt scaling for votes and distances, and for every model with balanced class weights; 'platt': for every model; 'own': only for distances, which are
   * no probabilities at all, so the share of votes of a forest counts as its probability */ calibration: 'auto' | 'platt' | 'own';
  /** what the inner folds rank settings by */ tuneBy: TuneBy;
  /** shuffles of each feature among the outer test samples; 0: no permutation importance */ shuffles: number;
  /** resamples for the 95% intervals */ draws: number;
  /** values that the user fixed or listed for a search, per model; the rest is automatic */ params?: Partial<Record<ModelId, Params>>;
  /** also judge the rule "take the model that did best in the inner folds" */ choose?: boolean;
}
export const DEFAULT_OPTIONS: EvaluateOptions = { prep: { norm: 'log.std', minMax: 0.001, minPrevalence: 0, top: 0 }, classWeight: 'none', threshold: 'half', calibration: 'auto', tuneBy: 'auroc', shuffles: 0, draws: 1000 };

/** seed 1 gives the forest of the cross-study report, which starts at 123 */
const FIT_SEED = 122;
const at = <T,>(v: T[], places: number[]) => places.map((i) => v[i]);
export const shuffled = (places: number[], rng: () => number) => { const v = [...places]; for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; } return v; };
const auroc = (score: number[], y: number[]) => scorer(score, score.map(() => 0), y)().auroc;
/** let the page breathe, and a cancelled run stop, where there is no worker */
const pause = () => new Promise<void>((done) => { setTimeout(done, 0); });

/** The cut with the best balanced accuracy, halfway between two neighbouring probabilities; of equal cuts the one nearest to 0.5. */
export function bestCut(prob: number[], y: number[]): number {
  const known = prob.flatMap((p, i) => (Number.isFinite(p) ? [i] : [])), p = at(prob, known), t = at(y, known), values = [...new Set(p)].sort((a, b) => a - b);
  const cuts = [0.5, ...values.slice(1).map((v, k) => (v + values[k]) / 2)].sort((a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5) || a - b), score = scorer(p, p.map(() => 0), t);
  if (!Number.isFinite(score().auroc)) return 0.5;
  const P = t.filter((v) => v === 1).length, N = t.length - P, balanced = (c: number) => { let tp = 0, tn = 0; p.forEach((v, i) => { if (t[i]) tp += Number(v >= c); else tn += Number(v < c); }); return tp / P + tn / N; };
  let best = cuts[0], most = balanced(best);
  for (const c of cuts.slice(1)) { const b = balanced(c); if (b > most + 1e-12) { best = c; most = b; } }
  return best;
}

/** The probabilities of new samples and the cut that decides, both fitted on scores of left-out training samples. */
export function judge(f: Fitted, score: number[], yTrain: number[], { classWeight, threshold, calibration }: Pick<EvaluateOptions, 'classWeight' | 'threshold' | 'calibration'>) {
  if (score.some((v) => !Number.isFinite(v))) throw Error('The model gave a score that is not a number.');
  if (typeof threshold === 'number' && !(threshold > 0 && threshold < 1)) throw Error('The cut of the probability must lie between 0 and 1.');
  // a model that gives probabilities keeps them, unless the class weights have moved them away from the share of the classes
  const own = calibration === 'own' ? f.scale !== 'decision' : calibration === 'auto' && f.scale === 'probability' && classWeight === 'none', scale = own ? null : platt(f.innerScore, yTrain);
  if (!own && !scale) throw Error('Its scores could not be turned into probabilities: no scores of left-out training samples.');
  const cut = threshold === 'half' ? 0.5 : threshold === 'balanced' ? bestCut(scale ? applyPlatt(scale, f.innerScore) : f.innerScore, yTrain) : threshold, prob = scale ? applyPlatt(scale, score) : score;
  // 250 of 500 votes, added up in steps of 0.002, must count as a half
  return { prob, call: prob.map((p): 0 | 1 => (p >= cut - 1e-12 ? 1 : 0)), threshold: cut, calibrated: own ? 'model' as const : 'platt' as const, ...(scale ? { platt: scale } : {}) };
}

/** Fall of the AUROC of the test samples when one feature is shuffled among them, for the features of the fit. The same shuffles for all models. */
function permutationImportance(f: Fitted, rows: Float64Array[], y: number[], taxa: number, prep: PrepOptions, shuffles: number, seed: number): number[] | null {
  if (new Set(y).size < 2) return null;
  const base = f.score(rows), whole = auroc(base, y), rng = mulberry32(seed), orders = Array.from({ length: shuffles }, () => shuffled(rows.map((_, i) => i), rng));
  return f.columns.map((j, k) => {
    // a feature without weight changes nothing. With CLR every taxon is part of the scale of the others.
    if (f.weights?.[k] === 0 && (prep.norm === 'log.std' || j >= taxa)) return 0;
    // the score of a sample depends on that sample alone, so only those that get another value are scored again
    const moved = orders.map((o) => rows.flatMap((r, i) => (rows[o[i]][j] === r[j] ? [] : [i])));
    const score = f.score(moved.flatMap((m, q) => m.map((i) => { const r = Float64Array.from(rows[i]); r[j] = rows[orders[q][i]][j]; return r; })));
    let from = 0;
    return moved.reduce((s, m) => { if (!m.length) return s; const v = [...base]; m.forEach((i) => { v[i] = score[from++]; }); return s + whole - auroc(v, y); }, 0) / shuffles;
  });
}

/** What is compared: a model with the columns it may see. */
interface Arm { learner: Learner; design: Design }

async function runArm({ learner, design }: Arm, y: number[], plan: Plan, o: EvaluateOptions): Promise<ModelRun> {
  const n = y.length, empty = () => plan.repeats.map(() => new Array<number>(n).fill(NaN));
  const run: ModelRun = { id: learner.id, name: learner.name, scale: 'probability', score: empty(), prob: empty(), calibrated: 'model', call: plan.repeats.map(() => new Array<0 | 1>(n).fill(0)), folds: [], fitMs: 0, predictMs: 0, error: '' };
  const total = plan.repeats.flat().length;
  try {
    for (const [r, splits] of plan.repeats.entries()) for (const [s, split] of splits.entries()) {
      const k = run.folds.length, yTrain = at(y, split.train), test = at(design.rows, split.test);
      const started = performance.now();
      const f = subProgress(k / total, (k + (o.shuffles ? 0.6 : 1)) / total, () => learner.fit(at(design.rows, split.train), yTrain, design.taxa, {
        blocks: o.blocks && at(o.blocks, split.train), inner: split.inner, prep: o.prep, seed: FIT_SEED + plan.seed + r, classWeight: o.classWeight, params: o.params?.[learner.id], tuneBy: o.tuneBy,
      }));
      const fitted = performance.now(), score = f.score(test);
      run.fitMs += fitted - started; run.predictMs += performance.now() - fitted; run.scale = f.scale;
      const { prob, call, calibrated, ...judged } = judge(f, score, yTrain, o);
      run.calibrated = calibrated;
      split.test.forEach((i, q) => { run.score[r][i] = score[q]; run.prob[r][i] = prob[q]; run.call[r][i] = call[q]; });
      run.folds.push({
        repeat: r, split: s, features: f.columns.map((j) => design.names[j]), weights: f.weights, native: f.native, tuned: f.tuned, searched: f.searched, ...judged,
        permutation: o.shuffles ? permutationImportance(f, test, at(y, split.test), design.taxa, o.prep, o.shuffles, 1000 * plan.seed + k) : undefined,
        innerAuroc: innerMean(f.innerScore, yTrain, split, 'auroc'), ...(o.tuneBy === 'ap' ? { innerAp: innerMean(f.innerScore, yTrain, split, 'ap') } : {}),
      });
      await pause();
    }
    return run;
  } catch (e) {
    return { ...run, score: [], prob: [], call: [], folds: [], calibrated: 'none', error: (e as Error).message };
  }
}
/** Mean over the inner folds. A forest has out-of-bag votes instead; they are looked at in the same folds. */
function innerMean(inner: number[], y: number[], split: Split, by: TuneBy): number {
  const v = split.inner.map(({ test }) => { const known = test.filter((i) => Number.isFinite(inner[i])), s = at(inner, known); return scorer(s, s, at(y, known))()[by]; }).filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN;
}

function check(rows: Float64Array[], y: number[], plan: Plan, blocks?: string[]) {
  if (rows.length !== y.length || (blocks && blocks.length !== y.length)) throw Error('The table, the groups and the subjects do not have the same number of samples.');
  if (rows.some((r) => r.some((v) => !Number.isFinite(v)))) throw Error('The table has missing values. Samples without a value must be left out, and counted, before the samples are split.');
  for (const splits of plan.repeats) {
    const seen = new Uint8Array(y.length);
    for (const { train, test } of splits) { const own = new Set(train), people = blocks && new Set(train.map((i) => blocks[i].trim())); for (const i of test) { if (own.has(i) || people?.has(blocks![i].trim())) throw Error('A sample or a subject is in training and in test.'); seen[i]++; } }
    if (seen.some((v) => v !== 1)) throw Error('Each sample must be tested once in every repeat.');
  }
}

/** What an SVM says about its own fits, for `n` independent samples in the smaller group. */
export function svmRemarks(name: string, { id, folds }: Pick<ModelRun, 'id' | 'folds'>, n: number): string[] {
  const stopped = folds.filter((f) => f.tuned.converged === 0).length;
  return [
    ...(stopped ? [`${name} reached its largest number of steps in ${stopped} of ${folds.length} training ${folds.length === 1 ? 'set' : 'sets'}, so its border is not exact. A smaller C settles sooner.`] : []),
    ...(/^svm/.test(id) && n < 8 && folds.some((f) => (f.searched?.C?.length ?? 0) > 1) ? [`${name}: with ${n} independent samples in the smaller group several values of C do equally well, so which one is chosen is partly chance.`] : []),
  ];
}
/** Sentences about the run itself. */
function remarks(runs: { name: string; run: ModelRun }[], plan: Plan, y: number[], blocks?: string[]): string[] {
  const out: string[] = [], tests = plan.repeats.map((splits) => splits.map((s) => s.test)), least = Math.min(...[0, 1].map((g) => new Set(y.flatMap((v, i) => (v === g ? [blocks ? blocks[i].trim() : i] : []))).size));
  for (const { name, run } of runs) {
    if (run.error) { out.push(`${name} could not be fitted and is left out: ${run.error}`); continue; }
    const same = run.folds.filter((f) => f.weights?.every((w) => w === 0)).length;
    out.push(...svmRemarks(name, run, least));
    if (same) out.push(`${name} used no feature in ${same} of ${run.folds.length} training sets: it found nothing that helps there, and gives every test sample the same probability.${plan.scheme === 'subject' ? ' With one subject left out at a time this alone pulls the AUROC far below 0.5; it does not mean that the prediction is reversed.' : ''}`);
  }
  const penalised = plan.scheme === 'kfold' ? runs.filter(({ run }) => !run.error && run.folds.every((f) => 'lambda' in f.tuned)) : [];
  const shift = foldShift(penalised.map(({ name, run }) => ({ name, pooled: run.prob.reduce((s, p) => s + auroc(p, y), 0) / run.prob.length, within: withinFolds(run.prob, y, tests) })));
  if (shift) out.push(shift);
  if (runs.some(({ run }) => run.folds.some((f) => f.permutation === null)) && tests.flat().some((t) => new Set(at(y, t)).size < 2)) out.push('Permutation importance has no value in test sets with one group.');
  return out;
}

/** All models on the same table. A model that fails is reported and does not stop the others. */
export async function evaluate(design: Design, y: number[], samples: string[], plan: Plan, models: Learner[], options: Partial<EvaluateOptions> = {}): Promise<Evaluation> {
  const o = { ...DEFAULT_OPTIONS, ...options };
  check(design.rows, y, plan, o.blocks);
  const runs: ModelRun[] = [];
  for (const [k, learner] of models.entries()) runs.push(await subProgress(k / models.length, (k + 1) / models.length, () => runArm({ learner, design }, y, plan, o)));
  const draws = resamples(y, o.blocks, o.draws, plan.seed), ok = runs.filter((r) => !r.error), scored = new Map(ok.map((r) => [r.id, estimate(r.prob, r.call, y, draws)]));
  return {
    samples, y, plan, prep: o.prep, features: design.names, taxa: design.taxa, runs,
    metrics: Object.fromEntries(runs.map((r) => [r.id, scored.get(r.id)?.metrics ?? nothing()])), differences: differences([...scored]),
    warnings: remarks(runs.map((run) => ({ name: run.name, run })), plan, y, o.blocks),
    ...(o.choose && ok.length > 1 ? { chosen: chooseInside(ok, y, plan, draws, scored, o.tuneBy) } : {}),
  };
}
const nothing = () => Object.fromEntries(METRICS.map((m) => [m, noEstimate()])) as Record<MetricId, Estimate>;

/** The inner folds have judged every model already, so the choice costs no further fit. What they say about a model is a little too good, because its
 * settings were chosen on the same folds; that can lead to a worse choice, but not to a better-looking result: the outer samples took no part. */
function chooseInside(runs: ModelRun[], y: number[], plan: Plan, w: ArrayLike<number>[], scored: Map<ModelId, Scored>, by: TuneBy): Chosen {
  const prob = plan.repeats.map(() => new Array<number>(y.length).fill(NaN)), call = plan.repeats.map(() => new Array<0 | 1>(y.length).fill(0));
  let k = 0;
  const picks = plan.repeats.flatMap((splits, repeat) => splits.map(({ test }, split) => {
    const value = (r: ModelRun) => (by === 'ap' ? r.folds[k].innerAp : r.folds[k].innerAuroc) ?? NaN, best = runs.reduce((a, b) => (value(b) > value(a) + 1e-12 || Number.isNaN(value(a)) ? b : a));
    for (const i of test) { prob[repeat][i] = best.prob[repeat][i]; call[repeat][i] = best.call[repeat][i]; }
    const pick = { repeat, split, id: best.id, inner: Object.fromEntries(runs.map((r) => [r.id, value(r)])) };
    k++;
    return pick;
  }));
  const own = estimate(prob, call, y, w);
  return { picks, prob, call, metrics: own.metrics, differences: [...scored].flatMap(([id, s]) => difference('chosen', id, own, s)) };
}

// ---------- does the microbiome add to the metadata? ----------
export type Source = 'metadata' | 'microbiome' | 'both';
export const SOURCES: Record<Source, string> = { metadata: 'Metadata only', microbiome: 'Microbiome only', both: 'Microbiome and metadata' };
export interface SourceRun { source: Source; name: string; run: ModelRun; metrics: Record<MetricId, Estimate>; /** see metrics.ts: 0 and 1 are right */ calibration: Record<CalibrationId, Estimate> }
export interface MetadataAnswer {
  samples: string[]; y: number[]; plan: Plan; prep: PrepOptions; /** taxa and metadata columns */ features: string[]; taxa: number;
  sources: SourceRun[];
  /** both − metadata (what the microbiome adds), both − microbiome, microbiome − metadata; a and b are sources */ differences: Difference[];
  calibrationDifferences: { a: Source; b: Source; metric: CalibrationId; value: number; ci: [number, number] }[];
  warnings: string[];
}
const columnsFor = (source: Source, taxa: number) => (r: Float64Array) => (source === 'both' ? r : source === 'metadata' ? r.slice(taxa) : r.slice(0, taxa));
/** Seconds that one training set takes for the three models of compareSources together, with one inner fold instead of all. They are fitted and timed, on a few
 * training sets and for about five seconds: fields that overlap, such as country and study, can make the same number of fits take fifty times longer. */
export async function timeSources(design: Design, y: number[], plan: Plan, learner: Learner, options: Partial<EvaluateOptions> = {}): Promise<number> {
  const o = { ...DEFAULT_OPTIONS, ...options }, splits = plan.repeats.flat(), started = performance.now();
  let n = 0;
  while (n < Math.min(splits.length, 5) && (!n || performance.now() - started < 5000)) {
    const split = splits[n++], yTrain = at(y, split.train), inner = split.inner.find((f) => [f.train, f.test].every((part) => new Set(at(yTrain, part)).size === 2));
    for (const source of Object.keys(SOURCES) as Source[]) learner.fit(at(design.rows, split.train).map(columnsFor(source, design.taxa)), yTrain, source === 'metadata' ? 0 : design.taxa, {
      blocks: o.blocks && at(o.blocks, split.train), inner: inner ? [inner] : split.inner, prep: o.prep, seed: FIT_SEED + plan.seed, classWeight: o.classWeight, params: o.params?.[learner.id], tuneBy: o.tuneBy,
    });
    await pause();
  }
  return (performance.now() - started) / 1000 / n;
}

/** The same classifier three times, on the same samples and splits: with the metadata columns, with the taxa, with both. */
export async function compareSources(design: Design, y: number[], samples: string[], plan: Plan, learner: Learner, options: Partial<EvaluateOptions> = {}): Promise<MetadataAnswer> {
  const o = { ...DEFAULT_OPTIONS, ...options }, { rows, names, taxa } = design;
  if (!taxa || names.length === taxa) throw Error('This comparison needs taxa and at least one metadata field.');
  check(rows, y, plan, o.blocks);
  const part: Record<Source, Design> = { metadata: { rows: rows.map((r) => r.slice(taxa)), names: names.slice(taxa), taxa: 0 }, microbiome: { rows: rows.map((r) => r.slice(0, taxa)), names: names.slice(0, taxa), taxa }, both: design };
  const draws = resamples(y, o.blocks, o.draws, plan.seed), sources: SourceRun[] = [], kept = new Map<Source, { s: Scored; c: ReturnType<typeof estimateCalibration> }>();
  for (const [k, source] of (['metadata', 'microbiome', 'both'] as const).entries()) {
    const run = await subProgress([0, 0.1, 0.5][k], [0.1, 0.5, 1][k], () => runArm({ learner, design: part[source] }, y, plan, o));
    if (!run.error) kept.set(source, { s: estimate(run.prob, run.call, y, draws), c: estimateCalibration(run.prob, y, draws) });
    const own = kept.get(source);
    sources.push({ source, name: SOURCES[source], run, metrics: own?.s.metrics ?? nothing(), calibration: own?.c.value ?? { intercept: noEstimate(), slope: noEstimate() } });
  }
  const pairs = ([['both', 'metadata'], ['both', 'microbiome'], ['microbiome', 'metadata']] as [Source, Source][]).filter(([a, b]) => kept.has(a) && kept.has(b));
  return {
    samples, y, plan, prep: o.prep, features: names, taxa, sources,
    differences: pairs.flatMap(([a, b]) => difference(a, b, kept.get(a)!.s, kept.get(b)!.s)),
    calibrationDifferences: pairs.flatMap(([a, b]) => (['intercept', 'slope'] as const).map((metric) => {
      const x = kept.get(a)!.c, z = kept.get(b)!.c, value = x.value[metric].value - z.value[metric].value;
      return { a, b, metric, value, ci: Number.isFinite(value) ? interval(x.draws[metric].map((v, i) => v - z.draws[metric][i])) : [NaN, NaN] as [number, number] };
    })),
    warnings: remarks(sources, plan, y, o.blocks),
  };
}

// ---------- for the record ----------
export interface Table { head: string[]; rows: (string | number)[][] }
const num = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? 'not defined' : v);
const splitName = (p: Plan, r: number, s: number) => p.repeats[r][s].name ?? `fold ${s + 1}`;
/** Everything behind the numbers of a run, as tables. `groups`: [reference, compared]. */
export function runTables(samples: string[], y: number[], plan: Plan, groups: [string, string], runs: { name: string; run: ModelRun; metrics: Record<MetricId, Estimate> }[], diffs: Difference[], nameOf: (id: string) => string) {
  const ok = runs.filter((r) => !r.run.error), every = (of: (x: (typeof ok)[number], r: number) => (string | number)[][]) => ok.flatMap((x) => plan.repeats.flatMap((_, r) => of(x, r).map((row) => [x.name, r + 1, ...row])));
  return {
    models: { head: ['model', 'metric', 'mean over repeats', '95% interval from', '95% interval to', 'lowest repeat', 'highest repeat', 'seconds to fit', 'seconds to predict', 'note'], rows: runs.flatMap((x) => (x.run.error ? [[x.name, 'none', ...new Array<string>(7).fill('not defined'), x.run.error]] : METRICS.map((m) => { const e = x.metrics[m]; return [x.name, METRIC_NAME[m], num(e.value), num(e.ci[0]), num(e.ci[1]), num(Math.min(...e.repeats)), num(Math.max(...e.repeats)), x.run.fitMs / 1000, x.run.predictMs / 1000, x.run.calibrated === 'platt' ? 'probabilities by Platt scaling' : 'probabilities of the model']; }))) },
    differences: { head: ['model', 'minus', 'metric', 'difference', '95% interval from', '95% interval to'], rows: diffs.map((d) => [nameOf(d.a), nameOf(d.b), METRIC_NAME[d.metric], num(d.value), num(d.ci[0]), num(d.ci[1])]) },
    predictions: { head: ['model', 'repeat', 'sample', 'group', 'left out with', 'score', `probability of ${groups[1]}`, 'predicted group'], rows: every(({ run }, r) => plan.repeats[r].flatMap(({ test }, s) => test.map((i) => [samples[i], groups[y[i]], splitName(plan, r, s), run.score[r][i], run.prob[r][i], groups[run.call[r][i]]]))) },
    confusion: { head: ['model', 'repeat', `${groups[1]} called ${groups[1]}`, `${groups[1]} called ${groups[0]}`, `${groups[0]} called ${groups[0]}`, `${groups[0]} called ${groups[1]}`], rows: every(({ run }, r) => { const c = confusion(run.call[r], y); return [[c.tp, c.fn, c.tn, c.fp]]; }) },
    roc: { head: ['model', 'repeat', 'false positive rate', 'sensitivity'], rows: every(({ run }, r) => rocCurve(run.prob[r], y)) },
    precisionRecall: { head: ['model', 'repeat', 'recall', 'precision'], rows: every(({ run }, r) => prCurve(run.prob[r], y).pts) },
    settings: { head: ['model', 'repeat', 'left out', 'setting', 'value', 'values searched'], rows: ok.flatMap(({ name, run }) => run.folds.flatMap((f) => [...Object.entries(f.tuned), ['threshold', f.threshold], ['mean AUROC of the inner folds', f.innerAuroc], ...(f.innerAp === undefined ? [] : [['mean average precision of the inner folds', f.innerAp]]), ...(f.platt ? [['Platt slope', f.platt.slope], ['Platt shift', f.platt.shift]] : [])].map(([k, v]) => [name, f.repeat + 1, splitName(plan, f.repeat, f.split), k as string, num(v as number), f.searched?.[k as string]?.join(', ') ?? 'not searched']))) },
    features: { head: ['model', 'repeat', 'left out', 'feature', 'weight (standardised)', 'impurity importance', 'fall of AUROC when shuffled'], rows: ok.flatMap(({ name, run }) => run.folds.flatMap((f) => f.features.map((g, k) => [name, f.repeat + 1, splitName(plan, f.repeat, f.split), g, f.weights ? f.weights[k] : 'none', f.native ? f.native[k] : 'none', f.permutation ? f.permutation[k] : f.permutation === null ? 'not defined' : 'not asked for']))) },
    splits: { head: ['repeat', 'left out', 'sample', 'group'], rows: plan.repeats.flatMap((splits, r) => splits.flatMap(({ test }, s) => test.map((i) => [r + 1, splitName(plan, r, s), samples[i], groups[y[i]]]))) },
  } satisfies Record<string, Table>;
}
export const evaluationTables = (e: Evaluation, groups: [string, string]) => { const name = new Map<string, string>([...e.runs.map((r) => [r.id, r.name] as const), ['chosen', 'Chosen in the training folds']]); return runTables(e.samples, e.y, e.plan, groups, e.runs.map((run) => ({ name: run.name, run, metrics: e.metrics[run.id] })), [...e.differences, ...(e.chosen?.differences ?? [])], (id) => name.get(id) ?? id); };
export const metadataTables = (m: MetadataAnswer, groups: [string, string]) => runTables(m.samples, m.y, m.plan, groups, m.sources, m.differences, (id) => SOURCES[id as Source]);

/** What another person needs to do the same again, without the abundances. With `runs`, also the values that each training set chose. */
export function manifest(e: Pick<Evaluation, 'samples' | 'plan' | 'prep' | 'features' | 'taxa'> & { runs?: ModelRun[] }, models: Learner[], o: Partial<EvaluateOptions>, more: {
  software: string; groups: [string, string]; /** e.g. fields, filters, samples left out and why */ selection: Record<string, unknown>; subjectField?: string; studyField?: string;
  /** how many different choices of parameters were evaluated on these samples before and with this run */ evaluations?: number;
}) {
  const { prep, classWeight, threshold, calibration, tuneBy, shuffles, draws, params, choose } = { ...DEFAULT_OPTIONS, ...o };
  const choice = (v?: number[]) => (!v ? 'automatic' : v.length > 1 ? { searched: v } : { fixed: v[0] });
  return {
    software: more.software, use: 'Research and exploratory use. Not a validated clinical diagnostic system.', groups: { reference: more.groups[0], compared: more.groups[1] }, selection: more.selection,
    validation: { scheme: e.plan.unit ?? e.plan.scheme, folds: e.plan.folds, repeats: e.plan.repeats.length, seed: e.plan.seed, keptTogether: more.subjectField ?? '', studies: more.studyField ?? '' },
    preparation: { ...prep, note: 'Every filter, scale, setting, probability and threshold was fitted on training samples alone.' },
    models: models.map((m) => {
      const own = params?.[m.id], folds = e.runs?.find((r) => r.id === m.id)?.folds;
      return { id: m.id, name: m.name, parameters: Object.fromEntries(PARAMS[m.id].map((p) => [p.id, choice(own?.[p.id])])), search: m.search(own), settingsCompared: settingsOf(m.id, own), ...(folds && { chosen: folds.map((f) => ({ repeat: f.repeat + 1, leftOut: splitName(e.plan, f.repeat, f.split), ...f.tuned })) }) };
    }),
    settingsChosenBy: `${TUNE_BY[tuneBy]} of the inner folds`, ...(more.evaluations ? { choicesOfParametersEvaluatedOnTheseSamples: more.evaluations } : {}),
    classWeight, threshold, calibration, permutationShuffles: shuffles, intervals: { resamples: draws, unit: more.subjectField ? 'subjects within groups' : 'samples within groups' }, chosenInTrainingFolds: !!choose,
    samples: e.samples, taxa: e.features.slice(0, e.taxa), metadataColumns: e.features.slice(e.taxa),
    splits: e.plan.repeats.map((splits) => splits.map((s) => ({ name: s.name ?? null, test: at(e.samples, s.test), inner: s.inner.map((f) => at(at(e.samples, s.train), f.test)) }))),
  };
}
