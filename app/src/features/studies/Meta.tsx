import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { metaAnalyse, pooledMatrix, studyEffects, type EffectKind, type MetaRow, type Study } from '../../lib/methods/meta';
import { Replication } from '../review/Profiles';
import { cohortDataset, COHORT_COUNT } from '../../data/multicohort';
import { categoricalFields } from '../../lib/core/process';
import { pcoa, permanova } from '../../lib/stats/diversity';
import { download, toTsv } from '../../lib/io/export';
import { Field, Figure, GROUP_COLORS, Seg, diverging, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc, TaskProgress } from '../../ui';
import { idOf, useTask } from '../../workers/useTask';

let nextId = 1;
const levelsOf = (ds: Study['ds'], f: string) => [...new Set(ds.samples.map((s) => ds.metadata[s]?.[f] ?? ''))].filter((l) => l && !/^(na|nan)$/i.test(l)).sort();

export default function Meta({ ctx }: { ctx: Ctx }) {
  const { studies, setStudies, st } = ctx;
  const [kind, setKind] = useState<EffectKind>('linda');
  const [method, setMethod] = useState<'REML' | 'DL'>('REML');
  const [minStudies, setMinStudies] = useState(2);
  const [minPrev, setMinPrev] = useState(0.1);
  const [picked, setPicked] = useState<string | null>(null);

  const addCurrent = () => {
    const ds = ctx.ds;
    setStudies([...studies, { id: `s${nextId++}`, name: ds.name.replace(/^Example: /, '').slice(0, 60), ds, field: st.groupField, a: st.groupA, b: st.groupB }]);
  };
  const addExample = () => {
    const list: Study[] = Array.from({ length: COHORT_COUNT }, (_, k) => { const ds = cohortDataset(k); return { id: `s${nextId++}`, name: ds.name.replace(' (simulated)', ''), ds, field: 'diagnosis', a: 'Control', b: 'IBD' }; });
    setStudies([...studies, ...list]);
  };
  const update = (id: string, patch: Partial<Study>) => setStudies(studies.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const ready = studies.filter((s) => { const l = levelsOf(s.ds, s.field); return l.includes(s.a) && l.includes(s.b) && s.a !== s.b; });
  const eff = useMemo(() => ready.map((s) => studyEffects(s, { ...st, minPrevalence: 0, minRelAbundance: 0 }, kind)), [studies, st, kind]);
  const rows = useMemo(() => (eff.length >= 2 ? metaAnalyse(eff, st.rank, method, Math.min(minStudies, eff.length), minPrev) : []), [eff, method, minStudies, minPrev, st.rank]);
  const sig = rows.filter((r) => r.q < st.alpha);
  const pickedRow = rows.find((r) => r.taxon === picked) ?? sig[0] ?? rows[0];

  return (
    <>
      <div className="card">
        <h2>Cross-study meta-analysis</h2>
        <p className="lede">Combine several studies of the same question. Each study is analysed on its own (same rank and filters), taxa are matched across studies by harmonised names, and per-study effects are pooled with a random-effects model (as metafor::rma; the approach of MMUPHin and of cross-cohort meta-analyses such as Wirbel et al. 2019). Heterogeneity (I², τ²) and leave-one-study-out checks show how consistent a signal is.</p>
        <div className="row" style={{ marginBottom: 8 }}>
          <button className="btn primary" onClick={addCurrent}>Add the current dataset</button>
          <button className="btn" onClick={addExample}>Load 4-cohort IBD example</button>
          {studies.length > 0 && <button className="btn" onClick={() => setStudies([])}>Clear all</button>}
          <span className="small muted">Load each study on the Data › Load page (upload, example or MGnify import), set its comparison with <b>Compare ▾</b> in Settings, then add it here. Studies stay in this browser session.</span>
        </div>
        {studies.length > 0 && (
          <div className="scroll" style={{ maxHeight: 280 }}>
            <table className="data">
              <thead><tr><th>Study</th><th>samples</th><th>compare by</th><th>reference (A)</th><th>compared (B)</th><th>n A / n B</th><th /></tr></thead>
              <tbody>{studies.map((s, k) => {
                const fields = categoricalFields(s.ds), lv = levelsOf(s.ds, s.field);
                const e = eff[ready.indexOf(s)];
                return (
                  <tr key={s.id}>
                    <td><span style={{ color: GROUP_COLORS[k % GROUP_COLORS.length] }}>■</span> <input className="list-name" value={s.name} onChange={(ev) => update(s.id, { name: ev.target.value })} /></td>
                    <td>{s.ds.samples.length}</td>
                    <td><select className="input" value={s.field} onChange={(ev) => { const l = levelsOf(s.ds, ev.target.value); update(s.id, { field: ev.target.value, a: l[0] ?? '', b: l[1] ?? '' }); }}>{fields.map((f) => <option key={f}>{f}</option>)}</select></td>
                    <td><select className="input" value={s.a} onChange={(ev) => update(s.id, { a: ev.target.value,b:ev.target.value===s.b?s.a:s.b })}>{lv.map((l) => <option key={l}>{l}</option>)}</select></td>
                    <td><select className="input" value={s.b} onChange={(ev) => update(s.id, { b: ev.target.value,a:ev.target.value===s.a?s.b:s.a })}>{lv.map((l) => <option key={l}>{l}</option>)}</select></td>
                    <td>{e ? `${e.nA} / ${e.nB}` : <span className="muted">—</span>}</td>
                    <td><button className="link-btn" onClick={() => setStudies(studies.filter((x) => x.id !== s.id))}>remove</button></td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginTop: 10 }}>
          <Field label="Per-study effect" hint="LinDA-corrected removes each study's compositional bias before pooling (recommended)"><Seg value={kind} options={[{ value: 'linda', label: 'LinDA-corrected' }, { value: 'clr', label: 'CLR difference' }]} onChange={setKind} /></Field>
          <Field label="Between-study variance"><Seg value={method} options={[{ value: 'REML', label: 'REML' }, { value: 'DL', label: 'DerSimonian–Laird' }]} onChange={setMethod} /></Field>
          <Field label={`Taxon in ≥ ${minStudies} studies`}><input type="range" min={2} max={Math.max(2, eff.length)} value={Math.min(minStudies, Math.max(2, eff.length))} onChange={(e) => setMinStudies(+e.target.value)} /></Field>
          <Field label={`…and present in ≥ ${Math.round(minPrev * 100)}% of a study's samples`}><input type="range" min={0} max={0.5} step={0.05} value={minPrev} onChange={(e) => setMinPrev(+e.target.value)} /></Field>
        </div>
        {eff.length >= 2 && (
          <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
            <div className="stat"><b>{eff.length}</b><span>studies</span></div>
            <div className="stat"><b>{eff.reduce((a, e) => a + e.nA + e.nB, 0)}</b><span>samples compared</span></div>
            <div className="stat"><b>{rows.length}</b><span>{st.rank.toLowerCase()} taxa meta-analysed</span></div>
            <div className="stat" style={{ background: 'var(--teal-soft)' }}><b>{sig.length}</b><span>FDR &lt; {st.alpha} ({sig.filter((r) => r.fit.est > 0).length}↑ {sig.filter((r) => r.fit.est < 0).length}↓)</span></div>
            <div className="stat"><b>{sig.filter((r) => r.robust).length}</b><span>pass leave-one-out among {sig.filter(r=>r.robust!==null).length} assessable significant features</span></div>
            <div className="stat"><b>{sig.filter((r) => r.fit.I2 > 50).length}</b><span>significant but heterogeneous (I² &gt; 50%)</span></div>
          </div>
        )}
        {studies.length > 0 && ready.length < studies.length && <div className="note">{studies.length - ready.length} study(ies) need two valid comparison levels.</div>}
        {studies.length > 0 && eff.length < 2 && <div className="note">Add at least two studies.</div>}
      </div>
      {rows.length > 0 && (
        <>
          <p className="note">Each estimate requires at least two observations per group. Multiple features matching one taxon within a study are omitted from that study. Leave-one-out requires three contributing studies and checks direction and raw P &lt; 0.05.</p>
          <Replication rows={rows} names={eff.map(s=>s.study)} pick={setPicked}/>
          <div className="split" style={{ gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,1fr)' }}>
            <div className="card"><SummaryForest ctx={ctx} rows={rows} picked={pickedRow?.taxon} onPick={setPicked} /></div>
            <div className="card">{pickedRow && <TaxonForest ctx={ctx} row={pickedRow} studies={eff.map((e) => e.study)} />}</div>
          </div>
          <div className="card"><StudyHeatmap ctx={ctx} rows={rows} studies={eff.map((e) => e.study)} onPick={setPicked} /></div>
          <div className="card"><BatchCheck eff={eff} rows={rows} /></div>
          <div className="card"><MetaTable ctx={ctx} rows={rows} studies={eff.map((e) => e.study)} method={method} kind={kind} onPick={setPicked} /></div>
        </>
      )}
    </>
  );
}

function SummaryForest({ ctx, rows, picked, onPick }: { ctx: Ctx; rows: MetaRow[]; picked?: string; onPick: (t: string) => void }) {
  const top = [...rows].slice(0, 30).sort((a, b) => b.fit.est - a.fit.est);
  const W = 620, rh = 18, m = { l: 200, r: 110, t: 24, b: 34 };
  const H = m.t + top.length * rh + m.b;
  const ex = Math.max(0.5, ...top.map((r) => Math.max(Math.abs(r.fit.ci[0]), Math.abs(r.fit.ci[1])))) * 1.05;
  const x = lin(-ex, ex, m.l, W - m.r);
  return (
    <Figure title="Pooled effects" name="meta_summary_forest"
      subtitle={<>Top {top.length} taxa by p: pooled log2 fold change ({ctx.studies.length ? 'B vs A in each study' : ''}) with 95% CI. Filled = FDR &lt; {ctx.st.alpha}; right column = I² (heterogeneity). Click a taxon for its forest plot.</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pooled effects">
        {niceTicks(-ex, ex).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
        <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--ink)" />
        <text x={W - m.r + 8} y={m.t - 8} fontSize={10} style={{ fill: 'var(--muted)' }}>k · I²</text>
        {top.map((r, i) => {
          const y = m.t + i * rh + rh / 2, sig = r.q < ctx.st.alpha, col = r.fit.est > 0 ? 'var(--coral)' : 'var(--teal)';
          return (
            <g key={r.taxon} style={{ cursor: 'pointer' }} onClick={() => onPick(r.taxon)}
              onMouseMove={(e) => showTip(e, `<b>${esc(r.taxon)}</b><br>pooled log2FC ${r.fit.est.toFixed(2)} [${r.fit.ci[0].toFixed(2)}, ${r.fit.ci[1].toFixed(2)}]<br>p ${fmtP(r.fit.p)} · FDR ${fmtP(r.q)} · k = ${r.k}<br>I² ${r.fit.I2.toFixed(0)}% · τ² ${r.fit.tau2.toFixed(3)}${r.robust===null?'<br>Leave-one-out requires three studies':r.robust ? '' : '<br><i>not robust to leaving out a study</i>'}`)} onMouseLeave={hideTip}>
              {r.taxon === picked && <rect x={4} y={y - rh / 2} width={W - 8} height={rh} rx={4} fill="var(--teal-soft)" />}
              <text x={m.l - 8} y={y + 4} textAnchor="end" fontSize={11} fontWeight={sig ? 700 : 400}>{trunc(r.taxon, 28)}{r.robust===null?' —':r.robust ? '' : ' †'}</text>
              <line x1={x(r.fit.ci[0])} x2={x(r.fit.ci[1])} y1={y} y2={y} stroke={col} strokeWidth={1.6} />
              <rect x={x(r.fit.est) - 4} y={y - 4} width={8} height={8} transform={`rotate(45 ${x(r.fit.est)} ${y})`} fill={sig ? col : 'var(--panel)'} stroke={col} strokeWidth={1.5} />
              <text x={W - m.r + 8} y={y + 4} fontSize={10} style={{ fill: r.fit.I2 > 50 ? 'var(--amber)' : 'var(--muted)' }}>{r.k} · {r.fit.I2.toFixed(0)}%</text>
            </g>
          );
        })}
        <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize={11}>pooled log2 fold change (95% CI) · † = changes when a study is left out</text>
      </svg>
    </Figure>
  );
}

function TaxonForest({ ctx, row, studies }: { ctx: Ctx; row: MetaRow; studies: string[] }) {
  const items = row.perStudy.map((p, s) => ({ p, s })).filter((x) => x.p !== null) as { p: { effect: number; se: number; n: number }; s: number }[];
  const W = 560, rh = 26, m = { l: 170, r: 150, t: 28, b: 40 };
  const H = m.t + (items.length + 1.6) * rh + m.b;
  const lo = Math.min(row.fit.ci[0], ...items.map((x) => x.p.effect - 1.96 * x.p.se)), hi = Math.max(row.fit.ci[1], ...items.map((x) => x.p.effect + 1.96 * x.p.se));
  const pad = (hi - lo) * 0.08 || 0.5;
  const x = lin(Math.min(lo, 0) - pad, Math.max(hi, 0) + pad, m.l, W - m.r);
  const wts = items.map((x2) => 1 / (x2.p.se ** 2 + row.fit.tau2)), wsum = wts.reduce((a, b) => a + b, 0);
  const yP = m.t + (items.length + 0.6) * rh;
  return (
    <Figure title={row.taxon} name={`forest_${row.taxon.replace(/\W+/g, '_')}`}
      subtitle={<>Per-study log2 fold change ± 95% CI (box size = weight in the random-effects model) and the pooled estimate (diamond). Q = {row.fit.Q.toFixed(2)} (p {fmtP(row.fit.Qp)}), I² = {row.fit.I2.toFixed(0)}%, τ² = {row.fit.tau2.toFixed(3)}.{row.labels.length > 1 ? ` Matched names: ${row.labels.join(', ')}.` : ''}</>}
      tools={<button className="btn small" onClick={() => ctx.toggle(row.taxon)}>{ctx.selected.has(row.taxon) ? 'Deselect' : 'Select'}</button>}
      onCsv={() => download(`forest_${row.taxon}.tsv`, toTsv(['study', 'log2FC', 'SE', 'n', 'weight_pct'], [...items.map((it, k) => [studies[it.s], it.p.effect, it.p.se, it.p.n, (100 * wts[k]) / wsum]), ['pooled (RE)', row.fit.est, row.fit.se, '', 100]]))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Forest plot">
        {niceTicks(Math.min(lo, 0) - pad, Math.max(hi, 0) + pad, 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t - 6} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
        <line x1={x(0)} x2={x(0)} y1={m.t - 6} y2={H - m.b} stroke="var(--ink)" />
        <text x={W - m.r + 10} y={m.t - 10} fontSize={10} style={{ fill: 'var(--muted)' }}>log2FC [95% CI]  weight</text>
        {items.map((it, k) => {
          const y = m.t + k * rh + rh / 2, e = it.p.effect, c0 = e - 1.96 * it.p.se, c1 = e + 1.96 * it.p.se, w = wts[k] / wsum, sz = 4 + 10 * Math.sqrt(w);
          return (
            <g key={it.s}>
              <text x={m.l - 8} y={y + 4} textAnchor="end" fontSize={11}><tspan style={{ fill: GROUP_COLORS[it.s % GROUP_COLORS.length] }}>■ </tspan>{trunc(studies[it.s], 22)}</text>
              <line x1={x(c0)} x2={x(c1)} y1={y} y2={y} stroke="var(--ink)" strokeWidth={1.3} />
              <rect x={x(e) - sz / 2} y={y - sz / 2} width={sz} height={sz} fill={e > 0 ? 'var(--coral)' : 'var(--teal)'} />
              <text x={W - m.r + 10} y={y + 4} fontSize={10}>{e.toFixed(2)} [{c0.toFixed(2)}, {c1.toFixed(2)}]  {(w * 100).toFixed(0)}%</text>
            </g>
          );
        })}
        <path d={`M${x(row.fit.ci[0])},${yP}L${x(row.fit.est)},${yP - 8}L${x(row.fit.ci[1])},${yP}L${x(row.fit.est)},${yP + 8}Z`} fill={row.q < ctx.st.alpha ? (row.fit.est > 0 ? 'var(--coral)' : 'var(--teal)') : 'var(--line-strong)'} stroke="var(--ink)" />
        <text x={m.l - 8} y={yP + 4} textAnchor="end" fontSize={11.5} fontWeight={700}>Random effects ({row.k})</text>
        <text x={W - m.r + 10} y={yP + 4} fontSize={10} fontWeight={700}>{row.fit.est.toFixed(2)} [{row.fit.ci[0].toFixed(2)}, {row.fit.ci[1].toFixed(2)}]</text>
        <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize={11}>log2 fold change · p {fmtP(row.fit.p)}, FDR {fmtP(row.q)}</text>
      </svg>
      {row.loo.length > 0 && <div className="small muted">Leave one study out: {row.loo.map((l) => `without ${trunc(l.study, 18)} ${l.est.toFixed(2)} (p ${fmtP(l.p)})`).join(' · ')}</div>}
    </Figure>
  );
}

function StudyHeatmap({ ctx, rows, studies, onPick }: { ctx: Ctx; rows: MetaRow[]; studies: string[]; onPick: (t: string) => void }) {
  const top = rows.slice(0, 40).sort((a, b) => b.fit.est - a.fit.est);
  const cw = 70, rh = 15, m = { l: 200, t: 70, r: 20 };
  const W = m.l + (studies.length + 1) * cw + 20 + m.r, H = m.t + top.length * rh + 40;
  const lim = Math.max(0.5, ...top.flatMap((r) => r.perStudy.map((p) => Math.abs(p?.effect ?? 0))));
  return (
    <Figure title="Effects per study" name="meta_heatmap" subtitle="log2 fold change of each taxon in each study (blank = not present or below the prevalence cut-off), with the pooled estimate. Consistent columns of the same colour = a replicable signal.">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Effects per study heatmap" className={W > 1000 ? 'fixed' : ''}>
        {[...studies, 'Pooled'].map((s, k) => <text key={s} transform={`translate(${m.l + k * cw + (k === studies.length ? 20 : 0) + cw / 2},${m.t - 6}) rotate(-30)`} fontSize={10.5} fontWeight={k === studies.length ? 700 : 400}>{trunc(s, 22)}</text>)}
        {top.map((r, i) => (
          <g key={r.taxon} style={{ cursor: 'pointer' }} onClick={() => onPick(r.taxon)}>
            <text x={m.l - 6} y={m.t + i * rh + rh * 0.75} textAnchor="end" fontSize={10.5} fontWeight={r.q < ctx.st.alpha ? 700 : 400}>{trunc(r.taxon, 30)}</text>
            {r.perStudy.map((p, k) => p && <rect key={k} x={m.l + k * cw} y={m.t + i * rh} width={cw - 2} height={rh - 2} fill={diverging(p.effect / lim)} onMouseMove={(e) => showTip(e, `<b>${esc(r.taxon)}</b><br>${esc(studies[k])}: ${p.effect.toFixed(2)} ± ${(1.96 * p.se).toFixed(2)}`)} onMouseLeave={hideTip} />)}
            <rect x={m.l + studies.length * cw + 20} y={m.t + i * rh} width={cw - 2} height={rh - 2} fill={diverging(r.fit.est / lim)} stroke={r.q < ctx.st.alpha ? 'var(--ink)' : 'none'} />
          </g>
        ))}
      </svg>
    </Figure>
  );
}

function BatchCheck({ eff, rows }: { eff: ReturnType<typeof studyEffects>[]; rows: MetaRow[] }) {
  const prep = useMemo(() => {
    const pm = pooledMatrix(eff, rows);
    const n = pm.study.length;
    const D = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { let num = 0, den = 0; for (let t = 0; t < rows.length; t++) { num += Math.abs(pm.rel[t][a] - pm.rel[t][b]); den += pm.rel[t][a] + pm.rel[t][b]; } D[a][b] = D[b][a] = den ? num / den : 0; }
    const perms = n > 250 ? 99 : 199;
    return { D, perms, labels: pm };
  }, [eff, rows]);
  const task = useTask('metaPermanova', () => ({ D: prep.D, study: prep.labels.study, condition: prep.labels.condition, perms: prep.perms }), String(idOf(prep)));
  if (!task.data) return <div className="card"><h2>Batch check</h2>{task.error ? <div className="note">{task.error}</div> : <TaskProgress label="PCoA and PERMANOVA across studies" progress={task.progress} onCancel={task.cancel} />}</div>;
  const res = { ...task.data, labels: prep.labels };
  const W = 560, H = 360, m = { l: 40, r: 10, t: 10, b: 30 };
  const xs = res.pc.coords.map((c) => c[0]), ys = res.pc.coords.map((c) => c[1]);
  const x = lin(Math.min(...xs), Math.max(...xs), m.l, W - m.r), y = lin(Math.min(...ys), Math.max(...ys), H - m.b, m.t);
  const studies = [...new Set(res.labels.study)];
  const ratio = res.study.R2 / Math.max(1e-9, res.cond.R2);
  return (
    <Figure title="Study vs condition (batch check)" name="meta_batch"
      subtitle={<>PCoA (Bray–Curtis on the harmonised taxa) of all samples, coloured by study; circles = reference, triangles = compared group. PERMANOVA: <b>study explains {(res.study.R2 * 100).toFixed(1)}%</b> (p {fmtP(res.study.p)}), <b>condition {(res.cond.R2 * 100).toFixed(1)}%</b> (p {fmtP(res.cond.p)}).{ratio > 2 ? ' Study effects dominate: pool per-study effect sizes (as here) rather than raw abundances.' : ''}</>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Batch check PCoA">
        {res.pc.coords.map((c, j) => {
          const col = GROUP_COLORS[studies.indexOf(res.labels.study[j]) % GROUP_COLORS.length];
          return res.labels.condition[j] === 'reference'
            ? <circle key={j} cx={x(c[0])} cy={y(c[1])} r={3.6} fill={col} fillOpacity={0.7} />
            : <path key={j} d={`M${x(c[0])},${y(c[1]) - 4.5}l4,7.5h-8z`} fill={col} fillOpacity={0.85} />;
        })}
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={11}>PCo1 ({(res.pc.explained[0] * 100).toFixed(1)}%)</text>
      </svg>
      <div className="legend">{studies.map((s, k) => <span key={s}><i style={{ background: GROUP_COLORS[k % GROUP_COLORS.length] }} />{s}</span>)}</div>
    </Figure>
  );
}

function MetaTable({ ctx, rows, studies, method, kind, onPick }: { ctx: Ctx; rows: MetaRow[]; studies: string[]; method: string; kind: string; onPick: (t: string) => void }) {
  const sig = rows.filter((r) => r.q < ctx.st.alpha);
  const methodsText = `Per-study differential abundance (${kind === 'linda' ? 'difference of mean CLR, corrected for compositional bias as in LinDA' : 'difference of mean CLR'}, log2 scale, Welch standard errors) was estimated for each of ${studies.length} studies at ${ctx.st.rank.toLowerCase()} level. Taxa were matched across studies by harmonised names and meta-analysed when present in ≥ 2 studies with a random-effects model (${method === 'REML' ? 'restricted maximum likelihood' : 'DerSimonian–Laird'} estimate of τ², z-test; as metafor::rma). P-values were adjusted with Benjamini–Hochberg; heterogeneity was summarised by Cochran's Q, I² and τ², and robustness by leave-one-study-out analysis. ${sig.length} of ${rows.length} taxa were significant at FDR < ${ctx.st.alpha} (${sig.filter((r) => r.robust).length} robust to omitting any single study).`;
  return (
    <>
      <div className="figure-head">
        <div><h2>All meta-analysed taxa</h2><p className="lede" style={{ margin: 0 }}>Click a row for its forest plot.</p></div>
        <div className="figure-tools">
          <button className="btn small" onClick={() => ctx.setSelected(new Set(sig.map((r) => r.taxon)))}>Select significant ({sig.length})</button>
          <button className="btn small" onClick={() => navigator.clipboard?.writeText(methodsText)}>Copy methods text</button>
          <button className="btn small" onClick={() => download('meta_analysis.tsv', toTsv(['taxon', 'names_matched', 'k', 'pooled_log2FC', 'CI_low', 'CI_high', 'SE', 'p', 'FDR', 'tau2', 'I2', 'Q', 'Q_p', 'consistent_sign', 'robust_LOO', ...studies.flatMap((s) => [`${s}_log2FC`, `${s}_SE`])], rows.map((r) => [r.taxon, r.labels.join(';'), r.k, r.fit.est, r.fit.ci[0], r.fit.ci[1], r.fit.se, r.fit.p, r.q, r.fit.tau2, r.fit.I2, r.fit.Q, r.fit.Qp, `${r.consistent}/${r.k}`, r.robust===null?'NA':r.robust ? 'yes' : 'no', ...r.perStudy.flatMap((p): (string | number)[] => (p ? [p.effect, p.se] : ['', '']))] as (string | number)[])))}>TSV</button>
        </div>
      </div>
      <div className="scroll" style={{ maxHeight: 420 }}>
        <table className="data">
          <thead><tr><th>Taxon</th><th>k</th><th>pooled log2FC [95% CI]</th><th>p</th><th>FDR</th><th>I²</th><th>τ²</th><th>same sign</th><th>LOO robust</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.taxon} className={ctx.selected.has(r.taxon) ? 'sel' : ''} onClick={() => onPick(r.taxon)} style={{ cursor: 'pointer' }}>
              <td title={r.labels.join(', ')}><b>{trunc(r.taxon, 32)}</b>{r.labels.length > 1 ? <span className="muted small"> ({r.labels.length} names)</span> : ''}</td>
              <td>{r.k}</td>
              <td style={{ color: r.fit.est > 0 ? 'var(--coral)' : 'var(--teal)' }}>{r.fit.est.toFixed(2)} [{r.fit.ci[0].toFixed(2)}, {r.fit.ci[1].toFixed(2)}]</td>
              <td>{fmtP(r.fit.p)}</td><td style={{ fontWeight: r.q < ctx.st.alpha ? 700 : 400 }}>{fmtP(r.q)}</td>
              <td style={{ color: r.fit.I2 > 50 ? 'var(--amber)' : undefined }}>{r.fit.I2.toFixed(0)}%</td><td>{r.fit.tau2.toFixed(3)}</td>
              <td>{r.consistent}/{r.k}</td><td>{r.robust===null?'Not assessed':r.robust ? '✓' : '✗'}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="small" style={{ marginTop: 8 }}><b>Methods.</b> {methodsText}</p>
    </>
  );
}
