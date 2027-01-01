// The parameters of every model in one place: what they mean, what happens without a choice, which values are searched, and the words
// for the methods text. No training code in here, so a page can show it without loading the learners.
// A parameter that is missing is automatic; one value is fixed; several values are searched in the inner folds of every training set.
import type { ModelId, ModelRun, ParamInfo, Params, TuneBy } from './types';

/** Settings of one model in one search, at most. */
export const MOST_SETTINGS = 200;
/** What every model gets by default, at most. A model with more settings has a larger budget than the others, which favours it. */
export const USUAL_SETTINGS = 30;

export const PENALTIES = 30;
export const ENET_ALPHA = 0.5;
export const TREES = 500;
/** From simple to complex. Linear: 9 values of C up to the usual 1; the solver needs many times longer above it. Radial: 6 values of C
 * times 5 of gamma around 1/(features × variance), scikit-learn's default. */
export const LINEAR_C = Array.from({ length: 9 }, (_, k) => Number((10 ** (-4 + k / 2)).toPrecision(3)));
export const RADIAL_C = [0.1, 0.3, 1, 3, 10, 30], RADIAL_GAMMA = [1 / 16, 1 / 4, 1, 4, 16];
export const DEPTHS = [1, 2, 3], ROUNDS = [10, 20, 30, 50, 75, 100, 150, 200, 250, 300], MORE_ROUNDS = [400, 500, 750, 1000, 1500, 2000];
export const BOOST = { rate: 0.1, minLeaf: 5, rowShare: 0.8, columnShare: 0.5, l2: 1 };
/** A boosted tree gets at least this many features, or all of a smaller table: with two features, half of them could never show how they act together. */
export const FEW_FEATURES = 10;

const or = (v: (string | number)[]) => v.join(', ').replace(/, ([^,]+)$/, ' or $1');
const lambda: ParamInfo = { id: 'lambda', label: 'Penalty (lambda)', what: 'How strongly the weights of the taxa are pulled towards zero. Larger values give smaller weights and a simpler model.', auto: `${PENALTIES} values from strong to weak, set by the training samples`, suggest: [0.001, 0.003, 0.01, 0.03, 0.1, 0.3], min: 1e-6, max: 1e4, log: true, not: ['penalties'] };
const penalties: ParamInfo = { id: 'penalties', label: 'Number of penalties', what: 'How many penalties are tried between the strongest and the weakest. More values make finer steps and take longer.', auto: `${PENALTIES}`, suggest: [50], min: 5, max: MOST_SETTINGS, integer: true, single: true, not: ['lambda'] };
const C: ParamInfo = { id: 'C', label: 'Cost (C)', what: 'The price of a training sample on the wrong side of the border. Larger values follow the training samples more closely.', auto: '', suggest: [], min: 1e-5, max: 1e4, log: true };

