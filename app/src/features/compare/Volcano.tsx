// Volcano plot of the differential abundance results, for the agreement of the methods or for one of them.
import { useRef, useState } from 'react';
import { useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { hitDirection, requiredVotes, voteThreshold, type DARow, type MethodId } from '../../lib/methods/da';
import { maxOf } from '../../lib/stats/stats';
import { Hint, Figure, esc, fixed, fmtP, fmtPct, hideTip, lin, niceTicks, placeLabels, showTip, trunc, PHONE_W, useNarrow } from '../../ui';
import { effectUnit } from './ResultsTable';
import { hitWord, rowsAre, rowsNoun, sides, wasTested } from './wording';

type VolMode = 'consensus' | MethodId;

export default function Volcano({ ctx, da }: { ctx: Ctx; da: DARow[] }) {
  const narrow = useNarrow();
  const { st, selected } = ctx;
  const [mode, setMode] = useKept<VolMode>('differential volcano', 'consensus');
  const [brush, setBrush] = useState<null | { x0: number; y0: number; x1: number; y1: number }>(null);
  const svgRef = useRef<SVGSVGElement>(null), listRef = useRef<HTMLHeadingElement>(null);
  const active = ctx.methods.length===1 ? ctx.methods[0].id : ctx.methods.some(m => m.id === mode) ? mode : 'consensus';
  const consensus = active === 'consensus';
  // the consensus has no p-value of its own: its height is the FDR at which enough methods agree on the direction
  const metric = consensus ? `FDR at which ${requiredVotes(ctx.methods.length)} methods agree` : 'FDR';
  const method = ctx.methods.find((mm) => mm.id === active), unit = method ? effectUnit(method) : 'log2FC';
  const side = sides(ctx), name = hitWord(ctx.methods);
  const hits = (want?: 'up' | 'down') => new Set(da.filter((r) => { const d = hitDirection(r, ctx.methods, st.alpha); return want ? d === want : d !== 'ns'; }).map((r) => r.taxon));
  const pts = da.map(r => {
    const e = consensus ? r.consensusEffect : r.methods[active].effect;
    const q = consensus ? voteThreshold(r, ctx.methods, st.alpha) : r.methods[active].q;
    return { r, e, q, ly: -Math.log10(Math.max(q, 1e-300)), sig: q < st.alpha };
  }).filter(p => Number.isFinite(p.e) && Number.isFinite(p.ly));
  const absent = da.filter((r) => !wasTested(r, ctx.methods)).length, split = da.length - pts.length - absent, are = (n: number) => rowsAre(ctx.ds, ctx.proc, n);
  const W = narrow ? PHONE_W : 640, H = narrow ? 360 : 440, m = { l: 52, r: 14, t: 26, b: 46 };
  const ex = maxOf(pts.map(p => Math.abs(p.e)), 1) * 1.08;
  const ymax = maxOf(pts.map(p => p.ly), 2) * 1.08;
  const x = lin(-ex, ex, m.l, W - m.r), y = lin(0, ymax, H - m.b, m.t);
  const toLocal = (e: React.MouseEvent) => {
    const s = svgRef.current!;
    const pt = s.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(s.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const labelled = [...pts].filter((p) => p.sig).sort((a, b) => b.ly - a.ly).slice(0, 8);
  const finish = () => {
    if (!brush) return;
    const [bx0, bx1] = [Math.min(brush.x0, brush.x1), Math.max(brush.x0, brush.x1)];
    const [by0, by1] = [Math.min(brush.y0, brush.y1), Math.max(brush.y0, brush.y1)];
    if (bx1 - bx0 > 4 && by1 - by0 > 4) {
      const hit = pts.filter((p) => x(p.e) >= bx0 && x(p.e) <= bx1 && y(p.ly) >= by0 && y(p.ly) <= by1).map((p) => p.r.taxon);
      ctx.setSelected(new Set(hit));
    }
    setBrush(null);
  };
  const answers: { dir: 'up' | 'down'; label: string; color: string }[] = [{ dir: 'up', label: side.up, color: 'var(--coral)' }, { dir: 'down', label: side.down, color: 'var(--teal)' }];
  return (
    <div className="beside">
    <Figure title="Volcano plot" name={`volcano_${active}`}
      subtitle={`Each point is a ${rowsNoun(ctx.ds, ctx.proc, 1)}: further out means a larger change, higher means stronger evidence. Click a point, or drag a box, to select.`}
      tools={<select className="input" aria-label="Volcano method" value={active} onChange={(e) => setMode(e.target.value as VolMode)}>
        {ctx.methods.length>1 && <option value="consensus">Agreement of methods</option>}
        {ctx.methods.map((mm) => <option key={mm.id} value={mm.id}>{mm.name}</option>)}
      </select>}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Volcano plot" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1, userSelect: 'none' }}
        onMouseDown={(e) => { const p = toLocal(e); setBrush({ x0: p.x, y0: p.y, x1: p.x, y1: p.y }); }}
        onMouseMove={(e) => { if (brush) { const p = toLocal(e); setBrush({ ...brush, x1: p.x, y1: p.y }); } }}
        onMouseUp={finish} onMouseLeave={() => setBrush(null)}>
        {niceTicks(-ex, ex).map((t) => <g key={'x' + t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t}</text></g>)}
        {niceTicks(0, ymax).map((t) => <g key={'y' + t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
        <line x1={m.l} x2={W - m.r} y1={y(-Math.log10(st.alpha))} y2={y(-Math.log10(st.alpha))} stroke="var(--amber)" strokeDasharray="5 4" />
        <text x={W - m.r} y={y(-Math.log10(st.alpha)) - 4} textAnchor="end" fontSize={11} style={{ fill: 'var(--amber-ink)' }}>FDR {st.alpha}</text>
        <line x1={x(0)} x2={x(0)} y1={m.t} y2={H - m.b} stroke="var(--line-strong)" />
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>{unit === 'log2FC' ? 'log2 fold change' : unit}</text>
        <text transform={`translate(13,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>−log10 {metric}</text>
        <text x={m.l} y={m.t - 10} fontSize={12} style={{ fill: 'var(--teal)' }}>← {trunc(side.down, narrow ? 19 : 28)}</text>
        <text x={W - m.r} y={m.t - 10} fontSize={12} textAnchor="end" style={{ fill: 'var(--coral)' }}>{trunc(side.up, narrow ? 19 : 28)} →</text>
        {pts.map((p) => {
          const isSel = selected.has(p.r.taxon);
          const col = !p.sig ? 'var(--line-strong)' : p.e > 0 ? 'var(--coral)' : 'var(--teal)';
          return (
            <circle key={p.r.taxon} cx={x(p.e)} cy={y(p.ly)} r={isSel ? 6.5 : 4.5} fill={col} fillOpacity={p.sig ? 0.85 : 0.6} stroke={isSel ? 'var(--ink)' : 'var(--panel)'} strokeWidth={isSel ? 2 : 0.8} style={{ cursor: 'pointer' }}
              onMouseDown={(e) => e.stopPropagation()} onClick={() => ctx.toggle(p.r.taxon)}
              onMouseMove={(e) => showTip(e, `<b>${esc(p.r.taxon)}</b><br>${unit} ${fixed(p.e, 2)}<br>${metric} ${fmtP(p.q)}<br>${esc(ctx.contrast.a)} ${fmtPct(p.r.meanA)} → ${esc(ctx.contrast.b)} ${fmtPct(p.r.meanB)}<br>${p.r.nSig}/${ctx.methods.length} methods agree`)} onMouseLeave={hideTip} />
          );
        })}
        {placeLabels(labelled.map((p) => ({ key: p.r.taxon, x: x(p.e), y: y(p.ly), text: trunc(p.r.taxon, narrow ? 18 : 26), fontSize: 11.5, side: p.e > 0 ? 'right' : 'left' })), { x0: m.l, x1: W - m.r, y0: m.t, y1: H - m.b }, [...pts.filter((p) => p.sig).map((p) => ({ x: x(p.e), y: y(p.ly), r: 4.5 })), ...[6, 18, 30, 42].map((d) => ({ x: W - m.r - d, y: y(-Math.log10(st.alpha)) - 8, r: 6 }))] /* the name of the line */)
          .map((l) => <g key={'l' + l.key} style={{ pointerEvents: 'none' }}>
            {l.moved && <line x1={l.px} y1={l.py} x2={l.anchor === 'start' ? l.x - 2 : l.x + 2} y2={l.y - 3} stroke="var(--muted)" strokeWidth={0.6} />}
            <text x={l.x} y={l.y} fontSize={11.5} textAnchor={l.anchor} style={{ paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{l.text}</text>
          </g>)}
        {brush && <rect x={Math.min(brush.x0, brush.x1)} y={Math.min(brush.y0, brush.y1)} width={Math.abs(brush.x1 - brush.x0)} height={Math.abs(brush.y1 - brush.y0)} fill="var(--teal)" fillOpacity={0.12} stroke="var(--teal)" />}
      </svg>
    </Figure>
    <aside>
      <h3 ref={listRef} tabIndex={-1}>Select the {name} hits</h3>
      <ul className="plain-list">
        {answers.map(({ dir, label, color }) => <li key={dir}><span><i className="dot" style={{ background: color }} />{label}</span><span className="count">{hits(dir).size}</span>
          <button className="btn small" aria-label={`Select: ${label}`} onClick={() => ctx.setSelected(hits(dir))}>Select</button></li>)}
        <li><span>All hits</span><span className="count">{hits().size}</span><button className="btn small" aria-label="Select all hits" onClick={() => ctx.setSelected(hits())}>Select</button></li>
      </ul>
      <p className="small muted">Selected taxa are marked in every plot and table.{selected.size > 0 && <> <button type="button" className="link-btn" onClick={() => { ctx.setSelected(new Set()); listRef.current?.focus({ preventScroll: true }); }}>Clear the selection ({selected.size})</button></>}</p>
      <p className="small muted">Coloured points pass FDR {st.alpha}; grey points do not.{absent > 0 && ` ${are(absent)} not drawn: absent from every compared sample, so not tested.`}{split > 0 && ` ${are(split)} not drawn, because ${consensus ? 'the methods do not agree on a direction' : 'this method has no result'}.`} <Hint label="Reading the plot">The height is the {metric}{consensus && ' on the direction'}, on a −log10 scale. Coloured points lie above the dashed line.</Hint></p>
    </aside>
    </div>
  );
}
