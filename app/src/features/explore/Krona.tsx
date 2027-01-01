import { useId, useMemo, useState } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import type { Processed } from '../../lib/core/types';
import { mean } from '../../lib/stats/stats';
import { ON_TINT, tint } from './chart';
import { levelName } from './names';
import { meanAbundance, taxTree, type TaxNode as Node } from './taxonomyTree';
import { Figure, TAXON_COLORS, em, esc, fitName, fmtPct, hideTip, showTip, trunc, PHONE_W, useNarrow } from '../../ui';

type Source = { kind: 'group' | 'sample'; key: string };

const sourceTree = (proc: Processed, groups: Map<string, number[]>, s: Source): Node =>
  taxTree(proc.lineage, meanAbundance(proc, s.kind === 'group' ? groups.get(s.key) ?? [] : [proc.samples.indexOf(s.key)].filter((j) => j >= 0)));

export default function Krona({ ctx, pair }: { ctx: Ctx; pair?: [string,string] }) {
  const { proc, st, levels } = ctx;
  const [focus, setFocus] = useState('');
  const [chosenLeft, setLeft] = useState<Source>(pair ? {kind:'sample',key:pair[0]} : { kind: 'group', key: st.groupA || levels[0] });
  const [chosenRight, setRight] = useState<Source>(pair ? {kind:'sample',key:pair[1]} : { kind: 'group', key: st.groupB || levels[1] || levels[0] });
  const [single, setSingle] = useState(!!pair && pair[0]===pair[1]);
  // a group or a sample can be gone after another grouping field, comparison or filter was chosen
  const shown = (s: Source, level: string): Source => ((s.kind === 'group' ? ctx.groups.has(s.key) : proc.samples.includes(s.key)) ? s : { kind: 'group', key: level });
  const left = shown(chosenLeft, st.groupA || levels[0]), right = shown(chosenRight, st.groupB || levels[1] || levels[0]);

  // colour by phylum (depth 1), stable across both panels
  const phylumColor = useMemo(() => {
    const total = new Map<string, number>();
    proc.lineage.forEach((p, i) => { const ph = p.slice(0, 2).join('|'); total.set(ph, (total.get(ph) ?? 0) + mean(proc.rel[i])); });
    const order = [...total].sort((a, b) => b[1] - a[1]).map(([ph]) => ph);
    return new Map(order.map((ph, k) => [ph, TAXON_COLORS[k % TAXON_COLORS.length]]));
  }, [proc, ctx.palette]);

  const leftTree = useMemo(() => sourceTree(proc, ctx.groups, left), [proc, ctx.groups, left.kind, left.key]);
  const rightTree = useMemo(() => (single ? null : sourceTree(proc, ctx.groups, right)), [proc, ctx.groups, right.kind, right.key, single]);

  const path = focus ? focus.split('|') : [];
  const title = (s: Source) => (s.kind === 'group' ? levelName(s.key) : s.key);
  const sourceSelect = (s: Source, set: (s: Source) => void, name: string) => (
    <select className="input" aria-label={name} value={`${s.kind}:${s.key}`} onChange={(e) => { const [k, ...rest] = e.target.value.split(':'); set({ kind: k as Source['kind'], key: rest.join(':') }); }}>
      <optgroup label="Group mean">{levels.map((l) => <option key={l} value={`group:${l}`}>{levelName(l)} (n = {ctx.groups.get(l)?.length})</option>)}</optgroup>
      <optgroup label="Single sample">{proc.samples.map((s) => <option key={s} value={`sample:${s}`}>{s}</option>)}</optgroup>
    </select>
  );

  return (
    <div className="card">
      <Figure title={`Taxonomy of ${title(left)}${rightTree && title(right) !== title(left) ? ` and ${title(right)}` : ''}`} name="krona"
        subtitle={<>Click a wedge to zoom in{rightTree && ' on both sides'}, and the centre to go back up. Colours are phyla.</>}
        tools={<button className="btn small" onClick={() => setSingle(!single)}>{single ? 'Side by side' : 'Single panel'}</button>}>
        {path.length > 0 && (
          <nav className="row small" aria-label="Zoom level" style={{ marginBottom: 8 }}>
            <span>Zoomed in on</span>
            <button type="button" className="link-btn" onClick={(e) => { // the path disappears with the zoom: focus goes to the control after it
              e.currentTarget.closest('nav')?.nextElementSibling?.querySelector('select')?.focus({ preventScroll: true });
              setFocus('');
            }}>All</button>
            {path.map((p, k) => <span key={k}>› <button type="button" className="link-btn" aria-current={k === path.length - 1 || undefined} onClick={() => setFocus(path.slice(0, k + 1).join('|'))}>{p}</button></span>)}
          </nav>
        )}
        <div className={single ? undefined : 'grid2'}>
          <div data-panel={title(left)}>
            <div className="figure-tools">{sourceSelect(left, setLeft, 'Left panel')}</div>
            <Sunburst ctx={ctx} tree={leftTree} focus={focus} setFocus={setFocus} color={phylumColor} />
          </div>
          {rightTree && (
            <div data-panel={title(right)}>
              <div className="figure-tools">{sourceSelect(right, setRight, 'Right panel')}</div>
              <Sunburst ctx={ctx} tree={rightTree} focus={focus} setFocus={setFocus} color={phylumColor} />
            </div>
          )}
        </div>
      </Figure>
    </div>
  );
}

