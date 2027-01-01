// What the user typed for the parameters of the models, and what it means. One text per parameter, kept as typed: a half-typed list
// stays on the screen and holds up the start, and a flat list of texts survives a session file. No React in here.
import { checkParams, isChanged, PARAMS, searchText, settingsOf, stopsOf, TUNE_BY, valuesOf } from '../../../lib/ml/params';
import type { EvaluateOptions } from '../../../lib/ml/evaluate';
import type { Norm } from '../../../lib/methods/ml';
import type { ModelId, ParamInfo, Params, TuneBy } from '../../../lib/ml/types';
import { modelInfo } from './models';
import { times } from './sentences';

export type Mode = 'auto' | 'search' | 'fixed';
/** "svm_rbf C": "search 0.1, 1, 10" or "fixed 1". No entry: automatic. */
export type Typed = Record<string, string>;

const keyOf = (id: ModelId, p: string) => `${id} ${p}`;
export function choiceOf(typed: Typed, id: ModelId, p: string): { mode: Mode; text: string } {
  const [, mode, text] = /^(search|fixed) ?([^]*)$/.exec(typed[keyOf(id, p)] ?? '') ?? [];
  return mode ? { mode: mode as Mode, text } : { mode: 'auto', text: '' };
}
export function withChoice(typed: Typed, id: ModelId, p: string, mode: Mode, text = ''): Typed {
  const { [keyOf(id, p)]: _, ...rest } = typed;
  return mode === 'auto' ? rest : { ...rest, [keyOf(id, p)]: `${mode} ${text}` };
}
export const allAutomatic = (typed: Typed, id: ModelId): Typed => Object.fromEntries(Object.entries(typed).filter(([k]) => !k.startsWith(`${id} `)));
/** What stands in the field when a mode is chosen: a list to start a search with, or one value from its middle. */
export const startText = (p: ParamInfo, mode: Mode) => (mode === 'search' ? p.suggest.join(', ') : String(p.suggest[Math.floor((p.suggest.length - 1) / 2)]));

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
/** Numbers between commas, semicolons or spaces; 1/16 is a number too. Many people write 0,5: a comma is a decimal point where only one
 * number is asked for, and between semicolons. `bad`: the first piece that is no number. */
export function numbersOf(text: string, one = false): { values: number[]; bad: string } {
  const pieces = (one || text.includes(';') ? text.replace(/,(?=\d)/g, '.') : text).split(/[\s,;]+/).filter(Boolean), value = (t: string) => { const [a, b = '1', more] = t.split('/'); return more === undefined && NUMBER.test(a) && NUMBER.test(b) ? Number(a) / Number(b) : NaN; };
  const values = pieces.map(value);
  return { values, bad: pieces.find((_, i) => !Number.isFinite(values[i])) ?? '' };
}
/** The values of one parameter, and what is wrong with them. */
export function readChoice(typed: Typed, id: ModelId, p: ParamInfo): { mode: Mode; text: string; values: number[]; problem: string } {
  const c = choiceOf(typed, id, p.id), { values, bad } = numbersOf(c.text, c.mode === 'fixed');
  if (c.mode === 'auto') return { ...c, values: [], problem: '' };
  return { ...c, values, problem: bad ? `${p.label}: “${bad.slice(0, 20)}” is not a number.` : c.mode === 'fixed' && values.length > 1 ? `${p.label}: enter one number.` : checkParams(id, { [p.id]: values }) };
}
/** The values of a model for the engine, and the first thing that is wrong. With a problem the values must not be used. */
export function readParams(typed: Typed, id: ModelId): { params: Params; problem: string } {
  const read = PARAMS[id].map((p) => ({ p, ...readChoice(typed, id, p) })).filter((r) => r.mode !== 'auto'), params = Object.fromEntries(read.map((r) => [r.p.id, [...new Set(r.values)].sort((a, b) => a - b)]));
  return { params, problem: read.find((r) => r.problem)?.problem ?? checkParams(id, params) };
}
/** The same for several models. Models without a choice are not named. */
export function paramsOf(typed: Typed, ids: ModelId[]): { params: Partial<Record<ModelId, Params>>; problem: string } {
  const read = ids.map((id) => ({ id, ...readParams(typed, id) })), wrong = read.find((r) => r.problem);
  return { params: Object.fromEntries(read.filter((r) => isChanged(r.params)).map((r) => [r.id, r.params])), problem: wrong ? `${modelInfo(wrong.id)!.name}. ${wrong.problem}` : '' };
}

