// "Cross-study validation": does a model that learned from some studies predict another one? The choices, the matrix of all tests, the
// left-out studies side by side for all models, and one test in detail.
import { useEffect, useMemo, useState } from 'react';
import { oneOf, useKept } from '../../../app/kept';
import type { Ctx } from '../../../app/context';
import { isMissing } from '../../../lib/core/missing';
import { download } from '../../../lib/io/export';
import { noteModels } from '../../../lib/io/figureModels';
import { figureTable } from '../../../lib/io/figureTable';
import { likelyStudyField, sameGroups, splitStudies, studyFields, studyLevels, usableStudies } from '../../../lib/methods/evidence';
import { CROSS_DEFAULTS, type CrossOptions, type CrossOutput, type Scheme } from '../../../lib/ml/crossStudy';
import type { MetricId, ModelId } from '../../../lib/ml/types';
import { About, Empty, Field, Hint, RunButton, TaskProgress } from '../../../ui';
import { idOf, useTask } from '../../../workers/useTask';
import { choiceKey, noteTried, paramsOf, SHARED, thresholdOf, triedOn, triedText, usable, type Shared } from './choices';
import { CellDetails } from './CrossCell';
import { CrossMatrix } from './CrossMatrix';
import { CrossAgreement } from './CrossTaxa';
import { SHOWN, chanceOf, crossManifest, crossNotes, headline, overlapText, predictionTable, resultTable, secondsFor, taxaTable, timeText } from './CrossText';
import { MODELS, metricInfo } from './models';
import { noteCrossed } from './seen';
import { ModelPicker, SharedFields, sharedText } from './Parameters';
import { listed, num, range, times, verdict } from './sentences';
import './ml.css';
import './Cross.css';

const LOADED = ' loaded'; // no field name starts with a space
/** the choices of this tab; the shared ones start as the engine starts */
interface Setup extends Shared, Pick<CrossOptions, 'schemes' | 'panel' | 'folds' | 'repeats'> { models: ModelId[]; source: string | null }
const { schemes, panel, folds, repeats } = CROSS_DEFAULTS, START: Setup = { ...SHARED, schemes, panel, folds, repeats, shuffles: CROSS_DEFAULTS.shuffles, models: ['lasso', 'forest'], source: null };
const SCHEMES: { id: Scheme; label: string; what: string }[] = [
  { id: 'loso', label: 'Leave one study out', what: 'Learn from all other studies, test on the one left out.' },
  { id: 'transfer', label: 'From one study to another', what: 'Learn from one study, test on another: every pair.' },
  { id: 'within', label: 'Within each study', what: 'Cross-validation inside one study, for comparison.' },
];

const known = (s: Setup) => usable(s) && s.models.every((id) => MODELS.some((m) => m.id === id)) && s.schemes.every((id) => SCHEMES.some((x) => x.id === id)) && ['training', 'shared'].includes(s.panel) && [s.folds, s.repeats].every((v) => Number.isInteger(v) && v > 0 && v <= 20);

