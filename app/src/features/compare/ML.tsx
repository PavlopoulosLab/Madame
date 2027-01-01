import { useEffect, useMemo, useState } from 'react';
import { fieldOr, oneOf, useKept } from '../../app/kept';
import { groupsOf, processDataset } from '../../lib/core/process';
import { isMissing } from '../../lib/core/missing';
import { useTask } from '../../workers/useTask';
import type { Ctx } from '../../app/context';
import { Calibration } from '../review/Profiles';
import RandomForest from './RandomForest';
import Balances from './Balances';
import { foldShift, foldWarning, confounderScreen, prCurve, rocCurve, type CVResult, type MLOptions, type Norm } from '../../lib/methods/ml';
import { ENET_ALPHA } from '../../lib/ml/params';
import { detectLongitudinal } from '../../lib/methods/longitudinal';
import { download, toTsv } from '../../lib/io/export';
import { Hint, About, CopyButton, Empty, Field, Figure, NumberField, RunButton, Seg, esc, fmtP, lin, trunc, TaskProgress, PHONE_W, phoneName, useNarrow, SubTabs } from '../../ui';
import { useRoving } from '../overlap/roving';
import NoGroups from './NoGroups';
import { leftOutText, rowsName, usableGroups } from './wording';
import { ridgeText } from './ml/sentences';
import { useComparison, type Base } from './ml/setup';
import CompareModels from './ml/CompareModels';
import Biomarkers from './ml/Biomarkers';
import { CrossStudyML } from './ml/CrossStudyML';
import './compare.css';
import './ml/ml.css';

type Model = 'lasso' | 'enet' | 'ridge';
/** `mix`: alpha of the elastic net, the only one that can be chosen */
const alphaOf = (model: Model, mix: number) => ({ lasso: 1, enet: mix, ridge: 0 })[model];
const nameOf = (model: Model, mix: number) => ({ lasso: 'LASSO (α = 1)', enet: `Elastic net (α = ${mix})`, ridge: 'Ridge (α = 0)' })[model];
const MODELS: Model[] = ['lasso', 'enet', 'ridge'];

/** DeLong gives an interval without width for complete separation and for a constant prediction: that is no estimate of the uncertainty. */
const flat = (ci: [number, number]) => ci[0] === ci[1];
const range = (auc: number, ci: [number, number], digits = 3) => (!flat(ci) ? `${ci[0].toFixed(digits)}–${ci[1].toFixed(digits)}` : auc === 0.5 ? 'none (same prediction for every sample)' : 'none (complete separation)');

interface Setup { model: Model; mix: number; norm: Norm; folds: number; repeats: number; seed: number }
const START: Setup = { model: 'lasso', mix: ENET_ALPHA, norm: 'log.std', folds: 5, repeats: 5, seed: 1 }, FOLDS = [3, 5, 10], REPEATS = [1, 3, 5, 10];
const known = (s: Setup) => MODELS.includes(s.model) && s.mix >= 0.01 && s.mix <= 0.99 && ['log.std', 'clr.std'].includes(s.norm) && FOLDS.includes(s.folds) && REPEATS.includes(s.repeats) && Number.isSafeInteger(s.seed);

