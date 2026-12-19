// Community types (enterotypes / community state types) with Dirichlet-multinomial mixtures (DirichletMultinomial::dmn
// port): fit K = 1 … maxK, choose K by the Laplace approximation, describe each type by its driver taxa, relate types
// to the metadata, and add the type to the metadata for use as a variable anywhere.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import { gammaP } from '../../lib/stats/stats';
import { Figure, TAXON_COLORS, TaskProgress, esc, fmtP, fmtPct, hideTip, lin, showTip, trunc } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';

export default function CommunityTypes({ ctx }: { ctx: Ctx }) {
  if(ctx.proc.isRelative) return <section className="card"><h2>Dirichlet multinomial community types</h2><p role="status">Original read counts are required. Relative abundances do not preserve library size.</p><button className="btn" onClick={()=>ctx.goto('data')}>Load counts</button></section>;
  return <CountAnalysis ctx={ctx}/>;
}

function CountAnalysis({ ctx }: { ctx: Ctx }) {
  const { proc, ds, st } = ctx;
  const [maxK, setMaxK] = useState(5);
  const task = useTask('dmm', () => ({ X: proc.samples.map((_, j) => proc.counts.map((r) => Math.round(r[j]))), maxK, seed: 1 }), JSON.stringify([idOf(proc), maxK]), { auto: false });
  const res = task.data;
  const [pick, setPick] = useState<number | null>(null);
  const K = pick ?? res?.bestLaplace ?? 1;
  const fit = res?.fits[K - 1];
  const drivers = useMemo(() => {
    if (!fit || !res) return [];
    // as DirichletMultinomial's fitted() heatmap: taxa whose type means differ most from the single-type mean
    const base = res.fits[0].alpha[0]; const bs = base.reduce((a, b) => a + b, 0);
    return fit.alpha.map((a) => { const s = a.reduce((x, y) => x + y, 0); return a.map((v, i) => ({ i, p: v / s, d: Math.abs(v / s - base[i] / bs) })).sort((x, y) => y.d - x.d).slice(0, 6); });
  }, [fit, res]);
  const cross = useMemo(() => {
    if (!fit || !st.groupField) return null;
    const lv = ctx.levels;
    const tab = lv.map((l) => Array.from({ length: K }, (_, k) => (ctx.groups.get(l) ?? []).filter((j) => fit.assignment[j] === k).length));
    const n = tab.flat().reduce((a, b) => a + b, 0);
    const rs = tab.map((r) => r.reduce((a, b) => a + b, 0)), cs = Array.from({ length: K }, (_, k) => tab.reduce((s, r) => s + r[k], 0));
    let chi = 0; tab.forEach((r, i) => r.forEach((o, k) => { const e = (rs[i] * cs[k]) / n; if (e > 0) chi += (o - e) ** 2 / e; }));
    const df = (lv.length - 1) * (K - 1);
    return { tab, p: df > 0 ? 1 - gammaP(df / 2, chi / 2) : NaN, df, chi };
  }, [fit, st.groupField, ctx.levels, ctx.groups, K]);
  const addToMetadata = () => {
    if (!fit) return;
    const md = { ...ctx.dsAll.metadata };
    proc.samples.forEach((s, j) => (md[s] = { ...(md[s] ?? {}), community_type: `Type ${fit.assignment[j] + 1}` }));
    ctx.patchDataset({ ...ctx.dsAll, metadata: md, metaFields: [...new Set([...ctx.dsAll.metaFields, 'community_type'])] });
  };
  const W = 420, H = 200, m = { l: 60, r: 10, t: 10, b: 30 };
  const lap = res?.fits.map((f) => f.laplace) ?? [];
  const y = lin(Math.min(...lap, Infinity), Math.max(...lap, -Infinity), H - m.b, m.t);
  const x = lin(1, Math.max(2, maxK), m.l, W - m.r);
  return (
    <>
      <div className="card">
        <h2>Community types</h2>
        <p className="lede">Dirichlet-multinomial mixture models (Holmes et al. 2012) group samples into community types, such as enterotypes or vaginal community state types, without a distance or a fixed number of clusters: K = 1 … {maxK} types are fitted and the number with the lowest Laplace approximation is chosen. MADAME ports DirichletMultinomial's <code>dmn</code> and reproduces its fits exactly (same seed). Uses the counts of the processed table ({proc.taxa.length} {st.rank.toLowerCase()}-level taxa); genus level is usual.</p>
        <div className="row" style={{ alignItems: 'center' }}>
          <label className="small">Up to <select value={maxK} onChange={(e) => setMaxK(+e.target.value)}>{[3, 4, 5, 6, 8].map((v) => <option key={v}>{v}</option>)}</select> types</label>
          {task.busy ? <TaskProgress label={`Fitting Dirichlet-multinomial mixtures (K = 1…${maxK})`} progress={task.progress} onCancel={task.cancel} /> : <button className="btn primary" onClick={task.run}>{res ? 'Refit' : 'Fit community types'}</button>}
          {fit && <button className="btn small" onClick={addToMetadata} title="Adds a community_type field: group, test or model it like any other variable">Add the types to the metadata</button>}
        </div>
        {task.error && <div className="note">{task.error}</div>}
      </div>
      {res && fit && (
        <>
          <div className="card">
            <Figure title="How many community types?" name="dmm_model_fit"
              subtitle={<>Laplace approximation to the model evidence (lower is better): best K = <b>{res.bestLaplace}</b> (BIC: {res.bestBic}, AIC: {res.bestAic}). Click a point to inspect another K.</>}
              onCsv={() => download('dmm_fit.tsv', toTsv(['K', 'Laplace', 'BIC', 'AIC', 'NLE'], res.fits.map((f) => [f.k, f.laplace, f.bic, f.aic, f.nle])))}>
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Laplace by number of types" style={{ maxWidth: W }}>
                <path d={'M' + res.fits.map((f) => `${x(f.k)},${y(f.laplace)}`).join('L')} fill="none" stroke="var(--teal)" strokeWidth={2} />
                {res.fits.map((f) => <g key={f.k} onClick={() => setPick(f.k)} style={{ cursor: 'pointer' }}><circle cx={x(f.k)} cy={y(f.laplace)} r={f.k === K ? 6 : 4} fill={f.k === res.bestLaplace ? 'var(--coral)' : 'var(--teal)'} /><text x={x(f.k)} y={H - 10} textAnchor="middle" fontSize={11}>K={f.k}</text></g>)}
              </svg>
            </Figure>
          </div>
          <div className="card">
            <Figure title={`${K} community type${K > 1 ? 's' : ''}`} name={`dmm_types_K${K}`}
              subtitle={<>Each type's weight and the taxa whose share differs most from the single-type mean (the type's drivers).{cross && <> Association with {st.groupField}: χ² = {cross.chi.toFixed(1)}, df = {cross.df}, p = {fmtP(cross.p)}.</>}</>}
              onCsv={() => download(`dmm_assignment_K${K}.tsv`, toTsv(['sample', 'group', 'type', ...Array.from({ length: K }, (_, k) => `p_type${k + 1}`)], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), fit.assignment[j] + 1, ...fit.z[j]])))}>
              <div className="grid3" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(220px, 1fr))` }}>
                {drivers.map((dr, k) => (
                  <div key={k} className="result" style={{ borderLeft: `4px solid ${TAXON_COLORS[k % TAXON_COLORS.length]}` }}>
                    <h4>Type {k + 1} · {fmtPct(fit.pi[k])} of samples</h4>
                    {dr.map((d) => <div key={d.i} className="small" onClick={() => ctx.toggle(proc.taxa[d.i])} style={{ cursor: 'pointer' }} onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[d.i])}</b><br>${fmtPct(d.p)} of type ${k + 1}`)} onMouseLeave={hideTip}>{trunc(proc.taxa[d.i], 30)} <span className="muted">{fmtPct(d.p)}</span></div>)}
                  </div>
                ))}
              </div>
              {cross && (
                <div className="scroll" style={{ marginTop: 10 }}><table className="data">
                  <thead><tr><th>{st.groupField}</th>{Array.from({ length: K }, (_, k) => <th key={k}>Type {k + 1}</th>)}</tr></thead>
                  <tbody>{ctx.levels.map((l, i) => <tr key={l}><td><b>{l}</b></td>{cross.tab[i].map((v, k) => <td key={k}>{v}</td>)}</tr>)}</tbody>
                </table></div>
              )}
            </Figure>
          </div>
        </>
      )}
    </>
  );
}
