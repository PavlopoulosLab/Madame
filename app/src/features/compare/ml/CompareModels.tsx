// "Compare models": several classifiers on the same samples and the same splits, what the differences between them are worth, and a
// closer look at one of them.
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { fold } from '../../../app/Folds';
import { oneOf, useKept } from '../../../app/kept';
import type { Ctx } from '../../../app/context';
import { ONE } from '../../../lib/core/studyIdentity';
import { download } from '../../../lib/io/export';
import { noteModels } from '../../../lib/io/figureModels';
import { figureTable, splitNotes, type Note } from '../../../lib/io/figureTable';
import { TUNE_BY, USUAL_SETTINGS } from '../../../lib/ml/params';
import type { Evaluation, MetricId, ModelId, ModelRun, Plan } from '../../../lib/ml/types';
import { median } from '../../../lib/stats/stats';
import { About, Field, Figure, Hint, Lede, NumberField, RowButton, Seg } from '../../../ui';
import { Calibration } from '../../review/Profiles';
import { StudyField } from '../../studies/StudyField';
import { rowsName } from '../wording';
import AddedValue from './AddedValue';
import { CALIBRATION, parametersText, thresholdText } from './choices';
import { calibrationGroups, callsAt, meanProb } from './curves';
import Files from './Files';
import { ComparedCurves, ConfusionTable, INTERVAL, PerformancePlot, PredictionStrips, type Classes, type Line } from './figures';
import { METRICS, metricInfo, modelInfo } from './models';
import { changedShared, ChosenTable, KeepTogether, ModelParameters, ModelPicker, SharedFields } from './Parameters';
import { between, clear, listed, num, range, ranked, ridgeText, schemeText, signed, times, verdict } from './sentences';
import { passingTaxa, START, workload, type Base, type Comparison } from './setup';
import { Advanced, Fact, KeepOpen, list, Run, Tried, TwoGroups, useSteady, Warnings } from './Task';

export const classesOf = (ctx: Ctx, y: number[]): Classes => ({ y, names: [ctx.contrast.a, ctx.contrast.b], colours: [ctx.groupColor(ctx.st.groupA), ctx.groupColor(ctx.st.groupB)] });
export const lineOf = (run: ModelRun, metrics: Evaluation['metrics']): Line => { const m = modelInfo(run.id)!; return { id: run.id, name: m.name, colour: m.colour, dash: m.dash, prob: run.prob, metrics: metrics[run.id] }; };
/** What the files of this comparison say about how it was made. */
export function notesOf(ctx: Ctx, base: Base, cmp: Comparison, e: Evaluation): Note[] {
  const { setup, check, options } = cmp, n1 = e.y.filter(Boolean).length;
  return [['data', ctx.ds.name], ['predicted', `${ctx.contrast.b} (${n1} samples) against ${ctx.contrast.a} (${e.y.length - n1} samples)`], ['predictors', `${e.taxa} ${rowsName(ctx.ds, base.proc)}, filtered inside every training set`],
    ['tested by', schemeText(e.plan, e.plan.scheme === 'study' ? check.study : base.block)], ...splitNotes(e.plan.unit ?? 'study'), ['kept together', base.block || 'nothing'], ['seed', setup.seed],
    ['filter', `at least ${+(100 * e.prep.minMax).toFixed(6)}% of one training sample and found in at least ${+(100 * e.prep.minPrevalence).toFixed(4)}% of the training samples${e.prep.top ? `, then the ${e.prep.top} that separate the training groups best` : ''}`],
    ['abundances', e.prep.norm === 'log.std' ? 'log10 (x + 1e-5), standardised on the training samples; trees use the shares themselves' : 'CLR, standardised on the training samples; trees use the shares themselves'], ['class weights', setup.classWeight], ['threshold', thresholdText(options.threshold!)], ['probabilities', CALIBRATION[setup.calibration]],
    ['parameters', parametersText(e.runs.map((r) => r.id), options.params)], ['searched by', `${TUNE_BY[setup.tuneBy]} in ${setup.innerFolds} inner folds of every training set`], ['draws for the intervals', setup.draws], ['choices of settings evaluated on these samples in this visit', cmp.tried]];
}

type Question = 'algorithms' | 'metadata';
/** What both questions of this tab share: the test, the fields about studies, and the settings. */
export interface SharedParts { question: ReactNode; validation: ReactNode; study: ReactNode; /** `ids`: the models whose parameters are offered */ settings: (ids: ModelId[], shuffled: boolean) => ReactNode; metricPick: ReactNode }

