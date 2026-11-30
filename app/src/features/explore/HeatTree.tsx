import { useMemo, useState } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import Cladogram from './Cladogram';
import Lefse from './Lefse';
import ItolCard from './ItolCard';
import { treeStats, type TreeNodeStat } from '../../lib/methods/da';
import { download, toTsv } from '../../lib/io/export';
import { Figure, Seg, diverging, esc, fmtP, fmtPct, hideTip, showTip, trunc } from '../../ui';

export default function HeatTree({ ctx }: { ctx: Ctx }) {
  const { proc, idxA, idxB } = ctx;
  const stats = useMemo(() => (idxA.length > 1 && idxB.length > 1 ? treeStats(proc, idxA, idxB) : []), [proc, idxA, idxB]);
  if (!stats.length) return <><div className="card"><h2>Differential heat tree</h2><p className="muted">Pick two groups with at least 2 samples each.</p></div><ItolCard ctx={ctx} /></>;
  return <><HeatTreeView ctx={ctx} stats={stats} /><div className="card"><Cladogram ctx={ctx} /></div><Lefse ctx={ctx} /><ItolCard ctx={ctx} /></>;
}

function HeatTreeView({ ctx, stats }: { ctx: Ctx; stats: TreeNodeStat[] }) {
  const { proc, st, selected } = ctx;
  const [labels, setLabels] = useState<'sig' | 'all' | 'none'>('sig');
  const [layout, setLayout] = useState<'radial' | 'tidy'>('radial');

  const root = useMemo(() => {
    const byId = new Map(stats.map((s) => [s.id, s]));
    const top: TreeNodeStat = { id: '__root', name: 'All', depth: -1, parent: null, meanAll: 1, log2fc: 0, q: 1 };
    const strat = d3.stratify<TreeNodeStat>().id((d) => d.id).parentId((d) => (d.id === '__root' ? null : d.parent ?? '__root'));
    const h = strat([top, ...byId.values()]);
    return h.sort((a, b) => (b.data.meanAll - a.data.meanAll));
  }, [stats]);

  const S = 760;
  const R = S / 2 - 110;
  const laid = useMemo(() => {
    if (layout === 'radial') return d3.cluster<TreeNodeStat>().size([2 * Math.PI, R]).separation((a, b) => (a.parent === b.parent ? 1 : 1.4))(root.copy());
    return d3.tree<TreeNodeStat>().size([S - 80, S - 160])(root.copy());
  }, [root, layout]);
  const pos = (d: d3.HierarchyPointNode<TreeNodeStat>) => {
    if (layout === 'radial') {
      const r = d.y;
      return [r * Math.cos(d.x - Math.PI / 2), r * Math.sin(d.x - Math.PI / 2)];
    }
    return [d.x - (S - 80) / 2, d.y - (S - 160) / 2];
  };
  const lim = Math.min(6, Math.max(1, ...stats.filter((s) => s.q < st.alpha).map((s) => Math.abs(s.log2fc))));
  const size = d3.scaleSqrt().domain([0, 1]).range([1.5, 26]);
  const width = d3.scaleSqrt().domain([0, 1]).range([0.6, 14]);
  const nodes = laid.descendants().filter((n) => n.depth > 0);
  const NS = '#94A3B8';
  const col = (s: TreeNodeStat) => (s.id === '__root' || s.q >= st.alpha ? NS : diverging(s.log2fc / lim));

  return (
    <div className="card">
      <Figure title="Differential heat tree" name="heat_tree"
        subtitle={<>Every rank at once. Node and edge size = mean relative abundance; colour = log2 median ratio {st.groupB}/{st.groupA} (<span style={{ color: 'var(--coral)' }}>coral up</span>, <span style={{ color: 'var(--teal)' }}>teal down</span>), grey = not significant (Wilcoxon, FDR ≥ {st.alpha}). Click a leaf to select it.</>}
        tools={<>
          <Seg value={layout} options={[{ value: 'radial', label: 'Radial' }, { value: 'tidy', label: 'Tree' }]} onChange={setLayout} />
          <Seg value={labels} options={[{ value: 'sig', label: 'Label hits' }, { value: 'all', label: 'All labels' }, { value: 'none', label: 'No labels' }]} onChange={setLabels} />
        </>}
        onCsv={() => download('heat_tree_nodes.tsv', toTsv(['node', 'rank_depth', 'mean_rel', 'log2_median_ratio', 'q'], stats.map((s) => [s.id.replace(/\|/g, ';'), s.depth, s.meanAll, s.log2fc, s.q])))}>
        <svg viewBox={`${-S / 2} ${-S / 2} ${S} ${S}`} role="img" aria-label="Heat tree">
          {laid.links().filter((l) => l.source.depth > 0).map((l) => {
            const [x0, y0] = pos(l.source), [x1, y1] = pos(l.target);
            return <line key={l.target.data.id} x1={x0} y1={y0} x2={x1} y2={y1} stroke={col(l.target.data)} strokeWidth={width(l.target.data.meanAll)} strokeLinecap="round" opacity={l.target.data.q < st.alpha ? 0.9 : 0.45} />;
          })}
          {nodes.map((n) => {
            const [x, y] = pos(n);
            const s = n.data;
            const isSel = selected.has(s.name) && !n.children;
            return (
              <circle key={s.id} cx={x} cy={y} r={size(s.meanAll)} fill={col(s)} stroke={isSel ? 'var(--ink)' : 'var(--panel)'} strokeWidth={isSel ? 2.5 : 1} style={{ cursor: 'pointer' }}
                onClick={() => !n.children && ctx.toggle(s.name)}
                onMouseMove={(e) => showTip(e, `<b>${esc(s.name)}</b><br>${esc(s.id.split('|').slice(0, -1).join(' › '))}<br>mean ${fmtPct(s.meanAll)} · log2 ratio ${s.log2fc.toFixed(2)} · q ${fmtP(s.q)}`)} onMouseLeave={hideTip} />
            );
          })}
          {labels !== 'none' && nodes.filter((n) => labels === 'all' ? n.depth > 1 : !n.children ? n.data.q < st.alpha : n.depth === 2 || (n.data.q < st.alpha && n.depth === laid.height - 1)).map((n) => {
            const [x, y] = pos(n);
            const s = n.data;
            const r = size(s.meanAll);
            const leaf = !n.children;
            const halo = { pointerEvents: 'none' as const, paintOrder: 'stroke' as const, stroke: 'var(--panel)', strokeWidth: 3 };
            if (layout === 'radial' && leaf) {
              const deg = (n.x * 180) / Math.PI - 90;
              const flip = n.x > Math.PI;
              return <text key={'t' + s.id} transform={`rotate(${deg}) translate(${R + r + 4},0) rotate(${flip ? 180 : 0})`} textAnchor={flip ? 'end' : 'start'} dy="0.32em" fontSize={10}
                fontWeight={s.q < st.alpha ? 700 : 400} style={{ ...halo, fill: s.q < st.alpha ? (s.log2fc > 0 ? 'var(--coral)' : 'var(--teal)') : undefined }}>{trunc(s.name, 24)}</text>;
            }
            return <text key={'t' + s.id} x={x} y={y - r - 4} textAnchor="middle" fontSize={leaf ? 9.5 : 11} fontWeight={leaf ? 400 : 700} style={halo}>{trunc(s.name, 24)}</text>;
          })}
          <defs><linearGradient id="ht-grad">{Array.from({ length: 11 }, (_, k) => <stop key={k} offset={`${k * 10}%`} stopColor={diverging(k / 5 - 1)} />)}</linearGradient></defs>
          <rect x={-S / 2 + 12} y={S / 2 - 34} width={150} height={9} fill="url(#ht-grad)" />
          <text x={-S / 2 + 12} y={S / 2 - 12} fontSize={10}>−{lim.toFixed(1)}</text>
          <text x={-S / 2 + 162} y={S / 2 - 12} fontSize={10} textAnchor="end">+{lim.toFixed(1)}</text>
          <text x={-S / 2 + 12} y={S / 2 - 40} fontSize={10} style={{ fill: 'var(--muted)' }}>log2 median ratio</text>
        </svg>
      </Figure>
      <p className="small muted">Heat trees (after metacoder) show where along the taxonomy a shift happens: a whole family moving together reads differently from a single genus. Ranks shown: Kingdom to {proc.rank}.</p>
    </div>
  );
}
