import { useMemo } from 'react';
import * as d3 from 'd3';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import Cladogram from './Cladogram';
import Lefse from './Lefse';
import ItolCard from './ItolCard';
import NoGroups from '../compare/NoGroups';
import { depthNames } from './names';
import { treeStats, type TreeNodeStat } from '../../lib/methods/da';
import { download, toTsv } from '../../lib/io/export';
import { PAGE_W, ratioText, textWidth, thinRim } from './chart';
import { unadjusted } from './diversityControls';
import { About, DIV_SCALES, Figure, Hint, Seg, activeScales, diverging, esc, fitName, fmtPct, groupText, hideTip, placeLabels, showTip, trunc, SubTabs } from '../../ui';

export default function HeatTree({ ctx }: { ctx: Ctx }) {
  const { proc, idxA, idxB } = ctx;
  const stats = useMemo(() => (idxA.length > 1 && idxB.length > 1 ? treeStats(proc, idxA, idxB) : []), [proc, idxA, idxB]);
  if (!stats.length) return <><div className="card"><h2>Differential heat tree</h2><NoGroups ctx={ctx} /></div><ItolCard ctx={ctx} /></>;
  return <>
    <SubTabs name="heattree" label="Pictures" tabs={[
      { id: 'tree', label: 'Heat tree', content: <HeatTreeView ctx={ctx} stats={stats} /> },
      { id: 'cladogram', label: 'Cladogram', content: <div className="card"><Cladogram ctx={ctx} /></div> },
      { id: 'lefse', label: 'LEfSe scores', content: <Lefse ctx={ctx} /> }]} />
    <ItolCard ctx={ctx} />
  </>;
}

