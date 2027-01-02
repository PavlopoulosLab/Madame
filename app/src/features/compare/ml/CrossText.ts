// What the tests across studies are called, how long they take, and the tables behind them. No React in here, so it can be tested in Node.
import { MANY, sayer } from '../../../lib/core/studyIdentity';
import { splitNotes, type Note } from '../../../lib/io/figureTable';
import { cellList, type Choice, type CrossCell, type CrossOptions, type CrossOutput, type Row } from '../../../lib/ml/crossStudy';
import type { MetricId, ModelId } from '../../../lib/ml/types';
import { searchText, settingsOf, TUNE_BY } from '../../../lib/ml/params';
import { CALIBRATION, effort, fitSeconds, parametersText, thresholdText } from './choices';
import { METRICS, metricInfo, modelInfo } from './models';
import { listed, times } from './sentences';

/** The measures of the matrix; the others are in the files. */
export const SHOWN: MetricId[] = ['auroc', 'ap', 'balanced', 'sensitivity', 'specificity', 'brier'];
export const ROW_TEXT: Record<Row, string> = { measured: 'measured', zero: 'zero in every sample', absent: 'no row in the table', unclear: 'several rows with this name' };
/** Everything here is written for studies and said in the words of what the tables are. */
export const wordsOf = (out: { options: Pick<CrossOptions, 'unit'> }) => sayer(out.options.unit);
export const choiceText = (out: { options: Pick<CrossOptions, 'unit'> }, c: Choice) => wordsOf(out)(CHOICE_TEXT[c]);
const CHOICE_TEXT: Record<Choice, string> = { selected: 'selected', 'not selected': 'offered, not selected', 'not offered': 'not offered: too rare or too scarce in the training samples', 'no row': 'not offered: no row in the table of a training study' };

export const trainName = (out: Pick<CrossOutput, 'studies' | 'options'>, c: Pick<CrossCell, 'scheme' | 'train'>) => (c.scheme === 'loso' ? `all other ${MANY[out.options.unit]}` : out.studies[c.train[0]].name);
export const cellTitle = (out: CrossOutput, c: CrossCell) => (c.scheme === 'within' ? `Cross-validation within ${out.studies[c.test].name}` : `Trained on ${trainName(out, c)}, tested on ${out.studies[c.test].name}`);
/** What guessing gives in the test study, where the measure has such a value. */
export const chanceOf = (m: MetricId, c: Pick<CrossCell, 'nTest'>) => metricInfo(m).chance?.(c.nTest[1] / (c.nTest[0] + c.nTest[1]));
/** From -1 to 1: how far a value lies from guessing towards perfect, or below it. Measures without a value for guessing run from 0 to 1. */
export function strength(m: MetricId, v: number, c: Pick<CrossCell, 'nTest'>): number {
  const chance = chanceOf(m, c);
  if (chance === undefined) return v;
  if (metricInfo(m).less) return Math.max(-1, (chance - v) / chance);
  return v >= chance ? (v - chance) / (1 - chance) : (v - chance) / chance;
}

/** On a phone a species keeps its own name: F. nucleatum. "P. unclassified" would say nothing, so such names stay. */
export const shortTaxon = (t: string) => t.replace(/^([A-Z])[a-z]+ (?!unclassified|sp\b|bacterium)(?=[a-z])/, '$1. ');

/** A rough time, for the words before a start. `sizes`: samples of each study. */
export function secondsFor(sizes: number[], taxa: number, models: ModelId[], o: Pick<CrossOptions, 'schemes' | 'folds' | 'repeats' | 'params' | 'innerFolds'>): number {
  const one = (n: number) => models.reduce((s, m) => s + fitSeconds(m, n, taxa) * effort(m, o.params?.[m], o.innerFolds, taxa), 0);
  return cellList(sizes.length, o.schemes).reduce((s, c) => { const n = c.train.reduce((a, t) => a + sizes[t], 0); return s + (c.scheme === 'within' ? o.folds * o.repeats * one(n * (1 - 1 / o.folds)) : one(n)); }, 0);
}
export const timeText = (s: number) => (s < 45 ? 'less than a minute' : s < 90 ? 'about a minute' : `about ${Math.round(s / 60)} minutes`);

export const panelText = (o: Pick<CrossOptions, 'panel' | 'minPrevalence' | 'minMax' | 'unit'>) => sayer(o.unit)(o.panel === 'training'
  ? `taxa found in at least ${+(100 * o.minPrevalence).toFixed(4)}% of the training samples, with at least ${+(100 * o.minMax).toFixed(6)}% in one of them, and with a row in the table of every training study; the test study is not used`
  : `taxa found in every loaded study, with at least ${+(100 * o.minMax).toFixed(6)}% in one training sample; this uses the test study's table but never its groups`);
