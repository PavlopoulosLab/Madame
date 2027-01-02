// "Does the microbiome add predictive information?" One classifier three times, on the same samples and splits: with the chosen
// metadata, with the taxa, and with both. No field is chosen for the user, and fields that may give the outcome away say why.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { oneOf, useKept } from '../../../app/kept';
import type { Ctx } from '../../../app/context';
import { repeatedSubjects } from '../../../lib/core/repeats';
import { losses, lossNotes, tallyBy } from '../../../lib/core/completeness';
import { NO_STUDIES } from '../../../lib/core/studyIdentity';
import { download } from '../../../lib/io/export';
import { noteModels } from '../../../lib/io/figureModels';
import { figureTable, type Note } from '../../../lib/io/figureTable';
import { metadataTables, type EvaluateOptions, type MetadataAnswer, type Source } from '../../../lib/ml/evaluate';
import type { CalibrationId } from '../../../lib/ml/metrics';
import { checkPlan } from '../../../lib/ml/plan';
import { metadataQuestion, screenPredictors, type Predictor } from '../../../lib/ml/screen';
import type { MetricId, ModelId } from '../../../lib/ml/types';
import { runTask } from '../../../workers/pool';
import { useTask } from '../../../workers/useTask';
import { About, Empty, Field, Hint, Lede } from '../../../ui';
import { choiceKey, noteTried, parametersText, paramsOf } from './choices';
import { classesOf, Research, roundsText, type SharedParts } from './CompareModels';
import { ComparedCurves, INTERVAL, PerformancePlot, type Line } from './figures';
import { MODELS, metricInfo, modelInfo } from './models';
import { ChosenTable } from './Parameters';
import { addedText, clear, num, range, schemeText, signed, times } from './sentences';
import { batchesOf, measuredText, optionsOf, planOptions, workload, type Base, type Comparison } from './setup';
import { Fact, Run, Tried, TwoGroups, useStale, Warnings } from './Task';

const LOOK: Record<Source, { colour: number; dash: string }> = { metadata: { colour: 4, dash: '4 2' }, microbiome: { colour: 0, dash: '' }, both: { colour: 2, dash: '10 3' } };
const SHOWN: MetricId[] = ['auroc', 'ap', 'brier'];
const PAIRS: { a: Source; b: Source; text: string }[] = [
  { a: 'both', b: 'metadata', text: 'What the microbiome adds to the metadata' }, { a: 'both', b: 'microbiome', text: 'What the metadata add to the microbiome' }, { a: 'microbiome', b: 'metadata', text: 'Microbiome only minus metadata only' }];
const CALIBRATION: Record<CalibrationId, string> = { slope: 'Calibration slope (1 is right)', intercept: 'Calibration intercept (0 is right)' };
const SCALES: CalibrationId[] = ['slope', 'intercept'];