/** Krona-style label fitting: curved along the arc when the segment is wide, radial when it is deep, the largest font
 * (12 to 10) at which the whole name fits, and a shortened name (6+ characters) only when nothing else fits. */
export function fitLabel(name: string, a0: number, a1: number, rMid: number, ring: number, least = 10): { mode: 'arc' | 'radial'; size: number; text: string } | null {
  const along = (a1 - a0) * rMid - 6; // usable length along the arc
  const across = ring - 8; // usable length along the radius
  for (const size of [12, 11, 10]) {
    if (size < least) break;
    const w = em(name) * size;
    const arcOk = w <= along && ring >= size + 4;
    const radOk = w <= across && (a1 - a0) * rMid >= size + 2;
    if (arcOk && (!radOk || along >= across)) return { mode: 'arc', size, text: name };
    if (radOk) return { mode: 'radial', size, text: name };
    if (arcOk) return { mode: 'arc', size, text: name };
  }
  // shorten at the smallest size in the roomier direction, if at least 6 characters fit
  const size = least;
  const arcRoom = ring >= size + 4 ? along : 0, radRoom = (a1 - a0) * rMid >= size + 2 ? across : 0;
  const text = fitName(name, Math.max(arcRoom, radRoom) / size);
  if (text.length < 7) return null; // at least 6 characters and the ellipsis, or no label (the tooltip names it)
  return { mode: arcRoom >= radRoom ? 'arc' : 'radial', size, text };
}

