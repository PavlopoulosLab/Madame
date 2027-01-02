// Batch correction (MMUPHin adjust_batch port): choose the batch variable and the covariates to protect, inspect the
// effect (PCoA and PERMANOVA R² of batch before / after), then apply it to the whole analysis or undo it.
import { undoBatch } from '../../lib/core/edits';
import { useRef, useState, type MouseEvent } from 'react';
import type { Ctx } from '../../app/context';
import { fieldOr, useKept } from '../../app/kept';
import { isMissing } from '../../lib/core/missing';
import { categoricalFields } from '../../lib/core/process';
import { absentAmong } from '../../lib/core/design';
import { namesStudyOrBatch } from '../../lib/core/studyIdentity';
import { encodeCovariates } from '../../lib/methods/batch';
import { download, toTsv } from '../../lib/io/export';
import { isStrArr } from '../../lib/io/sessionParts';
import { Cancelled, runTask } from '../../workers/pool';
import type { TaskResult } from '../../workers/tasks';
import { idOf } from '../../workers/useTask';
import { About, AllNone, Empty, Field, Figure, GROUP_COLORS, TaskProgress, esc, fmtP, fmtPct, hideTip, lin, showTip, trunc, PHONE_W, useNarrow, Covers, CoverPick, DimsPick, Space3D, TurnButtons, useTurn, type Cover, type Dims } from '../../ui';

// starts again when other samples are loaded: a result points at samples by position. Applying it keeps the samples.
export default function BatchCorrection({ ctx }: { ctx: Ctx }) { return <BatchSetup key={idOf(ctx.dsAll.samples)} ctx={ctx} />; }

