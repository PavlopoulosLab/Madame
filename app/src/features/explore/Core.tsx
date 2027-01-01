// Core microbiome: taxa found in most samples above a detection threshold (Shade & Handelsman 2012; the
// prevalence × detection heatmap of the microbiome R package, Lahti & Shetty). Also the core of each group and what
// the groups share.
import { useMemo } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { isMissing } from '../../lib/core/missing';
import { download, toTsv } from '../../lib/io/export';
import { median } from '../../lib/stats/stats';
import { rowsName } from '../compare/wording';
import { widest } from './chart';
import { Empty, Figure, RowButton, Seg, esc, fmtPct, hideTip, sequential, showTip, trunc, useRowCap, PHONE_W, phoneName, useNarrow } from '../../ui';
import { groupText } from '../../ui/groupText';

const DETECTIONS = [0, 0.00001, 0.0001, 0.001, 0.005, 0.01, 0.02, 0.05, 0.1];
const detLabel = (d: number) => (d === 0 ? '> 0' : `${+(d * 100).toPrecision(2)}%`);

function prevalence(rel: number[][], idx: number[], det: number) {
  return rel.map((r) => { let n = 0; for (const j of idx) if (r[j] > det) n++; return idx.length ? n / idx.length : 0; });
}

export default function Core({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, groups } = ctx;
  const levels = useMemo(() => ctx.levels.filter((l) => !isMissing(l)), [ctx.levels]);
  const [prev, setPrev] = useKept('core prevalence', 0.8);
  const [det, setDet] = useKept('core detection', 0.001);
  const [scope, setScope] = useKept<'all' | 'groups'>('core scope', 'all');
  const all = useMemo(() => proc.samples.map((_, j) => j), [proc]);
  const grid = useMemo(() => DETECTIONS.map((d) => prevalence(proc.rel, all, d)), [proc, all]);
  const pAt = useMemo(() => prevalence(proc.rel, all, det), [proc, all, det]);
  const core = useMemo(() => proc.taxa.map((t, i) => ({ t, i, p: pAt[i], m: proc.rel[i].reduce((a, b) => a + b, 0) / Math.max(1, all.length) })).filter((x) => x.p >= prev).sort((a, b) => b.p - a.p || b.m - a.m), [proc, all, pAt, prev]);
  const coreShare = useMemo(() => all.map((j) => core.reduce((s, c) => s + proc.rel[c.i][j], 0)), [all, core, proc]);
  const medShare = coreShare.length ? median(coreShare) : 0;
  // heatmap rows: taxa that reach the prevalence at the lowest detection, most prevalent first (max 40)
  const candidates = proc.taxa.map((t, i) => ({ t, i })).filter(({ i }) => grid[0][i] >= Math.min(prev, 0.5));
  const rows = [...candidates].sort((a, b) => DETECTIONS.reduce((s, _, d) => s + grid[d][b.i], 0) - DETECTIONS.reduce((s, _, d) => s + grid[d][a.i], 0)).slice(0, 40);
  const label = (t: string) => (narrow ? phoneName(t) : trunc(t, 36));
  const rh = 18, ml = narrow ? 118 : 14 + widest(rows.map(({ t }) => label(t)), 11.5), mt = narrow ? 50 : 28, W = narrow ? PHONE_W : 660, keyX = narrow ? 14 : ml, cell = Math.min(58, (W - ml - (narrow ? 8 : 0)) / DETECTIONS.length), H = mt + rows.length * rh + 62;
  // per-group cores
  const byGroup = useMemo(() => levels.map((l) => ({ l, p: prevalence(proc.rel, groups.get(l) ?? [], det) })), [levels, groups, proc, det]);
  const groupCore = byGroup.map((g) => new Set(proc.taxa.filter((_, i) => g.p[i] >= prev)));
  const shared = proc.taxa.filter((t) => groupCore.length > 0 && groupCore.every((s) => s.has(t)));
  const inCores = proc.taxa.map((t, i) => ({ t, i, inN: groupCore.filter((s) => s.has(t)).length })).filter((x) => x.inN > 0).sort((a, b) => b.inN - a.inN);
  const coreTable = useRowCap(core, { keep: (c) => ctx.selected.has(c.t) });
  const table = useRowCap(inCores, { keep: ({ t }) => ctx.selected.has(t) });
  return (
    <div className="card">
      <Figure title={scope === 'all' ? `Core microbiome: ${core.length} ${rowsName(ctx.ds, ctx.proc)}` : 'Core microbiome of each group'} name="core_microbiome"
        subtitle={scope === 'all' ? core.length === 0 ? <>No taxon has more than {detLabel(det).replace('> ', '')} abundance in at least {Math.round(prev * 100)}% of the samples. Choose a lower prevalence or a lower abundance.</> : <>These taxa have more than {detLabel(det).replace('> ', '')} abundance in at least {Math.round(prev * 100)}% of the samples. Together they make up a median {fmtPct(medShare)} of each sample.</>
          : <>A taxon is in the core of a group when it has more than {detLabel(det).replace('> ', '')} abundance in at least {Math.round(prev * 100)}% of its samples.</>}
        tools={<>
          <select value={prev} onChange={(e) => setPrev(+e.target.value)} aria-label="Prevalence">{[0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1].map((v) => <option key={v} value={v}>In at least {Math.round(v * 100)}% of samples</option>)}</select>
          <select value={det} onChange={(e) => setDet(+e.target.value)} aria-label="Detection threshold">{DETECTIONS.map((d) => <option key={d} value={d}>Abundance above {detLabel(d).replace('> ', '')}</option>)}</select>
          {levels.length > 1 && <Seg value={scope} options={[{ value: 'all', label: 'All samples' }, { value: 'groups', label: 'By group' }]} onChange={setScope} />}
        </>}
        onCsv={() => download('core_microbiome.tsv', toTsv(['taxon', ...DETECTIONS.map((d) => `prevalence_det_${d}`), ...levels.map((l) => `prevalence_${l}_det_${det}`)], proc.taxa.map((t, i) => [t, ...DETECTIONS.map((_, d) => grid[d][i]), ...byGroup.map((g) => g.p[i])])))}>
        {scope === 'all' ? (
          rows.length === 0 ? <Empty text="No taxon is found in this many samples. Choose a lower prevalence." /> : (
            <div className="split">
              <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Prevalence of taxa across detection thresholds">
                {DETECTIONS.map((d, k) => <text key={d} {...(narrow ? { transform: `translate(${ml + k * cell + cell / 2 + 4},${mt - 6}) rotate(-60)` } : { x: ml + k * cell + cell / 2, y: mt - 9, textAnchor: 'middle' })} fontSize={11} fontWeight={d === det ? 700 : 400}>{detLabel(d)}</text>)}
                {rows.map(({ t, i }, r) => (
                  <g key={t}>
                    <text x={ml - 8} y={mt + r * rh + rh * 0.72} textAnchor="end" fontSize={11.5} fontWeight={pAt[i] >= prev ? 700 : 400}>{label(t)}</text>
                    {DETECTIONS.map((d, k) => { const v = grid[k][i]; return <rect key={d} x={ml + k * cell} y={mt + r * rh} width={cell - 1} height={rh - 1} fill={sequential(v)}
                      onMouseMove={(e) => showTip(e, `<b>${esc(t)}</b><br>above ${detLabel(d)} in ${fmtPct(v)} of samples`)} onMouseLeave={hideTip} />; })}
                  </g>
                ))}
                <rect x={ml + DETECTIONS.indexOf(det) * cell - 1} y={mt - 1} width={cell + 1} height={rows.length * rh + 1} fill="none" stroke="var(--ink)" strokeWidth={1.5} />
                <text x={ml + (DETECTIONS.length * cell) / 2} y={H - 42} textAnchor="middle" fontSize={12}>detection threshold{narrow ? '' : ' (relative abundance)'}</text>
                <defs><linearGradient id="core-grad">{Array.from({ length: 11 }, (_, k) => <stop key={k} offset={`${k * 10}%`} stopColor={sequential(k / 10)} />)}</linearGradient></defs>
                <text x={keyX} y={H - 8} fontSize={11}>0%</text>
                <rect x={keyX + 24} y={H - 18} width={150} height={12} fill="url(#core-grad)" />
                <text x={keyX + 180} y={H - 8} fontSize={11}>100% of samples</text>
              </svg>
              {core.length > 0 && (
                <div>
                  <div className="scroll" style={{ maxHeight: 760 }}><table className="data" {...coreTable.nosort}>
                    <thead><tr><th>Core taxon</th><th>Samples</th><th>Mean</th></tr></thead>
                    <tbody>{coreTable.shown.map((c) => (
                      <tr key={c.t} className={ctx.selected.has(c.t) ? 'sel' : ''}><td><RowButton pressed={ctx.selected.has(c.t)} title={c.t} onClick={() => ctx.toggle(c.t)}>{trunc(c.t, 32)}</RowButton></td><td>{fmtPct(c.p)}</td><td>{fmtPct(c.m)}</td></tr>))}</tbody>
                  </table></div>
                  {coreTable.note}
                </div>
              )}
            </div>
          )
        ) : (
          <>
            <div className="grid3">
              {byGroup.map((g, k) => <div className="stat" key={g.l}><b style={{ color: groupText(ctx.groupColor(g.l)) }}>{groupCore[k].size}</b><span>core taxa in {g.l} (n = {groups.get(g.l)?.length ?? 0})</span></div>)}
              <div className="stat"><b>{shared.length}</b><span>in the core of every group</span></div>
            </div>
            <div className="scroll" style={{ marginTop: 14 }}><table className="data" {...table.nosort}>
              <thead><tr><th>Taxon</th>{levels.map((l) => <th key={l}>{trunc(l, 14)}</th>)}<th>Core in</th></tr></thead>
              <tbody>{table.shown.map(({ t, i }) => (
                <tr key={t} className={ctx.selected.has(t) ? 'sel' : ''}><td><RowButton pressed={ctx.selected.has(t)} title={t} onClick={() => ctx.toggle(t)}>{trunc(t, 40)}</RowButton></td>{byGroup.map((g, k) => <td key={g.l} style={{ fontWeight: groupCore[k].has(t) ? 700 : 400 }}>{fmtPct(g.p[i])}</td>)}
                  <td>{levels.filter((_, k) => groupCore[k].has(t)).join(', ')}</td></tr>))}</tbody>
            </table></div>
            {table.note}
          </>
        )}
      </Figure>
      {scope === 'all' && candidates.length > rows.length && <p className="small muted">The chart shows the {rows.length} most prevalent of {candidates.length} taxa.</p>}
      <p className="small muted">The core depends strongly on the thresholds and on sequencing depth; report both.</p>
    </div>
  );
}
