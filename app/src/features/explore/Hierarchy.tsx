// Alternative views of the taxonomic composition: treemap, icicle, Sankey (Pavian-style).
import { useMemo } from 'react';
import { useKept } from '../../app/kept';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import { Empty, Hint, Figure, Seg, TAXON_COLORS, em, esc, fitName, fmtPct, hideTip, shade, showTip, trunc } from '../../ui';
import { ON_TINT, PAGE_W, tint } from './chart';
import { depthNames, levelName } from './names';
import { meanAbundance, taxTree, type TaxNode as N } from './taxonomyTree';

type View = 'treemap' | 'icicle' | 'sankey';
const CUTS = [0.001, 0.005, 0.01, 0.02];

export default function Hierarchy({ ctx }: { ctx: Ctx }) {
  const { proc, levels } = ctx;
  const [view, setView] = useKept<View>('hierarchy figure', 'treemap', (v) => ['treemap', 'icicle', 'sankey'].includes(v));
  const [chosen, setSrc] = useKept('hierarchy group', '__all');
  const src = levels.includes(chosen) ? chosen : '__all'; // another grouping field has other groups
  const [minPct, setMinPct] = useKept('hierarchy minimum', 0.005, (v) => CUTS.includes(v));
  const values = useMemo(() => meanAbundance(proc, src === '__all' ? proc.samples.map((_, j) => j) : ctx.groups.get(src) ?? []), [proc, src, ctx.groups]);
  const multiKingdom = new Set(proc.lineage.map((l) => l[0])).size > 1;
  const root = useMemo(() => d3.hierarchy(taxTree(multiKingdom ? proc.lineage : proc.lineage.map((p) => p.slice(1)), values, proc.taxa)).sum((d) => d.value || 0).sort((a, b) => (b.value || 0) - (a.value || 0)), [proc, values, multiKingdom]);
  // colour by phylum (depth 2 when kingdoms are shown, else depth 1)
  const phylumDepth = multiKingdom ? 2 : 1;
  const phyla = root.descendants().filter((d) => d.depth === phylumDepth).sort((a, b) => (b.value || 0) - (a.value || 0));
  const color = useMemo(() => new Map(phyla.map((c, k) => [c.data.id, shade(TAXON_COLORS, k)])), [root, ctx.palette]);
  const colorOf = (d: d3.HierarchyNode<N>) => {
    if (d.depth < phylumDepth) return '#94A3B8';
    const anc = d.ancestors().reverse()[phylumDepth];
    // the treemap shows one rank of boxes, in the tint of the legend, and the lighter rank above them shows as the lines between them
    return tint(color.get(anc?.data.id ?? '') || '#94A3B8', view === 'treemap' ? (d.children ? 9 : 0) : d.depth - phylumDepth);
  };
  const rankNames = depthNames(ctx).slice(multiKingdom ? 0 : 1);

  return (
    <Figure title="Hierarchy" name={`hierarchy_${view}`}
      subtitle={view === 'treemap' ? <>The area of a box is the mean relative abundance. <Hint>Boxes are nested by taxonomy and coloured by phylum.</Hint></> : view === 'icicle' ? <>The width of a box is the mean relative abundance. <Hint>Each rank is a row. Colours are phyla.</Hint></> : rankNames.length < 2 ? 'Flow of abundance between ranks (Pavian-style). Taxa below the cut-off are hidden.' : `Flow of abundance from ${rankNames[0]?.toLowerCase()} to ${rankNames[rankNames.length - 1]?.toLowerCase()} (Pavian-style). Taxa below the cut-off are hidden.`}
      tools={<>
        <Seg value={view} options={[{ value: 'treemap', label: 'Treemap' }, { value: 'icicle', label: 'Icicle' }, { value: 'sankey', label: 'Sankey' }]} onChange={setView} />
        <select className="input" value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Samples">
          <option value="__all">All samples</option>{levels.map((l) => <option key={l} value={l}>{levelName(l)} (mean)</option>)}
        </select>
        {view === 'sankey' && <select className="input" value={minPct} onChange={(e) => setMinPct(+e.target.value)} aria-label="Minimum abundance">
          {CUTS.map((v) => <option key={v} value={v}>At least {v * 100}%</option>)}
        </select>}
      </>}
      onCsv={() => download(`hierarchy_${src}.tsv`, toTsv(['node', 'depth', 'mean_rel_abundance'], root.descendants().slice(1).map((d) => [d.data.id.replace(/\|/g, ';'), d.depth, d.value || 0])))}>
      {!root.children && <Empty text="All of these data belong to one kingdom. Choose a lower rank in Settings to see the taxa in it." />}
      {root.children && view === 'treemap' && <Treemap ctx={ctx} root={root} colorOf={colorOf} />}
      {root.children && view === 'icicle' && <Icicle ctx={ctx} root={root} colorOf={colorOf} ranks={rankNames} />}
      {root.children && view === 'sankey' && <Sankey ctx={ctx} root={root} colorOf={colorOf} ranks={rankNames} minPct={minPct} />}
      <div className="legend">{phyla.map((d) => <span key={d.data.id}><i style={{ background: tint(color.get(d.data.id) || '#94A3B8', 0) }} />{d.data.name}</span>)}</div>
    </Figure>
  );
}