export default function AddedValue({ ctx, base, cmp, metric, parts }: { ctx: Ctx; base: Base; cmp: Comparison; metric: MetricId; parts: SharedParts }) {
  const { label } = metricInfo(metric), { ds, dsAll, st } = ctx, { setup, identity, check: whole } = cmp, { a, b } = ctx.contrast;
  const [chosen, setChosen] = useKept<string[]>('ml metadata', []), [model, setModel] = useKept<ModelId>('ml metadata model', 'lasso', oneOf(...MODELS.map((m) => m.id)));
  const fields = useMemo(() => screenPredictors(ds, base.ids, base.y, { outcome: st.groupField, groups: [a, b], subject: base.block || undefined, split: identity.now }), [ds, base, st.groupField, identity.now]);
  const usable = fields.filter((f) => f.usable), plain = usable.filter((f) => !f.suspicious), doubtful = usable.filter((f) => f.suspicious), no = fields.filter((f) => !f.usable && !f.flags.some((g) => g.id === 'outcome'));
  const use = usable.filter((f) => chosen.includes(f.field)).map((f) => f.field), flip = (f: string) => setChosen((v) => (v.includes(f) ? v.filter((x) => x !== f) : [...v, f]));
  const study = setup.scheme === 'study' ? whole.study : '', rowField = identity.now?.field || identity.suggestion;
  const q = useMemo(() => (use.length ? metadataQuestion(dsAll, ds, base.proc, st, use, { block: base.block || undefined, study: study || undefined }) : null), [dsAll, ds, base, ctx.analysisKey, use.join('\n'), study]);
  const plan = useMemo(() => {
    if (!q) return null;
    const o = { ...planOptions(setup, q.blocks, study ? q.samples.map((s) => ds.metadata[s][study]) : undefined), ...(setup.scheme === 'study' && { unit: whole.unit }) };
    if (setup.scheme === 'study' && !study) return { o, plan: null, error: NO_STUDIES, warnings: [] };
    return { o, ...checkPlan(q.y, o, { blocks: q.blocks, subjectField: base.block, batches: batchesOf(ds, q.samples, identity), repeats: repeatedSubjects(ds, q.samples, st.groupField), features: q.design.names.length, groups: [a, b] }) };
  }, [q, identity, setup.scheme, setup.folds, setup.repeats, setup.innerFolds, setup.seed, study]);
  const rows = useMemo(() => (q && rowField ? tallyBy(q.completeness, dsAll, st, rowField).filter((r) => r.eligible > 0) : []), [q, rowField]), lost = q ? q.all.n.missing : 0;
  const options = { ...optionsOf(setup, [model]), shuffles: 0 }, { problem } = paramsOf(setup.params, [model]), key = JSON.stringify([ctx.analysisKey, q?.samples, use, model, base.block, plan?.o, study && identity.key, options, problem]);
  const task = useTask('mlMetadata', () => (q && plan?.plan && !problem ? { design: q.design, y: q.y, samples: q.samples, model, plan: plan.o, options } : null), key, { auto: false, cache: true });
  // fields that overlap make some models far slower, which no formula foresees: a few fits are timed in the background, once the choice has settled
  const load = workload(plan?.plan ?? null, [model, model, model], 1, { ...setup, shuffles: 0 }), [timed, setTimed] = useState({ key: '', text: '' });
  useEffect(() => {
    if (!q || !plan?.plan || problem || task.busy || task.data || timed.key === key) return;
    let stop = () => {};
    const splits = plan.plan.repeats.flat().length, wait = setTimeout(() => {
      const run = runTask('mlMetadataTime', { design: q.design, y: q.y, model, plan: plan.o, options });
      stop = run.cancel;
      run.promise.then((s) => setTimed({ key, text: `: ${measuredText(s, splits, model, setup)}` }), () => {}); // without it the number of fits is there
    }, 400);
    return () => { clearTimeout(wait); stop(); };
  }, [key, task.busy, !task.data]);
  const stale = useStale(task, key);
  useEffect(() => { if (task.data) { noteTried(ds.name, base.ids, `${choiceKey(setup, [model])} ${JSON.stringify([...use].sort())}`); cmp.recount(); } }, [task.data, key]);
  const e = task.data, missing = q ? lossNotes(q.completeness, rows, q.all, losses(q.completeness, rows, q.all, ds, base.proc, base.block), dsAll, st, rowField).filter((n) => n.id !== 'population') : [];
  const row = (f: Predictor) => <label key={f.field} className={f.suspicious ? 'ml-doubt' : undefined}><input type="checkbox" checked={use.includes(f.field)} onChange={() => flip(f.field)} />
    <span>{f.field} <span className="muted">({f.kind === 'number' ? 'number' : `${f.levels} groups`}{f.recorded < f.total && `, missing in ${f.total - f.recorded}`})</span>{f.suspicious && f.flags.map((g) => <small key={g.id}>{g.text}</small>)}</span></label>;
  return (
    <>
    <div className="card">
      <h2>Does the microbiome add predictive information?</h2>
      <div className="fields">{parts.question}</div>
      <div className="fields ml-task"><TwoGroups ctx={ctx} />
        <Field label="Algorithm"><select value={model} onChange={(ev) => setModel(ev.target.value as ModelId)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
        {parts.validation}<Fact label="Samples">{q ? <>{q.y.length} of {q.all.eligible} with a value for every field</> : base.y.length}</Fact></div>
      {parts.study}
      <Lede title="How the three models are compared" more={<>
        <p>A model with age, sex or other metadata may predict {b} as well as the taxa do. Choose the fields, and the same classifier is trained three times on the same samples and splits: with the metadata, with the taxa, and with both.</p>
        <p>The metadata stand in the model beside the taxa and are treated alike: numbers are standardised, groups become one 0/1 column for every group beside the first. Samples without a value for a chosen field are left out of all three models, so the three are compared on the same people. Nothing is filled in.</p>
        <p><b>Target leakage.</b> A field that is known only because of the outcome, such as a treatment or a severity score, already contains the answer. The model then predicts well and says nothing.</p>
        <p>A difference is the model on the left minus the model on the right. Its interval uses the same {setup.draws.toLocaleString('en')} draws of samples for both. The three use the same classifier and the same number of settings, so a difference comes from the predictors. What the taxa predict alone says little if age or sex predict it as well.</p>
        <p>The metadata and the taxa together can do worse than the metadata alone. Many taxa without a signal get in the way of a few useful fields, most with ridge, least with the LASSO. This does not mean that the microbiome is useless, and no clear difference does not prove that it adds nothing.</p>
        <p>A better prediction does not show that the microbiome causes {b}, or that a test based on it would be useful. Fields that were not recorded may explain what the taxa seem to add.</p>
      </>}>One algorithm is trained with the metadata, with the taxa, and with both, on the samples with a value for every chosen field.</Lede>
      {!usable.length ? <Empty text="No metadata field can be used as a predictor here."><button type="button" className="btn" onClick={() => ctx.goto('data')}>Add metadata</button></Empty> : <>
        {plain.length > 0 && <fieldset className="ml-models ml-fields"><legend>Metadata to use</legend>{plain.map(row)}</fieldset>}
        {doubtful.length > 0 && <fieldset className="ml-models ml-fields"><legend>May already contain the answer (target leakage)</legend><p className="small muted">Tick one only if it is known before {b} is.</p>{doubtful.map(row)}</fieldset>}
      </>}
      {no.length > 0 && <About inline title={`${times(no.length, 'field')} that cannot be used`}><ul className="ml-reasons">{no.map((f) => <li key={f.field}><b>{f.field}</b>: {f.flags.map((g) => g.text).join(' ')}</li>)}</ul></About>}
      {use.length > 0 && q && <>
        {lost > 0 && <p>{times(lost, 'sample')} {lost === 1 ? 'is' : 'are'} left out of all three models; {q.all.after[1]} {b} and {q.all.after[0]} {a} stay.</p>}
        {missing.map((n) => <p key={n.id} className="note" role="status">{n.text}</p>)}
        {lost > 0 && rows.length > 1 && <About inline title={`Samples kept by ${rowField}`}><div className="scroll"><table className="data"><thead><tr><th>{rowField}</th><th>Kept</th><th>Left out</th><th>{b}</th><th>{a}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.level}><td>{r.level}</td><td>{r.n.used ? r.n.used : '0, no sample left'}</td><td>{r.n.missing}</td><td>{r.after[1]} of {r.before[1]}</td><td>{r.after[0]} of {r.before[0]}</td></tr>)}</tbody></table></div></About>}
        {(problem || plan?.error) && <p className="note" role="status">{problem || plan?.error}</p>}
        <Warnings list={plan?.warnings ?? []} />
      </>}
      {usable.length > 0 && <>
        {parts.settings([model], false)}
        <Run task={task} name="Compare the three" disabled={!plan?.plan || !!problem} busy="Training with the metadata, the taxa and both" failed="The comparison failed" stale={stale}
          cost={!use.length ? 'Choose at least one metadata field.' : plan?.plan && !problem && <>3 models, {roundsText(plan.plan)}, about {times(load.fits, 'fit')}{timed.key === key && timed.text}</>} />
        <Tried n={cmp.tried} />
      </>}
    </div>
    {e && <div className="card"><Answer ctx={ctx} e={e} model={modelInfo(model)!.name} fields={use} metric={metric} metricPick={parts.metricPick} label={label} coding={q?.notes ?? []} params={options.params} tested={schemeText(e.plan, study || base.block)} seed={setup.seed} lost={lost} /></div>}
    </>
  );
}

