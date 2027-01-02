// "Cross-study validation": does a model that learned from some studies predict another one? The choices, the matrix of all tests, the
// left-out studies side by side for all models, and one test in detail.
import { useEffect, useMemo, useRef } from 'react';
import { fold } from '../../../app/Folds';
import { oneOf, useKept } from '../../../app/kept';
import { useStudyIdentity } from '../../../app/studyIdentity';
import type { Ctx } from '../../../app/context';
import { isMissing } from '../../../lib/core/missing';
import { kindOfLoaded, MANY, ONE, sayer, splitLevels, VALIDATION } from '../../../lib/core/studyIdentity';
import { download } from '../../../lib/io/export';
import { noteModels } from '../../../lib/io/figureModels';
import { figureTable } from '../../../lib/io/figureTable';
import { sameGroups, splitStudies, usableStudies } from '../../../lib/methods/evidence';
import { CROSS_DEFAULTS, cellList, type CrossOptions, type CrossOutput, type Scheme } from '../../../lib/ml/crossStudy';
import type { MetricId, ModelId } from '../../../lib/ml/types';
import { Field, Hint, Lede } from '../../../ui';
import { idOf, useTask } from '../../../workers/useTask';
import { StudyField } from '../../studies/StudyField';
import { choiceKey, noteTried, paramsOf, SHARED, thresholdOf, triedOn, usable, type Shared } from './choices';
import { CellDetails } from './CrossCell';
import { CrossMatrix } from './CrossMatrix';
import { CrossAgreement } from './CrossTaxa';
import { SHOWN, chanceOf, crossManifest, crossNotes, headline, overlapText, predictionTable, resultTable, secondsFor, taxaTable, timeText, wordsOf } from './CrossText';
import { Research } from './CompareModels';
import { MODELS, metricInfo } from './models';
import { noteCrossed } from './seen';
import { changedShared, ModelParameters, ModelPicker, SharedFields } from './Parameters';
import { listed, num, range, times, verdict } from './sentences';
import { Advanced, list, Run, Tried, TwoGroups, Fact, useStale } from './Task';
import './ml.css';
import './Cross.css';

const LOADED = ' loaded'; // no field name starts with a space
/** the choices of this tab; the shared ones start as the engine starts */
interface Setup extends Shared, Pick<CrossOptions, 'schemes' | 'panel' | 'folds' | 'repeats'> { models: ModelId[]; /** the studies of the Meta-analysis page, when they were asked for. Files of older versions have a field here, which app/studyIdentity reads */ source: string | null }
const { schemes, panel, folds, repeats } = CROSS_DEFAULTS, START: Setup = { ...SHARED, schemes, panel, folds, repeats, shuffles: CROSS_DEFAULTS.shuffles, models: ['lasso', 'forest'], source: null };
const SCHEMES: { id: Scheme; label: string; what: string }[] = [
  { id: 'loso', label: 'Leave one study out', what: 'Learn from all other studies, test on the one left out.' },
  { id: 'transfer', label: 'From one study to another', what: 'Learn from one study, test on another: every pair.' },
  { id: 'within', label: 'Within each study', what: 'Cross-validation inside one study, for comparison.' },
];

const known = (s: Setup) => usable(s) && s.models.every((id) => MODELS.some((m) => m.id === id)) && s.schemes.every((id) => SCHEMES.some((x) => x.id === id)) && ['training', 'shared'].includes(s.panel) && [s.folds, s.repeats].every((v) => Number.isInteger(v) && v > 0 && v <= 20);

