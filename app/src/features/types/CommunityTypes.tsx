// Community types (enterotypes / community state types) with Dirichlet-multinomial mixtures (DirichletMultinomial::dmn
// port): fit K = 1 … maxK, choose K by the Laplace approximation, describe each type by its driver taxa, relate types
// to the metadata, and add the type to the metadata for use as a variable anywhere.
import { useEffect, useMemo, useRef, type KeyboardEvent } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { download, toTsv } from '../../lib/io/export';
import { rankLabel } from '../../lib/core/process';
import { association } from '../../lib/stats/contingency';
import { widest } from '../explore/chart';
import { leftText, pText, testedGroups } from '../explore/names';
import { rowsName } from '../compare/wording';
import { About, Empty, Figure, RunButton, TAXON_COLORS, TaskProgress, esc, fmtPct, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';

const MOST = [3, 4, 5, 6, 8];

export default function CommunityTypes({ ctx }: { ctx: Ctx }) {
  if(ctx.proc.isRelative) return <section className="card"><h2>Fit community types</h2><Empty text="Original read counts are required. Relative abundances do not preserve library size."><button className="btn" onClick={() => ctx.goto('data')}>Load counts</button></Empty></section>;
  return <CountAnalysis ctx={ctx}/>;
}

function CountAnalysis({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, st } = ctx;
  const [maxK, setMaxK] = useKept('community types most', 5, (v) => MOST.includes(v));
  // under two seconds up to this size: it runs by itself
  const auto = proc.samples.length * proc.taxa.length * maxK <= 60_000;
  const task = useTask('dmm', () => ({ X: proc.samples.map((_, j) => proc.counts.map((r) => Math.round(r[j]))), maxK, seed: 1 }), JSON.stringify([idOf(proc), maxK]), { auto, cache: true });
  const res = task.data;
  // a K chosen in the chart holds for that fit only, which is known by its Laplace value: [K, Laplace]
  const [pick, setPick] = useKept<[k: number, laplace: number] | null>('community types number', null, Array.isArray);
  const held = pick && res?.fits.find((f) => f.k === pick[0] && Math.abs(f.laplace - pick[1]) < 0.01);
  const K = held?.k ?? res?.bestLaplace ?? 1;
  const fit = res?.fits[K - 1];
  const drivers = useMemo(() => {
    if (!fit || !res) return [];
    // as DirichletMultinomial's fitted() heatmap: the six taxa of each type whose mean differs most from the single-type mean
    const base = res.fits[0].alpha[0]; const bs = base.reduce((a, b) => a + b, 0);
    const share = fit.alpha.map((a) => { const s = a.reduce((x, y) => x + y, 0); return a.map((v) => v / s); });
    const off = (p: number[], i: number) => Math.abs(p[i] - base[i] / bs);
    const picked = new Set(share.flatMap((p) => p.map((_, i) => i).sort((a, b) => off(p, b) - off(p, a)).slice(0, 6)));
    return [...picked].map((i) => ({ i, shares: share.map((p) => p[i]), d: Math.max(...share.map((p) => off(p, i))) })).sort((a, b) => b.d - a.d);
  }, [fit, res]);
  const tested = useMemo(() => testedGroups(ctx), [proc, ctx.levels, ctx.groups]);
  const cross = useMemo(() => {
    if (!fit || !st.groupField) return null;
    const lv = tested.levels;
    const tab = lv.map((l) => Array.from({ length: K }, (_, k) => ctx.groups.get(l)!.filter((j) => fit.assignment[j] === k).length));
    const n = tab.flat().reduce((a, b) => a + b, 0);
    // a type without a tested sample says nothing about them; small expected counts are tested by permutation
    return { tab, n, ...association(tab) };
  }, [fit, st.groupField, tested, ctx.groups, K]);
  // new metadata brings a new fit, and the button is drawn again: give the focus back to it
  const addButton = useRef<HTMLButtonElement>(null), refocus = useRef(false);
  useEffect(() => { if (refocus.current && fit && document.activeElement === document.body) { refocus.current = false; addButton.current?.focus({ preventScroll: true }); } }, [fit]);
  const added = !!fit && proc.samples.every((s, j) => ctx.dsAll.metadata[s]?.community_type === `Type ${fit.assignment[j] + 1}`);
  const addToMetadata = () => {
    if (!fit) return;
    refocus.current = true;
    const md = { ...ctx.dsAll.metadata };
    proc.samples.forEach((s, j) => (md[s] = { ...(md[s] ?? {}), community_type: `Type ${fit.assignment[j] + 1}` }));
    ctx.patchDataset({ ...ctx.dsAll, metadata: md, metaFields: [...new Set([...ctx.dsAll.metaFields, 'community_type'])] });
  };
  // the driver taxa: one row per taxon, one dot per type
  const names = drivers.map((d) => narrow ? phoneName(proc.taxa[d.i]) : trunc(proc.taxa[d.i], 34)), rowH = 26, dl = narrow ? 120 : 16 + widest(names, 12), DW = narrow ? PHONE_W : 660, DH = drivers.length * rowH + 44;
  const top = Math.max(0.01, ...drivers.flatMap((d) => d.shares)), sx = lin(0, top * 1.05, dl, DW - 16);
  const typeColor = (k: number) => TAXON_COLORS[k % TAXON_COLORS.length];
  // the choice of K
  const W = narrow ? PHONE_W : 660, H = 260, m = { l: 72, r: 24, t: 14, b: 44 };
  const fitted = (res?.fits ?? []).filter((f) => Number.isFinite(f.laplace)), lap = fitted.map((f) => f.laplace); // a number of types that could not be fitted has no point
  const lo = Math.min(...lap, Infinity), hi = Math.max(...lap, -Infinity);
  const y = lin(lo, hi, H - m.b - 8, m.t + 6);
  const x = lin(1, Math.max(2, maxK), m.l + 16, W - m.r);
  const press = (on: () => void) => ({ role: 'button', tabIndex: 0, onClick: on, style: { cursor: 'pointer' }, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); on(); } } });
  return (
    <>
      <div className="card">
        {res && fit ? (
          <Figure title={`${K} community type${K > 1 ? 's' : ''}`} name={`dmm_types_K${K}`}
            subtitle={<>{cross && (cross.df > 0 ? <>The types {cross.p < st.alpha ? 'go' : 'do not clearly go'} with {st.groupField}: χ² = {cross.chi.toFixed(1)}, df = {cross.df}, {pText(cross.p)}{cross.permuted ? ` from ${cross.draws.toLocaleString('en')} permutations of the labels, because some expected counts are below 5` : ''}. </> : <>Association with {st.groupField} cannot be computed: it needs at least two groups, and two types that hold their samples. </>)}The chart shows the taxa whose share differs most from the average of all samples.{leftText(tested, st.groupField)}</>}
            onCsv={() => download(`dmm_assignment_K${K}.tsv`, toTsv(['sample', 'group', 'type', ...Array.from({ length: K }, (_, k) => `p_type${k + 1}`)], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), fit.assignment[j] + 1, ...fit.z[j]])))}>
            <div className="split">
              <div>
                <svg viewBox={`0 0 ${DW} ${DH}`} className={narrow ? 'fit-plot' : undefined} width={DW} role="group" aria-label="Share of the driver taxa in each community type">
                  {niceTicks(0, top * 1.05, narrow ? 3 : 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={sx(t)} x2={sx(t)} y1={4} y2={DH - 38} /><text x={sx(t)} y={DH - 24} textAnchor="middle">{+(t * 100).toPrecision(6)}%</text></g>)}
                  {drivers.map((d, r) => {
                    const taxon = proc.taxa[d.i], cy = 4 + r * rowH + rowH / 2, sel = ctx.selected.has(taxon);
                    return (
                      <g key={d.i} {...press(() => ctx.toggle(taxon))} aria-pressed={sel} aria-label={taxon}
                        onMouseMove={(e) => showTip(e, `<b>${esc(taxon)}</b><br>${d.shares.map((p, k) => `type ${k + 1}: ${fmtPct(p)}`).join('<br>')}`)} onMouseLeave={hideTip}>
                        <text x={dl - 10} y={cy + 4} textAnchor="end" fontSize={12} fontWeight={sel ? 700 : 400}>{names[r]}</text>
                        <line x1={sx(Math.min(...d.shares))} x2={sx(Math.max(...d.shares))} y1={cy} y2={cy} stroke="var(--line-strong)" strokeWidth={2} />
                        {d.shares.map((p, k) => <circle key={k} cx={sx(p)} cy={cy} r={6} fill={typeColor(k)} />)}
                      </g>
                    );
                  })}
                  <text x={(dl + DW) / 2} y={DH - 5} textAnchor="middle" fontSize={12}>mean share of the community</text>
                </svg>
                <div className="legend">{fit.pi.map((p, k) => <span key={k}><i style={{ background: typeColor(k) }} />Type {k + 1} ({fmtPct(p)} of samples)</span>)}</div>
              </div>
              {cross && (
                <div className="scroll"><table className="data">
                  <thead><tr><th>{st.groupField}</th>{Array.from({ length: K }, (_, k) => <th key={k}>Type {k + 1}</th>)}</tr></thead>
                  <tbody>{tested.levels.map((l, i) => <tr key={l}><td><b>{l}</b></td>{cross.tab[i].map((v, k) => <td key={k}>{v}</td>)}</tr>)}</tbody>
                </table></div>
              )}
            </div>
          </Figure>
        ) : <>
          <h2>Fit community types</h2>
          <p className="lede">You get the number of types that fits best, the taxa that mark each type, and how the types relate to {st.groupField || 'a grouping'}.</p>
        </>}
        <div className="row" style={{ marginTop: 14 }}>
          <select value={maxK} onChange={(e) => { setMaxK(+e.target.value); if (pick) setPick(null); }} aria-label="Largest number of types to try">{MOST.map((v) => <option key={v} value={v}>Try up to {v} types</option>)}</select>
          {(!auto || !res) && <RunButton className="btn primary" task={task}>{res ? 'Refit' : 'Fit community types'}</RunButton>}
          {fit && <button ref={addButton} className="btn" onClick={addToMetadata} title="Adds a community_type field: group, test or model it like any other variable">Add the types to the metadata</button>}
        </div>
        {added && <p className="small muted" role="status">These types are in the metadata as <b>community_type</b>. To compare them, <button type="button" className="link-btn" onClick={() => ctx.openSettings('compare')}>group the samples by that field</button>.</p>}
        {task.busy && <TaskProgress label={`Fitting Dirichlet-multinomial mixtures (K = 1…${maxK})`} progress={task.progress} />}
        {task.error && <div className="note">{task.error}</div>}
        <About>
          <p>Dirichlet-multinomial mixture models (Holmes et al. 2012) group samples into community types, such as enterotypes or vaginal community state types, without a distance or a fixed number of clusters: K = 1 … {maxK} types are fitted and the number with the lowest Laplace approximation is chosen. MADAME ports DirichletMultinomial's <code>dmn</code> and reproduces its fits exactly (same seed). The fit uses the counts of the processed table ({proc.taxa.length} {rowsName(ctx.ds, ctx.proc)}){rankLabel(ctx.ds, proc) === 'Genus' ? '' : '; genus level is usual'}.</p>
        </About>
      </div>
      {res && fit && (
        <div className="card">
          <Figure title="How many community types?" name="dmm_model_fit"
            subtitle={<>{res.bestLaplace} type{res.bestLaplace > 1 ? 's fit' : ' fits'} best by the Laplace approximation to the model evidence, the lowest point (BIC: {res.bestBic}, AIC: {res.bestAic}). Click a point to see another number of types above.</>}
            onCsv={() => download('dmm_fit.tsv', toTsv(['K', 'Laplace', 'BIC', 'AIC', 'NLE'], res.fits.map((f) => [f.k, f.laplace, f.bic, f.aic, f.nle])))}>
            <div className="split">
              <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="group" aria-label="Laplace by number of types">
                {niceTicks(lo, hi, 4).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t.toLocaleString('en-US')}</text></g>)}
                <text transform={`translate(12,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>Laplace</text>
                <text x={(m.l + W - m.r) / 2} y={H - 5} textAnchor="middle" fontSize={12}>number of types (K)</text>
                <path d={'M' + fitted.map((f) => `${x(f.k)},${y(f.laplace)}`).join('L')} fill="none" stroke="var(--teal)" strokeWidth={2} />
                {fitted.map((f) => <g key={f.k} {...press(() => setPick([f.k, f.laplace]))} aria-label={`Show ${f.k} ${f.k === 1 ? 'type' : 'types'}`} aria-pressed={f.k === K}>
                  <circle cx={x(f.k)} cy={y(f.laplace)} r={14} fill="transparent" />
                  <circle cx={x(f.k)} cy={y(f.laplace)} r={f.k === K ? 7 : 5} fill={f.k === res.bestLaplace ? 'var(--coral)' : 'var(--teal)'} /><text x={x(f.k)} y={H - 24} textAnchor="middle" fontSize={12} fontWeight={f.k === K ? 700 : 400}>{f.k}</text></g>)}
              </svg>
              <table className="data">
                <thead><tr><th>Types</th><th>Laplace</th><th>BIC</th><th>AIC</th></tr></thead>
                <tbody>{res.fits.map((f) => <tr key={f.k} className={f.k === K ? 'sel' : ''}><td>{f.k}</td>{[f.laplace, f.bic, f.aic].map((v, c) => <td key={c}>{Number.isFinite(v) ? v.toFixed(1) : '–'}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </Figure>
        </div>
      )}
    </>
  );
}