export const PARAMS: Record<ModelId, ParamInfo[]> = {
  lasso: [lambda, penalties],
  enet: [{ id: 'alpha', label: 'Mix of LASSO and ridge (alpha)', what: 'Near 1 the model keeps few taxa, as the LASSO does; near 0 it keeps nearly all with small weights, as ridge does.', auto: `${ENET_ALPHA}, no search`, suggest: [0.1, 0.25, 0.5, 0.75, 0.9], min: 0.01, max: 0.99 }, lambda, penalties],
  ridge: [{ ...lambda, suggest: [0.01, 0.03, 0.1, 0.3, 1, 3, 10] }, penalties],
  forest: [
    { id: 'trees', label: 'Number of trees', what: 'How many trees vote. More trees make the votes steadier and take longer; they do not overfit.', auto: `${TREES}, no search`, suggest: [200, 500, 1000], min: 10, max: 5000, integer: true },
    { id: 'mtry', label: 'Taxa tried per split', what: 'How many randomly drawn taxa compete at each split. Larger values make the trees more alike and favour the strongest taxa.', auto: 'the square root of the number of taxa, no search', suggest: [5, 10, 20, 40], min: 1, max: 10000, integer: true },
    { id: 'minLeaf', label: 'Stop splitting at (samples)', what: 'A group of training samples of this size or smaller is not split any further. Larger values give smaller trees and smoother votes.', auto: '1, no search', suggest: [1, 3, 5, 10], min: 1, max: 500, integer: true },
  ],
  svm_linear: [{ ...C, auto: `${LINEAR_C.length} values from ${LINEAR_C[0]} to ${LINEAR_C[LINEAR_C.length - 1]}`, suggest: [0.001, 0.01, 0.1, 1, 10] }],
  svm_rbf: [
    { ...C, auto: `${RADIAL_C.length} values from ${RADIAL_C[0]} to ${RADIAL_C[RADIAL_C.length - 1]}`, suggest: [0.1, 1, 10, 100] },
    { id: 'gammaScale', label: 'Curvature (gamma), relative', what: 'How curved the border may be, as a multiple of 1/(number of taxa × variance), the usual value. Larger values let single samples bend the border.', auto: '1/16, 1/4, 1, 4 and 16', suggest: [0.1, 0.3, 1, 3, 10], min: 1e-4, max: 1e4, log: true, not: ['gamma'] },
    { id: 'gamma', label: 'Curvature (gamma), absolute', what: 'The same as a plain number, for comparison with another program. Its effect depends on the number of taxa.', auto: 'the relative values are used', suggest: [0.001, 0.003, 0.01, 0.03], min: 1e-8, max: 1e3, log: true, not: ['gammaScale'] },
  ],
  boosting: [
    { id: 'maxRounds', label: 'Largest number of trees', what: 'The inner folds stop adding trees where the prediction is best, at this number at the latest. Larger values take longer.', auto: `${ROUNDS[ROUNDS.length - 1]}`, suggest: [500], min: 10, max: 2000, integer: true, single: true, not: ['rounds'] },
    { id: 'rounds', label: 'Number of trees', what: 'How many small trees are added. One fixed number switches early stopping off. More trees follow the training samples more closely.', auto: `early stopping at one of ${ROUNDS.length} numbers from ${ROUNDS[0]} to ${ROUNDS[ROUNDS.length - 1]}`, suggest: [50, 100, 200, 400], min: 1, max: 2000, integer: true, not: ['maxRounds'] },
    { id: 'rate', label: 'Learning rate', what: 'How much of each tree is added. Smaller values learn in smaller steps and need more trees.', auto: `${BOOST.rate}, no search`, suggest: [0.03, 0.1, 0.3], min: 0.001, max: 1, log: true },
    { id: 'depth', label: 'Levels of splits', what: 'How many questions in a row a tree may ask. One level looks at single taxa; more levels find combinations.', auto: or(DEPTHS), suggest: [1, 2, 3, 4], min: 1, max: 8, integer: true },
    { id: 'minLeaf', label: 'Smallest leaf', what: 'A split must leave at least this many training samples on each side. Larger values give more careful trees.', auto: `${BOOST.minLeaf}, no search`, suggest: [2, 5, 10, 20], min: 1, max: 500, integer: true },
    { id: 'rowShare', label: 'Share of samples per tree', what: 'Each tree sees a random part of the training samples. Smaller parts make the trees differ more; 1 means all samples.', auto: `${BOOST.rowShare}, no search`, suggest: [0.5, 0.8, 1], min: 0.1, max: 1 },
    { id: 'columnShare', label: 'Share of taxa per tree', what: `Each tree sees a random part of the taxa, but never fewer than ${FEW_FEATURES}. Smaller parts give weaker taxa a chance; 1 means all taxa.`, auto: `${BOOST.columnShare}, no search`, suggest: [0.3, 0.5, 1], min: 0.01, max: 1 },
    { id: 'l2', label: 'L2 penalty', what: 'Pulls the value of each leaf towards zero, most in small leaves. Larger values give more careful steps.', auto: `${BOOST.l2}, no search`, suggest: [0.1, 1, 10], min: 0, max: 1000 },
  ],
};
/** Parameters that have several values without a choice. */
const SEARCHED: Record<string, number> = { depth: DEPTHS.length, gammaScale: RADIAL_GAMMA.length };

export const isChanged = (params?: Params) => !!params && Object.keys(params).length > 0;

