// LEfSe-style cladogram: circular taxonomy, rank rings, significant clades shaded by the group they are enriched in.
import { useMemo, useState } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import { treeStats, type TreeNodeStat } from '../../lib/methods/da';
import { RANKS } from '../../lib/core/types';
import { Figure, Seg, esc, fmtP, fmtPct, hideTip, showTip, trunc } from '../../ui';

export default function Cladogram({ ctx }: { ctx: Ctx }) {
  const { proc, st, idxA, idxB, selected } = ctx;
  const [minEffect, setMinEffect] = useState(1);
  const [shade, setShade] = useState<'clades' | 'none'>('clades');
  const stats = useMemo(() => treeStats(proc, idxA, idxB), [proc, idxA, idxB]);
  const S = 760, R = S / 2 - 150;
  const root = useMemo(() => {
    const top: TreeNodeStat = { id: '__root', name: 'All', depth: -1, parent: null, meanAll: 1, log2fc: 0, q: 1 };
    const h = d3.stratify<TreeNodeStat>().id((d) => d.id).parentId((d) => (d.id === '__root' ? null : d.parent ?? '__root'))([top, ...stats]);
    return d3.cluster<TreeNodeStat>().size([2 * Math.PI, R])(h.sort((a, b) => a.data.name.localeCompare(b.data.name)));
  }, [stats]);
  const depth = root.height;
  const radius = (d: number) => (d / depth) * R;
  const sig = (s: TreeNodeStat) => s.q < st.alpha && Math.abs(s.log2fc) >= minEffect;
  const colA = ctx.groupColor(st.groupA), colB = ctx.groupColor(st.groupB);
  const col = (s: TreeNodeStat) => (!sig(s) ? 'var(--panel)' : s.log2fc > 0 ? colB : colA);
  const pt = (a: number, r: number) => [r * Math.sin(a), -r * Math.cos(a)];
  const nodes = root.descendants().filter((d) => d.depth > 0);
  // clades to shade: significant internal nodes (phylum..family) whose parent is not significant in the same direction
  const shaded = nodes.filter((d) => d.children && d.depth >= 2 && sig(d.data) && !(d.parent && d.parent.depth >= 2 && sig(d.parent.data) && Math.sign(d.parent.data.log2fc) === Math.sign(d.data.log2fc)));
  const span = (d: d3.HierarchyPointNode<TreeNodeStat>) => { const lv = d.leaves(); const step = (2 * Math.PI) / root.leaves().length; return [Math.min(...lv.map((l) => l.x)) - step / 2, Math.max(...lv.map((l) => l.x)) + step / 2]; };
  const arc = d3.arc();
  const letters = shaded.map((d, k) => ({ d, letter: k < 26 ? String.fromCharCode(97 + k) : `a${k - 25}` }));
  const nSig = nodes.filter((d) => sig(d.data)).length;
  const rankLabel = (d: number) => RANKS[d - 1] ?? '';

  return (
    <Figure title="Cladogram (LEfSe-style)" name="cladogram"
      subtitle={<>Circles are taxa from kingdom (centre) to {proc.rank.toLowerCase()} (rim). Coloured = significantly enriched (Wilcoxon FDR &lt; {st.alpha}, |log2 median ratio| ≥ {minEffect}) in <b style={{ color: colA }}>{st.groupA}</b> or <b style={{ color: colB }}>{st.groupB}</b>; shaded sectors mark whole clades. {nSig} significant nodes.</>}
      tools={<>
        <select className="input" style={{ width: 'auto' }} value={minEffect} onChange={(e) => setMinEffect(+e.target.value)} aria-label="Minimum effect">
          {[0, 0.5, 1, 2].map((v) => <option key={v} value={v}>|log2 ratio| ≥ {v}</option>)}
        </select>
        <Seg value={shade} options={[{ value: 'clades', label: 'Shade clades' }, { value: 'none', label: 'Nodes only' }]} onChange={setShade} />
      </>}>
      <div className="split" style={{ gridTemplateColumns: 'minmax(0,3fr) minmax(0,1.2fr)' }}>
        <svg viewBox={`${-S / 2} ${-S / 2} ${S} ${S}`} role="img" aria-label="Cladogram">
          {Array.from({ length: depth }, (_, k) => <circle key={k} r={radius(k + 1)} fill="none" stroke="var(--grid)" strokeDasharray="2 3" />)}
          {shade === 'clades' && letters.map(({ d, letter }) => {
            const [a0, a1] = span(d);
            const inner = radius(d.depth) - R / depth / 2;
            const outer = R + 26 + (depth - d.depth) * 0;
            const mid = (a0 + a1) / 2;
            const [lx, ly] = pt(mid, R + 40);
            return (
              <g key={'s' + d.data.id}>
                <path d={arc({ innerRadius: inner, outerRadius: outer, startAngle: a0, endAngle: a1 }) || ''} fill={col(d.data)} fillOpacity={0.16} stroke={col(d.data)} strokeOpacity={0.35} />
                <text x={lx} y={ly + 4} textAnchor="middle" fontSize={12} fontWeight={700} style={{ fill: col(d.data) }}>{letter}</text>
              </g>
            );
          })}
          {root.links().filter((l) => l.source.depth > 0).map((l) => {
            const [x0, y0] = pt(l.source.x, radius(l.source.depth));
            const [x1, y1] = pt(l.target.x, radius(l.target.depth));
            const [xm, ym] = pt(l.target.x, radius(l.source.depth));
            const sweep = l.target.x > l.source.x ? 1 : 0;
            return <path key={l.target.data.id} d={`M${x0},${y0}A${radius(l.source.depth)},${radius(l.source.depth)} 0 0 ${sweep} ${xm},${ym}L${x1},${y1}`} fill="none" stroke="var(--line-strong)" strokeWidth={0.9} />;
          })}
          {nodes.map((d) => {
            const [x, y] = pt(d.x, radius(d.depth));
            const s = d.data;
            const leaf = !d.children;
            const isSel = leaf && selected.has(s.name);
            return (
              <circle key={s.id} cx={x} cy={y} r={sig(s) ? 3 + Math.sqrt(s.meanAll) * 14 : 2 + Math.sqrt(s.meanAll) * 8} fill={col(s)} stroke={isSel ? 'var(--ink)' : sig(s) ? 'var(--panel)' : 'var(--muted)'} strokeWidth={isSel ? 2.4 : 0.8} style={{ cursor: leaf ? 'pointer' : 'default' }}
                onClick={() => leaf && ctx.toggle(s.name)}
                onMouseMove={(e) => showTip(e, `<b>${esc(s.name)}</b> (${rankLabel(d.depth)})<br>mean ${fmtPct(s.meanAll)} · log2 ratio ${s.log2fc.toFixed(2)} · q ${fmtP(s.q)}`)} onMouseLeave={hideTip} />
            );
          })}
          {nodes.filter((d) => !d.children && sig(d.data)).map((d) => {
            const deg = (d.x * 180) / Math.PI - 90;
            const flip = d.x > Math.PI;
            return <text key={'t' + d.data.id} transform={`rotate(${deg}) translate(${R + 8},0) rotate(${flip ? 180 : 0})`} textAnchor={flip ? 'end' : 'start'} dy="0.32em" fontSize={9.5} style={{ fill: col(d.data), pointerEvents: 'none' }}>{trunc(d.data.name, 22)}</text>;
          })}
        </svg>
        <div className="small">
          <h3 style={{ marginTop: 0 }}>Clades</h3>
          {letters.length === 0 && <p className="muted">No significant clade above genus.</p>}
          {letters.map(({ d, letter }) => (
            <div key={letter} style={{ marginBottom: 3 }}>
              <b style={{ color: col(d.data) }}>{letter}:</b> {d.data.name} <span className="muted">({rankLabel(d.depth).toLowerCase()}, {d.data.log2fc > 0 ? '↑' : '↓'} {st.groupB})</span>
            </div>
          ))}
          <h3>Legend</h3>
          <div><span style={{ color: colA }}>●</span> enriched in {st.groupA}</div>
          <div><span style={{ color: colB }}>●</span> enriched in {st.groupB}</div>
          <div><span style={{ color: 'var(--muted)' }}>○</span> not significant</div>
          <p className="muted">Dashed rings are ranks. Node size reflects mean abundance.</p>
        </div>
      </div>
    </Figure>
  );
}
