// Batch correction (MMUPHin adjust_batch port): choose the batch variable and the covariates to protect, inspect the
// effect (PCoA and PERMANOVA R² of batch before / after), then apply it to the whole analysis or undo it.
import { useState } from 'react';
import type { Ctx } from '../../app/context';
import { categoricalFields } from '../../lib/core/process';
import { encodeCovariates } from '../../lib/methods/batch';
import { download, toTsv } from '../../lib/io/export';
import { Cancelled, runTask } from '../../workers/pool';
import type { TaskResult } from '../../workers/tasks';
import { Field, Figure, GROUP_COLORS, TaskProgress, esc, fmtP, hideTip, lin, showTip, AllNone } from '../../ui';

export default function BatchCorrection({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const cats = categoricalFields(dsAll);
  const guess = cats.find((f) => /batch|study|run|plate|lane|site|center|centre|cohort|seq/i.test(f)) ?? cats[0] ?? '';
  const [field, setField] = useState(guess);
  const [covs, setCovs] = useState<string[]>(ctx.st.groupField && ctx.st.groupField !== guess ? [ctx.st.groupField] : []);
  const [state, setState] = useState<{ busy: boolean; progress: number; error: string; res: (TaskResult<'batchCorrect'> & { samples: number[]; field: string; covs: string[] }) | null; cancel?: () => void }>({ busy: false, progress: 0, error: '', res: null });
  const applied = dsAll.batchCorrection;

  const run = async () => {
    // samples with a batch value and complete covariates
    const idx = dsAll.samples.map((s, j) => j).filter((j) => { const md = dsAll.metadata[dsAll.samples[j]] ?? {}; return md[field] && covs.every((c) => md[c] !== undefined && md[c] !== ''); });
    const samples = idx.map((j) => dsAll.samples[j]);
    try {
      const covCols = encodeCovariates(samples, dsAll.metadata, covs);
      const counts = (applied?.original ?? dsAll.counts).map((r) => idx.map((j) => r[j]));
      const t = runTask('batchCorrect', { counts, batch: samples.map((s) => dsAll.metadata[s][field]), covCols, covLabel: covs[0] ? samples.map((s) => dsAll.metadata[s][covs[0]]) : undefined }, (p) => setState((st) => ({ ...st, progress: p })));
      setState({ busy: true, progress: 0, error: '', res: null, cancel: t.cancel });
      const res = await t.promise;
      setState({ busy: false, progress: 1, error: '', res: { ...res, samples: idx, field, covs } });
    } catch (e) { setState({ busy: false, progress: 0, error: e instanceof Cancelled ? '' : (e as Error).message, res: null }); }
  };
  const apply = () => {
    const r = state.res!;
    const original = applied?.original ?? dsAll.counts;
    const counts = original.map((row, i) => { const out = [...row]; r.samples.forEach((j, k) => (out[j] = r.adjusted[i][k])); return out; });
    ctx.patchDataset({ ...dsAll, counts, batchCorrection: { field: r.field, covariates: r.covs, nAdjusted: r.nAdjusted, original }, notes: [...dsAll.notes.filter((n) => !n.startsWith('Batch correction')), `Batch correction (MMUPHin-style) for ${r.field}${r.covs.length ? `, protecting ${r.covs.join(', ')}` : ''}: ${r.nAdjusted} features adjusted.`] });
  };
  const undo = () => { if (!applied) return; const { batchCorrection: _, ...rest } = dsAll; ctx.patchDataset({ ...rest, counts: applied.original, notes: dsAll.notes.filter((n) => !n.startsWith('Batch correction')) }); };

  return (
    <>
      <div className="card">
        <h2>Batch correction</h2>
        <p className="lede">Remove technical differences between batches (sequencing runs, extraction kits, centres, or studies in a pooled analysis) while protecting the variables you want to study. MADAME ports MMUPHin's <code>adjust_batch</code> (Ma et al. 2022): a ComBat-style location and scale adjustment of log relative abundances with empirical-Bayes shrinkage that leaves zeros as zeros. It is validated against MMUPHin. Correct only for genuine technical batches; never use the variable you want to test as the batch.</p>
        {applied && <div className="note">Batch correction for <b>{applied.field}</b> is applied to the current analysis ({applied.nAdjusted} features adjusted{applied.covariates.length ? `, protecting ${applied.covariates.join(', ')}` : ''}). <button className="btn small" onClick={undo}>Undo</button></div>}
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <Field label="Batch variable"><select value={field} onChange={(e) => { setField(e.target.value); setCovs(covs.filter((c) => c !== e.target.value)); }}>{cats.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Protect these variables" hint="Biological variables whose effect must be kept (e.g. disease status)">
            <div className="row small"><AllNone onAll={() => setCovs(dsAll.metaFields.filter((f) => f !== field).slice(0, 12))} onNone={() => setCovs([])} />{dsAll.metaFields.filter((f) => f !== field).slice(0, 12).map((f) => <label key={f}><input type="checkbox" checked={covs.includes(f)} onChange={(e) => setCovs(e.target.checked ? [...covs, f] : covs.filter((c) => c !== f))} /> {f}</label>)}</div>
          </Field>
        </div>
        <div className="row">
          {state.busy ? <TaskProgress label="Adjusting batches and comparing before / after" progress={state.progress} onCancel={state.cancel} /> : <button className="btn primary" disabled={!field} onClick={run}>Estimate the correction</button>}
          {state.res && !state.busy && <button className="btn" onClick={apply}>Use the corrected table for the whole analysis</button>}
        </div>
        {state.error && <div className="note">{state.error}</div>}
      </div>
      {state.res && <BeforeAfter ctx={ctx} res={state.res} />}
    </>
  );
}

function BeforeAfter({ ctx, res }: { ctx: Ctx; res: TaskResult<'batchCorrect'> & { samples: number[]; field: string; covs: string[] } }) {
  const { dsAll } = ctx;
  const batches = [...new Set(res.samples.map((j) => dsAll.metadata[dsAll.samples[j]][res.field]))].sort();
  const col = (j: number) => GROUP_COLORS[batches.indexOf(dsAll.metadata[dsAll.samples[j]][res.field]) % GROUP_COLORS.length];
  const panel = (title: string, s: typeof res.before) => {
    const W = 340, H = 300, m = 24;
    const xs = s.pc.coords.map((c) => c[0]), ys = s.pc.coords.map((c) => c[1]);
    const x = lin(Math.min(...xs), Math.max(...xs), m, W - 8), y = lin(Math.min(...ys), Math.max(...ys), H - m, 8);
    return (
      <div>
        <h3 style={{ marginTop: 0 }}>{title}</h3>
        <p className="small">Batch R² = <b>{(s.batch.R2 * 100).toFixed(1)}%</b> (p = {fmtP(s.batch.p)}){s.cov && res.covs[0] ? <> · {res.covs[0]} R² = <b>{(s.cov.R2 * 100).toFixed(1)}%</b> (p = {fmtP(s.cov.p)})</> : null}</p>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`PCoA ${title}`} style={{ maxWidth: W }}>
          {res.samples.map((j, k) => <circle key={j} cx={x(s.pc.coords[k][0])} cy={y(s.pc.coords[k][1])} r={3.4} fill={col(j)} fillOpacity={0.8}
            onMouseMove={(e) => showTip(e, `<b>${esc(dsAll.samples[j])}</b><br>${esc(res.field)}: ${esc(dsAll.metadata[dsAll.samples[j]][res.field])}`)} onMouseLeave={hideTip} />)}
        </svg>
      </div>
    );
  };
  return (
    <div className="card">
      <Figure title="Before and after batch correction" name="batch_correction"
        subtitle={<>Bray–Curtis PCoA of {res.samples.length} samples coloured by {res.field}; PERMANOVA R² (199 permutations). A good correction lowers the batch R² and keeps the protected variable's R². {res.nAdjusted} features were adjusted (features present in only one batch cannot be).</>}
        onCsv={() => download('batch_corrected_counts.tsv', toTsv(['feature', ...res.samples.map((j) => dsAll.samples[j])], dsAll.features.map((f, i) => [f, ...res.adjusted[i]])))}>
        <div className="grid2">{panel('Before', res.before)}{panel('After', res.after)}</div>
        <div className="legend">{batches.map((b, k) => <span key={b}><i style={{ background: GROUP_COLORS[k % GROUP_COLORS.length] }} />{b}</span>)}</div>
      </Figure>
    </div>
  );
}