const modelsOf = (out: CrossOutput) => [...new Set(out.cells.flatMap((c) => c.runs.map((r) => r.id)))];
export function crossNotes(out: CrossOutput, tried = 0): Note[] {
  const o = out.options, s = out.studies, say = wordsOf(out);
  return [['rank', out.rank], ...(o.splitBy ? [['split by', `${o.splitBy}, as ${o.unit === 'study' ? 'independent studies' : MANY[o.unit]}`] as Note] : []), ...splitNotes(o.unit), [MANY[o.unit], s.map((t) => `${t.name} (${t.y.filter(Boolean).length} ${t.b}, ${t.y.filter((v) => !v).length} ${t.a})`).join('; ')], ['taxa of a model', panelText(o)],
    ['screen', `at least ${+(100 * o.minMax).toFixed(6)}% in one training sample${o.top ? `, then the ${o.top} that separate the training groups best` : ''}`], [say('missing in the test study'), say('a taxon without a usable row in the table of the test study counts as zero there; the number is given for every test')],
    ['abundances', `${o.norm === 'log.std' ? 'log10 (x + 1e-5)' : 'CLR'}, standardised on the training samples; trees use the shares themselves`], ['class weights', o.classWeight], ['threshold', thresholdText(o.threshold)], ['probabilities', CALIBRATION[o.calibration]],
    ['parameters', parametersText(modelsOf(out), o.params)], ['searched by', `${TUNE_BY[o.tuneBy]} in ${o.innerFolds} inner folds of every training set`],
    [say('within a study'), `${o.folds}-fold cross-validation, repeated ${times(o.repeats, 'time')}`], ['subjects kept together', listed(s.filter((t) => t.repeated).map((t) => `${t.name}: ${t.subjectField}`)) || 'no repeated subjects found'], ['seed', o.seed], ...(tried ? [['choices of settings evaluated on these samples in this visit', tried] as Note] : []),
    ['interval', say('95% percentile interval from samples (or whole subjects) of the test study drawn again within the groups; the trained model is taken as given')]];
}