export default function ML({ ctx }: { ctx: Ctx }) {
  const { st, ds } = ctx;
  // Retain explicit cohort restrictions, but leave feature selection to the training folds.
  const proc=useMemo(()=> processDataset(ds,{...st,minPrevalence:0,minRelAbundance:0,minCount:0,varDrop:0,normalisation:'relative'}),[ds,st.rank,st.minDepth]);
  const groups=useMemo(()=>groupsOf(ds,proc.samples,st.groupField),[ds,proc,st.groupField]);
  // a missing value is not a group, even when it was picked as one
  const members = (level: string) => (isMissing(level) ? [] : groups.get(level) ?? []);
  const idxA = useMemo(() => members(st.groupA), [groups, st.groupA]), idxB = useMemo(() => members(st.groupB), [groups, st.groupB]);
  const usable = usableGroups(ds, proc.samples, st.groupField);
  const leftOut = st.groupField ? leftOutText(usable.missing, st.groupField) : '';
  const guessBlock = useMemo(() => detectLongitudinal(ds).subject ?? '', [ds]);
  const [setup, setSetup] = useKept<Setup>('prediction setup', START, known), { model, mix, norm, folds, repeats, seed } = setup, change = (patch: Partial<Setup>) => setSetup((s) => ({ ...s, ...patch }));
  // null: nothing was chosen, so the field of the design or the one that looks like a subject
  const [ownBlock, setBlock] = useKept<string | null>('prediction block', null), block = fieldOr(ownBlock, ds.metaFields, st.design?.enabled && st.design.block ? st.design.block : guessBlock);

  const samples = useMemo(() => [...idxA, ...idxB], [idxA, idxB]);
  const y = useMemo(() => samples.map((_, i) => Number(i >= idxA.length)), [samples, idxA.length]);
  const feats = useMemo(() => proc.taxa.map((_, i) => i), [proc]);
  const key = JSON.stringify([ctx.analysisKey, samples, y, alphaOf(model, mix), norm, folds, repeats, seed, block]);
  const blocks = useMemo(() => block ? samples.map(j => ds.metadata[proc.samples[j]]?.[block] ?? '') : undefined,
    [block, samples, ds, proc]);
  const warning = foldWarning(y, folds, blocks);
  const canRun = !!st.groupField && st.groupA!==st.groupB && !!feats.length && !warning;

  const opts: MLOptions = { alpha: alphaOf(model, mix), folds, repeats, innerFolds: 5, nLambda: 30, norm, seed, blocks };
  // nested cross-validation; progress = outer folds done
  const task = useTask('crossValidate', () => ({ rel: samples.map((j) => Float64Array.from(proc.rel, (row) => row[j])), y, opts }), key, { auto: false, cache: true });
  const total = folds * repeats, done = Math.round(task.progress * total);
  const [ran, setRan] = useState(''); // key of the last run, to say when its result no longer applies
  useEffect(() => { if (task.data) setRan(key); }, [task.data, key]);
  const few = model !== 'ridge'; // ridge keeps every taxon, so how often one was selected says nothing
  const current = task.data ? { cv: task.data, feats, samples, y, opts } : null;
  const shift = current && foldShift([{ name: nameOf(model, mix).replace(/ \(.*/, ''), pooled: current.cv.auc.auc, within: current.cv.within ?? NaN }]);
  const conf = useMemo(() => confounderScreen(samples.map((j) => ds.metaFields.map((f) => ds.metadata[proc.samples[j]]?.[f] ?? '')), ds.metaFields, y).filter((c) => c.field !== st.groupField), [samples, ds, y, st.groupField]);
  const blockFields = ds.metaFields.filter((f) => { const v = new Set(ds.samples.map((s) => ds.metadata[s]?.[f])); return f === block || (v.size >= 2 && v.size < ds.samples.length && f !== st.groupField); });

  const keep = <Field label="Keep together (block)"><select aria-label="Keep together (block)" value={block} onChange={(e) => setBlock(e.target.value)}><option value="">none</option>{blockFields.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>;

  // the other tabs start from the same samples and keep the same samples together; they share one comparison
  const base = useMemo<Base>(() => ({ ds, proc, samples, ids: samples.map((j) => proc.samples[j]), y, block, blocks, setBlock, blockFields, leftOut }), [ds, proc, samples, y, block, blocks, leftOut]);
  const compared = useComparison(ctx, base);

  // without two groups there is nothing to predict; a numeric field can still be predicted by the balances below
  const two = st.groupA !== st.groupB && idxA.length >= 2 && idxB.length >= 2;
  if (!two || ctx.contrast.numeric) return <>
    <div className="card"><h2>Choose two groups to predict</h2>{ctx.contrast.numeric
      ? <Empty text="The variable of interest is numeric. Classification needs two groups."><button className="btn" onClick={() => ctx.openSettings('compare')}>Choose a categorical comparison</button></Empty>
      : <NoGroups ctx={ctx} what="Predicting a group">{leftOut}</NoGroups>}</div>
    {ds.metaFields.length > 0 && <>{!ctx.contrast.numeric && Object.keys(usable.groups).length > 1 && <RandomForest ctx={ctx} block={block} keep={keep} />}<Balances ctx={ctx} block={block} keep={keep} /></>}
    {ctx.studies.length >= 2 && <CrossStudyML ctx={ctx} />}
  </>;

  return (
    <SubTabs name="ml questions" label="Machine learning" tabs={[{ id: 'classification', label: 'Classification', content: <SubTabs name="ml" label="Methods" tabs={[{ id: 'classifier', label: 'Two-group classifier', content: <>
      <div className="card">
        <h2>{current ? <>The taxa predict {ctx.contrast.b} or {ctx.contrast.a} with AUROC {current.cv.auc.auc.toFixed(3)}</> : <>Predict {ctx.contrast.b} or {ctx.contrast.a} from the taxa</>}</h2>
        <p className="lede">{current ? '1 is a perfect prediction and 0.5 is guessing. Every sample was predicted by models that had not seen it.' : `You get a ROC curve, a prediction for each of the ${samples.length} samples, and the taxa that the model relies on.`} {block ? <>Samples of the same <b>{block}</b> are kept in the same fold.</> : 'If subjects were sampled repeatedly, keep their samples together.'}</p>
        {leftOut && <p className="note info" role="status">{leftOut}</p>}
        {warning && <p className="note" role="status">{warning}</p>}
        {task.error && <p className="note" role="alert">Training failed: {task.error}</p>}
        <div className="row"><RunButton task={task} disabled={!canRun} className={task.busy || current ? 'btn' : 'btn primary'}>{current ? 'Run again' : 'Train and evaluate'}</RunButton></div>
        <details className="choices">
          <summary><b>Model settings</b> <span className="muted">{nameOf(model, mix)}, {norm === 'clr.std' ? 'CLR' : 'log'} abundances, {folds} folds, repeated {repeats} {repeats === 1 ? 'time' : 'times'}{block && `, ${block} kept together`}</span></summary>
          <div className="fields snug">
            <Field label="Model"><select value={model} onChange={(e) => change({ model: e.target.value as Model })}>{MODELS.map((m) => <option key={m} value={m}>{nameOf(m, mix)}</option>)}</select></Field>
            {model === 'enet' && <Field label="Mix (alpha)" hint="Near 1 few taxa are kept, as by the LASSO; near 0 nearly all with small weights, as by ridge."><NumberField label="Mix (alpha)" value={mix} min={0.01} max={0.99} step={0.05} onCommit={(v) => change({ mix: v })} /></Field>}
            <Field label="Abundances"><select value={norm} onChange={(e) => change({ norm: e.target.value as Norm })}><option value="log.std">Log, standardised</option><option value="clr.std">CLR, standardised</option></select></Field>
            <Field label="Outer folds"><select aria-label="Outer folds" value={folds} onChange={(e) => change({ folds: +e.target.value })}>{FOLDS.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
            <Field label="Repeats"><select aria-label="Repeats" value={repeats} onChange={(e) => change({ repeats: +e.target.value })}>{REPEATS.map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
            {keep}
            <Field label="Random seed"><NumberField label="Random seed" value={seed} step={1} onCommit={(v) => change({ seed: v || 1 })} /></Field>
          </div>
        </details>
        {task.busy && <TaskProgress label={`Training models (${done} of ${total})`} progress={task.progress} />}
        {ran && ran !== key && !current && !task.busy && <p className="small muted">The choices above changed since the last run. Run it again to update the result.</p>}
        {current && <>
          {shift && <p className="note info">{shift}</p>}
          <div className="stats">
            <div className="stat"><b>{current.cv.auc.auc.toFixed(3)}</b><span>AUROC [{range(current.cv.auc.auc, current.cv.auc.ci, 2)}] approximate 95% interval, test cases only{repeats > 1 && `; from the mean of ${repeats} predictions per sample`}</span></div>
            <div className="stat"><b>{Math.min(...current.cv.aucRepeats).toFixed(2)}–{Math.max(...current.cv.aucRepeats).toFixed(2)}</b><span>AUROC range over {repeats} {repeats === 1 ? 'repeat' : 'repeats'}</span></div>
            <div className="stat"><b>{current.cv.ap.toFixed(3)}</b><span>average precision (baseline {current.cv.prevalence.toFixed(2)})</span></div>
            {few && <div className="stat"><b>{current.cv.weights.filter((w) => w.robustness >= 0.5).length}</b><span>taxa selected in ≥ 50% of models</span></div>}
          </div>
          <div className="grid2 sub">
            <Curves cv={current.cv} y={current.y} />
            <Predictions ids={current.samples.map(i=>proc.samples[i])} ctx={ctx} cv={current.cv} y={current.y} />
            <Calibration pred={current.cv.pred} y={current.y} foot={few ? undefined : `${ridgeText({ id: 'ridge', calibrated: 'model' })}The number beside each circle is its number of samples.`} />
            <Reporting ctx={ctx} cur={current} name={nameOf(model, mix)} conf={conf} />
          </div>
        </>}
        <About>
          <p>Follows SIAMCAT (Wirbel et al. 2021): log-standardised abundances, penalised logistic regression, λ tuned by inner cross-validation, repeated outer cross-validation with normalisation fitted only on training folds (no information leaks from test samples). For repeated samples of the same subject, set a blocking field so they never split across folds.</p>
          <p>This run: {samples.length} samples ({idxB.length} {ctx.contrast.b}, {idxA.length} {ctx.contrast.a}), {feats.length} candidate {rowsName(ds, proc)} (0.1% screen fitted in each training fold before scaling), and {folds * repeats} outer models, each tuned by up to 5-fold inner CV over 30 λ values.</p>
          <p>This logistic model keeps sample restrictions, minimum depth and explicit exclusions. It bypasses workspace prevalence, detection, count and variance screens so validation samples cannot select features. </p>
          {repeats > 1 && <p>The repeats are averaged before the AUROC is calculated. This steadies the predictions, so the AUROC is often a little above that of a single repeat. The tab Compare models shows the mean over the repeats instead.</p>}
          <p>The interval of the AUROC is approximate. It is the DeLong interval of the averaged predictions, so it describes the sampling of the test cases only. It leaves out the uncertainty from the overlapping training sets and says nothing about other populations. Test the model on other studies for that.</p>
        </About>
      </div>
      {current && <div className="card"><Weights ctx={{...ctx,proc}} cv={current.cv} feats={current.feats} name={nameOf(model, mix)} few={few} /></div>}
      {conf.length > 0 && <div className="card"><Confounders conf={conf} ctx={ctx} /></div>}
    </> }, { id: 'forest', label: 'Random forest', content: <RandomForest ctx={ctx} block={block} keep={keep} /> },
      { id: 'ratio', label: 'Log-ratio signature', content: <Balances ctx={ctx} block={block} keep={keep} /> }]} /> },
      { id: 'compare', label: 'Compare models', content: <CompareModels ctx={ctx} base={base} cmp={compared} /> },
      { id: 'biomarkers', label: 'Biomarkers', content: <Biomarkers ctx={ctx} base={base} cmp={compared} /> },
      { id: 'studies', label: 'Cross-study validation', content: <CrossStudyML ctx={ctx} /> }]} />
  );
}

function Curves({ cv, y }: { cv: CVResult; y: number[] }) {
  const narrow = useNarrow();
  const [kind, setKind] = useKept<'roc' | 'pr'>('view prediction curve', 'roc', oneOf('roc', 'pr'));
  const S = narrow ? PHONE_W : 400, m = 44;
  const x = lin(0, 1, m, S - 8), yy = lin(0, 1, S - m, 8);
  const path = (pts: [number, number][]) => 'M' + pts.map(([a, b]) => `${x(a).toFixed(1)},${yy(b).toFixed(1)}`).join('L');
  const main = kind === 'roc' ? rocCurve(cv.pred, y) : prCurve(cv.pred, y).pts;
  return (
    <Figure title={kind === 'roc' ? 'ROC curve' : 'Precision–recall curve'} name={`ml_${kind}`}
      subtitle={kind === 'roc' ? <>AUROC {cv.auc.auc.toFixed(3)}. <Hint>Thick line: predictions averaged over repeats. Thin lines: each repeat.</Hint></> : <>Average precision {cv.ap.toFixed(3)}. <Hint>The dashed line is a random classifier (class prevalence).</Hint></>}
      tools={<Seg value={kind} options={[{ value: 'roc', label: 'ROC' }, { value: 'pr', label: 'PR' }]} onChange={setKind} />}>
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label="Performance curve" className="small-plot" style={{ maxWidth: 440 }}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={yy(0)} y2={yy(1)} /><line className="gridline" x1={x(0)} x2={x(1)} y1={yy(t)} y2={yy(t)} /><text x={x(t)} y={S - m + 14} textAnchor="middle">{t}</text><text x={m - 4} y={yy(t) + 3} textAnchor="end">{t}</text></g>)}
        {kind === 'roc' ? <line x1={x(0)} y1={yy(0)} x2={x(1)} y2={yy(1)} stroke="var(--muted)" strokeDasharray="4 3" /> : <line x1={x(0)} y1={yy(cv.prevalence)} x2={x(1)} y2={yy(cv.prevalence)} stroke="var(--muted)" strokeDasharray="4 3" />}
        {cv.perRepeat.map((pr, k) => <path key={k} d={path(kind === 'roc' ? rocCurve(pr, y) : prCurve(pr, y).pts)} fill="none" stroke="var(--violet)" strokeOpacity={0.25} />)}
        <path d={path(main)} fill="none" stroke="var(--violet)" strokeWidth={2.5} />
        <text x={(m + S) / 2} y={S - 4} textAnchor="middle" fontSize={12}>{kind === 'roc' ? 'false positive rate' : 'recall'}</text>
        <text transform={`translate(12,${S / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>{kind === 'roc' ? 'true positive rate' : 'precision'}</text>
      </svg>
    </Figure>
  );
}

function Predictions({ ctx, cv, y, ids }: { ids:string[]; ctx: Ctx; cv: CVResult; y: number[] }) {
  const narrow = useNarrow();
  const W = narrow ? PHONE_W : 400, H = narrow ? 320 : 400, m = { l: 44, r: 10, t: 10, b: 36 };
  const yy = lin(0, 1, H - m.b, m.t);
  const cols = [ctx.contrast.a, ctx.contrast.b];
  const xc = (c: number) => m.l + (c + 0.5) * ((W - m.l - m.r) / 2);
  return (
    <Figure title="Out-of-fold predictions" name="ml_predictions" subtitle={`Probability of ${ctx.contrast.b} for each sample while it was left out of training, averaged over repeats.`}
      onCsv={() => download('ml_predictions.tsv', toTsv(['sample','class', 'probability'], cv.pred.map((p, i) => [ids[i],cols[y[i]], p])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Predictions by class" className="small-plot" style={{ maxWidth: 440 }}>
        {[0, 0.5, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={yy(t)} y2={yy(t)} /><text x={m.l - 4} y={yy(t) + 3} textAnchor="end">{t}</text></g>)}
        {cv.pred.map((p, i) => <circle key={i} cx={xc(y[i]) + ((((i * 9301 + 49297) % 233280) / 233280) - 0.5) * 70} cy={yy(p)} r={3.5} fill={y[i] ? 'var(--coral)' : 'var(--teal)'} fillOpacity={0.7} />)}
        {cols.map((c, k) => <text key={c} x={xc(k)} y={H - m.b + 16} textAnchor="middle" fontSize={12}>{trunc(c, 18)}</text>)}
      </svg>
    </Figure>
  );
}

function Weights({ ctx, cv, feats, name, few }: { ctx: Ctx; cv: CVResult; feats: number[]; name: string; /** the model leaves taxa out */ few: boolean }) {
  const narrow = useNarrow();
  const top = cv.weights.filter((w) => w.meanAbs > 0).slice(0, 25), { box, mark } = useRoving<SVGSVGElement>(top.length, '.roving', 'y');
  const W = narrow ? PHONE_W : 680, rh = 20, robustW = narrow ? 30 : 70, m = { l: narrow ? 118 : 210, r: !few ? 12 : narrow ? 74 : 126, t: 24, b: 12 };
  const H = m.t + top.length * rh + m.b;
  const lim = Math.max(1e-6, ...top.map((w) => Math.abs(w.median)));
  const x = lin(-lim, lim, m.l, W - m.r);
  return (
    <div className="beside">
    <Figure title="Taxa that drive the prediction" name="ml_weights"
      subtitle={<>Coral predicts {ctx.contrast.b}, teal predicts {ctx.contrast.a}. {few && 'The violet bar shows in how many models a taxon was used. '}Click a taxon to select it.</>}
      onCsv={() => download('ml_weights.tsv', toTsv(['taxon', 'median_relative_weight', 'mean_abs_weight', 'robustness'], cv.weights.map((w) => [ctx.proc.taxa[feats[w.feature]], w.median, w.meanAbs, w.robustness])))}>
      <svg viewBox={`0 0 ${W} ${H}`} ref={box} role="group" aria-label="Model weights" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
        <line x1={x(0)} x2={x(0)} y1={m.t - 4} y2={H - m.b} stroke="var(--ink)" />
        {few && <text x={W - m.r + 8} y={m.t - 8} fontSize={11} style={{ fill: 'var(--muted)' }}>robustness</text>}
        {top.map((w, i) => {
          const t = ctx.proc.taxa[feats[w.feature]], y = m.t + i * rh, used = `${(w.robustness * 100).toFixed(0)}%`;
          return (
            <g key={w.feature} className="roving" {...mark(i, () => ctx.toggle(t), () => `<b>${esc(t)}</b><br>median weight ${w.median.toFixed(3)}${few ? `, selected in ${used} of models` : ''}`)} aria-pressed={ctx.selected.has(t)} aria-label={`${t}: median weight ${w.median.toFixed(3)}${few ? `, selected in ${used} of models` : ''}`}>
              <rect className="roving-hit" x={0} y={y} width={W} height={rh} rx={4} fill="transparent" />
              <text x={m.l - 6} y={y + rh * 0.7} textAnchor="end" fontSize={12} fontWeight={ctx.selected.has(t) ? 700 : 400}>{narrow ? phoneName(t) : trunc(t, 30)}</text>
              <rect x={Math.min(x(0), x(w.median))} y={y + 3} width={Math.abs(x(w.median) - x(0))} height={rh - 6} rx={2} fill={w.median > 0 ? 'var(--coral)' : 'var(--teal)'} opacity={0.35 + 0.65 * w.robustness} />
              {few && <>
                <rect x={W - m.r + 8} y={y + 5} width={robustW} height={rh - 10} fill="var(--panel-2)" rx={3} />
                <rect x={W - m.r + 8} y={y + 5} width={robustW * w.robustness} height={rh - 10} fill="var(--violet)" rx={3} />
                <text x={W - m.r + 12 + robustW} y={y + rh * 0.7} fontSize={11} style={{ fill: 'var(--muted)' }}>{used}</text>
              </>}
            </g>
          );
        })}
      </svg>
    </Figure>
    <aside>
      <h3>Reading the weights</h3>
      {few ? <><p className="small muted">Prefer taxa used in at least half of the models. <Hint>Bars show the median relative weight across the {cv.models} cross-validation models ({name}). Robustness is the share of models in which the taxon has a non-zero weight.</Hint></p>
        <button className="btn small" onClick={() => ctx.setSelected(new Set(top.filter((w) => w.robustness >= 0.5).map((w) => ctx.proc.taxa[feats[w.feature]])))}>Select robust features</button></>
        : <p className="small muted">Ridge selects no taxa: every one has a weight, and only its size says something. The LASSO or the elastic net gives a short list. <Hint>Bars show the median relative weight across the {cv.models} cross-validation models ({name}).</Hint></p>}
    </aside>
    </div>
  );
}

function Confounders({ conf, ctx }: { conf: ReturnType<typeof confounderScreen>; ctx: Ctx }) {
  const flagged = conf.filter((c) => c.p < 0.05);
  return (
    <>
      <h2>{flagged.length ? <>{flagged.length} metadata {flagged.length === 1 ? 'field differs' : 'fields differ'} between {ctx.contrast.a} and {ctx.contrast.b}</> : <>No metadata field differs between {ctx.contrast.a} and {ctx.contrast.b}</>}</h2>
      <p className="lede">{flagged.length ? <>The model may learn such a field (a confounder) instead of the disease. Check that the prediction holds within its levels before you interpret it: <button type="button" className="link-btn" onClick={() => ctx.openSettings('data')}>filter the samples</button>.</>
        : 'None of the metadata variables differs significantly between the groups (p < 0.05).'}</p>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Variable</th><th>Type</th><th>Summary</th><th>p</th></tr></thead>
          <tbody>{[...conf].sort((a, b) => (Number.isNaN(a.p) ? 2 : a.p) - (Number.isNaN(b.p) ? 2 : b.p)).map((c) => <tr key={c.field}><td><b>{c.field}</b></td><td>{c.type}</td><td className="muted">{c.summary}</td><td style={{ color: c.p < 0.05 ? 'var(--coral-ink)' : undefined, fontWeight: c.p < 0.05 ? 700 : 400 }}>{isNaN(c.p) ? '–' : fmtP(c.p)}</td></tr>)}</tbody>
        </table>
      </div>
      <About title="How the fields are tested"><p>Metadata variables associated with the label can make a classifier learn the confounder instead of the disease (Wirbel et al. 2021; e.g. medication, country, sequencing batch). Numeric: Welch t-test; categorical: χ² test, or the same statistic over 2,000 permutations of the labels when a group is so small that fewer than five samples are expected in a cell.</p></About>
    </>
  );
}

function Reporting({ ctx, cur, name, conf }: { ctx: Ctx; cur: { cv: CVResult; feats: number[]; samples: number[]; y: number[]; opts: MLOptions }; name: string; conf: ReturnType<typeof confounderScreen> }) {
  const o = cur.opts;
  const nB = cur.y.filter((v) => v === 1).length;
  const text = `Data: ${cur.samples.length} samples (${nB} ${ctx.contrast.b}, ${cur.samples.length - nB} ${ctx.contrast.a}), ${cur.feats.length} candidate ${rowsName(ctx.ds, ctx.proc)} before training-fold screening for maximum relative abundance ≥ 0.1%. Workspace prevalence, detection, count and variance filters were bypassed. Optimisation: features were ${o.norm === 'log.std' ? 'log10-transformed (pseudocount 1e-5) and standardised' : 'CLR-transformed and standardised'} using parameters estimated on the training folds only; ${name} logistic regression (coordinate descent as in glmnet) with λ chosen from a 30-value path by up to 5-fold inner cross-validation maximising AUROC. Evaluation: ${o.repeats}× repeated ${o.folds}-fold stratified cross-validation${o.blocks ? ' with all samples of a subject kept in the same fold' : ''}; out-of-fold predictions were averaged over repeats. AUROC ${cur.cv.auc.auc.toFixed(3)} (approximate 95% interval ${range(cur.cv.auc.auc, cur.cv.auc.ci)}, DeLong method on the averaged predictions; it describes the sampling of the test cases only and leaves out the uncertainty from overlapping training sets), average precision ${cur.cv.ap.toFixed(3)} (prevalence ${cur.cv.prevalence.toFixed(2)}). ${conf.filter((c) => c.p < 0.05).length ? `Metadata associated with the label: ${conf.filter((c) => c.p < 0.05).map((c) => c.field).join(', ')}.` : 'No screened metadata variable reached unadjusted P < 0.05. Confounding remains possible.'} Implementation follows SIAMCAT (Wirbel et al. 2021); reporting follows the DOME recommendations (Walsh et al. 2021). Performance in other populations needs testing on other studies.`;
  return (
    <div>
      <h2>Text for your paper</h2>
      <p className="lede">Follows the DOME recommendations for reporting machine learning.</p>
      <p className="small">{text}</p>
      <CopyButton className="btn small" text={text}>Copy the text</CopyButton>
    </div>
  );
}
