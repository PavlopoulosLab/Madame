// The contract that every classifier of MADAME follows, so that models can be compared: all of them get the same samples, the same
// outer folds and the same inner folds, and nothing of a test sample enters a fit. Two classes: 1 is the compared group, 0 the reference.
import type { SplitKind } from '../core/studyIdentity';
import type { Norm } from '../methods/ml';

export type ModelId = 'lasso' | 'enet' | 'ridge' | 'forest' | 'svm_linear' | 'svm_rbf' | 'boosting';

/** A table for prediction: samples × columns. The first `taxa` columns are relative abundances as measured (0 is a real zero);
 * the others are metadata, already numbers (a category is one 0/1 column per level beside the first). */
export interface Design { rows: Float64Array[]; names: string[]; taxa: number }

export interface PrepOptions {
  /** how abundances enter models that need a scale; trees split the abundances themselves */ norm: Norm;
  /** keep taxa with at least this share (0.001) in one training sample: the screen of the existing classifier */ minMax: number;
  /** keep taxa found in at least this share of the training samples (0: no such filter) */ minPrevalence: number;
  /** keep only the n taxa that separate the training classes best (Wilcoxon), chosen again in every training set; 0: all */ top: number;
}

/** Values of a model's parameters by id. Missing: automatic, the default of MADAME. One value: fixed. Several: the inner folds choose. */
export type Params = Record<string, number[]>;
/** What a page needs to offer a parameter; the tables are in params.ts. */
export interface ParamInfo {
  id: string; label: string; /** what it does and what a larger value means */ what: string; /** what happens without a choice, in words */ auto: string;
  /** sensible values for a search or to pick one from */ suggest: number[]; min: number; max: number; /** whole numbers only */ integer?: boolean; /** values are spaced by factors */ log?: boolean;
  /** takes one value and cannot be searched */ single?: boolean; /** parameters that cannot be set at the same time */ not?: string[];
}
/** What the inner folds rank the settings by: AUROC or average precision. */
export type TuneBy = 'auroc' | 'ap';

/** Places within the training samples. Made once per outer training set and given to every model. */
export interface Inner { train: number[]; test: number[] }

export interface FitContext {
  /** sample IDs of subjects that stay together; the inner folds respect them already, bootstraps must too */ blocks?: string[];
  inner: Inner[]; prep: PrepOptions; seed: number;
  /** 'balanced': each class has the same total weight in training */ classWeight: 'none' | 'balanced';
  /** choices of the user; a model stops with a message when they do not fit it */ params?: Params; /** AUROC without a choice */ tuneBy?: TuneBy;
}

export interface Fitted {
  /** Higher means more like class 1. For one fitted model, scores can be ranked and compared with each other. */
  score(rows: Float64Array[]): number[];
  /** what a score is: a probability of the model (logistic, boosting), a share of votes (forest), or a distance without a scale (SVM) */
  scale: 'probability' | 'votes' | 'decision';
  /** scores of the training samples by models of the inner folds (or out-of-bag votes) at the chosen settings; NaN where there is none.
   * Thresholds and calibration are fitted on these, never on test samples. */
  innerScore: number[];
  /** places (columns of Design) that the preparation kept */ columns: number[];
  /** signed weight of each column of `columns` on the standardised scale, for linear models only */ weights?: number[];
  /** the importance that the model itself reports (impurity), for trees only; not comparable between models */ native?: number[];
  /** chosen settings, for the record */ tuned: Record<string, number>;
  /** the values that the inner folds compared, per parameter that was searched; some are relative to the training samples, so they can differ between training sets */ searched: Params;
  /** number of settings that were tried */ tried: number;
}

export interface Learner {
  id: ModelId; name: string;
  /** selects features by itself (a weight can be exactly zero) */ sparse: boolean;
  fit(rows: Float64Array[], y: number[], taxa: number, context: FitContext): Fitted;
  params: ParamInfo[];
  /** what is searched and what is fixed with these choices, in words, for the methods text */ search(params?: Params): string;
}