interface Table { head: string[]; rows: (string | number)[][] }
const schemeOf = (out: CrossOutput, c: CrossCell) => wordsOf(out)({ within: 'cross-validation within the study', transfer: 'one study tested on another', loso: 'left-out study tested by all others' }[c.scheme]);
const known = (v: number) => (Number.isFinite(v) ? v : 'not defined');
/** Every test, model and measure. */
export const resultTable = (out: CrossOutput): Table => ({
  head: ['test', 'trained_on', 'tested_on', 'training_reference', 'training_compared', 'test_reference', 'test_compared', 'training_samples_left_out', 'taxa_offered', 'of_these_zero_in_test_study', 'of_these_without_row_in_test_study', 'of_these_unclear_in_test_study', 'model', 'probabilities', 'measure', 'value', 'low', 'high', 'guessing', 'note'],
  rows: out.cells.flatMap((c) => {
    // inside a study the folds choose the taxa, so no single number stands for all of them
    const own = c.scheme === 'within', start = [schemeOf(out, c), trainName(out, c), out.studies[c.test].name, ...c.nTrain, ...c.nTest, c.removed, ...(own ? ['chosen in every fold', 'none', 'none', 'none'] : [c.panel.taxa.length, c.panel.zero.length, c.panel.absent.length, c.panel.unclear.length])];
    if (c.error) return [[...start, 'none', '', '', 'not calculated', '', '', '', c.error]];
    return c.runs.flatMap((r) => (r.error ? [[...start, r.name, '', '', 'not calculated', '', '', '', r.error]] : METRICS.map((m) => { const e = c.metrics[r.id]![m.id]; return [...start, r.name, r.calibrated === 'platt' ? 'Platt scaling' : 'of the model', m.label, known(e.value), known(e.ci[0]), known(e.ci[1]), chanceOf(m.id, c) ?? 'none', c.warnings.join(' ')]; })));
  }),
});
export const predictionTable = (out: CrossOutput): Table => ({
  head: ['test', 'trained_on', 'tested_on', 'model', 'repeat', 'sample', 'true_group', 'score', 'probability_of_compared_group', 'called_group'],
  rows: out.cells.flatMap((c) => c.runs.filter((r) => !r.error).flatMap((r) => r.prob.flatMap((p, k) => { const t = out.studies[c.test]; return p.map((v, i) => [schemeOf(out, c), trainName(out, c), t.name, r.name, k + 1, t.samples[i], t.y[i] ? t.b : t.a, r.score[k][i], v, r.call[k][i] ? t.b : t.a]); }))),
});
/** What every study's table says about every taxon, and whether the model tested on a left-out study was offered it. */
export function taxaTable(out: CrossOutput): Table {
  const left = out.cells.filter((c) => c.scheme === 'loso').map((c) => ({ name: out.studies[c.test].name, taxa: new Set(c.panel.taxa), untrained: new Set(c.panel.untrained) }));
  return { head: ['taxon', ...out.studies.map((s) => `table of ${s.name}`), ...left.map((l) => `model tested on ${l.name}`)], rows: out.taxa.map((t, j) => [t, ...out.studies.map((s) => ROW_TEXT[s.row[j]]), ...left.map((l) => (l.taxa.has(j) ? 'offered' : l.untrained.has(j) ? choiceText(out, 'no row') : out.options.panel === 'shared' ? wordsOf(out)('not offered: not found in every study, or too scarce in the training samples') : choiceText(out, 'not offered')))]) };
}
/** Settings, samples, taxa and chosen settings of every model: with the same tables this repeats the run. */
export const crossManifest = (out: CrossOutput, software: string, tried = 0) => ({
  software, use: 'Research and exploratory use. Not a validated clinical diagnostic system.', rank: out.rank, options: out.options, parameters: modelsOf(out).map((id) => ({ model: id, search: searchText(id, out.options.params?.[id]), settingsCompared: settingsOf(id, out.options.params?.[id]) })), ...(tried && { choicesOfSettingsEvaluatedOnTheseSamples: tried }), folds: 'drawn from the seed; the code of the software version above draws them again',
  ...(out.options.unit !== 'study' && { splitKind: out.options.unit }), studies: out.studies.map((s) => ({ name: s.name, reference: s.a, compared: s.b, subjectField: s.subjectField || null, samples: s.samples.map((x, i) => ({ sample: x, compared: !!s.y[i] })) })),
  overlaps: out.overlaps.map((v) => ({ studies: [out.studies[v.a].name, out.studies[v.b].name], kind: v.kind, certain: v.sure, samples: [v.inA.map((i) => out.studies[v.a].samples[i]), v.inB.map((i) => out.studies[v.b].samples[i])] })),
  tests: out.cells.map((c) => ({ test: schemeOf(out, c), trainedOn: c.train.map((t) => out.studies[t].name), testedOn: out.studies[c.test].name, trainingSamplesLeftOut: c.removed, taxa: c.scheme === 'within' ? 'chosen in every fold' : c.panel.taxa.map((j) => out.taxa[j]), withoutRowInTestStudy: c.panel.absent.map((j) => out.taxa[j]), warnings: c.warnings, error: c.error || null,
    models: c.runs.map((r) => ({ id: r.id, error: r.error || null, settings: r.folds.map((f) => ({ ...f.tuned, threshold: f.threshold, ...(f.searched && Object.keys(f.searched).length && { searched: f.searched }), ...(f.platt && { platt: f.platt }) })) })) })),
});

/** What was found twice, for the note above the results. */
export function overlapText(out: Pick<CrossOutput, 'overlaps' | 'studies' | 'options'>): string[] {
  const what = { profile: 'the same measurements', sample: 'the same sample ID', subject: 'the same subject ID' };
  return out.overlaps.map((v) => {
    const a = out.studies[v.a].name, b = out.studies[v.b].name, n = Math.min(v.inA.length, v.inB.length);
    return `${v.whole ? (v.inA.length === out.studies[v.a].samples.length ? `All ${n} samples of ${a}` : `All ${n} samples of ${b}`) : times(n, 'sample')} ${n === 1 && !v.whole ? 'has' : 'have'} ${what[v.kind]} in ${v.whole ? (v.inA.length === out.studies[v.a].samples.length ? b : a) : `${a} and ${b}`}. ${v.sure ? wordsOf(out)('They are left out of training when the other study is tested.') : 'An ID alone can agree by chance, so nothing was left out. Check it.'}`;
  });
}
/** The heading: values only, no praise. */
export function headline(out: CrossOutput, model: ModelId, metric: MetricId): string {
  const left = out.cells.some((c) => c.scheme === 'loso'), cells = out.cells.filter((c) => (left ? c.scheme === 'loso' : c.scheme === 'transfer')), v = cells.map((c) => c.metrics[model]?.[metric].value ?? NaN).filter(Number.isFinite);
  if (!v.length) return wordsOf(out)('Prediction across studies');
  const label = metricInfo(metric).label, of = /^[AEIOU]/.test(label) ? 'an' : 'a', name = modelInfo(model)!.name, lo = Math.min(...v).toFixed(2), hi = Math.max(...v).toFixed(2);
  return `${name} reaches ${of} ${/^[A-Z]{2}/.test(label) ? label : label.toLowerCase()} of ${lo === hi ? lo : `${lo} to ${hi}`} in ${left ? '' : 'other '}${MANY[out.options.unit]} it has not seen`;
}