export function CrossStudyML({ ctx }: { ctx: Ctx }) {
  const { ds, st } = ctx, [setup, set] = useKept<Setup>('cross-study models', START, known), change = (p: Partial<Setup>) => set((s) => ({ ...s, ...p }));
  const identity = useStudyIdentity(ds, st), ready = useMemo(() => usableStudies(ctx.studies, st.groupA, st.groupB), [ctx.studies, st.groupA, st.groupB]), enough = ready.length >= 2;
  // studies of the Meta-analysis page: when asked for, or when the open data name none
  const loaded = enough && (setup.source === LOADED || (!identity.now && ready.every((s) => sameGroups(s, st.groupA, st.groupB)))), source = loaded ? LOADED : identity.now?.field ?? '';
  const unit = loaded ? kindOfLoaded(ready, identity.chosen, ds.name) : identity.now?.kind ?? 'study', say = sayer(unit);
  const studies = useMemo(() => (source === LOADED ? ready : source ? splitStudies(ds, st, source) : []), [source, ready, ds, ctx.analysisKey]);
  // what a field cannot place: nothing leaves the analysis without being named
  const small = source && source !== LOADED ? splitLevels(ds, st, source).small : ctx.studies.filter((s) => source === LOADED && !ready.some((r) => r.id === s.id)).map((s) => s.name);
  const homeless = source && source !== LOADED ? ds.samples.filter((s) => [st.groupA, st.groupB].includes(ds.metadata[s]?.[st.groupField] ?? '') && isMissing(ds.metadata[s]?.[source])).length : 0;
  const schemes = setup.schemes.filter((s) => s !== 'loso' || studies.length > 2), { models, source: _s, cut: _c, ...rest } = setup, { params, problem } = paramsOf(setup.params, models), options: Partial<CrossOptions> = { ...rest, unit, splitBy: loaded ? '' : source, threshold: thresholdOf(setup), params, schemes };
  const key = JSON.stringify([ctx.analysisKey, source, studies.map((s) => [s.name, s.field, s.a, s.b, source === LOADED ? idOf(s.ds) : 0]), models, options, problem]);
  const task = useTask('mlCrossStudy', () => (problem ? null : { studies, settings: st, models, options }), key, { auto: false, cache: true }), out = task.data;
  useEffect(() => noteCrossed(ctx, key, loaded, identity.key), [key, identity.key]);
  const stale = useStale(task, key);
  // the same samples as on the tab Compare models count together
  const everyone = studies.flatMap((s) => s.ds.samples.filter((x) => [s.a, s.b].includes(s.ds.metadata[x]?.[s.field] ?? ''))), tried = triedOn(source === LOADED ? LOADED : ds.name, everyone);
  useEffect(() => { if (out) { noteTried(source === LOADED ? LOADED : ds.name, everyone, choiceKey(setup, models)); } }, [out, key]);
  const sizes = studies.map((s) => s.ds.samples.filter((x) => [s.a, s.b].includes(s.ds.metadata[x]?.[s.field] ?? '')).length), total = sizes.reduce((a, b) => a + b, 0), seconds = secondsFor(sizes, Math.min(300, ctx.proc.taxa.length), models, { ...setup, schemes });

  const field = <StudyField id={identity} others={enough ? [{ value: LOADED, label: `${ready.length} ${MANY[kindOfLoaded(ready, identity.chosen, ds.name)]} of Meta-analysis` }] : []} other={loaded ? LOADED : ''} onOther={(v) => change({ source: v || null })} kind={unit} />;
  if (studies.length < 2) return (
    <div className="card"><h2>{VALIDATION.study}</h2>
      <Lede>Does prediction generalise to independent studies?</Lede>
      {field}
      <div className="row"><button type="button" className="btn" onClick={() => ctx.goto('meta')}>Load additional studies</button></div>
    </div>);
  return <>
    <div className="card">
      <h2>{VALIDATION[unit]}</h2>
      <Lede title="How models are tested across parts of the data" more={<>
        <p>{say('A model that only works in the study it learned from is of little use. Here models learn from some of your studies and are tested on another one, which they have never seen.')}</p>
        <p><b>Three tests.</b> {say`Within a study, every sample is predicted by models that learned from other samples of the same study (${setup.folds} folds, repeated ${setup.repeats} times). From one study to another, the model of one whole study is tested on another. Leave one study out trains on all other studies together. Only the last two say something about a new study.`}</p>
        <p><b>{say('Nothing of the test study enters training.')}</b> The taxa, the 0.1% screen, the scaling, the settings of each model (by inner folds), the calibration of its probabilities and the cut are all taken from training samples. All models get the same samples, taxa and inner folds.</p>
        <p><b>Zero is not the same as unknown.</b> {say("A taxon without a read in a study is zero there. A taxon without a row in a study's table was never seen, has another name in another profiler, or was removed before the table was published. Such taxa are offered to a model only when every training study has them. When the test study lacks one, the model has to take it as zero, and the number of these taxa is shown with the result.")}</p>
        <p><b>Filtering before publication.</b> Many public tables had rare taxa removed before they were shared, often by a rule over all samples of a collection, {say('so the test study may have had a small part in which taxa exist at all.')} MADAME cannot see or undo this.</p>
        <p><b>Intervals</b> are 95% percentile intervals from {setup.draws.toLocaleString('en')} draws of test samples (whole subjects where they repeat) within the two groups. {say('They hold for these trained models and these studies. How much a new study would differ shows better in the spread between the studies.')}</p>
        <p><b>The same samples twice.</b> {say('Samples with the same measurements in two studies, and subjects or sample IDs that occur in two parts of one table, are left out of training when the other study is tested, and the number is shown.')}</p>
      </>}>{unit === 'study' ? 'Does prediction generalise to independent studies?' : say('Does a model that learned from some studies predict another one?')}</Lede>
      <div className="fields ml-task"><TwoGroups ctx={ctx} /><Fact label="Samples">{total.toLocaleString('en')} in {studies.length} {MANY[unit]}</Fact></div>
      {small.length > 0 && <p className="note info" role="status">Left out: {listed(small)}. Each {ONE[unit]} needs at least {source === LOADED ? 'two' : 'three'} samples in both groups.</p>}
      {homeless > 0 && <p className="note info" role="status">{times(homeless, 'sample')} without a value for {source} {homeless === 1 ? 'belongs' : 'belong'} to no {ONE[unit]} and {homeless === 1 ? 'is' : 'are'} left out.</p>}
      {field}
      <ModelPicker picked={models} onPick={(ids) => change({ models: ids })} />
      <fieldset className="cross-checks"><legend>Tests</legend>
        {SCHEMES.map((x) => <label key={x.id} title={say(x.what)}><input type="checkbox" disabled={x.id === 'loso' && studies.length < 3} checked={schemes.includes(x.id)} onChange={(e) => change({ schemes: SCHEMES.map((v) => v.id).filter((id) => (id === x.id ? e.target.checked : setup.schemes.includes(id))) })} />{say(x.label)}</label>)}
      </fieldset>
      {studies.length === 2 && <p className="small muted">With two {MANY[unit]}, leaving one out is the same as testing one on the other.</p>}
      {problem && <p className="note" role="status">{problem}</p>}
      <Advanced changed={list([setup.panel === 'shared' && say('taxa found in every study'), schemes.includes('within') && setup.folds !== START.folds && times(setup.folds, 'fold'), schemes.includes('within') && setup.repeats !== START.repeats && times(setup.repeats, 'repeat'), changedShared(setup, models, START)])}>
        <SharedFields s={setup} change={change} prevalence={setup.panel === 'training'} lead={<ModelParameters ids={models} typed={setup.params} onTyped={(t) => change({ params: t })} />} shuffled={say('Shuffling the values of a taxon in the test study shows how much a model without weights relies on it; 0 leaves this out.')} rule={<Field label="Taxa are chosen on"><select value={setup.panel} onChange={(e) => change({ panel: e.target.value as Setup['panel'] })}><option value="training">the training {MANY[unit]}</option><option value="shared">all {MANY[unit]}</option></select></Field>}
          tests={schemes.includes('within') && <>
            <Field label={say('Folds within a study')}><select value={setup.folds} onChange={(e) => change({ folds: +e.target.value })}>{[3, 5, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
            <Field label={say('Repeats within a study')}><select value={setup.repeats} onChange={(e) => change({ repeats: +e.target.value })}>{[1, 2, 5, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field></>} />
        {setup.panel === 'shared' && <p className="small">{say('Exploratory: only taxa found in every study are used, so whether a taxon is in the table of the test study helps to choose the taxa. Its groups are never used.')}</p>}
      </Advanced>
      <Run task={task} name={say('Test across studies')} disabled={!models.length || !schemes.length || !!problem} busy="Training and testing models" failed={`The test across ${MANY[unit]} failed`} stale={stale}
        cost={!models.length ? 'Choose an algorithm.' : !schemes.length ? 'Choose a test.' : !problem && !out && <>{times(models.length, 'model')}, {times(cellList(studies.length, schemes).length, 'test')}: {timeText(seconds)} on a laptop{seconds > 150 && schemes.length > 1 && say('. Leave one study out alone is much faster')}</>} />
      <Tried n={tried} />
      {out && overlapText(out).map((t) => <p key={t} className="note" role="alert">{t}</p>)}
    </div>
    {out && <Results ctx={ctx} out={out} tried={tried} />}
  </>;
}

/** model and measure on screen; both are shared by all parts of the result */
function useShown(out: CrossOutput): [ModelId, (m: ModelId) => void, MetricId, (m: MetricId) => void] {
  const [model, setModel] = useKept<ModelId>('view ml cross model', 'lasso', oneOf(...MODELS.map((m) => m.id))), [metric, setMetric] = useKept<MetricId>('view ml cross metric', 'auroc', oneOf(...SHOWN)), ids = out.cells.flatMap((c) => c.runs.map((r) => r.id));
  return [ids.includes(model) ? model : ids[0] ?? model, setModel, metric, setMetric];
}
const Result = ({ out }: { out: CrossOutput }) => { const [model] = useShown(out); return <>{headline(out, model, 'auroc')}</>; };

function Results({ ctx, out, tried }: { ctx: Ctx; out: CrossOutput; /** choices of settings seen for these samples */ tried: number }) {
  const [model, setModel, metric, setMetric] = useShown(out), [chosen, pick] = useKept('view ml cross cell', ''), cell = out.cells.find((c) => c.id === chosen) ?? out.cells.find((c) => c.scheme === 'loso') ?? out.cells[0], ids = MODELS.filter((m) => out.cells.some((c) => c.runs.some((r) => r.id === m.id)));
  const detail = useRef<HTMLDivElement>(null), show = (id: string) => { pick(id); if (detail.current) fold(detail.current, false); }; // a chosen square is shown in detail below
  useEffect(() => noteModels('cross', out.cells.flatMap((c) => c.runs.filter((r) => !r.error))), [out]);
  if (!cell) return null;
  const modelPick = ids.length > 1 && <select aria-label="Model" value={model} onChange={(e) => setModel(e.target.value as ModelId)}>{ids.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>;
  return <>
    {/* the control above says why */}{out.options.unit !== 'study' && <p className="note info">{VALIDATION[out.options.unit]}, not a test on independent studies.</p>}
    <div className="card"><h2><Result out={out} /></h2><div className="sub"><CrossMatrix out={out} model={model} metric={metric} picked={cell.id} onPick={show}
      tools={<>{modelPick}<select aria-label="Measure" value={metric} onChange={(e) => setMetric(e.target.value as MetricId)}>{SHOWN.map((m) => <option key={m} value={m}>{metricInfo(m).label}</option>)}</select></>} /></div>
      <div className="row cross-save"><b className="small">Download</b>
        {([['All measures', 'ml_cross_results.tsv', resultTable], ['Predictions', 'ml_cross_predictions.tsv', predictionTable], ['Taxa of each table', 'ml_cross_taxa_status.tsv', taxaTable]] as const).map(([label, file, table]) => <button key={file} type="button" className="btn small" onClick={() => { const t = table(out); download(file, figureTable(crossNotes(out, tried), t.head, t.rows)); }}>{label}</button>)}
        <button type="button" className="btn small" onClick={() => download('ml_cross_settings.json', JSON.stringify(crossManifest(out, `MADAME ${__APP_VERSION__} (${__REVISION__})`, tried), null, 2))}>Settings</button></div>
      <Research />
    </div>
    <LeftOut out={out} metric={metric} model={model} setModel={setModel} />
    <CellDetails ctx={ctx} out={out} cell={cell} model={model} card={detail} />
    <CrossAgreement ctx={ctx} out={out} model={model} models={modelPick} />
  </>;
}

/** Every left-out study, for every model: does another kind of model travel better? */
function LeftOut({ out, metric, model, setModel }: { out: CrossOutput; metric: MetricId; model: ModelId; setModel: (m: ModelId) => void }) {
  const cells = out.cells.filter((c) => c.scheme === 'loso'), m = metricInfo(metric), ids = MODELS.filter((x) => cells.some((c) => c.runs.some((r) => r.id === x.id))), mean = out.loso;
  if (!cells.length) return null;
  const say = wordsOf(out), whole = mean ? ids.filter((x) => mean.metrics[x.id]) : [], says = mean && whole.length > 1 ? verdict(whole, mean.metrics as Parameters<typeof verdict>[1], mean.differences, metric).text : '', chance = cells.map((c) => chanceOf(metric, c));
  const save = () => download('ml_cross_left_out.tsv', figureTable([['table', say`${m.label} of each left-out study`], ...crossNotes(out), ['mean', say('every study with the same weight')]], ['model', ...cells.flatMap((c) => { const n = out.studies[c.test].name; return [n, `${n} low`, `${n} high`]; }), 'mean', 'mean low', 'mean high'], ids.map((x) => [x.name, ...[...cells.map((c) => c.metrics[x.id]?.[metric]), mean?.metrics[x.id]?.[metric]].flatMap((e) => [e?.value, ...(e?.ci ?? [NaN, NaN])].map((v) => (v !== undefined && Number.isFinite(v) ? v : 'not defined')))])));
  return (
    <div className="card">
      <h2>{say('Each study predicted by all the others')}</h2>
      <p className="lede">{says || say`${m.label} of each study that was left out of training.`} {says && <Hint>{say('The mean over the studies, and the differences between models, from the same draws of test samples. The studies are taken as given.')} Choosing the model that looks best in this table and reporting its value here is too favourable.</Hint>}</p>
      <div className="scroll"><table className="data">
        <thead><tr><th>Model</th>{cells.map((c) => <th key={c.id}>{out.studies[c.test].name}</th>)}<th>Mean</th></tr></thead>
        <tbody>{ids.map((x) => <tr key={x.id}><td>{ids.length > 1 ? <button type="button" className="row-btn" aria-pressed={x.id === model} onClick={() => setModel(x.id)}>{x.name}</button> : <b>{x.name}</b>}</td>
          {[...cells.map((c) => c.metrics[x.id]?.[metric]), mean?.metrics[x.id]?.[metric]].map((e, k) => <td key={k}>{e && Number.isFinite(e.value) ? <><b>{num(e.value)}</b><br /><span className="small muted">{range(e.ci, 2)}</span></> : <span className="muted">not available</span>}</td>)}</tr>)}</tbody>
        {chance[0] !== undefined && <tfoot><tr><td className="muted">Guessing</td>{chance.map((v, k) => <td key={k} className="muted">{num(v!, 2)}</td>)}<td className="muted">{num(chance.reduce<number>((a, b) => a + b!, 0) / chance.length, 2)}</td></tr></tfoot>}
      </table></div>
      <p className="small muted">{m.what} <button type="button" className="link-btn" onClick={save}>Download this table</button></p>
    </div>
  );
}