/** The values of one parameter in increasing order and without repeats, or what it is without a choice. */
export const valuesOf = (params: Params | undefined, id: string, otherwise: number[]): number[] => (params?.[id] ? [...new Set(params[id])].sort((a, b) => a - b) : otherwise);
/** The numbers of boosted trees at which early stopping may end. */
export const stopsOf = (params?: Params): number[] => {
  const most = params?.maxRounds?.[0];
  return valuesOf(params, 'rounds', most === undefined ? ROUNDS : [...new Set([...ROUNDS, ...MORE_ROUNDS].filter((r) => r < most).concat(most))]);
};
/** Every combination of the values of several parameters; the last one changes fastest. */
export const combine = (lists: number[][]): number[][] => lists.reduce<number[][]>((all, v) => all.flatMap((a) => v.map((x) => [...a, x])), [[]]);

/** How many settings the inner folds compare: 1 means that nothing is searched. */
export function settingsOf(id: ModelId, params?: Params): number {
  const count = (p: string): number => {
    if (params?.[p] && p !== 'penalties' && p !== 'maxRounds') return new Set(params[p]).size;
    if (p === 'lambda') return params?.penalties?.[0] ?? PENALTIES;
    if (p === 'C') return (id === 'svm_rbf' ? RADIAL_C : LINEAR_C).length;
    if (p === 'rounds') return stopsOf(params).length;
    return p === 'gammaScale' && params?.gamma ? 1 : SEARCHED[p] ?? 1;
  };
  return PARAMS[id].reduce((n, p) => n * count(p.id), 1);
}

const number = (v: number) => String(+v.toPrecision(6));
/** Why these values cannot be used, in a sentence that names the parameter; '' when they can. */
export function checkParams(id: ModelId, params?: Params): string {
  for (const [key, values] of Object.entries(params ?? {})) {
    const p = PARAMS[id].find((x) => x.id === key);
    if (!p) return `This model has no parameter called ${key}.`;
    if (!values.length) return `${p.label}: enter at least one number, or go back to automatic.`;
    for (const v of values) {
      if (!Number.isFinite(v)) return `${p.label}: every value must be a number.`;
      if (v < p.min || v > p.max) return `${p.label}: ${number(v)} is outside the range from ${number(p.min)} to ${number(p.max)}.`;
      if (p.integer && !Number.isInteger(v)) return `${p.label}: ${number(v)} is not a whole number.`;
    }
    if (p.single && values.length > 1) return `${p.label}: enter one number.`;
    const other = p.not?.find((n) => params?.[n]);
    if (other) return `Set either "${p.label}" or "${PARAMS[id].find((x) => x.id === other)!.label}", not both.`;
  }
  const n = settingsOf(id, params);
  return n > MOST_SETTINGS ? `These lists give ${n.toLocaleString('en')} combinations. At most ${MOST_SETTINGS} can be searched: shorten a list.` : '';
}
/** For the learners: stops with the message of checkParams. */
export function demandParams(id: ModelId, params?: Params) { const problem = checkParams(id, params); if (problem) throw Error(problem); }

