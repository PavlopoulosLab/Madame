import { useId, useMemo, useState } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import { mean } from '../../lib/stats/stats';
import { Figure, TAXON_COLORS, esc, fmtPct, hideTip, showTip, trunc } from '../../ui';

interface Node { name: string; id: string; children?: Node[]; value?: number }

function buildTree(lineage: string[][], values: number[]): Node {
  const root: Node = { name: 'All', id: '', children: [] };
  lineage.forEach((path, i) => {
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

type Source = { kind: 'group' | 'sample'; key: string };

export default function Krona({ ctx, pair }: { ctx: Ctx; pair?: [string,string] }) {
  const { proc, st, levels } = ctx;
  const [focus, setFocus] = useState('');
  const [left, setLeft] = useState<Source>(pair ? {kind:'sample',key:pair[0]} : { kind: 'group', key: st.groupA || levels[0] });
  const [right, setRight] = useState<Source>(pair ? {kind:'sample',key:pair[1]} : { kind: 'group', key: st.groupB || levels[1] || levels[0] });
  const [single, setSingle] = useState(!!pair && pair[0]===pair[1]);

  // colour by phylum (depth 1), stable across both panels
  const phylumColor = useMemo(() => {
    const phyla = [...new Set(proc.lineage.map((p) => p.slice(0, 2).join('|')))];
    const tot = phyla.map((ph) => proc.lineage.reduce((s, p, i) => (p.slice(0, 2).join('|') === ph ? s + mean(proc.rel[i]) : s), 0));
    const order = phyla.map((ph, k) => [ph, tot[k]] as const).sort((a, b) => b[1] - a[1]).map(([ph]) => ph);
    return new Map(order.map((ph, k) => [ph, TAXON_COLORS[k % TAXON_COLORS.length]]));
  }, [proc, ctx.palette]);

  const valuesFor = (s: Source) => {
    const idx = s.kind === 'group' ? ctx.groups.get(s.key) ?? [] : [proc.samples.indexOf(s.key)].filter((j) => j >= 0);
    return proc.rel.map((r) => (idx.length ? mean(idx.map((j) => r[j])) : 0));
  };

  const path = focus ? focus.split('|') : [];
  const sourceSelect = (s: Source, set: (s: Source) => void) => (
    <select className="input" style={{ width: 'auto' }} value={`${s.kind}:${s.key}`} onChange={(e) => { const [k, ...rest] = e.target.value.split(':'); set({ kind: k as Source['kind'], key: rest.join(':') }); }}>
      <optgroup label="Group mean">{levels.map((l) => <option key={l} value={`group:${l}`}>{l} (n={ctx.groups.get(l)?.length})</option>)}</optgroup>
      <optgroup label="Single sample">{proc.samples.map((s) => <option key={s} value={`sample:${s}`}>{s}</option>)}</optgroup>
    </select>
  );

  return (
    <div className="card">
      <Figure title="Krona view" name="krona"
        subtitle={<>Zoomable taxonomy. Click a wedge to zoom (both panels follow), click the centre to go up. Wedges are coloured by phylum.</>}
        tools={<button className="btn small" onClick={() => setSingle(!single)}>{single ? 'Side by side' : 'Single panel'}</button>}>
        <div className="row small" style={{ marginBottom: 8 }}>
          <span className="lbl">Zoom:</span>
          <a href="#" onClick={(e) => { e.preventDefault(); setFocus(''); }}>All</a>
          {path.map((p, k) => <span key={k}>› <a href="#" onClick={(e) => { e.preventDefault(); setFocus(path.slice(0, k + 1).join('|')); }}>{p}</a></span>)}
        </div>
        <div className="grid2" style={single ? { gridTemplateColumns: 'minmax(0,1fr)' } : undefined}>
          <div>
            <div className="row" style={{ marginBottom: 6 }}>{sourceSelect(left, setLeft)}</div>
            <Sunburst ctx={ctx} tree={buildTree(proc.lineage, valuesFor(left))} focus={focus} setFocus={setFocus} color={phylumColor} />
          </div>
          {!single && (
            <div>
              <div className="row" style={{ marginBottom: 6 }}>{sourceSelect(right, setRight)}</div>
              <Sunburst ctx={ctx} tree={buildTree(proc.lineage, valuesFor(right))} focus={focus} setFocus={setFocus} color={phylumColor} />
            </div>
          )}
        </div>
      </Figure>
    </div>
  );
}

/** Krona-style label fitting: curved along the arc when the segment is wide, radial when it is deep, the largest font
 * (11 → 8) at which the whole name fits, and a shortened name (6+ characters) only when nothing else fits. */
const CHAR_W = 0.56;
export function fitLabel(name: string, a0: number, a1: number, rMid: number, ring: number): { mode: 'arc' | 'radial'; size: number; text: string } | null {
  const along = (a1 - a0) * rMid - 6; // usable length along the arc
  const across = ring - 8; // usable length along the radius
  for (const size of [11, 10, 9, 8]) {
    const w = name.length * size * CHAR_W;
    const arcOk = w <= along && ring >= size + 4;
    const radOk = w <= across && (a1 - a0) * rMid >= size + 2;
    if (arcOk && (!radOk || along >= across)) return { mode: 'arc', size, text: name };
    if (radOk) return { mode: 'radial', size, text: name };
    if (arcOk) return { mode: 'arc', size, text: name };
  }
  // shorten at 8 pt in the roomier direction, if at least 4 characters fit
  const size = 8;
  const arcRoom = ring >= size + 4 ? along : 0, radRoom = (a1 - a0) * rMid >= size + 2 ? across : 0;
  const room = Math.max(arcRoom, radRoom), n = Math.floor(room / (size * CHAR_W));
  if (n < 7) return null; // at least 6 characters and the ellipsis, or no label (the tooltip names it)
  return { mode: arcRoom >= radRoom ? 'arc' : 'radial', size, text: name.slice(0, n - 1) + '…' };
}

function Sunburst({ ctx, tree, focus, setFocus, color }: { ctx: Ctx; tree: Node; focus: string; setFocus: (s: string) => void; color: Map<string, string> }) {
  const uid = useId().replace(/:/g, '');
  const S = 460, R = S / 2 - 6;
  const root = useMemo(() => {
    const h = d3.hierarchy(tree).sum((d) => d.value || 0).sort((a, b) => (b.value || 0) - (a.value || 0));
    return d3.partition<Node>().size([2 * Math.PI, 1])(h);
  }, [tree]);
  let f = root.descendants().find((d) => d.data.id === focus) || root;
  if (!f.value) f = root;
  const maxDepth = root.height - f.depth;
  const ring = (R - 50) / Math.max(1, maxDepth);
  const angle = (x: number) => ((x - f.x0) / (f.x1 - f.x0 || 1)) * 2 * Math.PI;
  const arc = d3.arc<d3.HierarchyRectangularNode<Node>>()
    .startAngle((d) => angle(d.x0)).endAngle((d) => angle(d.x1))
    .innerRadius((d) => 50 + (d.depth - f.depth - 1) * ring).outerRadius((d) => 50 + (d.depth - f.depth) * ring - 1)
    .padAngle(0.002);
  const nodes = f.descendants().filter((d) => d !== f && d.x1 - d.x0 > 0 && (d.value || 0) > 0);
  const tot = f.value || 1;
  const fill = (d: d3.HierarchyRectangularNode<Node>) => {
    const ph = d.data.id.split('|').slice(0, 2).join('|');
    const base = d3.color(color.get(ph) || '#64748B')!;
    return d.depth <= 1 ? '#94A3B8' : base.brighter(Math.max(0, (d.depth - 2) * 0.35)).formatHex();
  };
  const sel = ctx.selected;
  return (
    <svg viewBox={`${-S / 2} ${-S / 2} ${S} ${S}`} role="img" aria-label="Sunburst">
      {nodes.map((d) => {
        const a0 = angle(d.x0), a1 = angle(d.x1);
        const mid = (a0 + a1) / 2;
        const rMid = 50 + (d.depth - f.depth - 0.5) * ring;
        const lab = fitLabel(d.data.name, a0, a1, rMid, ring);
        const isSel = sel.has(d.data.name) && !d.children;
        const pid = `${uid}-${d.data.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
        return (
          <g key={d.data.id}>
            <path d={arc(d) || ''} fill={fill(d)} stroke={isSel ? 'var(--ink)' : 'var(--panel)'} strokeWidth={isSel ? 2 : 0.6} style={{ cursor: 'pointer' }}
              onClick={() => (d.children ? setFocus(d.data.id) : ctx.toggle(d.data.name))}
              onMouseMove={(e) => showTip(e, `<b>${esc(d.data.name)}</b><br>${esc(d.data.id.split('|').slice(1, -1).join(' › ') || 'top level')}<br>${fmtPct(d.value || 0)} of all · ${fmtPct((d.value || 0) / tot)} of view${d.children ? '<br><i>click to zoom</i>' : '<br><i>click to select</i>'}`)}
              onMouseLeave={hideTip} />
            {lab?.mode === 'arc' && (() => {
              // text curved along the middle of the segment, flipped on the lower half so it is never upside down
              const pt = (a: number) => `${(rMid * Math.sin(a)).toFixed(2)},${(-rMid * Math.cos(a)).toFixed(2)}`;
              const lower = mid > Math.PI / 2 && mid < (3 * Math.PI) / 2;
              const large = a1 - a0 > Math.PI ? 1 : 0;
              const dd = lower ? `M${pt(a1)} A${rMid},${rMid} 0 ${large} 0 ${pt(a0)}` : `M${pt(a0)} A${rMid},${rMid} 0 ${large} 1 ${pt(a1)}`;
              return <>
                <path id={pid} d={dd} fill="none" stroke="none" />
                <text fontSize={lab.size} dy={lower ? '-0.3em' : '0.35em'} style={{ pointerEvents: 'none', fill: '#0F172A' }}>
                  <textPath href={`#${pid}`} startOffset="50%" textAnchor="middle">{lab.text}</textPath>
                </text>
              </>;
            })()}
            {lab?.mode === 'radial' && (
              <text transform={`rotate(${(mid * 180) / Math.PI - 90}) translate(${rMid},0) rotate(${mid > Math.PI ? 180 : 0})`} textAnchor="middle" dy="0.35em" fontSize={lab.size}
                style={{ pointerEvents: 'none', fill: '#0F172A' }}>{lab.text}</text>
            )}
          </g>
        );
      })}
      <circle r={48} fill="var(--panel-2)" style={{ cursor: f.parent ? 'pointer' : 'default' }} onClick={() => f.parent && setFocus(f.parent.data.id)} />
      <text textAnchor="middle" dy="-0.2em" fontSize={12} fontWeight={700} style={{ pointerEvents: 'none' }}>{trunc(f.data.name, 14)}</text>
      <text textAnchor="middle" dy="1.2em" fontSize={11} style={{ pointerEvents: 'none', fill: 'var(--muted)' }}>{f.parent ? '↑ up' : '100%'}</text>
    </svg>
  );
}