function HeatTreeView({ ctx, stats }: { ctx: Ctx; stats: TreeNodeStat[] }) {
  const { st, selected } = ctx;
  const ranks = depthNames(ctx);
  const [labels, setLabels] = useKept<'sig' | 'all' | 'none'>('heattree labels', 'sig', oneOf('sig', 'all', 'none'));
  const [layout, setLayout] = useKept<'radial' | 'tidy'>('heattree layout', 'radial', oneOf('radial', 'tidy'));

  const root = useMemo(() => {
    const byId = new Map(stats.map((s) => [s.id, s]));
    const top: TreeNodeStat = { id: '__root', name: 'All', depth: -1, parent: null, meanAll: 1, log2fc: 0, q: 1, side: 0 };
    const strat = d3.stratify<TreeNodeStat>().id((d) => d.id).parentId((d) => (d.id === '__root' ? null : d.parent ?? '__root'));
    const h = strat([top, ...byId.values()]);
    return h.sort((a, b) => (b.data.meanAll - a.data.meanAll));
  }, [stats]);

  // radial: the tree in the middle, names around it; tidy: the full width, with names hanging below the leaves
  const W = PAGE_W, H = layout === 'radial' ? 880 : 680;
  // the tidy tree starts at the first rank: the root itself is not drawn
  const R = 275, tw = W - 60, step = (H - 210) / Math.max(1, root.height - 1), th = step * root.height;
  const laid = useMemo(() => {
    if (layout === 'radial') return d3.cluster<TreeNodeStat>().size([2 * Math.PI, R]).separation((a, b) => (a.parent === b.parent ? 1 : 1.4))(root.copy());
    return d3.tree<TreeNodeStat>().size([tw, th])(root.copy());
  }, [root, layout, tw, th]);
  const pos = (d: d3.HierarchyPointNode<TreeNodeStat>) => {
    if (layout === 'radial') return [d.y * Math.cos(d.x - Math.PI / 2), d.y * Math.sin(d.x - Math.PI / 2)];
    return [d.x - tw / 2, d.y - step - H / 2 + 40];
  };
  const lim = Math.min(6, Math.max(1, ...stats.filter((s) => s.q < st.alpha).map((s) => Math.abs(s.log2fc))));
  const size = d3.scaleSqrt().domain([0, 1]).range([1.5, 26]);
  const width = d3.scaleSqrt().domain([0, 1]).range([0.6, 14]);
  const nodes = laid.descendants().filter((n) => n.depth > 0);
  const NS = '#94A3B8';
  // the words and the colours of the names follow the diverging scale that is chosen
  const scale = activeScales().div, usual = scale === 'madame';
  const [low, high] = usual ? ['green', 'red'] : DIV_SCALES[scale].label.toLowerCase().split(' ↔ ');
  const ink = (up: boolean) => (usual ? (up ? 'var(--coral-ink)' : 'var(--teal)') : groupText(diverging(up ? 1 : -1)));
  // a ratio near 0, as of two medians of 0, would be as white as the page: a significant taxon keeps a pale tone of its side
  const PALE = 0.2, near = (s: TreeNodeStat) => Math.abs(s.log2fc) < PALE * lim;
  const col = (s: TreeNodeStat) => (s.id === '__root' || s.q >= st.alpha ? NS : diverging(near(s) ? PALE * s.side : s.log2fc / lim));
  const pale = stats.filter((s) => s.q < st.alpha && near(s)).length;

  // Names. The leaves come first, in the order significant, then abundant, as far apart as their text needs; the inner
  // nodes then take the room that is left between the nodes and those names.
  const isSig = (s: TreeNodeStat) => s.q < st.alpha;
  const byWeight = (a: d3.HierarchyPointNode<TreeNodeStat>, b: d3.HierarchyPointNode<TreeNodeStat>) => +isSig(b.data) - +isSig(a.data) || b.data.meanAll - a.data.meanAll;
  const wanted = labels === 'none' ? [] : nodes.filter((n) => (labels === 'all' ? n.depth > 1 : !n.children ? isSig(n.data) : n.depth === 2 || (isSig(n.data) && n.depth === laid.height - 1)));
  const leaves = wanted.filter((n) => !n.children).sort(byWeight);
  const rim = layout === 'radial' ? thinRim(leaves, (n) => n.x, 14 / R) : leaves.reduce<typeof leaves>((kept, n) => (kept.every((k) => Math.abs(k.x - n.x) >= 13) ? [...kept, n] : kept), []);
  // a name at the rim ends before the picture does: above and below there is less room than at the sides
  const rimName = (n: d3.HierarchyPointNode<TreeNodeStat>) => {
    const room = layout === 'radial' ? H / 2 / Math.max(0.01, Math.abs(Math.cos(n.x))) - n.y : H / 2 - pos(n)[1];
    return fitName(trunc(n.data.name, 24), (room - size(n.data.meanAll) - 10) / 12);
  };
  const taken = [
    ...nodes.map((n) => { const [x, y] = pos(n); return { x, y, r: size(n.data.meanAll) }; }),
    ...rim.flatMap((n) => { const [x, y] = pos(n), a = layout === 'radial' ? n.x - Math.PI / 2 : Math.PI / 2, r0 = size(n.data.meanAll) + 4;
      return Array.from({ length: Math.ceil(textWidth(rimName(n), 12) / 6) + 1 }, (_, k) => ({ x: x + (r0 + k * 6) * Math.cos(a), y: y + (r0 + k * 6) * Math.sin(a), r: 6 })); }),
  ];
  const inner = placeLabels(wanted.filter((n) => n.children).sort((a, b) => a.depth - b.depth || byWeight(a, b)).map((n) => { const [x, y] = pos(n), side = x < 0 ? 'left' as const : 'right' as const; return { key: n.data.id, x: x + (side === 'left' ? -1 : 1) * Math.max(0, size(n.data.meanAll) - 5), y, text: trunc(n.data.name, 24), fontSize: 12, side }; }),
    { x0: -W / 2, x1: W / 2, y0: -H / 2, y1: H / 2 }, taken);
  const left = wanted.length - rim.length - inner.length;
  const halo = { pointerEvents: 'none' as const, paintOrder: 'stroke' as const, stroke: 'var(--panel)', strokeWidth: 3 };

  return (
    <div className="card">
      <Figure title="Differential heat tree" name="heat_tree"
        subtitle={<><b style={{ color: ink(true) }}>{high[0].toUpperCase() + high.slice(1)}</b> is higher in {st.groupB}, <b style={{ color: ink(false) }}>{low}</b> higher in {st.groupA}, grey not significant (Wilcoxon, FDR ≥ {st.alpha}).{unadjusted(ctx)} <Hint>Every rank at once, {ranks[0].toLowerCase()} {layout === 'radial' ? 'in the centre' : 'at the top'}. A larger circle is a more abundant taxon.{pale > 0 && ` ${pale} significant ${pale === 1 ? 'taxon has' : 'taxa have'} a ratio near 0, for example because both medians are 0: a pale colour shows the group with the higher ranks.`}{left > 0 && ` ${left} name${left === 1 ? ' does' : 's do'} not fit; point at a circle to read it.`}</Hint></>}
        tools={<>
          <Seg value={layout} options={[{ value: 'radial', label: 'Radial' }, { value: 'tidy', label: 'Tree' }]} onChange={setLayout} />
          <Seg value={labels} options={[{ value: 'sig', label: 'Label hits' }, { value: 'all', label: 'All labels' }, { value: 'none', label: 'No labels' }]} onChange={setLabels} />
        </>}
        onCsv={() => download('heat_tree_nodes.tsv', toTsv(['node', 'rank_depth', 'mean_rel', 'log2_median_ratio', 'q', 'higher_in'], stats.map((s) => [s.id.replace(/\|/g, ';'), s.depth, s.meanAll, s.log2fc, s.q, s.q >= st.alpha || !s.side ? '' : s.side > 0 ? st.groupB : st.groupA])))}>
        <svg viewBox={`${-W / 2} ${-H / 2} ${W} ${H}`} width={W} role="img" aria-label="Heat tree">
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
                onMouseMove={(e) => showTip(e, `<b>${esc(s.name)}</b><br>${esc(s.id.split('|').slice(0, -1).join(' › '))}<br>mean ${fmtPct(s.meanAll)}<br>${ratioText(s, st)}`)} onMouseLeave={hideTip} />
            );
          })}
          {rim.map((n) => {
            const s = n.data, [x, y] = pos(n), off = size(s.meanAll) + 4;
            const deg = layout === 'radial' ? (n.x * 180) / Math.PI - 90 : 90;
            const flip = layout === 'radial' && n.x > Math.PI;
            return <text key={'t' + s.id} transform={`translate(${x},${y}) rotate(${deg}) translate(${off},0) rotate(${flip ? 180 : 0})`} textAnchor={flip ? 'end' : 'start'} dy="0.32em" fontSize={12}
              fontWeight={isSig(s) ? 700 : 400} style={{ ...halo, fill: isSig(s) && s.side ? ink(s.side > 0) : undefined }}>{rimName(n)}</text>;
          })}
          {inner.map((l) => <g key={'t' + l.key} style={{ pointerEvents: 'none' }}>
            {l.moved && <line x1={l.px} y1={l.py} x2={l.anchor === 'start' ? l.x - 2 : l.x + 2} y2={l.y - 4} stroke="var(--muted)" strokeWidth={0.8} />}
            <text x={l.x} y={l.y} textAnchor={l.anchor} fontSize={12} fontWeight={600} style={halo}>{l.text}</text>
          </g>)}
          <defs><linearGradient id="ht-grad">{Array.from({ length: 11 }, (_, k) => <stop key={k} offset={`${k * 10}%`} stopColor={diverging(k / 5 - 1)} />)}</linearGradient></defs>
          <g transform={`translate(${-W / 2 + 2},${-H / 2 + 14})`}>
            <text y={0} fontSize={12}>log2 median ratio</text>
            <rect y={8} width={160} height={10} fill="url(#ht-grad)" />
            <text y={33} fontSize={11}>−{lim.toFixed(1)}</text><text x={80} y={33} fontSize={11} textAnchor="middle">0</text><text x={160} y={33} fontSize={11} textAnchor="end">+{lim.toFixed(1)}</text>
          </g>
        </svg>
      </Figure>
      <About>
        <p>Heat trees (after metacoder) show where along the taxonomy a shift happens: a whole family moving together reads differently from a single genus. Levels shown: {ranks[0]} to {ranks[ranks.length - 1]}.</p>
        <p>Node and edge size is the mean relative abundance; colour is the log2 median ratio {st.groupB}/{st.groupA}. A click on a leaf adds it to your selected taxa.</p>
      </About>
    </div>
  );
}