/** One outer split: places within the samples. `inner` are places within `train`. */
export interface Split { train: number[]; test: number[]; inner: Inner[]; /** the study or subject left out, where there is one */ name?: string }
export interface Plan {
  scheme: 'kfold' | 'subject' | 'study'; folds: number; seed: number; /** with the scheme 'study': what is left out, where these are no studies. Only the words depend on it */ unit?: SplitKind;
  /** one list of splits per repeat; within a repeat every sample is tested once */ repeats: Split[][];
}

// ---------- what an evaluation gives back ----------
/** One fitted model of one outer split. */
export interface FoldFit {
  repeat: number; split: number;
  /** names of the columns that entered the fit */ features: string[];
  /** signed standardised weight per feature (linear models) */ weights?: number[];
  /** fall of the AUROC of the outer test samples when a feature is shuffled there, per feature; null where a test fold has one class */ permutation?: number[] | null;
  native?: number[]; tuned: Record<string, number>; searched?: Params; /** cut of `prob` that decides the class */ threshold: number;
  /** mean AUROC over the inner folds at the chosen settings; NaN without inner scores */ innerAuroc?: number; /** the same for the average precision, when the settings were chosen by it */ innerAp?: number;
  /** probability = 1 / (1 + exp(−(slope × score + shift))), where Platt scaling was used */ platt?: { slope: number; shift: number };
}
export interface ModelRun {
  id: ModelId; name: string; scale: Fitted['scale'];
  /** repeat × sample: the score while the sample was left out. Decision scores of different folds have no common scale: only `prob` may be pooled. */ score: number[][];
  /** repeat × sample: probability of class 1. 'model': given by the model (for a forest: its share of votes); 'platt': fitted on inner training scores. Empty when there is none. */ prob: number[][];
  calibrated: 'model' | 'platt' | 'none';
  /** repeat × sample: class at the threshold of its fold */ call: (0 | 1)[][];
  folds: FoldFit[]; fitMs: number; predictMs: number;
  /** why the model could not be fitted; then the rest is empty */ error: string;
}
export type MetricId = 'auroc' | 'ap' | 'sensitivity' | 'specificity' | 'accuracy' | 'balanced' | 'precision' | 'f1' | 'mcc' | 'brier';
/** value: mean over the repeats; ci: 95% percentile interval from resampling whole subjects within the classes; repeats: value of each repeat. NaN where it is not defined. */
export interface Estimate { value: number; ci: [number, number]; repeats: number[] }
export interface Difference { a: ModelId | string; b: ModelId | string; metric: MetricId; value: number; ci: [number, number] }
export interface Evaluation {
  samples: string[]; y: number[]; plan: Plan; prep: PrepOptions; features: string[]; taxa: number;
  runs: ModelRun[]; metrics: Record<string, Record<MetricId, Estimate>>;
  /** every pair of models, from the same resampled subjects */ differences: Difference[];
  warnings: string[];
  /** only when it was asked for and at least two models could be fitted */ chosen?: Chosen;
}
/** The rule "take the model that did best in the inner folds", followed anew in every training set and judged on the outer test samples.
 * Its metrics are those of the whole procedure, the choice included. The best row of a comparison table has no such value. */
export interface Chosen {
  picks: { repeat: number; split: number; id: ModelId; /** mean over the inner folds per model, at its chosen settings: AUROC, or average precision when the settings were chosen by it */ inner: Partial<Record<ModelId, number>> }[];
  prob: number[][]; call: (0 | 1)[][]; metrics: Record<MetricId, Estimate>; /** this rule minus each model */ differences: Difference[];
}
/** What the folds say about one feature in one model. Ranks: 1 is the most important; only ranks are compared between models. */
export interface FeatureStability {
  feature: string; /** share of the fitted models that used it: a non-zero weight (sparse), passed the screen (others) */ selected: number;
  medianRank: number; rankQ1: number; rankQ3: number; median: number;
  /** share of non-zero weights with the more frequent sign; NaN for models without a sign */ direction: number; sign: -1 | 0 | 1;
  /** share of the fitted models that had it among their N most important features. Unlike `selected` it says something for every kind of model. */ inTop: number;
}
