// Core microbiome: taxa found in most samples above a detection threshold (Shade & Handelsman 2012; the
// prevalence × detection heatmap of the microbiome R package, Lahti & Shetty). Also the core of each group and what
// the groups share.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import { Figure, Seg, esc, fmtPct, hideTip, sequential, showTip, trunc } from '../../ui';

const DETECTIONS = [0, 0.00001, 0.0001, 0.001, 0.005, 0.01, 0.02, 0.05, 0.1];
const detLabel = (d: number) => (d === 0 ? '> 0' : `${+(d * 100).toPrecision(2)}%`);

function prevalence(rel: number[][], idx: number[], det: number) {
  return rel.map((r) => { let n = 0; for (const j of idx) if (r[j] > det) n++; return idx.length ? n / idx.length : 0; });
}

export default function Core({ ctx }: { ctx: Ctx }) {
  const { proc, levels, groups, st } = ctx;
  const [prev, setPrev] = useState(0.8);
  const [det, setDet] = useState(0.001);
  const [scope, setScope] = useState<'all' | 'groups'>('all');
  const all = useMemo(() => proc.samples.map((_, j) => j), [proc]);
  const grid = useMemo(() => DETECTIONS.map((d) => prevalence(proc.rel, all, d)), [proc, all]);
  const pAt = useMemo(() => prevalence(proc.rel, all, det), [proc, all, det]);
  const core = proc.taxa.map((t, i) => ({ t, i, p: pAt[i], m: proc.rel[i].reduce((a, b) => a + b, 0) / Math.max(1, all.length) })).filter((x) => x.p >= prev).sort((a, b) => b.p - a.p || b.m - a.m);
  const coreShare = useMemo(() => all.map((j) => core.reduce((s, c) => s + proc.rel[c.i][j], 0)), [all, core, proc]);
  const medShare = [...coreShare].sort((a, b) => a - b)[Math.floor(coreShare.length / 2)] ?? 0;
  // heatmap rows: taxa that reach the prevalence at the lowest detection, most prevalent first (max 40)
  const rows = proc.taxa.map((t, i) => ({ t, i })).filter(({ i }) => grid[0][i] >= Math.min(prev, 0.5)).sort((a, b) => DETECTIONS.reduce((s, _, d) => s + grid[d][b.i], 0) - DETECTIONS.reduce((s, _, d) => s + grid[d][a.i], 0)).slice(0, 40);
  const cell = 34, rh = 16, ml = 230, mt = 34, W = ml + DETECTIONS.length * cell + 20, H = mt + rows.length * rh + 30;
  // per-group cores
  const byGroup = useMemo(() => levels.map((l) => ({ l, p: prevalence(proc.rel, groups.get(l) ?? [], det) })), [levels, groups, proc, det]);
  const groupCore = byGroup.map((g) => new Set(proc.taxa.filter((_, i) => g.p[i] >= prev)));
  const shared = proc.taxa.filter((t) => groupCore.length > 0 && groupCore.every((s) => s.has(t)));
  return (
    <div className="card">
      <Figure title="Core microbiome" name="core_microbiome"
        subtitle={<>Share of samples in which each taxon is above a detection threshold. With detection {detLabel(det)} and prevalence ≥ {Math.round(prev * 100)}%, the core has <b>{core.length}</b> {proc.rank.toLowerCase()}-level taxa, together a median {fmtPct(medShare)} of each sample.</>}
        tools={<>
          <label className="small">Prevalence ≥ <select value={prev} onChange={(e) => setPrev(+e.target.value)}>{[0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1].map((v) => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}</select></label>
          <label className="small">Detection &gt; <select value={det} onChange={(e) => setDet(+e.target.value)}>{DETECTIONS.map((d) => <option key={d} value={d}>{detLabel(d)}</option>)}</select></label>
          {levels.length > 1 && <Seg value={scope} options={[{ value: 'all', label: 'All samples' }, { value: 'groups', label: 'By group' }]} onChange={setScope} />}
        </>}
        onCsv={() => download('core_microbiome.tsv', toTsv(['taxon', ...DETECTIONS.map((d) => `prevalence_det_${d}`), ...levels.map((l) => `prevalence_${l}_det_${det}`)], proc.taxa.map((t, i) => [t, ...DETECTIONS.map((_, d) => grid[d][i]), ...byGroup.map((g) => g.p[i])])))}>
        {scope === 'all' ? (
          rows.length === 0 ? <p className="muted">No taxon reaches this prevalence.</p> : (
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Prevalence of taxa across detection thresholds" style={{ maxWidth: W }}>
              {DETECTIONS.map((d, k) => <text key={d} x={ml + k * cell + cell / 2} y={mt - 8} textAnchor="middle" fontSize={10} fontWeight={d === det ? 700 : 400}>{detLabel(d)}</text>)}
              {rows.map(({ t, i }, r) => (
                <g key={t}>
                  <text x={ml - 6} y={mt + r * rh + rh * 0.72} textAnchor="end" fontSize={10.5} fontWeight={pAt[i] >= prev ? 700 : 400}>{trunc(t, 36)}</text>
                  {DETECTIONS.map((d, k) => { const v = grid[k][i]; return <rect key={d} x={ml + k * cell} y={mt + r * rh} width={cell - 1} height={rh - 1} fill={sequential(v)} stroke={d === det && v >= prev ? 'var(--ink)' : 'none'}
                    onMouseMove={(e) => showTip(e, `<b>${esc(t)}</b><br>above ${detLabel(d)} in ${fmtPct(v)} of samples`)} onMouseLeave={hideTip} />; })}
                </g>
              ))}
              <text x={ml + (DETECTIONS.length * cell) / 2} y={H - 6} textAnchor="middle" fontSize={11}>detection threshold (relative abundance)</text>
            </svg>
          )
        ) : (
          <>
            <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginBottom: 10 }}>
              {byGroup.map((g, k) => <div className="stat" key={g.l}><b style={{ color: ctx.groupColor(g.l) }}>{groupCore[k].size}</b><span>core taxa in {g.l} (n = {groups.get(g.l)?.length ?? 0})</span></div>)}
              <div className="stat"><b>{shared.length}</b><span>shared by every group</span></div>
            </div>
            <div className="scroll" style={{ maxHeight: 380 }}><table className="data">
              <thead><tr><th>Taxon</th>{levels.map((l) => <th key={l}>{trunc(l, 14)}</th>)}<th>core in</th></tr></thead>
              <tbody>{proc.taxa.map((t, i) => ({ t, i, inN: groupCore.filter((s) => s.has(t)).length })).filter((x) => x.inN > 0).sort((a, b) => b.inN - a.inN).map(({ t, i }) => (
                <tr key={t}><td>{trunc(t, 40)}</td>{byGroup.map((g, k) => <td key={g.l} style={{ fontWeight: groupCore[k].has(t) ? 700 : 400 }}>{fmtPct(g.p[i])}</td>)}
                  <td>{levels.filter((_, k) => groupCore[k].has(t)).join(', ')}</td></tr>))}</tbody>
            </table></div>
          </>
        )}
      </Figure>
      {scope === 'all' && core.length > 0 && (
        <p className="small muted" style={{ marginBottom: 0 }}>Core taxa ({core.length}): {core.slice(0, 30).map((c) => c.t).join(', ')}{core.length > 30 ? '…' : ''}. Grouping field: {st.groupField || 'none'}. The core depends strongly on the thresholds and on sequencing depth; report both.</p>
      )}
    </div>
  );
}