const named: Record<string, (v: string) => string> = {
  lambda: (v) => `a penalty of ${v}`, alpha: (v) => `alpha ${v}`, trees: (v) => `${v} trees`, mtry: (v) => `${v} features tried at each split`, C: (v) => `C of ${v}`, gamma: (v) => `gamma of ${v}`, gammaScale: (v) => `gamma of ${v} times 1/(number of features × variance)`,
  rounds: (v) => `${v} trees`, depth: (v) => `${v} levels of splits`, rate: (v) => `learning rate ${v}`, minLeaf: (v) => `at least ${v} samples per leaf`, leaf: (v) => `groups of ${v} or fewer samples not split further`, rowShare: (v) => `a share of ${v} of the samples for each tree`, columnShare: (v) => `a share of ${v} of the features (at least ${FEW_FEATURES}) for each tree`, l2: (v) => `L2 penalty ${v}`,
};
/** What is searched and what is fixed, in words, for the methods text, the manifest and the scripts. Says what these parameters do, also when they are automatic. */
export function searchText(id: ModelId, params?: Params): string {
  const n = settingsOf(id, params), fraction = (v: number) => (v < 1 && 1 / v === 2 ** Math.round(Math.log2(1 / v)) ? `1/${1 / v}` : number(v));
  const say = (p: string, auto: number[]) => named[p === 'minLeaf' && id === 'forest' ? 'leaf' : p](or(valuesOf(params, p, auto).map(p === 'gammaScale' ? fraction : number)));
  const count = `${n} ${n === 1 ? 'setting, no search' : 'settings'}: `;
  if (id === 'lasso' || id === 'enet' || id === 'ridge') {
    const mix = id === 'enet' ? `, ${say('alpha', [ENET_ALPHA])}` : '';
    return params?.lambda ? count + say('lambda', []) + mix : `${params?.penalties?.[0] ?? PENALTIES} values of the penalty from the one that removes every feature downwards, evenly spaced on a log scale${id === 'ridge' ? ' (the path of glmnet for ridge regression)' : ''}, until 99.9% of the deviance is explained${mix}`;
  }
  if (id === 'forest') return `${n === 1 ? 'no search' : `${n} settings`}: ${say('trees', [TREES])}, ${params?.mtry ? say('mtry', []) : 'the square root of the number of features tried at each split'}, ${params?.minLeaf && valuesOf(params, 'minLeaf', []).join() !== '1' ? say('minLeaf', []) : 'trees grown until their leaves are pure'}`;
  if (id === 'svm_linear') return params?.C ? count + say('C', []) : `${n} values of C from ${LINEAR_C[0]} to ${LINEAR_C[LINEAR_C.length - 1]}, evenly spaced on a log scale`;
  if (id === 'svm_rbf') return `${count}${say('C', RADIAL_C)}, with ${params?.gamma ? say('gamma', []) : say('gammaScale', RADIAL_GAMMA)}`;
  return `${count}${say('depth', DEPTHS)}, ${params?.rounds ? '' : 'stopped after '}${named.rounds(or(stopsOf(params)))}${n > 1 ? ', whichever the inner folds rank best' : ''}; ${(Object.keys(BOOST) as (keyof typeof BOOST)[]).map((k) => say(k, [BOOST[k]])).join(', ')}`;
}

export const TUNE_BY: Record<TuneBy, string> = { auroc: 'AUROC', ap: 'average precision' };

/** What the training sets chose for one parameter. `hint`: when the choice lies at the edge of what was searched, a sentence on what to try; else ''. */
export interface ChosenValue { id: string; label: string; searched: boolean; /** in increasing order */ values: { value: number; folds: number }[]; hint: string }
export function chosenValues({ id, folds }: Pick<ModelRun, 'id' | 'folds'>, params?: Params): ChosenValue[] {
  return PARAMS[id].flatMap((p) => {
    const chosen = folds.flatMap((f) => (f.tuned[p.id] === undefined ? [] : [{ value: f.tuned[p.id], list: f.searched?.[p.id] ?? [] }]));
    if (!chosen.length) return [];
    const count = new Map<number, number>();
    for (const { value } of chosen) count.set(value, (count.get(value) ?? 0) + 1);
    // the strongest penalty of the automatic path leaves no taxon in the model: nothing lies beyond it
    const own = p.id !== 'lambda' || !!params?.lambda, edge = (of: (...v: number[]) => number, limit: number) => chosen.filter(({ value, list }) => list.length > 1 && value === of(...list) && value !== limit);
    const high = own ? edge(Math.max, p.max) : [], low = edge(Math.min, p.min), at = high.length >= low.length ? high : low, ends = [...new Set(at.map((c) => number(c.value)))];
    const hint = at.length ? `In ${at.length} of ${folds.length} training sets the ${at === high ? 'largest' : 'smallest'} value searched${ends.length === 1 ? ` (${ends[0]})` : ''} was chosen. ${at === high ? 'Larger' : 'Smaller'} values may do better: try some.` : '';
    return [{ id: p.id, label: p.label, searched: chosen.some((c) => c.list.length > 1), values: [...count].sort(([a], [b]) => a - b).map(([value, n]) => ({ value, folds: n })), hint }];
  });
}