type Props = { ctx: Ctx; root: d3.HierarchyNode<N>; colorOf: (d: d3.HierarchyNode<N>) => string };
const tip = (d: d3.HierarchyNode<N>) => `<b>${esc(d.data.name)}</b><br>${esc(d.data.id.split('|').slice(0, -1).join(' › ') || 'top level')}<br>${fmtPct(d.value || 0)}`;

/** name and share for the head of a box, `room` in em wide: without the share where only the name fits */
const headOf = (name: string, share: string, room: number) => { const left = room - em(share) - 0.3; return left > Math.min(4, em(name)) ? `${fitName(name, left)} ${share}` : fitName(name, room); };

function Treemap({ ctx, root, colorOf }: Props) {
  const W = PAGE_W, H = 520;
  const t = useMemo(() => d3.treemap<N>().size([W, H]).paddingOuter((d) => (d.depth < 2 ? 2 : 0)).paddingTop((d) => (d.depth === 1 && d.children ? 22 : 0)).paddingInner((d) => (d.depth < 2 ? 3 : 1)).round(true)(root.copy()), [root]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} role="img" aria-label="Treemap">
      {t.descendants().filter((d) => d.depth > 0).map((d) => {
        const w = d.x1 - d.x0, h = d.y1 - d.y0;
        const leaf = !d.children;
        const sel = leaf && ctx.selected.has(d.data.name);
        return (
          <g key={d.data.id} onMouseMove={(e) => showTip(e, tip(d))} onMouseLeave={hideTip} onClick={() => leaf && ctx.toggle(d.data.name)} style={{ cursor: leaf ? 'pointer' : 'default' }}>
            <rect x={d.x0} y={d.y0} width={w} height={h} fill={colorOf(d)} stroke={sel ? 'var(--ink)' : 'none'} strokeWidth={sel ? 2.5 : 0} fillOpacity={d.depth === 1 ? 0.35 : 1} />
            {d.depth === 1 && !leaf && w > 50 && <text x={d.x0 + 5} y={d.y0 + 16} fontSize={13} fontWeight={700}>{headOf(d.data.name, fmtPct(d.value || 0), (w - 10) / 13)}</text>}
            {leaf && w > 54 && h > 19 && <text x={d.x0 + 6} y={d.y0 + 16} fontSize={12} style={{ fill: ON_TINT, pointerEvents: 'none' }}>{fitName(d.data.name, (w - 12) / 12)}</text>}
            {leaf && w > 54 && h > 34 && <text x={d.x0 + 6} y={d.y0 + 31} fontSize={11} style={{ fill: ON_TINT, pointerEvents: 'none' }}>{fmtPct(d.value || 0)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function Icicle({ ctx, root, colorOf, ranks }: Props & { ranks: readonly string[] }) {
  const W = PAGE_W, rowH = 48, lw = 76;
  const H = root.height * rowH + 4;
  const p = useMemo(() => d3.partition<N>().size([W - lw, (root.height + 1) * rowH])(root.copy()), [root]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} role="img" aria-label="Icicle chart">
      {ranks.map((r, k) => <text key={r} x={0} y={k * rowH + rowH / 2 + 4} fontSize={12} style={{ fill: 'var(--muted)' }}>{r}</text>)}
      {p.descendants().filter((d) => d.depth > 0).map((d) => {
        const w = d.x1 - d.x0;
        const leaf = !d.children;
        const sel = leaf && ctx.selected.has(d.data.name);
        return (
          <g key={d.data.id} transform={`translate(${lw + d.x0},${d.y0 - rowH})`} onMouseMove={(e) => showTip(e, tip(d))} onMouseLeave={hideTip} onClick={() => leaf && ctx.toggle(d.data.name)} style={{ cursor: leaf ? 'pointer' : 'default' }}>
            <rect width={Math.max(0, w - 1)} height={rowH - 2} rx={2} fill={colorOf(d)} stroke={sel ? 'var(--ink)' : 'none'} strokeWidth={2} />
            {w > 46 && <text x={5} y={rowH / 2 + 4} fontSize={12} style={{ fill: ON_TINT, pointerEvents: 'none' }}>{trunc(d.data.name, Math.floor((w - 6) / 6.4))}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function Sankey({ ctx, root, colorOf, ranks, minPct }: Props & { ranks: readonly string[]; minPct: number }) {
  const W = PAGE_W, nodeW = 12, m = { l: 10, r: 190, t: 24, b: 10 };
  const depthMax = root.height;
  const keep = root.descendants().filter((d) => d.depth > 0 && (d.value || 0) >= minPct);
  const byDepth = d3.group(keep, (d) => d.depth);
  const colX = (dep: number) => m.l + ((dep - 1) * (W - m.l - m.r - nodeW)) / Math.max(1, depthMax - 1);
  // vertical scale: the tallest column fits, with at least half of the height for the boxes
  const tallest = d3.max([...byDepth.values()], (ns) => ns.length) ?? 1;
  const H = Math.max(560, m.t + m.b + tallest * 4), usable = H - m.t - m.b, pad = Math.min(6, usable / 2 / tallest);
  const k = Math.min(...[...byDepth.values()].map((ns) => (usable - pad * (ns.length - 1)) / d3.sum(ns, (d) => d.value || 0)));
  const pos = new Map<string, { x: number; y: number; h: number; out: number; in: number }>();
  for (const [dep, ns] of byDepth) {
    let y = m.t;
    const ordered = [...ns].sort((a, b) => (a.parent && b.parent && a.parent !== b.parent ? (pos.get(a.parent.data.id)?.y ?? 0) - (pos.get(b.parent.data.id)?.y ?? 0) : (b.value || 0) - (a.value || 0)));
    for (const d of ordered) { const h = Math.max(1, (d.value || 0) * k); pos.set(d.data.id, { x: colX(dep), y, h, out: 0, in: 0 }); y += h + pad; }
  }
  const links = keep.filter((d) => d.depth > 1 && d.parent && pos.has(d.parent.data.id)).map((d) => {
    const s = pos.get(d.parent!.data.id)!, t = pos.get(d.data.id)!;
    const h = (d.value || 0) * k;
    const y0 = s.y + s.out + h / 2, y1 = t.y + t.in + h / 2;
    s.out += h; t.in += h;
    const x0 = s.x + nodeW, x1 = t.x, xm = (x0 + x1) / 2;
    return { d, h, path: `M${x0},${y0}C${xm},${y0} ${xm},${y1} ${x1},${y1}` };
  });
  if (!keep.length) return <Empty text={`No taxon reaches ${minPct * 100}%. Choose a lower cut-off.`} />;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} role="img" aria-label="Sankey diagram">
      {ranks.map((r, i) => i < depthMax && <text key={r} x={colX(i + 1) + nodeW / 2} y={14} textAnchor={i ? 'middle' : 'start'} dx={i ? 0 : -nodeW / 2} fontSize={12} style={{ fill: 'var(--muted)' }}>{r}</text>)}
      {links.map((l) => <path key={l.d.data.id} d={l.path} fill="none" stroke={colorOf(l.d)} strokeOpacity={0.45} strokeWidth={Math.max(1, l.h)} onMouseMove={(e) => showTip(e, tip(l.d))} onMouseLeave={hideTip} />)}
      {keep.map((d) => {
        const p = pos.get(d.data.id)!;
        const leaf = d.depth === depthMax || !d.children;
        const sel = leaf && ctx.selected.has(d.data.name);
        return (
          <g key={d.data.id} onMouseMove={(e) => showTip(e, tip(d))} onMouseLeave={hideTip} onClick={() => leaf && ctx.toggle(d.data.name)} style={{ cursor: leaf ? 'pointer' : 'default' }}>
            <rect x={p.x} y={p.y} width={nodeW} height={p.h} fill={colorOf(d)} stroke={sel ? 'var(--ink)' : 'none'} strokeWidth={2} />
            {p.h > 10 && <text x={p.x + nodeW + 4} y={p.y + p.h / 2 + 4} fontSize={11} style={{ paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{trunc(d.data.name, 22)} {fmtPct(d.value || 0)}</text>}
          </g>
        );
      })}
    </svg>
  );
}