export const shown = (v: number) => String(+v.toPrecision(6));
/** "Cost (C)" is C in a short line. */
const short = ({ id, label }: ParamInfo) => (id === 'gammaScale' ? 'relative gamma' : /\((lambda|alpha|gamma|C)\)/.exec(label)?.[1] ?? label.replace(' (samples)', '').replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()));
/** What was changed for one model, in few words; '' when nothing was. */
export const changedText = (typed: Typed, id: ModelId) => PARAMS[id].flatMap((p) => {
  const { mode, values, problem } = readChoice(typed, id, p);
  return mode === 'auto' ? [] : [`${short(p)} ${problem ? 'needs a correction' : new Set(values).size === 1 ? shown(values[0]) : `from ${times(new Set(values).size, 'value')}`}`];
}).join(', ');

// ---------- settings that all models share, on both tabs ----------
export interface Shared {
  norm: Norm; minMax: number; minPrevalence: number; top: number; classWeight: EvaluateOptions['classWeight']; /** own: `cut` */ threshold: 'half' | 'balanced' | 'own'; cut: number;
  calibration: EvaluateOptions['calibration']; tuneBy: TuneBy; innerFolds: number; shuffles: number; draws: number; seed: number; params: Typed;
}
export const SHARED: Shared = { norm: 'log.std', minMax: 0.001, minPrevalence: 0.1, top: 0, classWeight: 'none', threshold: 'half', cut: 0.5, calibration: 'auto', tuneBy: 'auroc', innerFolds: 5, shuffles: 5, draws: 1000, seed: 1, params: {} };
/** What a field accepts. */
export const LIMITS = { minMax: [0, 1], minPrevalence: [0, 1], top: [0, 10000], cut: [0.01, 0.99], innerFolds: [2, 10], shuffles: [0, 50], draws: [200, 5000], seed: [1, 1e9] } as const;
/** Choices from a file are used only when this page could have made them. */
export const usable = (s: Shared) => (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).every((k) => s[k] >= LIMITS[k][0] && s[k] <= LIMITS[k][1]) && ['top', 'innerFolds', 'shuffles', 'draws', 'seed'].every((k) => Number.isInteger(s[k as 'top']))
  && ['log.std', 'clr.std'].includes(s.norm) && ['none', 'balanced'].includes(s.classWeight) && ['half', 'balanced', 'own'].includes(s.threshold) && s.calibration in CALIBRATION && s.tuneBy in TUNE_BY && Object.values(s.params).every((v) => typeof v === 'string');

export const thresholdOf = (s: Pick<Shared, 'threshold' | 'cut'>): EvaluateOptions['threshold'] => (s.threshold !== 'own' ? s.threshold : s.cut === 0.5 ? 'half' : s.cut);
export const thresholdText = (t: EvaluateOptions['threshold']) => (t === 'half' ? 'probability of 0.5' : t === 'balanced' ? 'best balanced accuracy on inner training scores' : `probability of ${t}, fixed before the run`);
export const CALIBRATION: Record<EvaluateOptions['calibration'], string> = { auto: 'Platt scaling for votes and distances, and for all models with balanced class weights', platt: 'Platt scaling for all models', own: 'Platt scaling for distances only; other models keep their own probabilities' };
/** What is searched and what is fixed in each model. */
export const parametersText = (ids: ModelId[], params: EvaluateOptions['params'] = {}) => ids.map((id) => `${modelInfo(id)!.name}: ${searchText(id, params[id])}`).join('. ');

