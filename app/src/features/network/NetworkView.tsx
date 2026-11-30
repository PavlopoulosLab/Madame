// Reusable interactive network canvas (SVG): force / circular / grouped layouts, zoom, pan, drag, neighbour highlighting.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { esc, hideTip, showTip, trunc } from '../../ui';

export interface VNode { id: string; label: string; color: string; size: number; group?: string; shape?: 'circle' | 'square'; tip?: string; ring?: string }
export interface VEdge { source: string; target: string; color: string; width: number; dash?: boolean; tip?: string }
export type Layout = 'force' | 'circle' | 'grouped';
export type Pos = Map<string, { x: number; y: number }>;

export const NET_W = 800, NET_H = 600;

/** Deterministic layout (computed synchronously, so exports and side-by-side views are stable). */
export function layoutNetwork(nodes: VNode[], edges: VEdge[], layout: Layout): Pos {
  const pos: Pos = new Map();
  const cx = NET_W / 2, cy = NET_H / 2;
  if (layout === 'circle' || layout === 'grouped') {
    const sorted = [...nodes].sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '') || b.size - a.size);
    const groups = [...new Set(sorted.map((n) => n.group ?? ''))];
    const gap = layout === 'grouped' ? 2 : 0;
    const slots = sorted.length + gap * groups.length;
    let k = 0, prev: string | undefined;
    const R = Math.min(NET_W, NET_H) / 2 - 70;
    sorted.forEach((n) => {
      if (layout === 'grouped' && n.group !== prev) { k += gap; prev = n.group; }
      const a = (k / slots) * 2 * Math.PI - Math.PI / 2;
      pos.set(n.id, { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) });
      k++;
    });
    return pos;
  }
  type SN = d3.SimulationNodeDatum & { id: string; size: number; group?: string };
  const sn: SN[] = nodes.map((n, i) => ({ id: n.id, size: n.size, group: n.group, x: cx + 200 * Math.cos(i * 2.399), y: cy + 200 * Math.sin(i * 2.399) }));
  const ids = new Set(sn.map((n) => n.id));
  const links = edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ source: e.source, target: e.target, w: e.width }));
  const sim = d3.forceSimulation(sn)
    .force('link', d3.forceLink<SN, { source: string; target: string; w: number }>(links).id((d) => d.id).distance(60).strength(0.35))
    .force('charge', d3.forceManyBody().strength(-110))
    .force('collide', d3.forceCollide<SN>().radius((d) => d.size + 3))
    .force('x', d3.forceX(cx).strength(0.06))
    .force('y', d3.forceY(cy).strength(0.08))
    .stop();
  for (let i = 0; i < 320; i++) sim.tick();
  // fit into the canvas
  const xs = sn.map((n) => n.x!), ys = sn.map((n) => n.y!);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.min((NET_W - 120) / Math.max(1, x1 - x0), (NET_H - 80) / Math.max(1, y1 - y0), 1.6);
  sn.forEach((n) => pos.set(n.id, { x: cx + (n.x! - (x0 + x1) / 2) * s, y: cy + (n.y! - (y0 + y1) / 2) * s }));
  return pos;
}