function Sunburst({ ctx, tree, focus, setFocus, color }: { ctx: Ctx; tree: Node; focus: string; setFocus: (s: string) => void; color: Map<string, string> }) {
  const narrow = useNarrow();
  const uid = useId().replace(/:/g, '');
  const S = narrow ? PHONE_W : 540, R = S / 2 - (narrow ? 2 : 6), HOLE = narrow ? 44 : 58;
  const root = useMemo(() => {
    const h = d3.hierarchy(tree).sum((d) => d.value || 0).sort((a, b) => (b.value || 0) - (a.value || 0));
    return d3.partition<Node>().size([2 * Math.PI, 1])(h);
  }, [tree]);
  let f = root.descendants().find((d) => d.data.id === focus) || root;
  if (!f.value) f = root;
  const maxDepth = root.height - f.depth;
  const ring = (R - HOLE) / Math.max(1, maxDepth);
  const angle = (x: number) => ((x - f.x0) / (f.x1 - f.x0 || 1)) * 2 * Math.PI;
  const arc = d3.arc<d3.HierarchyRectangularNode<Node>>()
    .startAngle((d) => angle(d.x0)).endAngle((d) => angle(d.x1))
    .innerRadius((d) => HOLE + (d.depth - f.depth - 1) * ring).outerRadius((d) => HOLE + (d.depth - f.depth) * ring - 1)
    .padAngle(0.002);
  const nodes = f.descendants().filter((d) => d !== f && d.x1 - d.x0 > 0 && (d.value || 0) > 0);
  const tot = f.value || 1;
  const fill = (d: d3.HierarchyRectangularNode<Node>) => {
    const ph = d.data.id.split('|').slice(0, 2).join('|');
    return d.depth <= 1 ? '#CBD5E1' : tint(color.get(ph) || '#64748B', d.depth - 2);
  };
  const sel = ctx.selected;
  return (
    <svg viewBox={`${-S / 2} ${-S / 2} ${S} ${S}`} className={narrow ? 'fit-plot' : undefined} width={S} style={{ margin: '0 auto' }} role="img" aria-label="Sunburst">
      {nodes.map((d, k) => {
        const a0 = angle(d.x0), a1 = angle(d.x1);
        const mid = (a0 + a1) / 2;
        const rMid = HOLE + (d.depth - f.depth - 0.5) * ring;
        const lab = fitLabel(d.data.name, a0, a1, rMid, ring, narrow ? 11 : 10);
        const isSel = sel.has(d.data.name) && !d.children;
        const pid = `${uid}-${k}`;
        return (
          <g key={d.data.id}>
            <path d={arc(d) || ''} fill={fill(d)} stroke={isSel ? 'var(--ink)' : 'var(--panel)'} strokeWidth={isSel ? 2 : 0.6} style={{ cursor: 'pointer' }}
              onClick={() => (d.children ? setFocus(d.data.id) : ctx.toggle(d.data.name))}
              onMouseMove={(e) => showTip(e, `<b>${esc(d.data.name)}</b><br>${esc(d.data.id.split('|').slice(1, -1).join(' › ') || 'top level')}<br>${fmtPct(d.value || 0)} of all, ${fmtPct((d.value || 0) / tot)} of this view${d.children ? '<br><i>click to zoom</i>' : '<br><i>click to select</i>'}`)}
              onMouseLeave={hideTip} />
            {lab?.mode === 'arc' && (() => {
              // text curved along the middle of the segment, flipped on the lower half so it is never upside down
              const pt = (a: number) => `${(rMid * Math.sin(a)).toFixed(2)},${(-rMid * Math.cos(a)).toFixed(2)}`;
              const lower = mid > Math.PI / 2 && mid < (3 * Math.PI) / 2;
              const large = a1 - a0 > Math.PI ? 1 : 0;
              // an arc that ends where it starts is not drawn: a full ring is left open by a hair
              const gap = a1 - a0 > 2 * Math.PI - 0.02 ? 0.01 : 0, from = a0 + gap, to = a1 - gap;
              const dd = lower ? `M${pt(to)} A${rMid},${rMid} 0 ${large} 0 ${pt(from)}` : `M${pt(from)} A${rMid},${rMid} 0 ${large} 1 ${pt(to)}`;
              return <>
                <path id={pid} d={dd} fill="none" stroke="none" />
                <text fontSize={lab.size} dy={lower ? '-0.3em' : '0.35em'} style={{ pointerEvents: 'none', fill: ON_TINT }}>
                  <textPath href={`#${pid}`} startOffset="50%" textAnchor="middle">{lab.text}</textPath>
                </text>
              </>;
            })()}
            {lab?.mode === 'radial' && (
              <text transform={`rotate(${(mid * 180) / Math.PI - 90}) translate(${rMid},0) rotate(${mid > Math.PI ? 180 : 0})`} textAnchor="middle" dy="0.35em" fontSize={lab.size}
                style={{ pointerEvents: 'none', fill: ON_TINT }}>{lab.text}</text>
            )}
          </g>
        );
      })}
      <circle r={HOLE - 2} fill="var(--panel-2)" style={{ cursor: f.parent ? 'pointer' : 'default' }} onClick={() => f.parent && setFocus(f.parent.data.id)} />
      <text textAnchor="middle" dy="-0.2em" fontSize={13} fontWeight={700} style={{ pointerEvents: 'none' }}>{trunc(f.data.name, narrow ? 10 : 13)}</text>
      <text textAnchor="middle" dy="1.2em" fontSize={12} style={{ pointerEvents: 'none', fill: 'var(--muted)' }}>{f.parent ? 'go up' : '100%'}</text>
    </svg>
  );
}
