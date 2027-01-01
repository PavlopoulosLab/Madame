// LEfSe-style cladogram: circular taxonomy, rank rings, significant clades shaded by the group they are enriched in.
import { useMemo } from 'react';
import * as d3 from 'd3';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { treeStats, type TreeNodeStat } from '../../lib/methods/da';
import { ratioText, thinRim } from './chart';
import { unadjusted } from './diversityControls';
import { depthNames } from './names';
import { Figure, Seg, esc, fmtPct, hideTip, showTip, trunc } from '../../ui';
import { groupText } from '../../ui/groupText';

export default function Cladogram({ ctx }: { ctx: Ctx }) {
  const { proc, st, idxA, idxB, selected } = ctx;
  const [minEffect, setMinEffect] = useKept('cladogram effect', 1, oneOf(0, 0.5, 1, 2));
  const [shade, setShade] = useKept<'clades' | 'none'>('cladogram shade', 'clades', oneOf('clades', 'none'));
  const stats = useMemo(() => treeStats(proc, idxA, idxB), [proc, idxA, idxB]);
  const S = 800, R = 232;
  const root = useMemo(() => {
    const top: TreeNodeStat = { id: '__root', name: 'All', depth: -1, parent: null, meanAll: 1, log2fc: 0, q: 1, side: 0 };
    const h = d3.stratify<TreeNodeStat>().id((d) => d.id).parentId((d) => (d.id === '__root' ? null : d.parent ?? '__root'))([top, ...stats]);
    return d3.cluster<TreeNodeStat>().size([2 * Math.PI, R])(h.sort((a, b) => a.data.name.localeCompare(b.data.name)));
  }, [stats]);
  const depth = root.height;
  const radius = (d: number) => (d / depth) * R;
  const sig = (s: TreeNodeStat) => s.q < st.alpha && Math.abs(s.log2fc) >= minEffect;
  const colA = ctx.groupColor(st.groupA), colB = ctx.groupColor(st.groupB);
  const col = (s: TreeNodeStat) => (!sig(s) ? 'var(--panel)' : s.side > 0 ? colB : colA);
  const pt = (a: number, r: number) => [r * Math.sin(a), -r * Math.cos(a)];
  const nodes = root.descendants().filter((d) => d.depth > 0);
  // clades to shade: significant internal nodes (phylum..family) whose parent is not significant in the same direction
  const shaded = nodes.filter((d) => d.children && d.depth >= 2 && sig(d.data) && !(d.parent && d.parent.depth >= 2 && sig(d.parent.data) && d.parent.data.side === d.data.side));
  const span = (d: d3.HierarchyPointNode<TreeNodeStat>) => { const lv = d.leaves(); const step = (2 * Math.PI) / root.leaves().length; return [Math.min(...lv.map((l) => l.x)) - step / 2, Math.max(...lv.map((l) => l.x)) + step / 2]; };
  const arc = d3.arc();
  const letters = shaded.map((d, k) => ({ d, letter: k < 26 ? String.fromCharCode(97 + k) : `a${k - 25}` }));
  const nSig = nodes.filter((d) => sig(d.data)).length;
  const names = depthNames(ctx);
  const depthName = (d: number) => names[d - 1] ?? '';

  return (
    <Figure title="Cladogram (LEfSe-style)" name="cladogram"
      subtitle={<>{nSig} {nSig === 1 ? 'taxon differs' : 'taxa differ'}, from {names[0].toLowerCase()} (centre) to {names[names.length - 1].toLowerCase()} (rim): enriched in <b style={{ color: groupText(colA) }}>{st.groupA}</b> or in <b style={{ color: groupText(colB) }}>{st.groupB}</b> (Wilcoxon FDR &lt; {st.alpha}, |log2 median ratio| ≥ {minEffect}).{shade === 'clades' && ' Shaded sectors mark whole clades.'}{unadjusted(ctx)}</>}
      tools={<>
        <select value={minEffect} onChange={(e) => setMinEffect(+e.target.value)} aria-label="Minimum effect">
          {[0, 0.5, 1, 2].map((v) => <option key={v} value={v}>|log2 ratio| ≥ {v}</option>)}
        </select>
        <Seg value={shade} options={[{ value: 'clades', label: 'Shade clades' }, { value: 'none', label: 'Nodes only' }]} onChange={setShade} />
      </>}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px 32px' }}>
        <div style={{ flex: '1 1 620px', minWidth: 0 }}>
        <svg viewBox={`${-S / 2} ${-S / 2} ${S} ${S}`} width={S} role="img" aria-label="Cladogram">
          {Array.from({ length: depth }, (_, k) => <circle key={k} r={radius(k + 1)} fill="none" stroke="var(--grid)" strokeDasharray="2 3" />)}
          {shade === 'clades' && letters.map(({ d, letter }) => {
            const [a0, a1] = span(d);
            const inner = radius(d.depth) - R / depth / 2;
            const outer = R + 30;
            const mid = (a0 + a1) / 2;
            const [lx, ly] = pt(mid, R + 20);
            return (
              <g key={'s' + d.data.id}>
                <path d={arc({ innerRadius: inner, outerRadius: outer, startAngle: a0, endAngle: a1 }) || ''} fill={col(d.data)} fillOpacity={0.16} stroke={col(d.data)} strokeOpacity={0.35} />
                <text x={lx} y={ly + 4} textAnchor="middle" fontSize={12} fontWeight={700}>{letter}</text>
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
                onMouseMove={(e) => showTip(e, `<b>${esc(s.name)}</b> (${depthName(d.depth)})<br>mean ${fmtPct(s.meanAll)}<br>${ratioText(s, st)}`)} onMouseLeave={hideTip} />
            );
          })}
          {thinRim(nodes.filter((d) => !d.children && sig(d.data)).sort((a, b) => b.data.meanAll - a.data.meanAll), (d) => d.x, 13 / (R + 36)).map((d) => {
            const deg = (d.x * 180) / Math.PI - 90;
            const flip = d.x > Math.PI;
            return <text key={'t' + d.data.id} transform={`rotate(${deg}) translate(${R + 36},0) rotate(${flip ? 180 : 0})`} textAnchor={flip ? 'end' : 'start'} dy="0.32em" fontSize={12} style={{ pointerEvents: 'none' }}>{trunc(d.data.name, 20)}</text>;
          })}
        </svg>
        </div>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <div className="legend"><span><i style={{ background: colA }} />Enriched in {st.groupA}</span><span><i style={{ background: colB }} />Enriched in {st.groupB}</span></div>
          <p className="small muted">Open circles are not significant. Dashed rings are ranks; a larger circle is a more abundant taxon.</p>
          {letters.length === 0 ? <p>No significant clade above {names[names.length - 1].toLowerCase()} level.</p> : (
            <table className="data">
              <thead><tr><th></th><th>Clade</th><th>Rank</th><th>Higher in</th></tr></thead>
              <tbody>{letters.map(({ d, letter }) => <tr key={letter}><td><b>{letter}</b></td><td title={d.data.name}>{trunc(d.data.name, 22)}</td><td>{depthName(d.depth).toLowerCase()}</td><td style={{ color: groupText(col(d.data)) }}>{d.data.side > 0 ? st.groupB : st.groupA}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </div>
    </Figure>
  );
}