export function CrossStudyML({ ctx }: { ctx: Ctx }) {
  const { ds, st } = ctx, [setup, set] = useKept<Setup>('cross-study models', START, known), change = (p: Partial<Setup>) => set((s) => ({ ...s, ...p }));
  const splits = useMemo(() => studyFields(ds, st), [ds, ctx.analysisKey]), ready = useMemo(() => usableStudies(ctx.studies, st.groupA, st.groupB), [ctx.studies, st.groupA, st.groupB]);
  const sources = [...splits, ...(ready.length >= 2 ? [LOADED] : [])], usual = likelyStudyField(splits) || (ready.length >= 2 && ready.every((s) => sameGroups(s, st.groupA, st.groupB)) ? LOADED : ''), source = setup.source !== null && sources.includes(setup.source) ? setup.source : usual;
  const studies = useMemo(() => (source === LOADED ? ready : source ? splitStudies(ds, st, source) : []), [source, ready, ds, ctx.analysisKey]);
  // what a field cannot place: nothing leaves the analysis without being named
  const small = source && source !== LOADED ? studyLevels(ds, st, source).small : ctx.studies.filter((s) => source === LOADED && !ready.some((r) => r.id === s.id)).map((s) => s.name);
  const homeless = source && source !== LOADED ? ds.samples.filter((s) => [st.groupA, st.groupB].includes(ds.metadata[s]?.[st.groupField] ?? '') && isMissing(ds.metadata[s]?.[source])).length : 0;
  const schemes = setup.schemes.filter((s) => s !== 'loso' || studies.length > 2), { models, source: _s, cut: _c, ...rest } = setup, { params, problem } = paramsOf(setup.params, models), options: Partial<CrossOptions> = { ...rest, threshold: thresholdOf(setup), params, schemes };
  const key = JSON.stringify([ctx.analysisKey, source, studies.map((s) => [s.name, s.field, s.a, s.b, source === LOADED ? idOf(s.ds) : 0]), models, options, problem]);
  const task = useTask('mlCrossStudy', () => (problem ? null : { studies, settings: st, models, options }), key, { auto: false, cache: true }), out = task.data;
  useEffect(() => noteCrossed(ctx, key, source === LOADED), [key]);
  const [ran, setRan] = useState('');
  // the same samples as on the tab Compare models count together
  const everyone = studies.flatMap((s) => s.ds.samples.filter((x) => [s.a, s.b].includes(s.ds.metadata[x]?.[s.field] ?? ''))), tried = triedOn(source === LOADED ? LOADED : ds.name, everyone);
  useEffect(() => { if (out) { noteTried(source === LOADED ? LOADED : ds.name, everyone, choiceKey(setup, models)); setRan(key); } }, [out, key]);
  const sizes = studies.map((s) => s.ds.samples.filter((x) => [s.a, s.b].includes(s.ds.metadata[x]?.[s.field] ?? '')).length), total = sizes.reduce((a, b) => a + b, 0), seconds = secondsFor(sizes, Math.min(300, ctx.proc.taxa.length), models, { ...setup, schemes });

  if (studies.length < 2) return (
    <div className="card"><h2>Does the prediction hold in other studies?</h2>
      <Empty text={<>This needs at least two studies, each with samples of both groups. {sources.length ? 'Choose below what names the study.' : ds.metaFields.length ? 'No metadata field splits these samples into such studies. Add studies on the Meta-analysis page, or load a table with a field that names the study.' : 'Add studies on the Meta-analysis page.'}</>}>
        <button type="button" className="btn" onClick={() => ctx.goto('meta')}>Open Meta-analysis</button></Empty>
      {sources.length > 0 && <div className="fields"><SourceField value={source} splits={splits} ready={ready.length} onChange={(v) => change({ source: v })} /></div>}
    </div>);
  return <>
    <div className="card">
      <h2>{out ? <Result out={out} /> : 'Does the prediction hold in other studies?'}</h2>
      <p className="lede">A model that only works in the study it learned from is of little use. Here models learn from some of your {studies.length} studies ({total.toLocaleString('en')} samples) and are tested on another one, which they have never seen.</p>
      {small.length > 0 && <p className="note info" role="status">Left out: {listed(small)}. Each study needs at least {source === LOADED ? 'two' : 'three'} samples in both groups.</p>}
      {homeless > 0 && <p className="note info" role="status">{times(homeless, 'sample')} without a value for {source} {homeless === 1 ? 'belongs' : 'belong'} to no study and {homeless === 1 ? 'is' : 'are'} left out.</p>}
      <div className="fields"><SourceField value={source} splits={splits} ready={ready.length} onChange={(v) => change({ source: v })} /></div>
      <ModelPicker picked={models} typed={setup.params} onPick={(ids) => change({ models: ids })} onTyped={(t) => change({ params: t })} />
      <fieldset className="cross-checks"><legend>Tests</legend>
        {SCHEMES.map((x) => <label key={x.id} title={x.what}><input type="checkbox" disabled={x.id === 'loso' && studies.length < 3} checked={schemes.includes(x.id)} onChange={(e) => change({ schemes: SCHEMES.map((v) => v.id).filter((id) => (id === x.id ? e.target.checked : setup.schemes.includes(id))) })} />{x.label}</label>)}
      </fieldset>
      {studies.length === 2 && <p className="small muted">With two studies, leaving one out is the same as testing one on the other.</p>}
      <details className="choices">
        <summary><b>Settings of all models</b> <span className="muted">{setup.panel === 'shared' && 'taxa found in every study, '}{sharedText(setup, setup.panel === 'training')}</span></summary>
        <SharedFields s={setup} change={change} prevalence={setup.panel === 'training'} shuffled="Shuffling the values of a taxon in the test study shows how much a model without weights relies on it; 0 leaves this out." rule={<Field label="Taxa are chosen on"><select value={setup.panel} onChange={(e) => change({ panel: e.target.value as Setup['panel'] })}><option value="training">the training studies</option><option value="shared">all studies</option></select></Field>}
          tests={schemes.includes('within') && <>
            <Field label="Folds within a study"><select value={setup.folds} onChange={(e) => change({ folds: +e.target.value })}>{[3, 5, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
            <Field label="Repeats within a study"><select value={setup.repeats} onChange={(e) => change({ repeats: +e.target.value })}>{[1, 2, 5, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field></>} />
        {setup.panel === 'shared' && <p className="small">Exploratory: only taxa found in every study are used, so whether a taxon is in the table of the test study helps to choose the taxa. Its groups are never used.</p>}
      </details>
      {problem && <p className="note" role="status">{problem}</p>}
      <div className="row"><RunButton task={task} disabled={!models.length || !schemes.length || !!problem} className={task.busy || out ? 'btn' : 'btn primary'}>{out ? 'Run again' : 'Test across studies'}</RunButton>
        {!out && !task.busy && !problem && <span className="small muted">{!models.length ? 'Choose a model.' : !schemes.length ? 'Choose a test.' : `Takes ${timeText(seconds)} on a laptop${seconds > 150 && schemes.length > 1 ? '. Leave one study out alone is much faster' : ''}. Nothing leaves your computer.`}</span>}</div>
      {task.busy && <TaskProgress label="Training and testing models" progress={task.progress} />}
      {task.error && <p className="note" role="alert">The test across studies failed: {task.error}</p>}
      {triedText(tried) && <p className="small">{triedText(tried)}</p>}
      {ran && ran !== key && !out && !task.busy && <p className="small muted">The choices above changed since the last run. Run it again to update the result.</p>}
      {out && overlapText(out).map((t) => <p key={t} className="note" role="alert">{t}</p>)}
      <p className="small muted">Research and exploratory use. Not a validated clinical diagnostic system. A prediction is not a cause.</p>
      <About>
        <p><b>Three tests.</b> Within a study, every sample is predicted by models that learned from other samples of the same study ({setup.folds} folds, repeated {setup.repeats} times). From one study to another, the model of one whole study is tested on another. Leave one study out trains on all other studies together. Only the last two say something about a new study.</p>
        <p><b>Nothing of the test study enters training.</b> The taxa, the 0.1% screen, the scaling, the settings of each model (by inner folds), the calibration of its probabilities and the cut are all taken from training samples. All models get the same samples, taxa and inner folds.</p>
        <p><b>Zero is not the same as unknown.</b> A taxon without a read in a study is zero there. A taxon without a row in a study's table was never seen, has another name in another profiler, or was removed before the table was published. Such taxa are offered to a model only when every training study has them. When the test study lacks one, the model has to take it as zero, and the number of these taxa is shown with the result.</p>
        <p><b>Filtering before publication.</b> Many public tables had rare taxa removed before they were shared, often by a rule over all samples of a collection, so the test study may have had a small part in which taxa exist at all. MADAME cannot see or undo this.</p>
        <p><b>Intervals</b> are 95% percentile intervals from {setup.draws.toLocaleString('en')} draws of test samples (whole subjects where they repeat) within the two groups. They hold for these trained models and these studies. How much a new study would differ shows better in the spread between the studies.</p>
        <p><b>The same samples twice.</b> Samples with the same measurements in two studies, and subjects or sample IDs that occur in two parts of one table, are left out of training when the other study is tested, and the number is shown.</p>
      </About>
    </div>
    {out && <Results ctx={ctx} out={out} tried={tried} />}
  </>;
}

const SourceField = ({ value, splits, ready, onChange }: { value: string; splits: string[]; ready: number; onChange: (v: string) => void }) =>
  <Field label="What is a study?"><select value={value} onChange={(e) => onChange(e.target.value)}>{!value && <option value="">choose</option>}{splits.map((f) => <option key={f} value={f}>{f} (open data)</option>)}{ready >= 2 && <option value={LOADED}>{ready} studies of Meta-analysis</option>}</select></Field>;

/** model and measure on screen; both are shared by all parts of the result */
function useShown(out: CrossOutput): [ModelId, (m: ModelId) => void, MetricId, (m: MetricId) => void] {
  const [model, setModel] = useKept<ModelId>('view ml cross model', 'lasso', oneOf(...MODELS.map((m) => m.id))), [metric, setMetric] = useKept<MetricId>('view ml cross metric', 'auroc', oneOf(...SHOWN)), ids = out.cells.flatMap((c) => c.runs.map((r) => r.id));
  return [ids.includes(model) ? model : ids[0] ?? model, setModel, metric, setMetric];
}
const Result = ({ out }: { out: CrossOutput }) => { const [model] = useShown(out); return <>{headline(out, model, 'auroc')}</>; };

function Results({ ctx, out, tried }: { ctx: Ctx; out: CrossOutput; /** choices of settings seen for these samples */ tried: number }) {
  const [model, setModel, metric, setMetric] = useShown(out), [chosen, pick] = useKept('view ml cross cell', ''), cell = out.cells.find((c) => c.id === chosen) ?? out.cells.find((c) => c.scheme === 'loso') ?? out.cells[0], ids = MODELS.filter((m) => out.cells.some((c) => c.runs.some((r) => r.id === m.id)));
  useEffect(() => noteModels('cross', out.cells.flatMap((c) => c.runs.filter((r) => !r.error))), [out]);
  if (!cell) return null;
  const modelPick = ids.length > 1 && <select aria-label="Model" value={model} onChange={(e) => setModel(e.target.value as ModelId)}>{ids.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>;
  return <>
    <div className="card"><CrossMatrix out={out} model={model} metric={metric} picked={cell.id} onPick={pick}
      tools={<>{modelPick}<select aria-label="Measure" value={metric} onChange={(e) => setMetric(e.target.value as MetricId)}>{SHOWN.map((m) => <option key={m} value={m}>{metricInfo(m).label}</option>)}</select></>} />
      <div className="row cross-save"><b className="small">Download</b>
        {([['All measures', 'ml_cross_results.tsv', resultTable], ['Predictions', 'ml_cross_predictions.tsv', predictionTable], ['Taxa of each table', 'ml_cross_taxa_status.tsv', taxaTable]] as const).map(([label, file, table]) => <button key={file} type="button" className="btn small" onClick={() => { const t = table(out); download(file, figureTable(crossNotes(out, tried), t.head, t.rows)); }}>{label}</button>)}
        <button type="button" className="btn small" onClick={() => download('ml_cross_settings.json', JSON.stringify(crossManifest(out, `MADAME ${__APP_VERSION__} (${__REVISION__})`, tried), null, 2))}>Settings</button></div>
    </div>
    <LeftOut out={out} metric={metric} model={model} setModel={setModel} />
    <CellDetails ctx={ctx} out={out} cell={cell} model={model} />
    <CrossAgreement ctx={ctx} out={out} model={model} models={modelPick} />
  </>;
}

/** Every left-out study, for every model: does another kind of model travel better? */
function LeftOut({ out, metric, model, setModel }: { out: CrossOutput; metric: MetricId; model: ModelId; setModel: (m: ModelId) => void }) {
  const cells = out.cells.filter((c) => c.scheme === 'loso'), m = metricInfo(metric), ids = MODELS.filter((x) => cells.some((c) => c.runs.some((r) => r.id === x.id))), mean = out.loso;
  if (!cells.length) return null;
  const whole = mean ? ids.filter((x) => mean.metrics[x.id]) : [], says = mean && whole.length > 1 ? verdict(whole, mean.metrics as Parameters<typeof verdict>[1], mean.differences, metric).text : '', chance = cells.map((c) => chanceOf(metric, c));
  const save = () => download('ml_cross_left_out.tsv', figureTable([['table', `${m.label} of each left-out study`], ...crossNotes(out), ['mean', 'every study with the same weight']], ['model', ...cells.flatMap((c) => { const n = out.studies[c.test].name; return [n, `${n} low`, `${n} high`]; }), 'mean', 'mean low', 'mean high'], ids.map((x) => [x.name, ...[...cells.map((c) => c.metrics[x.id]?.[metric]), mean?.metrics[x.id]?.[metric]].flatMap((e) => [e?.value, ...(e?.ci ?? [NaN, NaN])].map((v) => (v !== undefined && Number.isFinite(v) ? v : 'not defined')))])));
  return (
    <div className="card">
      <h2>Each study predicted by all the others</h2>
      <p className="lede">{says || `${m.label} of each study that was left out of training.`} {says && <Hint>The mean over the studies, and the differences between models, from the same draws of test samples. The studies are taken as given. Choosing the model that looks best in this table and reporting its value here is too favourable.</Hint>}</p>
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