export default function NetworkView(props: {
  nodes: VNode[]; edges: VEdge[]; layout: Layout; positions?: Pos; labels: 'all' | 'hubs' | 'none';
  selected?: Set<string>; onNodeClick?: (id: string) => void; height?: number; title?: string; onPositions?: (p: Pos) => void;
}) {
  const { nodes, edges } = props;
  const base = useMemo(() => props.positions ?? layoutNetwork(nodes, edges, props.layout), [props.positions, nodes, edges, props.layout]);
  const [pos, setPos] = useState<Pos>(base);
  useEffect(() => { setPos(new Map(base)); }, [base]);
  useEffect(() => { props.onPositions?.(pos); }, [pos]);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  const [hover, setHover] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id?: string; sx: number; sy: number; vx: number; vy: number } | null>(null);

  const nb = useMemo(() => {
    const m = new Map<string, Set<string>>();
    edges.forEach((e) => { if (!m.has(e.source)) m.set(e.source, new Set()); if (!m.has(e.target)) m.set(e.target, new Set()); m.get(e.source)!.add(e.target); m.get(e.target)!.add(e.source); });
    return m;
  }, [edges]);
  const focus = hover;
  const near = (id: string) => !focus || id === focus || nb.get(focus)?.has(id);
  const hubs = useMemo(() => new Set([...nodes].sort((a, b) => (nb.get(b.id)?.size ?? 0) - (nb.get(a.id)?.size ?? 0) || b.size - a.size).slice(0, 15).map((n) => n.id)), [nodes, nb]);

  const toLocal = (e: React.PointerEvent | React.WheelEvent) => {
    const s = svgRef.current!;
    const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(s.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey) return; // plain wheel scrolls the page
    e.preventDefault();
    const p = toLocal(e);
    const k = Math.max(0.3, Math.min(6, view.k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    setView({ k, x: p.x - ((p.x - view.x) * k) / view.k, y: p.y - ((p.y - view.y) * k) / view.k });
  };
  const down = (e: React.PointerEvent, id?: string) => {
    e.stopPropagation();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = toLocal(e);
    drag.current = { id, sx: p.x, sy: p.y, vx: view.x, vy: view.y };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toLocal(e);
    if (d.id) {
      const np = new Map(pos);
      np.set(d.id, { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k });
      setPos(np);
    } else setView({ ...view, x: d.vx + p.x - d.sx, y: d.vy + p.y - d.sy });
  };
  const up = () => { drag.current = null; };
  const H = props.height ?? NET_H;

  return (
    <div className="netview">
      <div className="netview-tools">
        <button className="btn small" onClick={() => setView({ k: Math.min(6, view.k * 1.25), x: view.x - (NET_W * 0.125 * view.k), y: view.y - (H * 0.125 * view.k) })} title="Zoom in">＋</button>
        <button className="btn small" onClick={() => setView({ k: Math.max(0.3, view.k / 1.25), x: view.x + (NET_W * 0.1 * view.k), y: view.y + (H * 0.1 * view.k) })} title="Zoom out">－</button>
        <button className="btn small" onClick={() => { setView({ k: 1, x: 0, y: 0 }); setPos(new Map(base)); }} title="Reset layout and zoom">Reset</button>
      </div>
      <svg ref={svgRef} viewBox={`0 0 ${NET_W} ${H}`} role="img" aria-label={props.title ?? 'Network'} onWheel={onWheel}
        onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={up} onPointerLeave={up} style={{ touchAction: 'none', cursor: drag.current ? 'grabbing' : 'grab', userSelect: 'none' }}>
        <rect width={NET_W} height={H} fill="transparent" />
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {edges.map((e, k) => {
            const a = pos.get(e.source), b = pos.get(e.target);
            if (!a || !b) return null;
            const on = !focus || e.source === focus || e.target === focus;
            return <line key={k} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={e.color} strokeWidth={e.width / Math.sqrt(view.k)} strokeDasharray={e.dash ? '4 3' : undefined} opacity={on ? 0.75 : 0.08}
              onMouseMove={(ev) => e.tip && showTip(ev, e.tip)} onMouseLeave={hideTip} />;
          })}
          {nodes.map((n) => {
            const p = pos.get(n.id);
            if (!p) return null;
            const sel = props.selected?.has(n.id);
            const dim = !near(n.id);
            const r = n.size;
            const common = {
              fill: n.color, stroke: sel ? 'var(--ink)' : n.ring ?? 'var(--panel)', strokeWidth: sel ? 3 : n.ring ? 2.5 : 1.2, opacity: dim ? 0.18 : 1, style: { cursor: 'pointer' },
              onPointerDown: (e: React.PointerEvent) => down(e, n.id),
              onClick: () => props.onNodeClick?.(n.id),
              onMouseEnter: () => setHover(n.id),
              onMouseMove: (e: React.MouseEvent) => showTip(e, n.tip ?? `<b>${esc(n.label)}</b><br>${nb.get(n.id)?.size ?? 0} connections`),
              onMouseLeave: () => { setHover(null); hideTip(); },
            };
            return n.shape === 'square'
              ? <rect key={n.id} x={p.x - r} y={p.y - r} width={2 * r} height={2 * r} rx={3} {...common} />
              : <circle key={n.id} cx={p.x} cy={p.y} r={r} {...common} />;
          })}
          {props.labels !== 'none' && nodes.filter((n) => props.labels === 'all' || hubs.has(n.id) || props.selected?.has(n.id) || n.id === focus || (focus && nb.get(focus)?.has(n.id))).map((n) => {
            const p = pos.get(n.id);
            if (!p) return null;
            return <text key={'l' + n.id} x={p.x} y={p.y - n.size - 3} textAnchor="middle" fontSize={10.5 / Math.sqrt(view.k)} opacity={near(n.id) ? 1 : 0.15}
              style={{ pointerEvents: 'none', paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{trunc(n.label, 24)}</text>;
          })}
        </g>
      </svg>
      <div className="small muted">Drag nodes to move them, drag the background to pan, Ctrl/⌘ + scroll or ＋/－ to zoom. Hover a node to highlight its neighbours.</div>
    </div>
  );
}
