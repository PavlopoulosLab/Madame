// Alternative views of the taxonomic composition: treemap, icicle, Sankey (Pavian-style).
import { useMemo, useState } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import { mean } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { Figure, Seg, TAXON_COLORS, esc, fmtPct, hideTip, showTip, trunc } from '../../ui';
import { RANKS } from '../../lib/core/types';

interface N { name: string; id: string; children?: N[]; value?: number }

function tree(lineage: string[][], values: number[], skipKingdom: boolean): N {
  const root: N = { name: 'All', id: '', children: [] };
  lineage.forEach((full, i) => {
    const path = skipKingdom ? full.slice(1) : full;
    let cur = root;
    path.forEach((name, d) => {
      const id = path.slice(0, d + 1).join('|');
      cur.children = cur.children || [];
      let nx = cur.children.find((c) => c.id === id);
      if (!nx) { nx = { name, id }; cur.children.push(nx); }
      cur = nx;
    });
    cur.value = (cur.value || 0) + values[i];
  });
  return root;
}

type View = 'treemap' | 'icicle' | 'sankey';

export default function Hierarchy({ ctx }: { ctx: Ctx }) {
  const { proc, levels } = ctx;
  const [view, setView] = useState<View>('treemap');
  const [src, setSrc] = useState('__all');
  const [minPct, setMinPct] = useState(0.005);
  const values = useMemo(() => {
    const idx = src === '__all' ? proc.samples.map((_, j) => j) : ctx.groups.get(src) ?? [];
    return proc.rel.map((r) => (idx.length ? mean(idx.map((j) => r[j])) : 0));
  }, [proc, src, ctx.groups]);
  const multiKingdom = new Set(proc.lineage.map((l) => l[0])).size > 1;
  const root = useMemo(() => d3.hierarchy(tree(proc.lineage, values, !multiKingdom)).sum((d) => d.value || 0).sort((a, b) => (b.value || 0) - (a.value || 0)), [proc, values, multiKingdom]);
  // colour by phylum (depth 2 when kingdoms are shown, else depth 1)
  const phylumDepth = multiKingdom ? 2 : 1;
  const phyla = root.descendants().filter((d) => d.depth === phylumDepth).sort((a, b) => (b.value || 0) - (a.value || 0));
  const color = useMemo(() => new Map(phyla.map((c, k) => [c.data.id, TAXON_COLORS[k % TAXON_COLORS.length]])), [root, ctx.palette]);
  const colorOf = (d: d3.HierarchyNode<N>) => {
    if (d.depth < phylumDepth) return '#94A3B8';
    const anc = d.ancestors().reverse()[phylumDepth];
    const base = d3.color(color.get(anc?.data.id ?? '') || '#94A3B8')!;
    return base.brighter(Math.max(0, d.depth - phylumDepth) * 0.28).formatHex();
  };
  const rankNames = (multiKingdom ? RANKS : RANKS.slice(1)).slice(0, RANKS.indexOf(proc.rank) + (multiKingdom ? 1 : 0));

  return (
    <Figure title="Hierarchy" name={`hierarchy_${view}`}
      subtitle={view === 'treemap' ? 'Area = mean relative abundance, nested by taxonomy and coloured by phylum.' : view === 'icicle' ? 'Each rank is a row; width = mean relative abundance.' : `Flow of abundance from ${rankNames[0]?.toLowerCase()} to ${proc.rank.toLowerCase()} (Pavian-style). Taxa below the cut-off are hidden.`}
      tools={<>
        <Seg value={view} options={[{ value: 'treemap', label: 'Treemap' }, { value: 'icicle', label: 'Icicle' }, { value: 'sankey', label: 'Sankey' }]} onChange={setView} />
        <select className="input" style={{ width: 'auto' }} value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Samples">
          <option value="__all">All samples</option>{levels.map((l) => <option key={l} value={l}>{l} (mean)</option>)}
        </select>
        {view === 'sankey' && <select className="input" style={{ width: 'auto' }} value={minPct} onChange={(e) => setMinPct(+e.target.value)} aria-label="Minimum abundance">
          {[0.001, 0.005, 0.01, 0.02].map((v) => <option key={v} value={v}>≥ {v * 100}%</option>)}
        </select>}
      </>}
      onCsv={() => download(`hierarchy_${src}.tsv`, toTsv(['node', 'depth', 'mean_rel_abundance'], root.descendants().slice(1).map((d) => [d.data.id.replace(/\|/g, ';'), d.depth, d.value || 0])))}>
      {view === 'treemap' && <Treemap ctx={ctx} root={root} colorOf={colorOf} />}
      {view === 'icicle' && <Icicle ctx={ctx} root={root} colorOf={colorOf} ranks={rankNames} />}
      {view === 'sankey' && <Sankey ctx={ctx} root={root} colorOf={colorOf} ranks={rankNames} minPct={minPct} />}
    </Figure>
  );
}

type Props = { ctx: Ctx; root: d3.HierarchyNode<N>; colorOf: (d: d3.HierarchyNode<N>) => string };
const tip = (d: d3.HierarchyNode<N>) => `<b>${esc(d.data.name)}</b><br>${esc(d.data.id.split('|').slice(0, -1).join(' › ') || 'top level')}<br>${fmtPct(d.value || 0)}`;