function Answer({ ctx, e, model, fields, metric, metricPick, label, coding, params, tested, seed, lost }: { ctx: Ctx; e: MetadataAnswer; model: string; fields: string[]; metric: MetricId; metricPick: ReactNode; label: string; coding: string[]; params: EvaluateOptions['params']; tested: string; seed: number; lost: number }) {
  const classes = useMemo(() => classesOf(ctx, e.y), [e, ctx.contrast.a, ctx.contrast.b, ctx.palette]), ok = e.sources.filter((s) => !s.run.error), measures = [...new Set([metric, ...SHOWN])];
  useEffect(() => noteModels('sources', ok.map((s) => s.run)), [e]);
  const lines = useMemo(() => ok.map((s): Line => ({ id: s.source, name: s.name, ...LOOK[s.source], prob: s.run.prob, metrics: s.metrics })), [e]);
  const diff = (a: Source, b: Source, m: MetricId) => e.differences.find((d) => d.a === a && d.b === b && d.metric === m) ?? null, groups: [string, string] = [ctx.contrast.a, ctx.contrast.b];
  const notes: Note[] = [['data', ctx.ds.name], ['predicted', `${groups[1]} against ${groups[0]}, ${e.y.length} samples with a value for every field, ${lost} left out`], ['classifier', model], ['parameters', parametersText([e.sources[0].run.id], params)], ['metadata', fields.join(', ')], ...coding.map((c): Note => ['coded as', c]), ['tested by', tested], ['seed', seed]];
  const save = (which: 'models' | 'differences' | 'predictions') => () => { const t = metadataTables(e, groups)[which]; download(`ml_metadata_${which}.tsv`, figureTable([...notes, ['interval', INTERVAL]], t.head, t.rows)); };
  return <>
    <h2>{e.sources.length === ok.length ? <>Metadata, microbiome and both, on the same {e.y.length} samples</> : 'Metadata, microbiome and both'}</h2>
    <p className="ml-answer" role="status">{addedText(diff('both', 'metadata', metric), metric)}</p>
    {e.warnings.map((w) => <p key={w} className="note info">{w}</p>)}
    <div className="beside sub">
      <PerformancePlot name="ml_sources" title="Metadata, microbiome and both" lines={lines} classes={classes} metric={metric} notes={notes} tools={metricPick} />
      <aside>
        <h3>Download</h3>
        <div className="row"><button type="button" className="btn small" onClick={save('models')}>All measures (TSV)</button><button type="button" className="btn small" onClick={save('differences')}>Differences (TSV)</button><button type="button" className="btn small" onClick={save('predictions')}>Predictions (TSV)</button></div>
        <Research />
      </aside>
    </div>
    <h3>What changes</h3>
    <div className="scroll"><table className="data ml-pairs" data-nosort><thead><tr><th>Difference</th>{measures.map((m) => <th key={m}>{metricInfo(m).label}</th>)}{SCALES.map((c) => <th key={c}>{CALIBRATION[c]}</th>)}</tr></thead>
      <tbody>{PAIRS.map((p) => <tr key={p.text}><td>{p.text}</td>{[...measures.map((m) => diff(p.a, p.b, m)), ...SCALES.map((c) => e.calibrationDifferences.find((d) => d.a === p.a && d.b === p.b && d.metric === c) ?? null)].map((d, k) => <td key={k}>{d && Number.isFinite(d.value) ? <>{clear(d) ? <b>{signed(d.value)}</b> : signed(d.value)} <small>{range(d.ci)}</small></> : '–'}</td>)}</tr>)}</tbody></table></div>
    <p className="small muted">Bold: the 95% interval leaves out 0. A negative change of the Brier score is an improvement.</p>
    <About inline title="All values of the three models">
    <div className="scroll"><table className="data ml-pairs"><thead><tr><th>Predictors</th>{measures.map((m) => <th key={m}>{metricInfo(m).label}</th>)}{SCALES.map((c) => <th key={c}>{CALIBRATION[c]}</th>)}</tr></thead>
      <tbody>{e.sources.map((s) => <tr key={s.source}><td><b>{s.name}</b>{s.run.error && <small>{s.run.error}</small>}</td>{[...measures.map((m) => s.metrics[m]), ...SCALES.map((c) => s.calibration[c])].map((v, k) => <td key={k}>{Number.isFinite(v.value) ? <>{num(v.value)} <small>{range(v.ci)}</small></> : '–'}</td>)}</tr>)}</tbody></table></div>
    <p className="small muted">A calibration slope below 1 means that the probabilities are too extreme, above 1 too timid. <Hint>Slope and intercept of a logistic regression of the true group on the logit of the predicted probability.</Hint>{coding.length > 0 && <> Groups as columns: {coding.join(' ')}</>}</p></About>
    <About inline title="What training chose for the three"><ChosenTable runs={ok.map((s) => ({ ...s.run, label: s.name }))} params={params} /></About>
    <div className="grid2 sub">
      <ComparedCurves name="ml_sources" lines={lines} classes={classes} kind="roc" notes={notes} />
      <ComparedCurves name="ml_sources" lines={lines} classes={classes} kind="pr" notes={notes} />
    </div>
  </>;
}