/** The choices that can make a result look better when several are tried. Names in order, so that equal choices are equal texts. */
export const choiceKey = ({ norm, minMax, minPrevalence, top, classWeight, calibration, tuneBy, innerFolds, seed, ...s }: Shared, ids: ModelId[]) => JSON.stringify([norm, minMax, minPrevalence, top, classWeight, thresholdOf(s), calibration, tuneBy, innerFolds, seed, paramsOf(s.params, ids).params]);
const tried = new Map<string, Set<string>>();
const samplesKey = (data: string, samples: string[]) => `${data}\n${[...samples].sort().join('\n')}`;
/** Remembers, until the page is closed, that a result with these choices was seen for these samples. */
export function noteTried(data: string, samples: string[], choice: string) { const k = samplesKey(data, samples); tried.set(k, (tried.get(k) ?? new Set()).add(choice)); }
export const triedOn = (data: string, samples: string[]) => tried.get(samplesKey(data, samples))?.size ?? 0;
export const triedText = (n: number) => (n < 2 ? '' : `You have now evaluated ${n} different choices of settings on these samples. The best of several looks better than it is. Let the search choose inside the training samples instead, or confirm the model in another study.`);

// ---------- what a choice costs ----------
/** Models fitted for one training set. All inner folds are fitted for the calibration and the cut, also where nothing is searched; a
 * forest has its out-of-bag votes for that. One pass serves every penalty of a path and every number of boosted trees, which still count. */
export const fitsOf = (id: ModelId, params: Params | undefined, inner: number) => { const k = settingsOf(id, params); return id === 'forest' && k === 1 ? 1 : k * inner + 1; };
/** Seconds to train on n samples and p taxa, with the inner folds and the automatic choices, read from runs on a laptop with 48 to 440 samples
 * and 12 to 400 taxa. A LASSO takes longest where the taxa can just about separate the two groups. Good enough to tell a short wait from a long one. */
export function fitSeconds(id: ModelId, n: number, p: number): number {
  const path = 0.01 + 6e-8 * n * p * Math.min(n, p), edge = p > 0.25 * n && p < 0.8 * n, s = n / 440, t = Math.sqrt(p / 90);
  return { lasso: path * (edge ? 3 : 1), enet: path * (edge ? 2 : 1), ridge: path, forest: 0.45 * s * t, svm_linear: 0.4 * s ** 1.5 * t, svm_rbf: 0.3 * s ** 1.5 * t, boosting: 0.6 * s * t ** 1.6 }[id];
}
/** How many times longer one training set takes than with the automatic choices; measured with 300 samples and 90 taxa. Good enough to tell a short wait from a long one. */
export function effort(id: ModelId, params: Params | undefined, inner: number, taxa: number): number {
  const k = settingsOf(id, params), most = (p: string, auto: number[]) => Math.max(...valuesOf(params, p, auto)), usual = (1 + inner) / 6;
  if (id === 'forest') {
    const root = Math.max(1, Math.floor(Math.sqrt(taxa))), tries = valuesOf(params, 'mtry', [root]).map((m) => 0.3 + (0.7 * Math.min(m, taxa)) / root), one = (most('trees', [500]) / 500);
    return one * (k === 1 ? tries[0] : Math.max(...tries) + inner * tries.reduce((a, b) => a + b, 0) * valuesOf(params, 'minLeaf', [1]).length);
  }
  if (id === 'boosting') { const stops = stopsOf(params), depth = valuesOf(params, 'depth', [1, 2, 3]); return usual * Math.max(0.3, ((k / stops.length / 3) * (stops[stops.length - 1] / 300) * (1 + depth.reduce((a, b) => a + b, 0) / depth.length)) / 3); }
  if (id === 'svm_linear') return usual * Math.max(0.4, k / 9, 0.6 * most('C', [1]));
  return usual * Math.max(id === 'svm_rbf' ? 0.5 : 0.2, k / 30);
}