function Treemap({ ctx, root, colorOf }: Props) {
  const W = 900, H = 520;
  const t = useMemo(() => d3.treemap<N>().size([W, H]).paddingOuter(3).paddingTop((d) => (d.depth === 1 ? 18 : d.depth > 0 && d.children ? 2 : 0)).paddingInner(1).round(true)(root.copy()), [root]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Treemap">
      {t.descendants().filter((d) => d.depth > 0).map((d) => {
        const w = d.x1 - d.x0, h = d.y1 - d.y0;
        const leaf = !d.children;
        const sel = leaf && ctx.selected.has(d.data.name);
        return (
          <g key={d.data.id} onMouseMove={(e) => showTip(e, tip(d))} onMouseLeave={hideTip} onClick={() => leaf && ctx.toggle(d.data.name)} style={{ cursor: leaf ? 'pointer' : 'default' }}>
            <rect x={d.x0} y={d.y0} width={w} height={h} fill={colorOf(d)} stroke={sel ? 'var(--ink)' : 'none'} strokeWidth={sel ? 2.5 : 0} fillOpacity={d.depth === 1 ? 0.35 : 1} />
            {d.depth === 1 && w > 50 && <text x={d.x0 + 5} y={d.y0 + 13} fontSize={12} fontWeight={700}>{trunc(d.data.name, Math.floor(w / 7.5))} {fmtPct(d.value || 0)}</text>}
            {leaf && w > 46 && h > 16 && <text x={d.x0 + 4} y={d.y0 + 13} fontSize={10.5} style={{ fill: '#0F172A', pointerEvents: 'none' }}>{trunc(d.data.name, Math.floor(w / 6.2))}</text>}
            {leaf && w > 46 && h > 30 && <text x={d.x0 + 4} y={d.y0 + 26} fontSize={9.5} style={{ fill: '#334155', pointerEvents: 'none' }}>{fmtPct(d.value || 0)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function Icicle({ ctx, root, colorOf, ranks }: Props & { ranks: readonly string[] }) {
  const W = 900, rowH = 48, lw = 70;
  const H = root.height * rowH + 4;
  const p = useMemo(() => d3.partition<N>().size([W - lw, (root.height + 1) * rowH])(root.copy()), [root]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Icicle chart">
      {ranks.map((r, k) => <text key={r} x={0} y={k * rowH + rowH / 2 + 4} fontSize={11} style={{ fill: 'var(--muted)' }}>{r}</text>)}
      {p.descendants().filter((d) => d.depth > 0).map((d) => {
        const w = d.x1 - d.x0;
        const leaf = !d.children;
        const sel = leaf && ctx.selected.has(d.data.name);
        return (
          <g key={d.data.id} transform={`translate(${lw + d.x0},${d.y0 - rowH})`} onMouseMove={(e) => showTip(e, tip(d))} onMouseLeave={hideTip} onClick={() => leaf && ctx.toggle(d.data.name)} style={{ cursor: leaf ? 'pointer' : 'default' }}>
            <rect width={Math.max(0, w - 1)} height={rowH - 2} rx={2} fill={colorOf(d)} stroke={sel ? 'var(--ink)' : 'none'} strokeWidth={2} />
            {w > 40 && <text x={4} y={rowH / 2 + 4} fontSize={10.5} style={{ fill: '#0F172A', pointerEvents: 'none' }}>{trunc(d.data.name, Math.floor(w / 6.3))}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function Sankey({ ctx, root, colorOf, ranks, minPct }: Props & { ranks: readonly string[]; minPct: number }) {
  const W = 980, H = 560, nodeW = 12, pad = 6, m = { l: 10, r: 150, t: 24, b: 10 };
  const depthMax = root.height;
  const keep = root.descendants().filter((d) => d.depth > 0 && (d.value || 0) >= minPct);
  const byDepth = d3.group(keep, (d) => d.depth);
  const colX = (dep: number) => m.l + ((dep - 1) * (W - m.l - m.r - nodeW)) / Math.max(1, depthMax - 1);
  // vertical scale: tallest column fits
  const usable = H - m.t - m.b;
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
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sankey diagram">
      {ranks.map((r, i) => i < depthMax && <text key={r} x={colX(i + 1) + nodeW / 2} y={14} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>{r}</text>)}
      {links.map((l) => <path key={l.d.data.id} d={l.path} fill="none" stroke={colorOf(l.d)} strokeOpacity={0.45} strokeWidth={Math.max(1, l.h)} onMouseMove={(e) => showTip(e, tip(l.d))} onMouseLeave={hideTip} />)}
      {keep.map((d) => {
        const p = pos.get(d.data.id)!;
        const leaf = d.depth === depthMax || !d.children;
        const sel = leaf && ctx.selected.has(d.data.name);
        return (
          <g key={d.data.id} onMouseMove={(e) => showTip(e, tip(d))} onMouseLeave={hideTip} onClick={() => leaf && ctx.toggle(d.data.name)} style={{ cursor: leaf ? 'pointer' : 'default' }}>
            <rect x={p.x} y={p.y} width={nodeW} height={p.h} fill={colorOf(d)} stroke={sel ? 'var(--ink)' : 'none'} strokeWidth={2} />
            {p.h > 9 && <text x={p.x + nodeW + 4} y={p.y + p.h / 2 + 4} fontSize={10} style={{ paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{trunc(d.data.name, 22)} {fmtPct(d.value || 0)}</text>}
          </g>
        );
      })}
    </svg>
  );
}
