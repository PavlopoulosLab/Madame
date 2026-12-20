import { useEffect, useMemo, useRef, useState } from 'react';
import { groupsOf, processDataset } from '../../lib/core/process';
import { idOf } from '../../workers/useTask';
import { Cancelled, runTask } from '../../workers/pool';
import type { Ctx } from '../../app/context';
import { Calibration } from '../review/Profiles';
import RandomForest from './RandomForest';
import Balances from './Balances';
import { foldWarning, confounderScreen, prCurve, rocCurve, type CVResult, type MLOptions, type Norm } from '../../lib/methods/ml';
import { detectLongitudinal } from '../../lib/methods/longitudinal';
import { download, toTsv } from '../../lib/io/export';
import { Field, Figure, GROUP_COLORS, Seg, diverging, esc, fmtP, hideTip, lin, showTip, trunc, TaskProgress } from '../../ui';

type Model = 'lasso' | 'enet' | 'ridge';
const ALPHA: Record<Model, number> = { lasso: 1, enet: 0.5, ridge: 0 };
const MODEL_NAME: Record<Model, string> = { lasso: 'LASSO (α = 1)', enet: 'Elastic net (α = 0.5)', ridge: 'Ridge (α = 0)' };

export default function ML({ ctx }: { ctx: Ctx }) {
  const { st, ds } = ctx;
  // Retain explicit cohort restrictions, but leave feature selection to the training folds.
  const proc=useMemo(()=> processDataset(ds,{...st,minPrevalence:0,minRelAbundance:0,minCount:0,varDrop:0,normalisation:'relative'}),[ds,st.rank,st.minDepth]);
  const groups=useMemo(()=>groupsOf(ds,proc.samples,st.groupField),[ds,proc,st.groupField]);
  const idxA = st.groupA ? groups.get(st.groupA) ?? [] : [], idxB = st.groupB ? groups.get(st.groupB) ?? [] : [];
  const [model, setModel] = useState<Model>('lasso');
  const [norm, setNorm] = useState<Norm>('log.std');
  const [folds, setFolds] = useState(5);
  const [repeats, setRepeats] = useState(5);
  const [seed, setSeed] = useState(1);
  const guessBlock = useMemo(() => detectLongitudinal(ds).subject ?? '', [ds]);
  const [block, setBlock] = useState(st.design?.enabled && st.design.block ? st.design.block : guessBlock);
  const [failure, setFailure] = useState('');
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const [res, setRes] = useState<{ cv: CVResult; key: string; feats: number[]; samples: number[]; y: number[]; opts: MLOptions } | null>(null);

  useEffect(()=>()=>cancelRef.current?.(),[]);
  const samples = useMemo(() => [...idxA, ...idxB], [idxA, idxB]);
  const y = useMemo(() => samples.map((_, i) => Number(i >= idxA.length)), [samples, idxA.length]);
  const feats = useMemo(() => proc.taxa.map((_, i) => i), [proc]);
  const key = JSON.stringify([ctx.analysisKey, samples, y, model, norm, folds, repeats, seed, block]);
  const blocks = useMemo(() => block ? samples.map(j => ds.metadata[proc.samples[j]]?.[block] ?? '') : undefined,
    [block, samples, ds, proc]);
  const warning = foldWarning(y, folds, blocks);
  useEffect(() => setFailure(''), [key]);
  const canRun = !!st.groupField && st.groupA!==st.groupB && !!feats.length && !warning && !ctx.contrast.numeric;

  const run = async () => {
    const rel = samples.map((j) => Float64Array.from(feats.map((i) => proc.rel[i][j])));
    setFailure('');
    const opts: MLOptions = { alpha: ALPHA[model], folds, repeats, innerFolds: 5, nLambda: 30, norm, seed, blocks };
    const total = folds * repeats;
    setProgress([0, total]);
    // nested cross-validation runs in a worker; progress = outer folds done
    const t = runTask('crossValidate', { rel, y, opts }, (f) => setProgress([Math.round(f * total), total]));
    cancelRef.current = t.cancel;
    try { const cv = await t.promise; setRes({ cv, key, feats, samples, y, opts }); }
    catch (e) { if (!(e instanceof Cancelled)) setFailure(`Training failed: ${(e as Error).message}`); }
    finally { setProgress(null); cancelRef.current = null; }
  };
  const current = res && res.key === key ? res : null;
  const conf = useMemo(() => confounderScreen(samples.map((j) => ds.metaFields.map((f) => ds.metadata[proc.samples[j]]?.[f] ?? '')), ds.metaFields, y).filter((c) => c.field !== st.groupField), [samples, ds, y, st.groupField]);
  const blockFields = ds.metaFields.filter((f) => { const v = new Set(ds.samples.map((s) => ds.metadata[s]?.[f])); return f === block || (v.size >= 2 && v.size < ds.samples.length && f !== st.groupField); });

  return (
    <>
      <div className="card">
        <h2>Machine learning: predict {ctx.contrast.b} vs {ctx.contrast.a}</h2>
        <p className="lede">Can the microbiome tell the groups apart, and which taxa drive the prediction? Follows SIAMCAT (Wirbel et al. 2021): log-standardised abundances, penalised logistic regression, λ tuned by inner cross-validation, repeated outer cross-validation with normalisation fitted only on training folds (no information leaks from test samples). {block ? <>Samples of the same <b>{block}</b> are kept in the same fold.</> : 'For repeated samples of the same subject, set a blocking field so they never split across folds.'}</p>
        <p className="small muted">This logistic model keeps sample restrictions, minimum depth and explicit exclusions. It bypasses workspace prevalence, detection, count and variance screens so validation samples cannot select features. Keep repeated observations together. The DeLong interval is approximate because training sets overlap.</p>
        {ctx.contrast.numeric && <div className="note">The variable of interest is numeric. Classification needs two groups: switch to a categorical comparison under Compare ▾ in Settings.</div>}
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
          <Field label="Model"><select value={model} onChange={(e) => setModel(e.target.value as Model)}>{(Object.keys(MODEL_NAME) as Model[]).map((m) => <option key={m} value={m}>{MODEL_NAME[m]}</option>)}</select></Field>
          <Field label="Features"><Seg value={norm} options={[{ value: 'log.std', label: 'log.std' }, { value: 'clr.std', label: 'CLR, standardised' }]} onChange={setNorm} /></Field>
          <Field label="Outer folds × repeats"><div className="row"><select aria-label="Outer folds" value={folds} onChange={(e) => setFolds(+e.target.value)}>{[3, 5, 10].map((v) => <option key={v}>{v}</option>)}</select><span className="small">×</span><select aria-label="Repeats" value={repeats} onChange={(e) => setRepeats(+e.target.value)}>{[1, 3, 5, 10].map((v) => <option key={v}>{v}</option>)}</select></div></Field>
          <Field label="Keep together (block)"><select aria-label="Keep together (block)" value={block} onChange={(e) => setBlock(e.target.value)}><option value="">none</option>{blockFields.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Random seed"><input type="number" value={seed} onChange={(e) => setSeed(+e.target.value || 1)} /></Field>
        </div>
        <div className="row">
          {progress ? <button className="btn" onClick={() => cancelRef.current?.()}>Cancel ({progress[0]}/{progress[1]} models)</button> : <button className="btn primary" disabled={!canRun} onClick={run}>{current ? 'Re-run' : 'Train and evaluate'}</button>}
          <span className="small muted">{samples.length} samples ({idxB.length} {ctx.contrast.b}, {idxA.length} {ctx.contrast.a}) · {feats.length} {proc.rank.toLowerCase()} candidate features (0.1% screen fitted in each training fold before scaling) · {folds * repeats} outer models, each tuned by up to 5-fold inner CV over 30 λ values</span>
        </div>
        {warning && !ctx.contrast.numeric && <p className="note" role="status">{warning}</p>}
        {failure && <p className="note" role="alert">{failure}</p>}
        {progress && <div className="progress"><i style={{ width: `${(100 * progress[0]) / progress[1]}%` }} /></div>}
        {res && !current && <div className="small muted">Settings or data changed since the last run; re-run to update.</div>}
      </div>

      {current && (
        <>
          <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <div className="stat" style={{ background: 'var(--teal-soft)' }}><b>{current.cv.auc.auc.toFixed(3)}</b><span>AUROC [{current.cv.auc.ci[0].toFixed(2)}–{current.cv.auc.ci[1].toFixed(2)}] (approximate DeLong)</span></div>
            <div className="stat"><b>{Math.min(...current.cv.aucRepeats).toFixed(2)}–{Math.max(...current.cv.aucRepeats).toFixed(2)}</b><span>AUROC range over {repeats} repeats</span></div>
            <div className="stat"><b>{current.cv.ap.toFixed(3)}</b><span>average precision (baseline {current.cv.prevalence.toFixed(2)})</span></div>
            <div className="stat"><b>{current.cv.weights.filter((w) => w.robustness >= 0.5).length}</b><span>features selected in ≥ 50% of models</span></div>
          </div>
          <div className="grid2">
            <div className="card"><Curves cv={current.cv} y={current.y} /></div>
            <div className="card"><Predictions ids={current.samples.map(i=>proc.samples[i])} ctx={ctx} cv={current.cv} y={current.y} /></div>
          </div>
          <Calibration pred={current.cv.pred} y={current.y} />
          <div className="card"><Weights ctx={{...ctx,proc}} cv={current.cv} feats={current.feats} model={model} /></div>
          <div className="card"><Reporting ctx={ctx} cur={current} model={model} conf={conf} /></div>
        </>
      )}
      <RandomForest ctx={ctx} block={block} />
      <Balances ctx={ctx} />
      <div className="card"><Confounders conf={conf} ctx={ctx} /></div>
      {ctx.studies.length >= 2 && <div className="card"><CrossStudy key={JSON.stringify([idOf(ctx.studies),model,norm])} ctx={ctx} model={model} norm={norm} /></div>}
    </>
  );
}

function Curves({ cv, y }: { cv: CVResult; y: number[] }) {
  const [kind, setKind] = useState<'roc' | 'pr'>('roc');
  const S = 300, m = 34;
  const x = lin(0, 1, m, S - 8), yy = lin(0, 1, S - m, 8);
  const path = (pts: [number, number][]) => 'M' + pts.map(([a, b]) => `${x(a).toFixed(1)},${yy(b).toFixed(1)}`).join('L');
  const main = kind === 'roc' ? rocCurve(cv.pred, y) : prCurve(cv.pred, y).pts;
  return (
    <Figure title={kind === 'roc' ? 'ROC curve' : 'Precision–recall curve'} name={`ml_${kind}`}
      subtitle={kind === 'roc' ? `Out-of-fold predictions averaged over repeats (thick) and each repeat (thin). AUROC ${cv.auc.auc.toFixed(3)}.` : `Average precision ${cv.ap.toFixed(3)}; dashed = class prevalence (a random classifier).`}
      tools={<Seg value={kind} options={[{ value: 'roc', label: 'ROC' }, { value: 'pr', label: 'PR' }]} onChange={setKind} />}>
      <svg viewBox={`0 0 ${S} ${S}`} role="img" aria-label="Performance curve" style={{ maxWidth: 360 }}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={yy(0)} y2={yy(1)} /><line className="gridline" x1={x(0)} x2={x(1)} y1={yy(t)} y2={yy(t)} /><text x={x(t)} y={S - m + 14} textAnchor="middle">{t}</text><text x={m - 4} y={yy(t) + 3} textAnchor="end">{t}</text></g>)}
        {kind === 'roc' ? <line x1={x(0)} y1={yy(0)} x2={x(1)} y2={yy(1)} stroke="var(--muted)" strokeDasharray="4 3" /> : <line x1={x(0)} y1={yy(cv.prevalence)} x2={x(1)} y2={yy(cv.prevalence)} stroke="var(--muted)" strokeDasharray="4 3" />}
        {cv.perRepeat.map((pr, k) => <path key={k} d={path(kind === 'roc' ? rocCurve(pr, y) : prCurve(pr, y).pts)} fill="none" stroke="var(--violet)" strokeOpacity={0.25} />)}
        <path d={path(main)} fill="none" stroke="var(--violet)" strokeWidth={2.5} />
        <text x={(m + S) / 2} y={S - 4} textAnchor="middle" fontSize={11}>{kind === 'roc' ? 'false positive rate' : 'recall'}</text>
        <text transform={`translate(10,${S / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>{kind === 'roc' ? 'true positive rate' : 'precision'}</text>
      </svg>
    </Figure>
  );
}

function Predictions({ ctx, cv, y, ids }: { ids:string[]; ctx: Ctx; cv: CVResult; y: number[] }) {
  const W = 360, H = 300, m = { l: 40, r: 10, t: 10, b: 36 };
  const yy = lin(0, 1, H - m.b, m.t);
  const cols = [ctx.contrast.a, ctx.contrast.b];
  const xc = (c: number) => m.l + (c + 0.5) * ((W - m.l - m.r) / 2);
  return (
    <Figure title="Out-of-fold predictions" name="ml_predictions" subtitle={`Predicted probability of ${ctx.contrast.b} for each sample when it was in the test fold (averaged over repeats).`}
      onCsv={() => download('ml_predictions.tsv', toTsv(['sample','class', 'probability'], cv.pred.map((p, i) => [ids[i],cols[y[i]], p])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Predictions by class" style={{ maxWidth: 420 }}>
        {[0, 0.5, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={yy(t)} y2={yy(t)} /><text x={m.l - 4} y={yy(t) + 3} textAnchor="end">{t}</text></g>)}
        {cv.pred.map((p, i) => <circle key={i} cx={xc(y[i]) + ((((i * 9301 + 49297) % 233280) / 233280) - 0.5) * 70} cy={yy(p)} r={3.5} fill={y[i] ? 'var(--coral)' : 'var(--teal)'} fillOpacity={0.7} />)}
        {cols.map((c, k) => <text key={c} x={xc(k)} y={H - m.b + 16} textAnchor="middle" fontSize={12}>{trunc(c, 18)}</text>)}
      </svg>
    </Figure>
  );
}

function Weights({ ctx, cv, feats, model }: { ctx: Ctx; cv: CVResult; feats: number[]; model: Model }) {
  const top = cv.weights.filter((w) => w.meanAbs > 0).slice(0, 25);
  const W = 640, rh = 18, m = { l: 210, r: 120, t: 22, b: 30 };
  const H = m.t + top.length * rh + m.b;
  const lim = Math.max(1e-6, ...top.map((w) => Math.abs(w.median)));
  const x = lin(-lim, lim, m.l, W - m.r);
  return (
    <Figure title="Model weights" name="ml_weights"
      subtitle={<>Median relative weight across the {cv.models} cross-validation models ({MODEL_NAME[model]}); coral = predicts {ctx.contrast.b}, teal = predicts {ctx.contrast.a}. Robustness = share of models in which the feature has a non-zero weight. Click a taxon to select it.</>}
      onCsv={() => download('ml_weights.tsv', toTsv(['taxon', 'median_relative_weight', 'mean_abs_weight', 'robustness'], cv.weights.map((w) => [ctx.proc.taxa[feats[w.feature]], w.median, w.meanAbs, w.robustness])))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Model weights">
        <line x1={x(0)} x2={x(0)} y1={m.t - 4} y2={H - m.b} stroke="var(--ink)" />
        <text x={W - m.r + 8} y={m.t - 8} fontSize={10} style={{ fill: 'var(--muted)' }}>robustness</text>
        {top.map((w, i) => {
          const t = ctx.proc.taxa[feats[w.feature]], y = m.t + i * rh;
          return (
            <g key={w.feature} style={{ cursor: 'pointer' }} onClick={() => ctx.toggle(t)} onMouseMove={(e) => showTip(e, `<b>${esc(t)}</b><br>median weight ${w.median.toFixed(3)} · selected in ${(w.robustness * 100).toFixed(0)}% of models`)} onMouseLeave={hideTip}>
              <text x={m.l - 6} y={y + rh * 0.7} textAnchor="end" fontSize={11} fontWeight={ctx.selected.has(t) ? 700 : 400}>{trunc(t, 30)}</text>
              <rect x={Math.min(x(0), x(w.median))} y={y + 3} width={Math.abs(x(w.median) - x(0))} height={rh - 6} rx={2} fill={w.median > 0 ? 'var(--coral)' : 'var(--teal)'} opacity={0.35 + 0.65 * w.robustness} />
              <rect x={W - m.r + 8} y={y + 5} width={70} height={rh - 10} fill="var(--panel-2)" rx={3} />
              <rect x={W - m.r + 8} y={y + 5} width={70 * w.robustness} height={rh - 10} fill="var(--violet)" rx={3} />
              <text x={W - m.r + 82} y={y + rh * 0.7} fontSize={9.5} style={{ fill: 'var(--muted)' }}>{(w.robustness * 100).toFixed(0)}%</text>
            </g>
          );
        })}
      </svg>
      <div className="row"><button className="btn small" onClick={() => ctx.setSelected(new Set(top.filter((w) => w.robustness >= 0.5).map((w) => ctx.proc.taxa[feats[w.feature]])))}>Select robust features</button></div>
    </Figure>
  );
}

function Confounders({ conf, ctx }: { conf: ReturnType<typeof confounderScreen>; ctx: Ctx }) {
  const flagged = conf.filter((c) => c.p < 0.05);
  return (
    <>
      <h2>Confounder screen</h2>
      <p className="lede">Metadata variables associated with the label can make a classifier learn the confounder instead of the disease (Wirbel et al. 2021; e.g. medication, country, sequencing batch). Numeric: Welch t-test; categorical: χ² test.{flagged.length ? <> <b style={{ color: 'var(--coral)' }}>{flagged.length} variable(s) differ between {ctx.contrast.a} and {ctx.contrast.b}</b>: check that the prediction holds within their levels (filter samples under Data ▾ in Settings) before interpreting it.</> : ' None of the metadata variables differs significantly between the groups.'}</p>
      <div className="scroll" style={{ maxHeight: 260 }}>
        <table className="data">
          <thead><tr><th>Variable</th><th>type</th><th>summary</th><th>p</th></tr></thead>
          <tbody>{[...conf].sort((a, b) => (a.p || 1) - (b.p || 1)).map((c) => <tr key={c.field}><td><b>{c.field}</b></td><td>{c.type}</td><td className="muted">{c.summary}</td><td style={{ color: c.p < 0.05 ? 'var(--coral)' : undefined, fontWeight: c.p < 0.05 ? 700 : 400 }}>{isNaN(c.p) ? '–' : fmtP(c.p)}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

function CrossStudy({ ctx, model, norm }: { ctx: Ctx; model: Model; norm: Norm }) {
  const [out, setOut] = useState<{ names: string[]; auc: number[][]; loso: number[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [csProgress, setCsProgress] = useState(0);
  const csCancel = useRef<(() => void) | null>(null);
  useEffect(()=>()=>csCancel.current?.(),[]);
  const run = async () => {
    setBusy(true);
    setCsProgress(0);
    const opts: MLOptions = { alpha: ALPHA[model], folds: 5, repeats: 2, innerFolds: 5, nLambda: 30, norm, seed: 1 };
    // every study's cross-validation, all transfers and leave-one-study-out run in a worker
    const t = runTask('crossStudy', { studies: ctx.studies, settings: ctx.st, rank: ctx.st.rank, opts }, setCsProgress);
    csCancel.current = t.cancel;
    try { setOut(await t.promise); } catch (e) { if (!(e instanceof Cancelled)) alert(`Cross-study validation failed: ${(e as Error).message}`); }
    finally { setBusy(false); csCancel.current = null; }
  };
  const c = 76, m = { l: 170, t: 80 };
  return (
    <Figure title="Cross-study portability" name="ml_cross_study"
      subtitle={<>Train on one study (rows), test on another (columns), using the intersection of measured taxa in every study of the Meta-analysis workspace ({ctx.studies.length} studies). Diagonal = within-study cross-validation. Last row = leave-one-study-out (train on all others). Performance depends on the shared feature panel. Poor transfer may reflect cohort differences (Pasolli 2016; Wirbel 2019).</>}
      tools={busy ? <button className="btn small" onClick={() => csCancel.current?.()}>Cancel</button> : <button className="btn small" onClick={run}>{out ? 'Re-run' : 'Run'}</button>}>
      {busy && <TaskProgress label="Cross-study validation" progress={csProgress} onCancel={() => csCancel.current?.()} />}
      {out && (
        <svg viewBox={`0 0 ${m.l + out.names.length * c + 20} ${m.t + (out.names.length + 1.4) * c * 0.5 + 20}`} role="img" aria-label="Cross-study AUROC matrix" style={{ maxWidth: m.l + out.names.length * c + 20 }}>
          {out.names.map((n, k) => <text key={n} transform={`translate(${m.l + k * c + c / 2},${m.t - 8}) rotate(-30)`} fontSize={10.5}>{trunc(n, 20)}</text>)}
          <text x={m.l - 8} y={m.t - 30} textAnchor="end" fontSize={10} style={{ fill: 'var(--muted)' }}>train ↓ / test →</text>
          {out.auc.map((row, a) => (
            <g key={a}>
              <text x={m.l - 8} y={m.t + a * c * 0.5 + c * 0.32} textAnchor="end" fontSize={11}><tspan style={{ fill: GROUP_COLORS[a % GROUP_COLORS.length] }}>■ </tspan>{trunc(out.names[a], 20)}</text>
              {row.map((v, b) => <g key={b}><rect x={m.l + b * c} y={m.t + a * c * 0.5} width={c - 3} height={c * 0.5 - 3} rx={4} fill={diverging((v - 0.5) * 2)} stroke={a === b ? 'var(--ink)' : 'none'} /><text x={m.l + b * c + c / 2 - 1} y={m.t + a * c * 0.5 + c * 0.32} textAnchor="middle" fontSize={12} fontWeight={700} style={{ fill: Math.abs(v - 0.5) > 0.3 ? '#fff' : '#0F172A' }}>{v.toFixed(2)}</text></g>)}
            </g>
          ))}
          <text x={m.l - 8} y={m.t + out.names.length * c * 0.5 + c * 0.42} textAnchor="end" fontSize={11} fontWeight={700}>leave-one-study-out</text>
          {out.loso.map((v, b) => <g key={b}><rect x={m.l + b * c} y={m.t + out.names.length * c * 0.5 + 8} width={c - 3} height={c * 0.5 - 3} rx={4} fill={diverging((v - 0.5) * 2)} /><text x={m.l + b * c + c / 2 - 1} y={m.t + out.names.length * c * 0.5 + 8 + c * 0.32} textAnchor="middle" fontSize={12} fontWeight={700} style={{ fill: Math.abs(v - 0.5) > 0.3 ? '#fff' : '#0F172A' }}>{v.toFixed(2)}</text></g>)}
        </svg>
      )}
    </Figure>
  );
}

function Reporting({ ctx, cur, model, conf }: { ctx: Ctx; cur: { cv: CVResult; feats: number[]; samples: number[]; y: number[]; opts: MLOptions }; model: Model; conf: ReturnType<typeof confounderScreen> }) {
  const o = cur.opts;
  const nB = cur.y.filter((v) => v === 1).length;
  const text = `Data: ${cur.samples.length} samples (${nB} ${ctx.contrast.b}, ${cur.samples.length - nB} ${ctx.contrast.a}), ${cur.feats.length} ${ctx.proc.rank.toLowerCase()}-level candidate features before training-fold screening for maximum relative abundance ≥ 0.1%. Workspace prevalence, detection, count and variance filters were bypassed. Optimisation: features were ${o.norm === 'log.std' ? 'log10-transformed (pseudocount 1e-5) and standardised' : 'CLR-transformed and standardised'} using parameters estimated on the training folds only; ${MODEL_NAME[model]} logistic regression (coordinate descent as in glmnet) with λ chosen from a 30-value path by up to 5-fold inner cross-validation maximising AUROC. Evaluation: ${o.repeats}× repeated ${o.folds}-fold stratified cross-validation${o.blocks ? ' with all samples of a subject kept in the same fold' : ''}; out-of-fold predictions were averaged over repeats. AUROC ${cur.cv.auc.auc.toFixed(3)} (approximate internal 95% CI ${cur.cv.auc.ci[0].toFixed(3)}–${cur.cv.auc.ci[1].toFixed(3)}, DeLong), average precision ${cur.cv.ap.toFixed(3)} (prevalence ${cur.cv.prevalence.toFixed(2)}). ${conf.filter((c) => c.p < 0.05).length ? `Metadata associated with the label: ${conf.filter((c) => c.p < 0.05).map((c) => c.field).join(', ')}.` : 'No screened metadata variable reached unadjusted P < 0.05. Confounding remains possible.'} Implementation follows SIAMCAT (Wirbel et al. 2021); reporting follows the DOME recommendations (Walsh et al. 2021).`;
  return (
    <>
      <div className="figure-head"><h2>Reporting (DOME)</h2><button className="btn small" onClick={() => navigator.clipboard?.writeText(text)}>Copy</button></div>
      <p className="small" style={{ margin: 0 }}>{text}</p>
    </>
  );
}