function BatchSetup({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const cats = categoricalFields(dsAll);
  // study_condition and body_site only contain such a word: they name no batch
  const guess = cats.find((f) => /batch|run|plate|lane|center|centre|seq/i.test(f) || (/study|site|cohort/i.test(f) && namesStudyOrBatch(f))) ?? '';
  // null until the user chooses, as a guess of the page is no work of the user
  const [ownField, setField] = useKept<string | null>('batch field', null), field = fieldOr(ownField, cats, guess);
  const [ownCovs, setCovs] = useKept<string[] | null>('batch protected', null, (v) => v === null || isStrArr(v));
  const [compared] = useState([ctx.st.groupField]); // of when the page opened
  const there = ownCovs?.filter((f) => dsAll.metaFields.includes(f)); // none of them in these data: the compared variable stays protected
  const covs = (there && (there.length || !ownCovs!.length) ? there : compared).filter((f, i, all) => f !== field && dsAll.metaFields.includes(f) && all.indexOf(f) === i);
  const [state, setState] = useState<{ busy: boolean; progress: number; error: string; res: (TaskResult<'batchCorrect'> & { samples: number[]; field: string; covs: string[] }) | null; cancel?: () => void }>({ busy: false, progress: 0, error: '', res: null });
  const applied = dsAll.batchCorrection;

  // samples with a batch value and complete covariates
  const needed = [[field, isMissing] as const, ...covs.map((f) => [f, absentAmong(f, dsAll.samples.map((s) => dsAll.metadata[s]?.[f] ?? ''))] as const)];
  const idx = dsAll.samples.map((_, j) => j).filter((j) => !!field && needed.every(([f, absent]) => !absent(dsAll.metadata[dsAll.samples[j]]?.[f])));
  const incomplete = field ? dsAll.samples.length - idx.length : 0;

  const run = async () => {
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
  const estimate = useRef<HTMLButtonElement>(null);
  const undo = () => { if (!applied) return; estimate.current?.focus(); ctx.patchDataset(undoBatch(dsAll)); };

  const offered = dsAll.metaFields.filter((f) => f !== field).filter((f, i) => i < 12 || covs.includes(f) || f === ctx.st.groupField); // a protected variable is always listed
  if (!cats.length) return (
    <section className="card">
      <h2>No batch column</h2>
      <Empty text="The metadata have no column with groups that could name a run, kit or centre."><button className="btn" onClick={() => ctx.goto('data')}>Add metadata</button></Empty>
    </section>
  );
  return (
    <>
      <section className="card">
        <h2>Choose the batch and what to protect</h2>
        <p className="lede">Correct only for technical batches, such as sequencing runs, kits or centres.</p>
        {applied && <div className="note info">The analysis uses the table corrected for {applied.field} ({applied.nAdjusted} features adjusted{applied.covariates.length ? `, protecting ${applied.covariates.join(', ')}` : ''}). <button className="link-btn" onClick={undo}>Undo the correction</button></div>}
        <div className="fields">
          <Field label="Batch"><select value={field} onChange={(e) => { setField(e.target.value); setCovs(covs.filter((c) => c !== e.target.value)); }}>{!field && <option value="">Choose a column</option>}{cats.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
        </div>
        <div role="group" aria-label="Protect these variables">
          <span className="lbl">Protect these variables <AllNone onAll={() => setCovs(offered)} onNone={() => setCovs([])} /></span>
          <div className="row">{offered.map((f) => <label key={f}><input type="checkbox" checked={covs.includes(f)} onChange={(e) => setCovs(e.target.checked ? [...covs, f] : covs.filter((c) => c !== f))} /> {f}</label>)}</div>
        </div>
        {field === ctx.st.groupField && <p className="note">{field} is also the variable you compare. Correcting for it would remove the difference you want to test.</p>}
        <div className="row" style={{ marginTop: 14 }}>
          {/* one button that changes its label, so keyboard focus stays on it while the correction runs */}
          <button ref={estimate} className={state.res ? 'btn' : 'btn primary'} disabled={!field} onClick={state.busy ? state.cancel : run}>{state.busy ? 'Cancel' : 'Estimate the correction'}</button>
          {state.busy ? <TaskProgress label="Adjusting batches and comparing before and after" progress={state.progress} />
            : !field ? <span className="small muted">Choose the column that names the batch. No column name looks like one.</span> : !state.res && <span className="small muted">You see the samples before and after. Your data change only when you accept the result.</span>}
        </div>
        {incomplete > 0 && <p className="small muted">{incomplete} of {dsAll.samples.length} samples {incomplete === 1 ? 'has' : 'have'} no value for {covs.length ? 'the batch or a protected variable' : 'the batch'}. {incomplete === 1 ? 'It is' : 'They are'} left out here and {incomplete === 1 ? 'keeps its' : 'keep their'} original counts.</p>}
        {state.error && <div className="note" role="alert">{state.error}</div>}
        <About>
          <p>This is a port of MMUPHin's <code>adjust_batch</code> (Ma et al. 2022), validated against MMUPHin: a ComBat-style location and scale adjustment of log relative abundances with empirical-Bayes shrinkage that leaves zeros as zeros. It also corrects for studies in a pooled analysis.</p>
          <p>Never use the variable you want to test as the batch. Protect the biological variables whose effect must be kept, such as disease status. Features present in only one batch cannot be adjusted. If the protected groups are spread unevenly over the batches, a later test can find too much (Nygaard et al. 2016). Naming the batch in the design formula is the safer test.</p>
        </About>
      </section>
      {state.res && <BeforeAfter ctx={ctx} res={state.res} onUse={apply} inUse={!!applied && applied.field === state.res.field && applied.covariates.join('\n') === state.res.covs.join('\n')} />}
    </>
  );
}

const PH = 360, GAP = 40, M = { l: 30, r: 8, t: 54, b: 28 };

function BeforeAfter({ ctx, res, onUse, inUse }: { ctx: Ctx; res: TaskResult<'batchCorrect'> & { samples: number[]; field: string; covs: string[] }; onUse: () => void; inUse: boolean }) {
  const narrow = useNarrow();
  const { dsAll } = ctx;
  const [dims, setDims] = useState<Dims>('2d'), [cover, setCover] = useState<Cover>('none'), turn = useTurn();
  const PW = narrow ? PHONE_W : 460;
  const batches = [...new Set(res.samples.map((j) => dsAll.metadata[dsAll.samples[j]][res.field]))].sort();
  const col = (j: number) => GROUP_COLORS[batches.indexOf(dsAll.metadata[dsAll.samples[j]][res.field]) % GROUP_COLORS.length];
  const r2 = (t: { R2: number; p: number }) => `${(t.R2 * 100).toFixed(1)}% (p = ${fmtP(t.p)})`;
  const has3 = [res.before, res.after].every((s) => s.pc.explained.length >= 3), in3 = dims === '3d' && has3;
  const sets = batches.map((b, i) => ({ name: b, color: GROUP_COLORS[i % GROUP_COLORS.length], idx: res.samples.flatMap((j, k) => (dsAll.metadata[dsAll.samples[j]][res.field] === b ? [k] : [])) }));
  const tip = (j: number) => ({ onMouseMove: (e: MouseEvent) => showTip(e, `<b>${esc(dsAll.samples[j])}</b><br>${esc(res.field)}: ${esc(dsAll.metadata[dsAll.samples[j]][res.field])}`), onMouseLeave: hideTip });
  const panel = (title: string, s: typeof res.before, x0: number, y0 = 0) => {
    const xs = s.pc.coords.map((c) => c[0]), ys = s.pc.coords.map((c) => c[1]);
    const x = lin(Math.min(...xs), Math.max(...xs), M.l + 8, PW - M.r - 8), y = lin(Math.min(...ys), Math.max(...ys), PH - M.b - 8, M.t + 8);
    return (
      <g transform={`translate(${x0} ${y0})`}>
        <text x={M.l} y={16} fontSize={15} fontWeight="bold">{title}</text>
        <text x={M.l} y={38} fontSize={narrow ? 11 : 13}>{narrow ? trunc(res.field, 14) : res.field} {narrow ? '' : 'explains '}{r2(s.batch)}{s.cov && res.covs[0] ? `, ${narrow ? trunc(res.covs[0], 14) : res.covs[0]} ${r2(s.cov)}` : ''}</text>
        {in3 ? <Space3D inner label={title} x0={0} y0={M.t} W={PW} H={PH - M.t} pts={s.pc.coords} axes={s.pc.explained.slice(0, 3).map((v, d) => `PCoA ${d + 1} (${fmtPct(v)})`)} turn={turn} cover={cover} sets={sets}
          dot={(k, p) => <circle key={k} cx={p.x} cy={p.y} r={4 * p.k} fill={col(res.samples[k])} fillOpacity={0.4 + 0.5 * p.near} {...tip(res.samples[k])} />} /> : <>
        <Covers kind={cover} frame={{ x0: M.l, x1: PW - M.r, y0: M.t, y1: PH - M.b }} sets={sets.map((b) => ({ ...b, pts: b.idx.map((k) => [x(s.pc.coords[k][0]), y(s.pc.coords[k][1])] as [number, number]) }))} />
        <rect x={M.l} y={M.t} width={PW - M.l - M.r} height={PH - M.t - M.b} fill="none" stroke="var(--line)" />
        {res.samples.map((j, k) => <circle key={j} cx={x(s.pc.coords[k][0])} cy={y(s.pc.coords[k][1])} r={4} fill={col(j)} fillOpacity={0.8} {...tip(j)} />)}
        <text x={(M.l + PW - M.r) / 2} y={PH - 8} textAnchor="middle" fontSize={12}>PCoA 1 ({fmtPct(s.pc.explained[0])})</text>
        <text transform={`translate(18 ${(M.t + PH - M.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>PCoA 2 ({fmtPct(s.pc.explained[1])})</text></>}
      </g>
    );
  };
  const W = narrow ? PW : 2 * PW + GAP, H = narrow ? 2 * PH + GAP : PH; // one below the other on a phone
  return (
    <section className="card">
      <Figure title={`${res.field} explains ${(res.before.batch.R2 * 100).toFixed(1)}% of the variation before and ${(res.after.batch.R2 * 100).toFixed(1)}% after`} name="batch_correction"
        subtitle="A good correction lowers the share explained by the batch and keeps the share explained by the protected variable."
        tools={<>{has3 && <DimsPick value={dims} onChange={setDims} />}<CoverPick value={cover} onChange={setCover} /></>}
        onCsv={() => download('batch_corrected_counts.tsv', toTsv(['feature', ...res.samples.map((j) => dsAll.samples[j])], dsAll.features.map((f, i) => [f, ...res.adjusted[i]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : 'fixed'} width={W} role="img" aria-label="PCoA before and after the batch correction">{panel('Before', res.before, 0)}{narrow ? panel('After', res.after, 0, PH + GAP) : panel('After', res.after, PW + GAP)}</svg>
        {in3 && <TurnButtons turn={turn} />}
        <div className="legend">{batches.map((b, k) => <span key={b}><i style={{ background: GROUP_COLORS[k % GROUP_COLORS.length] }} />{b}</span>)}</div>
      </Figure>
      <p className="small muted">Bray–Curtis PCoA of {res.samples.length} samples, with PERMANOVA R² (199 permutations). {res.nAdjusted} features were adjusted.</p>
      {/* the same button once the table is in use, so keyboard focus stays on it */}
      <button className={inUse ? 'btn' : 'btn primary'} aria-disabled={inUse} onClick={inUse ? undefined : onUse}>{inUse ? 'The whole analysis uses the corrected table' : 'Use the corrected table for the whole analysis'}</button>
    </section>
  );
}
