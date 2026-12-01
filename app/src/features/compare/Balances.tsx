// Log-ratio signature (coda4microbiome, Calle et al. 2023, Bioinformatics): penalised regression on all pairwise
// log-ratios, collapsed into one balance of "numerator" taxa against "denominator" taxa. Complements the elastic net
// and random forest above: the signature is a ratio, so (up to the zero pseudocount) it does not depend on sequencing depth.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { idOf, useTask } from '../../workers/useTask';
import type { TaskResult } from '../../workers/tasks';
import { topPrevalent } from '../../lib/methods/balances';
import { fieldType } from '../../lib/stats/lm';
import { maxOf, minOf } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { Figure, Seg, TaskProgress, diverging, esc, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

const MEASURE: Record<string, string> = { auc: 'AUC', deviance: 'binomial deviance', mse: 'mean squared error' };
const jit = (j: number) => ((Math.sin(j * 12.9898) * 43758.5453) % 1 + 1) % 1 - 0.5; // stable jitter per sample

export default function Balances({ ctx }: { ctx: Ctx }) {
  const { proc, st, dsAll } = ctx;
  const numFields = useMemo(() => dsAll.metaFields.filter((f) => f !== st.groupField && fieldType(proc.samples.map((s) => dsAll.metadata[s]?.[f] ?? '')) === 'numeric'), [dsAll, proc, st.groupField]);
  const [outcome, setOutcome] = useState(''); // '' = the two groups; otherwise a numeric metadata field
  const [kTop, setKTop] = useState(60);
  const [alpha, setAlpha] = useState(0.9);
  const [rule, setRule] = useState<'lambda.1se' | 'lambda.min'>('lambda.1se');
  const [nfolds, setNfolds] = useState(10);
  const [seed, setSeed] = useState(1);
  const numeric = outcome !== '' && numFields.includes(outcome);
  const twoGroups = !ctx.contrast.numeric && ctx.idxA.length >= 3 && ctx.idxB.length >= 3;
  const { samples, y } = useMemo(() => {
    if (numeric) {
      const s = proc.samples.map((_, j) => j).filter((j) => { const v = dsAll.metadata[proc.samples[j]]?.[outcome]; return v !== undefined && v.trim() !== '' && isFinite(Number(v)); });
      return { samples: s, y: s.map((j) => Number(dsAll.metadata[proc.samples[j]][outcome])) };
    }
    const s = [...ctx.idxA, ...ctx.idxB];
    return { samples: s, y: s.map((_, k) => (k < ctx.idxA.length ? 0 : 1)) };
  }, [numeric, outcome, proc, dsAll, ctx.idxA, ctx.idxB]);
  // relative inputs: the proportions themselves (coda4microbiome then imputes half the smallest one), not the rounded pseudo-counts
  const M = proc.isRelative ? proc.rel : proc.counts;
  const taxa = useMemo(() => topPrevalent(M, samples, kTop), [M, samples, kTop]);
  const yVaries = y.some((v) => v !== y[0]);
  const canRun = taxa.length >= 3 && yVaries && (numeric ? samples.length >= Math.max(10, nfolds) : twoGroups && samples.length >= nfolds);
  // the key carries the outcome and exactly which samples (and labels) enter: another field can share level names.
  // The λ rule is not in it: the result carries the signature at both λ min and λ 1-SE
  const task = useTask('balances', () => (canRun ? { x: samples.map((j) => taxa.map((i) => M[i][j])), y, opts: { family: numeric ? 'gaussian' as const : 'binomial' as const, alpha, nfolds, seed } } : null),
    JSON.stringify([idOf(proc), st.groupField, outcome, samples, y, kTop, alpha, nfolds, seed]), { auto: false });
  const r = task.data, f = r?.fits[rule];
  const usedFolds = r ? maxOf(r.foldid) + 1 : nfolds; // a small group can leave some folds unused
  const labA = ctx.contrast.a, labB = ctx.contrast.b;
  const colPos = numeric ? diverging(0.9) : ctx.groupColor(st.groupB), colNeg = numeric ? diverging(-0.9) : ctx.groupColor(st.groupA);
  const name = (t: number) => proc.taxa[taxa[t]];
  const sig = f ? f.taxa.map((t) => ({ t, w: f.coefNorm[t], c: f.coef[t] })) : [];
  const nPos = sig.filter((s) => s.w > 0).length, nNeg = sig.length - nPos;

  return (
    <div className="card">
      <Figure title="Log-ratio signature (balance)" name="logratio_signature"
        subtitle={<>Elastic-net {numeric ? 'linear' : 'logistic'} regression of {numeric ? <b>{outcome}</b> : <><b>{labB}</b> vs <b>{labA}</b></>} on all pairwise log-ratios of the {taxa.length} most prevalent {proc.rank.toLowerCase()}-level taxa ({(taxa.length * (taxa.length - 1)) / 2} ratios; the number grows with the square of the taxa, hence the limit), λ by {usedFolds}-fold cross-validation. Each taxon's weight is the sum of the ratio coefficients it enters, so the signature is one balance: <b>numerator</b> taxa against <b>denominator</b> taxa (coda4microbiome, Calle et al. 2023). If any value is zero, a pseudocount is added to every value, as coda4microbiome does: +1 read for counts, half the smallest non-zero proportion for relative-abundance input.</>}
        tools={<>
          <label className="small">Outcome <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">{ctx.contrast.numeric ? 'two groups (not available)' : `${trunc(labB, 12)} vs ${trunc(labA, 12)}`}</option>
            {numFields.map((f) => <option key={f} value={f}>{trunc(f, 24)} (numeric)</option>)}
          </select></label>
          <label className="small">Taxa <select value={kTop} onChange={(e) => setKTop(+e.target.value)}>{[20, 40, 60, 80, 100].map((v) => <option key={v} value={v}>{v} most prevalent</option>)}</select></label>
          <label className="small">α <select value={alpha} onChange={(e) => setAlpha(+e.target.value)}>{[[1, 'LASSO 1'], [0.9, '0.9 (default)'], [0.5, '0.5']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <Seg value={rule} options={[{ value: 'lambda.1se', label: 'λ 1-SE' }, { value: 'lambda.min', label: 'λ min' }]} onChange={setRule} />
          <label className="small">Folds <select value={nfolds} onChange={(e) => setNfolds(+e.target.value)}>{[5, 10].map((v) => <option key={v}>{v}</option>)}</select></label>
          <label className="small">Seed <input type="number" value={seed} style={{ width: 56 }} onChange={(e) => setSeed(+e.target.value || 1)} /></label>
          <button className="btn small primary" disabled={task.busy || !canRun} onClick={task.run}>{r ? 'Run again' : 'Find the signature'}</button>
        </>}
        onCsv={r ? () => download('logratio_signature.tsv', toTsv(['taxon', 'role', 'weight_normalised', 'coefficient'], sig.map((s) => [name(s.t), s.w > 0 ? 'numerator' : 'denominator', s.w, s.c]))) : undefined}>
        {task.busy && <TaskProgress label={`Cross-validating ${(taxa.length * (taxa.length - 1)) / 2} log-ratios`} progress={task.progress} onCancel={task.cancel} />}
        {task.error && <div className="note">{task.error}</div>}
        {!canRun && !task.busy && <p className="muted">{taxa.length < 3 ? `Needs at least 3 taxa present in these samples (found ${taxa.length}).` : numeric ? (yVaries ? `Needs at least ${Math.max(10, nfolds)} samples with a value of ${outcome}.` : `${outcome} has the same value in every sample.`) : 'Needs two groups with at least 3 samples each (and at least as many samples as folds), or a numeric outcome.'}</p>}
        {r && f && (
          <>
            <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginBottom: 10 }}>
              {sig.length ? <>
                <div className="stat" style={{ background: 'var(--teal-soft)' }}><b>{(r.family === 'binomial' ? f.cvAuc : f.cvCor).toFixed(3)}</b><span>{r.family === 'binomial' ? 'cross-validated AUC' : 'cross-validated correlation'} (out-of-fold predictions at the chosen λ)</span></div>
                <div className="stat"><b>{f.apparent.toFixed(3)}</b><span>{r.family === 'binomial' ? 'apparent AUC' : 'apparent R²'} (same samples that chose the signature: optimistic)</span></div>
              </> : <div className="stat"><b>—</b><span>no signature (the null model was chosen), so there is no performance to report</span></div>}
              <div className="stat"><b>{nPos} / {nNeg}</b><span>numerator / denominator taxa ({f.ratios.length} log-ratios selected)</span></div>
            </div>
            {sig.length === 0 ? <p className="muted">No log-ratio was selected at this λ: {rule === 'lambda.1se'
              ? <>no signature did better than the null model (intercept only) by more than one standard error. Try λ min for a less conservative choice{r.fits['lambda.min'].taxa.length ? ` (it keeps ${r.fits['lambda.min'].taxa.length} taxa)` : ''}.</>
              : <>the null model (intercept only) had the best cross-validated {MEASURE[r.measure]}, so the log-ratios add no predictive information here.</>}</p> : (
              <SignatureBars sig={sig} name={name} colPos={colPos} colNeg={colNeg} posLabel={numeric ? `higher ${outcome}` : labB} negLabel={numeric ? `lower ${outcome}` : labA} onClick={(t) => ctx.toggle(name(t))} />
            )}
            {sig.length > 0 && f && (r.family === 'binomial' ? f.cvAuc <= 0.55 : f.cvCor <= 0.1) && <div className="note">The out-of-fold {r.family === 'binomial' ? 'AUC' : 'correlation'} is at chance level: this signature does not predict the outcome, so do not interpret its taxa.</div>}
            <p className="small muted" style={{ marginBottom: 0 }}>
              Read it as: samples where the numerator taxa are abundant <i>relative to</i> the denominator taxa are predicted {numeric ? `to have a higher ${outcome}` : `to be ${labB}`}. Weights are normalised so the numerator weights sum to 1 and the denominator weights to −1. The selected taxa are a predictive set, not each a significant difference; with few samples the selection changes with the folds (change the seed to check). The cross-validated {r.family === 'binomial' ? 'AUC' : 'correlation'} evaluates the fixed λ path, not the selection of λ, so it is mildly optimistic.
            </p>
          </>
        )}
      </Figure>
      {r && (
        <div className="split" style={{ marginTop: 12 }}>
          {sig.length > 0 && f && <Scores ctx={ctx} r={{ ...f, foldid: r.foldid }} samples={samples} y={y} numeric={numeric} outcome={outcome} labA={labA} labB={labB} />}
          <CvCurve r={r} chosen={f?.lambdaIndex ?? r.iChosen} />
        </div>
      )}
    </div>
  );
}

function SignatureBars({ sig, name, colPos, colNeg, posLabel, negLabel, onClick }: { sig: { t: number; w: number; c: number }[]; name: (t: number) => string; colPos: string; colNeg: string; posLabel: string; negLabel: string; onClick: (t: number) => void }) {
  const W = 620, rh = 17, ml = 250, mr = 50, mt = 20, H = mt + sig.length * rh + 30;
  const mx = maxOf(sig.map((s) => Math.abs(s.w)), 1e-9);
  const x = lin(-mx, mx, ml, W - mr);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Log-ratio signature: taxon weights in the balance" style={{ maxWidth: W }}>
      <text x={x(-mx)} y={12} fontSize={10.5} fill={colNeg}>← denominator (when relatively abundant: {negLabel})</text>
      <text x={x(mx)} y={12} fontSize={10.5} textAnchor="end" fill={colPos}>numerator (when relatively abundant: {posLabel}) →</text>
      <line x1={x(0)} x2={x(0)} y1={mt - 2} y2={mt + sig.length * rh} stroke="var(--line, #ccc)" />
      {sig.map((s, k) => (
        <g key={s.t} style={{ cursor: 'pointer' }} onClick={() => onClick(s.t)} onMouseLeave={hideTip}
          onMouseMove={(e) => showTip(e, `<b>${esc(name(s.t))}</b><br>${s.w > 0 ? 'numerator' : 'denominator'}, weight ${s.w.toFixed(3)}<br>raw log-contrast coefficient ${s.c.toPrecision(3)}`)}>
          <text x={ml - 6} y={mt + k * rh + rh * 0.62} textAnchor="end" fontSize={10.5}>{trunc(name(s.t), 36)}</text>
          <rect x={Math.min(x(0), x(s.w))} y={mt + k * rh + 2} width={Math.abs(x(s.w) - x(0))} height={rh - 5} rx={2} fill={s.w > 0 ? colPos : colNeg} />
          <text x={s.w > 0 ? x(s.w) + 4 : x(s.w) - 4} y={mt + k * rh + rh * 0.62} textAnchor={s.w > 0 ? 'start' : 'end'} fontSize={9.5} fill="var(--muted)">{s.w.toFixed(2)}</text>
        </g>
      ))}
      <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={11}>weight in the balance (a weight is relative to the other side, not a per-taxon difference)</text>
    </svg>
  );
}

type Res = TaskResult<'balances'>;
type Fit = Res['fits']['lambda.1se'];

function Scores({ ctx, r, samples, y, numeric, outcome, labA, labB }: { ctx: Ctx; r: Fit & { foldid: number[] }; samples: number[]; y: number[]; numeric: boolean; outcome: string; labA: string; labB: string }) {
  const W = 380, H = 280, ml = 48, mr = 12, mt = 14, mb = 40;
  const lo = minOf(r.score), hi = maxOf(r.score), pad = (hi - lo) * 0.05 || 1;
  const sy = lin(lo - pad, hi + pad, H - mb, mt);
  const csv = () => download('logratio_scores.tsv', toTsv(['sample', numeric ? outcome : 'group', 'balance_score', 'linear_predictor', 'cv_linear_predictor', 'cv_fold'],
    samples.map((j, k) => [ctx.proc.samples[j], numeric ? y[k] : y[k] ? labB : labA, r.score[k], r.pred[k], r.cvPred[k], r.foldid[k] + 1])));
  const tip = (k: number) => `<b>${esc(ctx.proc.samples[samples[k]])}</b><br>${numeric ? `${esc(outcome)} ${y[k]}` : esc(y[k] ? labB : labA)}<br>balance ${r.score[k].toFixed(3)}<br>out-of-fold prediction ${r.cvPred[k].toFixed(3)}`;
  let body;
  if (numeric) {
    const ylo = minOf(y), yhi = maxOf(y), sx = lin(lo - pad, hi + pad, ml, W - mr), sv = lin(ylo, yhi, H - mb, mt);
    body = <>
      {niceTicks(ylo, yhi, 4).map((t) => <g key={t}><line x1={ml - 3} x2={ml} y1={sv(t)} y2={sv(t)} stroke="var(--muted)" /><text x={ml - 5} y={sv(t) + 3} fontSize={9.5} textAnchor="end">{t}</text></g>)}
      {niceTicks(lo, hi, 4).map((t) => <text key={t} x={sx(t)} y={H - mb + 13} fontSize={9.5} textAnchor="middle">{t}</text>)}
      {r.score.map((s, k) => <circle key={k} cx={sx(s)} cy={sv(y[k])} r={3.2} fill={diverging((2 * (y[k] - ylo)) / (yhi - ylo || 1) - 1)} stroke="var(--ink)" strokeWidth={0.4} onMouseMove={(e) => showTip(e, tip(k))} onMouseLeave={hideTip} />)}
      <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={11}>balance score</text>
      <text transform={`translate(12 ${(mt + H - mb) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>{trunc(outcome, 30)}</text>
    </>;
  } else {
    const levels = [{ l: labA, v: 0, c: ctx.groupColor(ctx.st.groupA) }, { l: labB, v: 1, c: ctx.groupColor(ctx.st.groupB) }];
    const bw = (W - ml - mr) / 2;
    body = <>
      {niceTicks(lo, hi, 5).map((t) => <g key={t}><line x1={ml - 3} x2={W - mr} y1={sy(t)} y2={sy(t)} stroke="var(--line, #eee)" /><text x={ml - 5} y={sy(t) + 3} fontSize={9.5} textAnchor="end">{t}</text></g>)}
      {levels.map((g, q) => {
        const ks = y.map((v, k) => (v === g.v ? k : -1)).filter((k) => k >= 0);
        const sorted = ks.map((k) => r.score[k]).sort((a, b) => a - b), med = sorted.length ? (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2 : 0;
        const cx = ml + bw * (q + 0.5);
        return <g key={g.l}>
          {ks.map((k) => <circle key={k} cx={cx + jit(samples[k]) * bw * 0.5} cy={sy(r.score[k])} r={3.2} fill={g.c} fillOpacity={0.8} onMouseMove={(e) => showTip(e, tip(k))} onMouseLeave={hideTip} />)}
          <line x1={cx - bw * 0.32} x2={cx + bw * 0.32} y1={sy(med)} y2={sy(med)} stroke="var(--ink)" strokeWidth={2} />
          <text x={cx} y={H - mb + 15} textAnchor="middle" fontSize={11}>{trunc(g.l, 20)} (n = {ks.length})</text>
        </g>;
      })}
      <text transform={`translate(12 ${(mt + H - mb) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>balance score</text>
    </>;
  }
  return (
    <Figure title="Balance score per sample" name="logratio_scores" onCsv={csv}
      subtitle={<>Score = Σ weight × log abundance: the log of the weighted geometric mean of the numerator taxa over that of the denominator taxa. {numeric ? 'Plotted against the outcome.' : 'Line: group median.'} In-sample scores; the table also has each sample's out-of-fold prediction.</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Balance score of each sample" style={{ maxWidth: W }}>{body}</svg>
    </Figure>
  );
}

function CvCurve({ r, chosen }: { r: Res; chosen: number }) {
  const W = 380, H = 280, ml = 52, mr = 12, mt = 14, mb = 40;
  const ll = r.lambda.map(Math.log);
  const ok = r.cvm.map((v) => isFinite(v));
  const vals = r.cvm.flatMap((v, i) => (ok[i] ? [v - r.cvsd[i], v + r.cvsd[i]] : []));
  const sx = lin(maxOf(ll), minOf(ll), ml, W - mr), sy = lin(minOf(vals), maxOf(vals), H - mb, mt);
  return (
    <Figure title="Cross-validation curve" name="logratio_cv" onCsv={() => download('logratio_cv.tsv', toTsv(['lambda', 'cv_mean', 'cv_sd', 'log_ratios_selected'], r.lambda.map((l, i) => [l, r.cvm[i], r.cvsd[i], r.nzero[i]])))}
      subtitle={<>Mean ± 1 SE of the {MEASURE[r.measure]} over folds along the λ path{r.measure === 'deviance' ? ' (as cv.glmnet, AUC needs ≥ 10 samples per fold, so the deviance is used here)' : ''}. Dashed: λ min (best) and λ 1-SE (the sparsest model within one SE of it; coda4microbiome's default).</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cross-validated error along the lambda path" style={{ maxWidth: W }}>
        {niceTicks(minOf(vals), maxOf(vals), 4).map((t) => <g key={t}><line x1={ml - 3} x2={W - mr} y1={sy(t)} y2={sy(t)} stroke="var(--line, #eee)" /><text x={ml - 5} y={sy(t) + 3} fontSize={9.5} textAnchor="end">{t}</text></g>)}
        {niceTicks(minOf(ll), maxOf(ll), 5).map((t) => <text key={t} x={sx(t)} y={H - mb + 13} fontSize={9.5} textAnchor="middle">{t}</text>)}
        {[r.iMin, r.i1se].map((i, q) => <line key={q} x1={sx(ll[i])} x2={sx(ll[i])} y1={mt} y2={H - mb} stroke={i === chosen ? 'var(--ink)' : 'var(--muted)'} strokeDasharray="4 3" />)}
        {r.cvm.map((v, i) => ok[i] && <g key={i} onMouseMove={(e) => showTip(e, `λ = ${r.lambda[i].toPrecision(3)}<br>${MEASURE[r.measure]} ${v.toFixed(4)} ± ${r.cvsd[i].toFixed(4)}<br>${r.nzero[i]} log-ratios`)} onMouseLeave={hideTip}>
          <line x1={sx(ll[i])} x2={sx(ll[i])} y1={sy(v - r.cvsd[i])} y2={sy(v + r.cvsd[i])} stroke="var(--muted)" strokeOpacity={0.5} />
          <circle cx={sx(ll[i])} cy={sy(v)} r={2.4} fill={i === chosen ? 'var(--accent, var(--teal))' : 'var(--ink)'} />
        </g>)}
        <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={11}>log λ (stronger penalty on the left)</text>
        <text transform={`translate(12 ${(mt + H - mb) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>{MEASURE[r.measure]}</text>
      </svg>
    </Figure>
  );
}