export default function CompareModels({ ctx, base, cmp }: { ctx: Ctx; base: Base; cmp: Comparison }) {
  const { setup, change, identity } = cmp, [asked, ask] = useKept<Question>('compare models question', 'algorithms', oneOf('algorithms', 'metadata'));
  const [metric, setMetric] = useKept<MetricId>('view ml metric', 'auroc', oneOf(...METRICS.map((x) => x.id))), unit = identity.now?.kind ?? 'study';
  const parts: SharedParts = {
    question: <AskedField asked={asked} ask={ask} />,
    validation: <Field label="Validation"><select value={setup.scheme} onChange={(e) => change({ scheme: e.target.value as typeof setup.scheme })}>
      <option value="kfold">Cross-validation</option><option value="study">Leave one {ONE[unit]} out</option><option value="subject">Leave one {base.block ? 'subject' : 'sample'} out</option></select></Field>,
    study: setup.scheme === 'study' && <StudyField id={identity} />,
    metricPick: <select aria-label="Main measure" value={metric} onChange={(e) => setMetric(e.target.value as MetricId)}>{METRICS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>,
    settings: (ids, shuffled) => <Advanced changed={list([setup.scheme === 'kfold' && setup.folds !== START.folds && times(setup.folds, 'fold'), setup.scheme === 'kfold' && setup.repeats !== START.repeats && times(setup.repeats, 'repeat'), base.blockNote, changedShared(setup, ids)])}>
      <SharedFields s={setup} change={change} lead={<ModelParameters ids={ids} typed={setup.params} onTyped={(params) => change({ params })} />} shuffled={shuffled ? 'The importance of a taxon is how much the prediction suffers when its values are shuffled among the test samples; 0 leaves this out.' : ''} tests={<>{setup.scheme === 'kfold' && <>
        <Field label="Folds"><select value={setup.folds} onChange={(e) => change({ folds: +e.target.value })}>{[3, 5, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
        <Field label="Repeats"><select value={setup.repeats} onChange={(e) => change({ repeats: +e.target.value })}>{[1, 3, 5, 10, 20].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field></>}<KeepTogether base={base} /></>} />
    </Advanced>,
  };
  return <KeepOpen>{asked === 'metadata' ? <AddedValue ctx={ctx} base={base} cmp={cmp} metric={metric} parts={parts} /> : <Algorithms ctx={ctx} base={base} cmp={cmp} metric={metric} parts={parts} />}</KeepOpen>;
}
function AskedField({ asked, ask }: { asked: Question; ask: (q: Question) => void }) {
  const { ref, hold } = useSteady<HTMLDivElement>('question');
  return <Field label="What would you like to compare?" size="wide"><div ref={ref}><Seg value={asked} options={[{ value: 'algorithms', label: 'Classification algorithms' }, { value: 'metadata', label: 'Microbiome versus metadata' }]} onChange={(v) => { hold(); ask(v); }} /></div></Field>;
}

/** "5 folds, 3 repeats", or what is left out at a time. */
export const roundsText = (plan: Plan) => (plan.scheme === 'kfold' ? `${times(plan.folds, 'fold')}, ${times(plan.repeats.length, 'repeat')}` : times(plan.folds, 'training set'));
export const Research = () => <p className="small muted">Research use, not a clinical diagnostic system. A good prediction does not show that the taxa cause anything.</p>;

function Algorithms({ ctx, base, cmp, metric, parts }: { ctx: Ctx; base: Base; cmp: Comparison; metric: MetricId; parts: SharedParts }) {
  const { setup, change, check, models, task, run, stale } = cmp, { a, b } = ctx.contrast, ids = models.map((x) => x.id);
  const passing = useMemo(() => passingTaxa(base, setup), [base, setup.minMax, setup.minPrevalence, setup.top]), load = workload(check.plan, ids, passing, setup), sides = [1, 0].map((g) => check.y.filter((v) => v === g).length), unit = setup.scheme === 'study' ? check.study : base.block;
  const text = check.plan && schemeText(check.plan, unit), taxa = rowsName(ctx.ds, base.proc), results = run && run.runs.some((r) => !r.error) ? run : null;
  const notes = useMemo(() => (results ? notesOf(ctx, base, cmp, results) : []), [results, cmp.tried]);
  return <>
    <div className="card">
      <h2>Which algorithm performs best under the same validation design?</h2>
      <div className="fields">{parts.question}</div>
      <div className="fields ml-task"><TwoGroups ctx={ctx} />{parts.validation}<Fact label="Samples">{check.y.length}: {sides[0]} {b}, {sides[1]} {a}</Fact></div>
      {parts.study}
      <ModelPicker picked={setup.models} onPick={(v) => change({ models: v })} />
      <Lede title="How the models are compared" more={<>
        <p>Predicting <b>{b}</b> against <b>{a}</b> from {base.proc.taxa.length} {taxa} in {check.y.length} samples{text && <>, by {text}</>}. Every model gets the same samples and the same splits, and is tested only on samples it has not seen.</p>
        <p>One plan of training and test samples is drawn first and given to every model. Inside each training set the settings of a model are chosen by the {TUNE_BY[setup.tuneBy]} in {setup.innerFolds} inner folds, the same folds for every model. Without a choice of yours a model has at most {USUAL_SETTINGS} settings; of equally good settings the simplest wins.</p>
        <p>If you try many values and keep the best result, the result looks better than it is.</p>
        <p>Filters, scales, settings, probabilities and cuts are all fitted again on the training samples of every split. Probabilities: {CALIBRATION[setup.calibration]}.</p>
        <p>Values are computed in each repeat on all samples and then averaged. The 95% intervals draw the samples{base.block ? ` (all samples of a ${base.block} together)` : ''} again {setup.draws.toLocaleString('en')} times within the two groups. They take the fitted models as given, so they leave out the variation from training on other samples. The same draws serve every model, which is why two models can be compared with a narrower interval than their own.</p>
      </>}>Every model gets the same samples and the same splits.</Lede>
      {base.leftOut && <p className="note info" role="status">{base.leftOut}</p>}
      {check.lost > 0 && <p className="note info" role="status">{times(check.lost, 'sample')} without a value for {check.study} {check.lost === 1 ? 'is' : 'are'} left out.</p>}
      {(cmp.problem || check.error) && <p className="note" role="status">{cmp.problem || check.error}</p>}
      <Warnings list={check.warnings} />
      {parts.settings(ids, true)}
      <Run task={task} name="Compare selected models" disabled={!cmp.ready} busy={`Training ${times(models.length, 'model')}`} failed="The comparison failed" stale={stale}
        cost={!models.length ? 'Choose at least one algorithm.' : check.plan && !cmp.problem && <>{times(models.length, 'model')}, {roundsText(check.plan)}, about {times(load.fits, 'fit')}: {load.text}</>} />
      {!task.busy && !results && !cmp.problem && load.heavy && <p className="note info">This is a long calculation for a browser. Fewer repeats, models, values to search or shuffles make it shorter.</p>}
      <Tried n={cmp.tried} />
      {run?.warnings.map((w) => <p key={w} className="note info">{w}</p>)}
      {run?.runs.filter((r) => r.error && !run.warnings.some((w) => w.includes(r.error))).map((r) => <p key={r.id} className="note" role="status">{modelInfo(r.id)!.name} could not be trained: {r.error}</p>)}
    </div>
    {results && <Results ctx={ctx} base={base} cmp={cmp} e={results} metric={metric} metricPick={parts.metricPick} notes={notes} />}
    {results && <Files ctx={ctx} base={base} cmp={cmp} e={results} notes={notes} />}
  </>;
}

function Results({ ctx, base, cmp, e, metric, metricPick, notes }: { ctx: Ctx; base: Base; cmp: Comparison; e: Evaluation; metric: MetricId; metricPick: ReactNode; notes: Note[] }) {
  const classes = useMemo(() => classesOf(ctx, e.y), [e, ctx.contrast.a, ctx.contrast.b, ctx.palette]), ok = e.runs.filter((r) => !r.error), lines = useMemo(() => ok.map((r) => lineOf(r, e.metrics)), [e]);
  const [picked, setPicked] = useKept<string>('view ml model', ''), one = ok.find((r) => r.id === picked) ?? ok[0], detail = useRef<HTMLDivElement>(null);
  useEffect(() => noteModels('compare', ok), [e]);
  const v = verdict(lines, e.metrics, e.differences, metric), label = metricInfo(metric).label;
  // a model that is chosen in the chart is shown in detail below
  const pick = (id: string) => { setPicked(id); if (detail.current) fold(detail.current, false); };
  return <>
    <div className="card">
      <h2>{times(ok.length, 'model')} compared on the same {e.y.length} samples</h2>
      <div className="beside sub">
        <PerformancePlot lines={lines} classes={classes} metric={metric} notes={notes} picked={one.id} onPick={pick} tools={metricPick} />
        <aside>
          <p className="ml-verdict">{v.text}</p>
          {v.top && lines.length > 1 && <Differences lines={lines} e={e} metric={metric} notes={notes} />}
          {e.chosen && <Chosen e={e} label={label} metric={metric} by={TUNE_BY[cmp.setup.tuneBy]} />}
          <p className="small muted">Report every model you compared, not only the best row.</p>
          <About title="How far to trust these values">
            <p>Reporting only the best row is too favourable: the same samples that gave the numbers chose the row. The best row, picked afterwards, looks better than it is: by 0.04 AUROC in tests with seven models and nothing to find.{e.chosen && ' The value under “If a model is chosen automatically” does not have this fault.'}</p>
            <p>The intervals are somewhat too narrow: they describe the test samples and take the trained models as given. In tests on data with nothing to find, 11% of them left out 0.5 (5% would be right), and 10% of the differences between two models looked clear. An interval that only just misses 0.5 or 0 is weak evidence.</p>
            <p>With several pairs, one interval in twenty leaves out 0 by chance alone. The intervals are not corrected for the number of pairs.</p>
          </About>
          <Research />
        </aside>
      </div>
      <div className="grid2 sub">
        <ComparedCurves lines={lines} classes={classes} kind="roc" notes={notes} />
        <ComparedCurves lines={lines} classes={classes} kind="pr" notes={notes} />
      </div>
    </div>
    <div className="card" data-closed><AllMeasures e={e} lines={lines} metric={metric} notes={notes} />
      <h3>What training chose for every model</h3><p className="small muted">In {times(ok[0].folds.length, 'training set')}, by inner folds.</p><ChosenTable runs={ok} params={cmp.options.params} /></div>
    <OneModel ctx={ctx} cmp={cmp} e={e} run={one} ok={ok} classes={classes} notes={notes} setPicked={setPicked} card={detail} />
  </>;
}

/** Every pair of models with the difference of one measure. */
function Differences({ lines, e, metric, notes }: { lines: Line[]; e: Evaluation; metric: MetricId; notes: Note[] }) {
  const order = ranked(lines, e.metrics, metric), label = metricInfo(metric).label;
  const pairs = order.flatMap((a, i) => order.slice(i + 1).map((b) => ({ a, b, d: between(e.differences, a.id, b.id, metric) })));
  const save = () => download('ml_differences.tsv', figureTable([['table', 'Differences between models'], ...notes, ['interval', `${INTERVAL}; the same draws for both models`]], ['model', 'minus', 'measure', 'difference', 'low', 'high'],
    METRICS.flatMap((m) => order.flatMap((a, i) => order.slice(i + 1).map((b) => { const d = between(e.differences, a.id, b.id, m.id); return [a.name, b.name, m.label, d?.value ?? NaN, ...(d?.ci ?? [NaN, NaN])]; })))));
  return <details className="about"><summary>All {times(pairs.length, 'pair')} of models</summary><div>
    <div className="scroll"><table className="data ml-pairs"><thead><tr><th>Models</th><th>Difference of {label}</th></tr></thead>
      <tbody>{pairs.map(({ a, b, d }) => <tr key={a.id + b.id}><td>{a.name} minus {b.name}</td><td>{d ? <>{clear(d) ? <b>{signed(d.value)}</b> : signed(d.value)} <small>{range(d.ci)}{clear(d) ? '' : ', includes 0'}</small></> : 'not available'}</td></tr>)}</tbody></table></div>
    <p className="small"><button type="button" className="link-btn" onClick={save}>Download the differences of every measure</button></p>
  </div></details>;
}

const used = (r: ModelRun) => { const n = median(r.folds.map((f) => f.features.length)), k = r.folds[0]?.weights ? median(r.folds.map((f) => f.weights!.filter(Boolean).length)) : n; return { k, n }; };
const seconds = (ms: number) => (ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`);
function AllMeasures({ e, lines, metric, notes }: { e: Evaluation; lines: Line[]; metric: MetricId; notes: Note[] }) {
  const shown = [metricInfo(metric), ...METRICS.filter((m) => m.id !== metric)], order = ranked(lines, e.metrics, metric), runs = new Map(e.runs.map((r) => [r.id as string, r]));
  const save = () => download('ml_models.tsv', figureTable([['table', 'Models compared'], ...notes, ['value', 'mean over the repeats'], ['interval', INTERVAL]], ['model', ...METRICS.flatMap((m) => [m.label, `${m.label}: low`, `${m.label}: high`, `${m.label}: lowest repeat`, `${m.label}: highest repeat`]), 'taxa with a weight (median)', 'taxa offered after the filters (median)', 'training_seconds', 'prediction_seconds', 'probabilities'],
    order.map((l) => { const r = runs.get(l.id)!, u = used(r); return [l.name, ...METRICS.flatMap((m) => { const v = l.metrics[m.id]; return [v.value, ...v.ci, Math.min(...v.repeats), Math.max(...v.repeats)]; }), u.k, u.n, r.fitMs / 1000, r.predictMs / 1000, r.calibrated === 'platt' ? 'Platt scaling on training samples' : 'of the model']; })));
  return (
    <Figure title="Every measure and the chosen parameters" name="ml_models" onCsv={save} subtitle={<>Mean over the repeats, with the 95% interval below. Click a column to sort. <Hint>{METRICS.map((m) => `${m.label}: ${m.what}`).join(' ')}</Hint></>}>
      <div className="scroll"><table className="data ml-table">
        <thead><tr><th>Model</th>{shown.map((m) => <th key={m.id} className={m.id === metric ? 'main' : undefined}>{m.label}</th>)}<th>Taxa used</th><th>Probabilities</th><th>Training</th><th>Prediction</th></tr></thead>
        <tbody>{order.map((l) => { const r = runs.get(l.id)!, u = used(r); return <tr key={l.id}><td><b>{l.name}</b></td>
          {shown.map((m) => { const v = l.metrics[m.id]; return <td key={m.id} className={m.id === metric ? 'main' : undefined}>{Number.isFinite(v.value) ? <>{num(v.value)} <small>{range(v.ci, 2)}</small></> : '–'}</td>; })}
          <td>{Math.round(u.k)} <small>{u.k < u.n ? `of ${Math.round(u.n)}` : 'all that passed'}</small></td><td>{r.calibrated === 'platt' ? 'Platt scaling' : 'of the model'}</td><td>{seconds(r.fitMs)}</td><td>{seconds(r.predictMs)}</td></tr>; })}</tbody>
      </table></div>
      {lines.some((l) => METRICS.some((m) => !Number.isFinite(l.metrics[m.id].value))) && <p className="small muted">A dash means that the measure is not defined, for example the precision of a model that calls nobody positive in some repeat.</p>}
    </Figure>
  );
}

function Chosen({ e, metric, label, by }: { e: Evaluation; metric: MetricId; label: string; by: string }) {
  const c = e.chosen!, count = new Map<string, number>(), v = c.metrics[metric];
  c.picks.forEach((p) => count.set(p.id, (count.get(p.id) ?? 0) + 1));
  return <div className="ml-chosen"><h3>If a model is chosen automatically</h3>
    <p>Taking the model with the best inner {by} in every training set gives {label} {num(v.value)} ({range(v.ci)}). It took {listed([...count].sort((x, y) => y[1] - x[1]).map(([id, n]) => `${modelInfo(id)!.name} ${times(n, 'time')}`))}. <Hint>The choice is made inside the training samples, so the test samples had no part in it and this value is not flattered by the choice. It is the value to report for “the best of these models”.</Hint></p></div>;
}

function OneModel({ ctx, cmp, e, run, ok, classes, notes: shared, setPicked, card }: { ctx: Ctx; cmp: Comparison; e: Evaluation; run: ModelRun; ok: ModelRun[]; classes: Classes; notes: Note[]; setPicked: (id: string) => void; card: RefObject<HTMLDivElement> }) {
  const [own, setOwn] = useState<number | null>(null), name = modelInfo(run.id)!.name, line = lineOf(run, e.metrics), pred = useMemo(() => meanProb(run.prob), [run]), groups = useMemo(() => calibrationGroups(pred, e.y), [pred, e.y]);
  const notes: Note[] = [['model', name], ...shared], cuts = new Set(run.folds.map((f) => f.threshold)), cut = own ?? (cuts.size === 1 ? [...cuts][0] : NaN), p = e.y.filter(Boolean).length / e.y.length;
  const label = run.calibrated === 'platt' ? 'by Platt scaling, fitted on training samples' : 'given by the model itself', size = groups.length ? Math.round(e.y.length / groups.length) : 0;
  const openSample = (s: string) => { ctx.focus('samples', s); ctx.goto('samples'); }, missed = useMemo(() => e.y.map((v, i) => run.call.filter((c) => c[i] !== v).length / run.call.length), [run, e.y]);
  const wrong = useMemo(() => pred.map((_, i) => i).filter((i) => missed[i] > 0.5).sort((i, j) => Math.abs(pred[j] - e.y[j]) - Math.abs(pred[i] - e.y[i])).slice(0, 5), [pred, missed, e.y]);
  const inner = run.folds.map((f) => (cmp.setup.tuneBy === 'ap' ? f.innerAp : f.innerAuroc) ?? NaN).filter(Number.isFinite);
  return (
    <div className="card" data-closed ref={card}>
      <h2>One model in detail</h2>
      <div className="fields"><Field label="Model"><select value={run.id} onChange={(ev) => setPicked(ev.target.value)}>{ok.map((r) => <option key={r.id} value={r.id}>{modelInfo(r.id)!.name}</option>)}</select></Field></div>
      <div className="grid2 sub">
        <PredictionStrips line={line} pred={pred} samples={e.samples} classes={classes} cut={cut} notes={notes} label={label} onPick={openSample} />
        <Calibration pred={pred} y={e.y} name="ml_calibration" title="Are the probabilities right?" points={groups}
          lead={`Each point is a group of about ${size} samples with similar predictions. On the dashed line, the predicted and the observed share agree. Brier score ${num(e.metrics[run.id].brier.value)}, against ${num(p * (1 - p))} for always naming the overall share (lower is better).`}
          foot={`${ridgeText(run)}Probabilities ${label}. Lines are 95% intervals of the observed share. Each sample counts once, with its mean over the repeats.`}
          save={() => download('ml_calibration.tsv', figureTable([['figure', 'Calibration'], ...notes, ['probability', label], ['groups', 'about equal numbers of samples along the mean predicted probability'], ['interval', '95% Wilson score interval of the observed share']], ['group', 'samples', 'from', 'to', 'predicted', 'observed', 'low', 'high'], groups.map((g, k) => [k + 1, g.n, g.from, g.to, g.prob, g.rate, ...g.ci])))} />
        <ConfusionTable call={own === null ? run.call : callsAt(run.prob, own)} classes={classes} notes={notes} name={name}
          how={own !== null ? `For a look only: called ${classes.names[1]} from a probability of ${own}. A cut chosen on this table would be too favourable.` : cuts.size === 1 ? `Called ${classes.names[1]} from a probability of ${cut}.` : `Called ${classes.names[1]} at the cut with the best balanced accuracy in each training set (${num(Math.min(...cuts), 2)} to ${num(Math.max(...cuts), 2)}).`}
          tools={<><span className="ml-cut"><span>Try a cut of</span> <NumberField label="Try another cut of the probability" value={own ?? (Number.isFinite(cut) ? cut : 0.5)} min={0} max={1} step={0.05} onCommit={setOwn} /></span>{own !== null && <button type="button" className="btn small" onClick={() => setOwn(null)}>As tested</button>}</>} />
        <div><h3>What training chose</h3>
          <ChosenTable runs={[run]} params={cmp.options.params} />
          <p className="small muted">In each of the {run.folds.length} training sets, by inner folds.{inner.length > 0 && <> The median {TUNE_BY[cmp.setup.tuneBy]} there is {num(median(inner))}.</>}</p>
          <h3>Furthest from the truth</h3>
          <p className="small muted">{wrong.length ? 'Samples in the wrong group in most repeats, the clearest first. They may be unusual, or carry the wrong label.' : 'No sample was put in the wrong group in most repeats.'}</p>
          <ul className="ml-wrong">{wrong.map((i) => <li key={e.samples[i]}><RowButton onClick={() => openSample(e.samples[i])}>{e.samples[i]}</RowButton> <small>{classes.names[e.y[i]]}, probability of {classes.names[1]} {num(pred[i], 2)}</small></li>)}</ul></div>
      </div>
    </div>
  );
}
