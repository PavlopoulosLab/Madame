// Log-ratio signature (coda4microbiome, Calle et al. 2023, Bioinformatics): penalised regression on all pairwise
// log-ratios, collapsed into one balance of "numerator" taxa against "denominator" taxa. Complements the logistic models
// and the random forest: the signature is a ratio, so (up to the zero pseudocount) it does not depend on sequencing depth.
import { useMemo, type ReactNode } from 'react';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { idOf, useTask } from '../../workers/useTask';
import type { TaskResult } from '../../workers/tasks';
import { notRecorded } from '../../lib/core/missing';
import { topPrevalent } from '../../lib/methods/balances';
import { fieldType } from '../../lib/stats/lm';
import { maxOf, minOf } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { Hint, Field, Figure, Lede, NumberField, diverging, esc, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { useRoving } from '../overlap/roving';
import type { Base } from './ml/setup';
import { Classify, list, Run, useStale } from './ml/Task';
import { rowsName } from './wording';

const MEASURE: Record<string, string> = { auc: 'AUROC', deviance: 'binomial deviance', mse: 'mean squared error' };
const jit = (j: number) => ((Math.sin(j * 12.9898) * 43758.5453) % 1 + 1) % 1 - 0.5; // stable jitter per sample

/** `pick`: the list of algorithms; `keep`: where the field is chosen whose samples stay in one fold; `confounders`: of the two groups */
export default function Balances({ ctx, base, pick, keep, confounders }: { ctx: Ctx; base: Base; pick: ReactNode; keep: ReactNode; confounders: ReactNode }) {
  const { proc, st, dsAll } = ctx, { block } = base, field = ctx.contrast.numeric ? st.groupField : ''; // a numeric field of interest is the outcome to start with
  const numFields = useMemo(() => dsAll.metaFields.filter((f) => (f === st.groupField ? f === field : fieldType(proc.samples.map((s) => dsAll.metadata[s]?.[f] ?? '')) === 'numeric')), [dsAll, proc, st.groupField, field]);
  const [chosen, setOutcome] = useKept('balances outcome', ''), outcome = numFields.includes(chosen) ? chosen : field; // '' = the two groups; otherwise a numeric metadata field
  const [kTop, setKTop] = useKept('balances taxa', 60, oneOf(20, 40, 60, 80, 100));
  const [alpha, setAlpha] = useKept('balances alpha', 0.9, oneOf(1, 0.9, 0.5));
  const [rule, setRule] = useKept<'lambda.1se' | 'lambda.min'>('balances rule', 'lambda.1se', oneOf('lambda.1se', 'lambda.min'));
  const [nfolds, setNfolds] = useKept('balances folds', 10, oneOf(5, 10));
  const [seed, setSeed] = useKept('balances seed', 1, Number.isSafeInteger);
  const numeric = outcome !== '';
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
  const blocks = useMemo(() => (block ? samples.map((j) => (dsAll.metadata[proc.samples[j]]?.[block] ?? '').trim()) : undefined), [block, samples, dsAll, proc]);
  const units = new Set(blocks), nameless = !!blocks?.some(notRecorded), few = !!blocks && !nameless && (units.size < nfolds || (!numeric && [0, 1].some((g) => new Set(blocks.filter((_, k) => y[k] === g)).size < 3)));
  const canRun = taxa.length >= 3 && yVaries && !nameless && !few && (numeric ? samples.length >= Math.max(10, nfolds) : twoGroups && samples.length >= nfolds);
  // the key carries the outcome and exactly which samples (and labels) enter: another field can share level names.
  // The λ rule is not in it: the result carries the signature at both λ min and λ 1-SE
  const key = JSON.stringify([idOf(proc), st.groupField, outcome, samples, y, kTop, alpha, nfolds, seed, blocks]);
  const task = useTask('balances', () => (canRun ? { x: samples.map((j) => taxa.map((i) => M[i][j])), y, opts: { family: numeric ? 'gaussian' as const : 'binomial' as const, alpha, nfolds, seed, blocks } } : null), key, { auto: false, cache: true });
  const stale = useStale(task, key), r = task.data, f = r?.fits[rule];
  const usedFolds = r ? maxOf(r.foldid) + 1 : nfolds; // a small group can leave some folds unused
  const labA = ctx.contrast.a, labB = ctx.contrast.b;
  const colPos = numeric ? diverging(0.9) : ctx.groupColor(st.groupB), colNeg = numeric ? diverging(-0.9) : ctx.groupColor(st.groupA);
  const name = (t: number) => proc.taxa[taxa[t]];
  const sig = f ? f.taxa.map((t) => ({ t, w: f.coefNorm[t], c: f.coef[t] })) : [];
  const nPos = sig.filter((s) => s.w > 0).length, nNeg = sig.length - nPos;

  const good = r?.family === 'binomial' ? 'AUROC' : 'correlation', cv = r?.family === 'binomial' ? f?.cvAuc : f?.cvCor;
  const nRatios = (taxa.length * (taxa.length - 1)) / 2;
  const blocked = canRun ? '' : taxa.length < 3 ? `Needs at least 3 taxa present in these samples (found ${taxa.length}).` : nameless ? `Some samples have no value for ${block}, the field that is kept together. Choose another field or none.` : few ? `${block} names ${units.size} independent ${units.size === 1 ? 'unit' : 'units'} here. This needs at least ${nfolds}, one per fold${numeric ? '' : ', and three in each group'}.`
    : numeric ? (yVaries ? `Needs at least ${Math.max(10, nfolds)} samples with a value of ${outcome}.` : `${outcome} has the same value in every sample.`) : 'Needs two groups with at least 3 samples each (and at least as many samples as folds), or a numeric outcome.';
  return <>
    <Classify algorithm="ratio" pick={pick}
      target={<Field label="Prediction target"><select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
        {!field && <option value="">{labA && labB ? `${trunc(labB, 12)} vs ${trunc(labA, 12)}` : 'choose a field'}</option>}
        {numFields.length > 0 && <optgroup label="Numeric fields">{numFields.map((n) => <option key={n} value={n}>{trunc(n, 24)}</option>)}</optgroup>}
      </select></Field>}
      tested={<>{nfolds}-fold cross-validation{block && `, ${block} kept together`}</>} samples={numeric ? `${samples.length} with a value of ${trunc(outcome, 20)}` : `${samples.length}: ${ctx.idxB.length} ${labB}, ${ctx.idxA.length} ${labA}`}
      more={<>
        <p>The signature is one ratio: some taxa (<b>numerator</b>) against others (<b>denominator</b>). {canRun && `Samples where the numerator is relatively abundant are predicted ${numeric ? `to have a higher ${outcome}` : `to be ${labB}`}. `}It can predict two groups or a numeric field.</p>
        <p>Elastic-net {numeric ? 'linear' : 'logistic'} regression of {numeric ? <b>{outcome}</b> : <><b>{labB}</b> vs <b>{labA}</b></>} on all pairwise log-ratios of the {taxa.length} most prevalent {rowsName(ctx.ds, proc)} ({nRatios.toLocaleString('en')} ratios; the number grows with the square of the taxa, hence the limit), λ by {usedFolds}-fold cross-validation. Each taxon's weight is the sum of the ratio coefficients it enters, so the signature is one balance (coda4microbiome, Calle et al. 2023). If any value is zero, a pseudocount is added to every value, as coda4microbiome does: +1 read for counts, half the smallest non-zero proportion for relative-abundance input.</p>
        <p>Balance score = Σ weight × log abundance: the log of the weighted geometric mean of the numerator taxa over that of the denominator taxa. Weights are normalised so the numerator weights sum to 1 and the denominator weights to −1. The cross-validated {numeric ? 'correlation' : 'AUROC'} evaluates the fixed λ path, not the selection of λ, so it is mildly optimistic.{r?.measure === 'deviance' && ' As in cv.glmnet, AUC needs at least 10 samples per fold, so the deviance is used here to choose λ.'}</p>
      </>}
      notes={blocked && <p className="note" role="status">{blocked}</p>}
      changed={list([kTop !== 60 && `${kTop} taxa`, rule !== 'lambda.1se' && 'best-fit penalty', alpha !== 0.9 && `alpha ${alpha}`, nfolds !== 10 && `${nfolds} folds`, base.blockNote, seed !== 1 && `seed ${seed}`])}
      settings={<>
        <Field label="Taxa"><select value={kTop} onChange={(e) => setKTop(+e.target.value)}>{[20, 40, 60, 80, 100].map((v) => <option key={v} value={v}>{v} most prevalent</option>)}</select></Field>
        <Field label="Penalty (λ)"><select value={rule} onChange={(e) => setRule(e.target.value as typeof rule)}><option value="lambda.1se">1-SE: fewest taxa</option><option value="lambda.min">Min: best fit</option></select></Field>
        <Field label="Mixing (α)"><select value={alpha} onChange={(e) => setAlpha(+e.target.value)}>{[[1, 'LASSO 1'], [0.9, '0.9 (default)'], [0.5, '0.5']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Folds"><select value={nfolds} onChange={(e) => setNfolds(+e.target.value)}>{[5, 10].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
        {keep}
        <Field label="Seed"><NumberField label="Seed" value={seed} step={1} onCommit={(v) => setSeed(v || 1)} /></Field>
      </>}
      run={<Run task={task} name="Train and evaluate" disabled={!canRun} busy={`Cross-validating ${nRatios.toLocaleString('en')} log-ratios`} failed="Training failed" stale={stale} />} />
    {r && f && <div className="card">
      <h2>{sig.length ? <>Log-ratio signature: {nPos} against {nNeg} taxa</> : 'Log-ratio signature: no taxa'}</h2>
      {sig.length > 0 && <Lede title="How to read the signature" more={<><p>A weight is relative to the other side, not a difference of that taxon alone. The taxa predict together; each alone need not differ.</p><p>{f.ratios.length} log-ratios were selected. With few samples the selection changes with the folds: change the seed to check.</p></>}>The more numerator taxa, relative to the denominator, the {numeric ? `higher ${outcome}` : `likelier ${labB}`}.</Lede>}
      {sig.length === 0 && <p className="note info">No log-ratio was selected at this λ: {rule === 'lambda.1se'
        ? <>no signature did better than the null model (intercept only) by more than one standard error. Try the best-fit λ for a less conservative choice{r.fits['lambda.min'].taxa.length ? ` (it keeps ${r.fits['lambda.min'].taxa.length} taxa)` : ''}.</>
        : <>the null model (intercept only) had the best cross-validated {MEASURE[r.measure]}, so the log-ratios add no predictive information here.</>}</p>}
      {sig.length > 0 && <>
        {cv !== undefined && cv <= (r.family === 'binomial' ? 0.55 : 0.1) && <p className="note">The out-of-fold {good} is at chance level: this signature does not predict the outcome, so do not interpret its taxa.</p>}
        <div className="beside sub">
          <Figure title="Weight of each taxon in the balance" name="logratio_signature" subtitle="Click a taxon to select it."
            onCsv={() => download('logratio_signature.tsv', toTsv(['taxon', 'role', 'weight_normalised', 'coefficient'], sig.map((s) => [name(s.t), s.w > 0 ? 'numerator' : 'denominator', s.w, s.c])))}>
            <SignatureBars sig={sig} name={name} colPos={colPos} colNeg={colNeg} posLabel={numeric ? `higher ${outcome}` : labB} negLabel={numeric ? `lower ${outcome}` : labA} selected={(t) => ctx.selected.has(name(t))} onClick={(t) => ctx.toggle(name(t))} />
          </Figure>
          <aside>
            <h3>How well it predicts</h3>
            <div className="stats">
              <div className="stat"><b>{cv!.toFixed(3)}</b><span>cross-validated {good} <Hint label="About this value">From out-of-fold predictions at the chosen λ.</Hint></span></div>
              <div className="stat"><b>{f.apparent.toFixed(3)}</b><span>{r.family === 'binomial' ? 'apparent AUROC' : 'apparent R²'}, optimistic <Hint label="About this value">On the same samples that chose the signature.</Hint></span></div>
            </div>
          </aside>
        </div>
      </>}
      <div className="grid2 sub">
        {sig.length > 0 && <Scores ctx={ctx} r={{ ...f, foldid: r.foldid }} samples={samples} y={y} numeric={numeric} outcome={outcome} labA={labA} labB={labB} />}
        {r.lambda.every((l) => l > 0) && <CvCurve r={r} chosen={f.lambdaIndex ?? r.iChosen} />}
      </div>
    </div>}
    {!numeric && confounders}
  </>;
}

function SignatureBars({ sig, name, colPos, colNeg, posLabel, negLabel, selected, onClick }: { sig: { t: number; w: number; c: number }[]; name: (t: number) => string; colPos: string; colNeg: string; posLabel: string; negLabel: string; selected: (t: number) => boolean; onClick: (t: number) => void }) {
  const narrow = useNarrow();
  const W = narrow ? PHONE_W : 640, rh = 20, ml = narrow ? 118 : 220, mr = narrow ? 6 : 44, cut = narrow ? 9 : 18, room = narrow ? 1.5 : 1.3, mt = 40, H = mt + sig.length * rh + 34;
  const mx = maxOf(sig.map((s) => Math.abs(s.w)), 1e-9), { box, mark } = useRoving<SVGSVGElement>(sig.length, '.roving', 'y');
  const x = lin(-mx * room, mx * room, ml, W - mr); // room for the numbers beside the longest bars
  return (
    <svg viewBox={`0 0 ${W} ${H}`} ref={box} role="group" aria-label="Log-ratio signature: taxon weights in the balance" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
      <text x={x(0) - 8} y={14} fontSize={12} textAnchor="end">← Denominator<tspan x={x(0) - 8} dy={15} style={{ fill: 'var(--muted)' }}>points to {trunc(negLabel, cut)}</tspan></text>
      <text x={x(0) + 8} y={14} fontSize={12}>Numerator →<tspan x={x(0) + 8} dy={15} style={{ fill: 'var(--muted)' }}>points to {trunc(posLabel, cut)}</tspan></text>
      <line x1={x(0)} x2={x(0)} y1={mt - 2} y2={mt + sig.length * rh} stroke="var(--line, #ccc)" />
      {sig.map((s, k) => (
        <g key={s.t} className="roving" {...mark(k, () => onClick(s.t), () => `<b>${esc(name(s.t))}</b><br>${s.w > 0 ? 'numerator' : 'denominator'}, weight ${s.w.toFixed(3)}<br>raw log-contrast coefficient ${s.c.toPrecision(3)}`)} aria-pressed={selected(s.t)} aria-label={`${name(s.t)}: ${s.w > 0 ? 'numerator' : 'denominator'}, weight ${s.w.toFixed(2)}`}>
          <rect className="roving-hit" x={0} y={mt + k * rh - 1} width={W} height={rh} rx={4} fill="transparent" />
          <text x={ml - 6} y={mt + k * rh + rh * 0.62} textAnchor="end" fontSize={12} fontWeight={selected(s.t) ? 700 : 400}>{narrow ? phoneName(name(s.t)) : trunc(name(s.t), 32)}</text>
          <rect x={Math.min(x(0), x(s.w))} y={mt + k * rh + 2} width={Math.abs(x(s.w) - x(0))} height={rh - 5} rx={2} fill={s.w > 0 ? colPos : colNeg} />
          <text x={s.w > 0 ? x(s.w) + 4 : x(s.w) - 4} y={mt + k * rh + rh * 0.62} textAnchor={s.w > 0 ? 'start' : 'end'} fontSize={11} style={{ fill: 'var(--muted)' }}>{s.w.toFixed(2)}</text>
        </g>
      ))}
      <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={11}>weight in the balance</text>
    </svg>
  );
}

type Res = TaskResult<'balances'>;
type Fit = Res['fits']['lambda.1se'];

function Scores({ ctx, r, samples, y, numeric, outcome, labA, labB }: { ctx: Ctx; r: Fit & { foldid: number[] }; samples: number[]; y: number[]; numeric: boolean; outcome: string; labA: string; labB: string }) {
  const narrow = useNarrow();
  const W = narrow ? PHONE_W : 520, H = narrow ? 280 : 320, ml = 54, mr = 12, mt = 14, mb = 40;
  const lo = minOf(r.score), hi = maxOf(r.score), pad = (hi - lo) * 0.05 || 1;
  const sy = lin(lo - pad, hi + pad, H - mb, mt);
  const csv = () => download('logratio_scores.tsv', toTsv(['sample', numeric ? outcome : 'group', 'balance_score', 'linear_predictor', 'cv_linear_predictor', 'cv_fold'],
    samples.map((j, k) => [ctx.proc.samples[j], numeric ? y[k] : y[k] ? labB : labA, r.score[k], r.pred[k], r.cvPred[k], r.foldid[k] + 1])));
  const tip = (k: number) => `<b>${esc(ctx.proc.samples[samples[k]])}</b><br>${numeric ? `${esc(outcome)} ${y[k]}` : esc(y[k] ? labB : labA)}<br>balance ${r.score[k].toFixed(3)}<br>out-of-fold prediction ${r.cvPred[k].toFixed(3)}`;
  let body;
  if (numeric) {
    const ylo = minOf(y), yhi = maxOf(y), sx = lin(lo - pad, hi + pad, ml, W - mr), sv = lin(ylo, yhi, H - mb, mt);
    body = <>
      {niceTicks(ylo, yhi, 4).map((t) => <g key={t}><line x1={ml - 3} x2={ml} y1={sv(t)} y2={sv(t)} stroke="var(--muted)" /><text x={ml - 5} y={sv(t) + 3} fontSize={11} textAnchor="end">{t}</text></g>)}
      {niceTicks(lo, hi, 4).map((t) => <text key={t} x={sx(t)} y={H - mb + 13} fontSize={11} textAnchor="middle">{t}</text>)}
      {r.score.map((s, k) => <circle key={k} cx={sx(s)} cy={sv(y[k])} r={3.2} fill={diverging((2 * (y[k] - ylo)) / (yhi - ylo || 1) - 1)} stroke="var(--ink)" strokeWidth={0.4} onMouseMove={(e) => showTip(e, tip(k))} onMouseLeave={hideTip} />)}
      <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={11}>balance score</text>
      <text transform={`translate(12 ${(mt + H - mb) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>{trunc(outcome, 30)}</text>
    </>;
  } else {
    const levels = [{ l: labA, v: 0, c: ctx.groupColor(ctx.st.groupA) }, { l: labB, v: 1, c: ctx.groupColor(ctx.st.groupB) }];
    const bw = (W - ml - mr) / 2;
    body = <>
      {niceTicks(lo, hi, 5).map((t) => <g key={t}><line x1={ml - 3} x2={W - mr} y1={sy(t)} y2={sy(t)} stroke="var(--line, #eee)" /><text x={ml - 5} y={sy(t) + 3} fontSize={11} textAnchor="end">{t}</text></g>)}
      {levels.map((g, q) => {
        const ks = y.map((v, k) => (v === g.v ? k : -1)).filter((k) => k >= 0);
        const sorted = ks.map((k) => r.score[k]).sort((a, b) => a - b), med = sorted.length ? (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2 : 0;
        const cx = ml + bw * (q + 0.5);
        return <g key={g.l}>
          {ks.map((k) => <circle key={k} cx={cx + jit(samples[k]) * bw * 0.5} cy={sy(r.score[k])} r={3.2} fill={g.c} fillOpacity={0.8} onMouseMove={(e) => showTip(e, tip(k))} onMouseLeave={hideTip} />)}
          <line x1={cx - bw * 0.32} x2={cx + bw * 0.32} y1={sy(med)} y2={sy(med)} stroke="var(--ink)" strokeWidth={2} />
          <text x={cx} y={H - mb + 15} textAnchor="middle" fontSize={11}>{trunc(g.l, narrow ? 12 : 20)} (n = {ks.length})</text>
        </g>;
      })}
      <text transform={`translate(12 ${(mt + H - mb) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>balance score</text>
    </>;
  }
  return (
    <Figure title="Balance score per sample" name="logratio_scores" onCsv={csv}
      subtitle={<>The log-ratio of numerator to denominator taxa in each sample{numeric ? ', against the outcome' : ''}. <Hint>{!numeric && 'The line is the group median. '}In-sample scores; the TSV also has each sample's out-of-fold prediction.</Hint></>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Balance score of each sample" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>{body}</svg>
    </Figure>
  );
}

function CvCurve({ r, chosen }: { r: Res; chosen: number }) {
  const narrow = useNarrow();
  const W = narrow ? PHONE_W : 520, H = narrow ? 280 : 320, ml = 58, mr = 12, mt = 14, mb = 40;
  const ll = r.lambda.map(Math.log);
  const ok = r.cvm.map((v) => isFinite(v));
  const vals = r.cvm.flatMap((v, i) => (ok[i] ? [v - r.cvsd[i], v + r.cvsd[i]] : []));
  const sx = lin(maxOf(ll), minOf(ll), ml, W - mr), sy = lin(minOf(vals), maxOf(vals), H - mb, mt);
  return (
    <Figure title="Choice of λ" name="logratio_cv" onCsv={() => download('logratio_cv.tsv', toTsv(['lambda', 'cv_mean', 'cv_sd', 'log_ratios_selected'], r.lambda.map((l, i) => [l, r.cvm[i], r.cvsd[i], r.nzero[i]])))}
      subtitle={<>Mean ± 1 SE of the {MEASURE[r.measure]} over folds. <Hint>Dashed: λ min (best) and λ 1-SE (the sparsest model within one SE of it; coda4microbiome's default).</Hint></>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cross-validated error along the lambda path" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
        {niceTicks(minOf(vals), maxOf(vals), 4).map((t) => <g key={t}><line x1={ml - 3} x2={W - mr} y1={sy(t)} y2={sy(t)} stroke="var(--line, #eee)" /><text x={ml - 5} y={sy(t) + 3} fontSize={11} textAnchor="end">{t}</text></g>)}
        {niceTicks(minOf(ll), maxOf(ll), 5).map((t) => <text key={t} x={sx(t)} y={H - mb + 13} fontSize={11} textAnchor="middle">{t}</text>)}
        {[r.iMin, r.i1se].map((i, q) => <line key={q} x1={sx(ll[i])} x2={sx(ll[i])} y1={mt} y2={H - mb} stroke={i === chosen ? 'var(--ink)' : 'var(--muted)'} strokeDasharray="4 3" />)}
        {r.cvm.map((v, i) => ok[i] && <g key={i} onMouseMove={(e) => showTip(e, `λ = ${r.lambda[i].toPrecision(3)}<br>${MEASURE[r.measure]} ${v.toFixed(4)} ± ${r.cvsd[i].toFixed(4)}<br>${r.nzero[i]} log-ratios`)} onMouseLeave={hideTip}>
          <line x1={sx(ll[i])} x2={sx(ll[i])} y1={sy(v - r.cvsd[i])} y2={sy(v + r.cvsd[i])} stroke="var(--muted)" strokeOpacity={0.5} />
          <circle cx={sx(ll[i])} cy={sy(v)} r={2.4} fill={i === chosen ? 'var(--accent, var(--teal))' : 'var(--ink)'} />
        </g>)}
        <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={11}>log λ, strongest penalty first</text>
        <text transform={`translate(12 ${(mt + H - mb) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>{MEASURE[r.measure]}</text>
      </svg>
    </Figure>
  );
}
