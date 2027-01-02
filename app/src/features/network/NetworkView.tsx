// Reusable interactive network canvas (SVG): d3 and cytoscape.js layouts, zoom, pan, drag, neighbour highlighting.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useKept } from '../../app/kept';
import { DimsPick, Hint, TurnButtons, em, esc, hideTip, look, showTip, trunc, useTurn, type Dims, type Seen } from '../../ui';
import { layout3D, layoutD3, layoutKey, type Layout, type Pos, type Pos3 } from './layouts';
import { runTask } from '../../workers/pool';

export interface VNode { id: string; label: string; color: string; size: number; group?: string; shape?: 'circle' | 'square'; tip?: string; ring?: string;
  /** number of connections, when only part of the edges is drawn */
  degree?: number;
  /** always labelled in 'hubs' mode, e.g. the hosts of a virus–host network */
  named?: boolean }
export interface VEdge { source: string; target: string; color: string; width: number; dash?: boolean; tip?: string }
export type { Layout, Pos } from './layouts';
export { LAYOUTS } from './layouts';

export const NET_W = 800, NET_H = 600;
/** Shape of the canvas: low on a wide page, so that the whole network is in view, and tall on a phone. */
const heightFor = (width: number) => (width >= 760 ? 450 : width >= 480 ? NET_H : 760);
/** a press becomes a drag after this distance (canvas units), so a slightly shaky click still selects */
const DRAG_MIN = 3;
type Point = { x: number; y: number };

/** Layout positions for a graph, computed in a worker. They change only with the graph or the chosen layout (layoutKey);
 * until new ones arrive the previous ones stay. `given` positions are used as they are, and nothing is computed while the
 * height is still unknown (0). */
export function useLayout(nodes: VNode[], edges: VEdge[], layout: Layout, H = NET_H, given?: Pos): { pos: Pos | null; busy: boolean } {
  const key = useMemo(() => (given ? '' : layoutKey(nodes, edges, layout, H)), [nodes, edges, layout, H, given]);
  const graph = useRef({ nodes, edges });
  graph.current = { nodes, edges };
  const [state, setState] = useState<{ key: string; pos: Pos | null }>({ key: '', pos: null });
  useEffect(() => {
    if (!key || !H) return;
    const { nodes, edges } = graph.current;
    if (!nodes.length) { setState({ key, pos: new Map() }); return; }
    let live = true;
    const t = runTask('layout', { nodes: nodes.map((n) => ({ id: n.id, size: n.size, group: n.group })), edges: edges.map((e) => ({ source: e.source, target: e.target })), layout, W: NET_W, H });
    t.promise.then((pos) => { if (live) setState({ key, pos }); }, () => { if (live) setState({ key, pos: layoutD3(nodes, edges, 'force', NET_W, H) }); });
    return () => { live = false; t.cancel(); };
  }, [key]); // layout and H are part of the key
  return given ? { pos: given, busy: false } : { pos: state.pos, busy: state.key !== key };
}

const edgeLine = (e: VEdge, k: number, a: Point, b: Point, zoom: number) => (
  <line key={k} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={e.color} strokeWidth={e.width / Math.sqrt(zoom)} strokeDasharray={e.dash ? '4 3' : undefined} opacity={0.75}
    onMouseMove={(ev) => e.tip && showTip(ev, e.tip)} onMouseLeave={hideTip} />
);
/** The bulk of the edges, drawn again only when the graph, its positions or the zoom change: not on hover or drag. */
const Edges = memo(function Edges({ edges, pos, zoom, without }: { edges: VEdge[]; pos: Pos; zoom: number; without?: string }) {
  return <>{edges.map((e, k) => {
    const a = pos.get(e.source), b = pos.get(e.target);
    return !a || !b || e.source === without || e.target === without ? null : edgeLine(e, k, a, b, zoom);
  })}</>;
});

interface Label { id: string; text: string; x: number; y: number; anchor: 'middle' | 'start' | 'end' }
/** Labels in order of importance, each above, below, beside or diagonally off its node, wherever it covers no earlier label
 * and the least of other nodes, inside the canvas. One without a free place is left out, unless it is in `always`. */
function placeLabels(items: VNode[], nodes: VNode[], pos: Pos, fs: number, H: number, always: (id: string) => boolean): Label[] {
  const taken: number[][] = [], out: Label[] = [];
  const hits = (b: number[], c: number[]) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1];
  const dots = nodes.flatMap((n) => { const p = pos.get(n.id); return p ? [{ id: n.id, box: [p.x - n.size, p.y - n.size, p.x + n.size, p.y + n.size] }] : []; });
  for (const n of items) {
    const p = pos.get(n.id);
    if (!p) continue;
    const text = trunc(n.label, 24), w = em(text) * fs, r = n.size + 3, d = r * 0.7;
    const spots = ([[0, -r, 'middle'], [0, r + fs * 0.8, 'middle'], [r, fs * 0.35, 'start'], [-r, fs * 0.35, 'end'],
      [d, -d, 'start'], [-d, -d, 'end'], [d, d + fs * 0.8, 'start'], [-d, d + fs * 0.8, 'end']] as const).map(([dx, dy, anchor]) => {
      const x = p.x + dx, y = p.y + dy, x0 = anchor === 'middle' ? x - w / 2 : anchor === 'start' ? x : x - w;
      return { x, y, anchor, box: [x0, y - fs * 0.85, x0 + w, y + fs * 0.25] };
    });
    const outside = (b: number[]) => (Math.max(0, -b[0]) + Math.max(0, b[2] - NET_W) + Math.max(0, -b[1]) + Math.max(0, b[3] - H)) * fs;
    const free = spots.filter((s) => !taken.some((t) => hits(s.box, t)) && (always(n.id) || !outside(s.box)));
    const covered = (b: number[]) => dots.reduce((sum, { id, box: c }) => sum + (id !== n.id && hits(b, c) ? (Math.min(b[2], c[2]) - Math.max(b[0], c[0])) * (Math.min(b[3], c[3]) - Math.max(b[1], c[1])) : 0), 0);
    const costs = free.map((s) => covered(s.box) + outside(s.box));
    const spot = free[costs.indexOf(Math.min(...costs))] ?? (always(n.id) ? spots[0] : undefined);
    if (!spot) continue;
    taken.push(spot.box);
    out.push({ id: n.id, text, x: spot.x, y: spot.y, anchor: spot.anchor });
  }
  return out;
}

/** The positions of a graph in 3D, once they are asked for; the previous ones stay until new ones arrive. */
function useLayout3D(nodes: VNode[], edges: VEdge[], on: boolean): Pos3 | null {
  const key = useMemo(() => (on ? layoutKey(nodes, edges, 'force', 0) : ''), [nodes, edges, on]);
  const [pos, setPos] = useState<Pos3 | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const graph = { nodes: nodes.map((n) => ({ id: n.id, size: n.size })), edges: edges.map((e) => ({ source: e.source, target: e.target })) };
    const t = runTask('layout3d', graph);
    t.promise.then((p) => { if (live) setPos(p); }, () => { if (live) setPos(layout3D(graph.nodes, graph.edges)); });
    return () => { live = false; t.cancel(); };
  }, [key]);
  return on ? pos : null;
}

export default function NetworkView(props: {
  nodes: VNode[]; edges: VEdge[]; layout: Layout; positions?: Pos;
  /** 'fit': every label that has a free place */
  labels: 'all' | 'fit' | 'hubs' | 'none';
  selected?: Set<string>; onNodeClick?: (id: string) => void; height?: number; title?: string; onPositions?: (p: Pos) => void;
  /** leaves out the line on dragging and zooming, e.g. for the second of two networks */
  noHint?: boolean;
}) {
  const { nodes, edges } = props;
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }); // of the drawing on screen
  useLayoutEffect(() => {
    const svg = svgRef.current!;
    const measure = () => { const { width: w, height: h } = svg.getBoundingClientRect(); setSize((s) => (s.w === w && s.h === h ? s : { w, h })); };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(svg);
    return () => watch.disconnect();
  }, []);
  const H = props.height ?? (props.positions ? NET_H : size.w && heightFor(size.w));
  const { pos: laid, busy } = useLayout(nodes, edges, props.layout, H, props.positions);
  const base = useMemo(() => laid ?? new Map() as Pos, [laid]);
  const [pos, setPos] = useState<Pos>(base);
  useEffect(() => { setPos(base); }, [base]);
  useEffect(() => { props.onPositions?.(pos); }, [pos]);
  const [view, setView] = useState({ k: 1, x: 0, y: 0 });
  // given positions belong to two networks that are compared side by side, which stay in 2D
  const [dims, setDims] = useKept<Dims>(`view ${props.title ?? 'Network'} dims`, '2d', (v) => ['2d', '3d'].includes(v)), in3 = dims === '3d' && !props.positions, turn = useTurn();
  const pos3 = useLayout3D(nodes, edges, in3);
  const seen = useMemo(() => pos3 && new Map<string, Seen>([...pos3].map(([id, p]) => [id, look(p, turn.view, Math.min(H, NET_W) / 2.5, NET_W / 2, H / 2)])), [pos3, turn.view, H]);
  const [hover, setHover] = useState<string | null>(null);
  const drag = useRef<{ id?: string; sx: number; sy: number; vx: number; vy: number; touch: boolean; to?: Point } | null>(null);
  const dragged = useRef(false); // the click that ends a drag does not select
  const shown: Pos = seen ?? pos;
  /** in 3D the nodes at the back are drawn first */
  const drawnNodes = useMemo(() => (seen ? [...nodes].sort((a, b) => (seen.get(a.id)?.near ?? 0) - (seen.get(b.id)?.near ?? 0)) : nodes), [nodes, seen]);
  // the node under the pointer lives outside `pos`, so a drag redraws its own edges only
  const [moving, setMoving] = useState<{ id: string; x: number; y: number } | null>(null);
  const at = (id: string): Point | undefined => (moving?.id === id ? moving : shown.get(id));

  const nb = useMemo(() => {
    const m = new Map<string, Set<string>>();
    edges.forEach((e) => { if (!m.has(e.source)) m.set(e.source, new Set()); if (!m.has(e.target)) m.set(e.target, new Set()); m.get(e.source)!.add(e.target); m.get(e.target)!.add(e.source); });
    return m;
  }, [edges]);
  const focus = moving?.id ?? hover;
  const near = (id: string) => !focus || id === focus || nb.get(focus)?.has(id);
  const degree = (n: VNode) => n.degree ?? nb.get(n.id)?.size ?? 0;
  const hubs = useMemo(() => new Set([...nodes].sort((a, b) => degree(b) - degree(a) || b.size - a.size).slice(0, 15).map((n) => n.id)), [nodes, nb]);

  // labels keep their size on screen, whatever the width of the canvas
  const scale = Math.min(size.w / NET_W, H ? size.h / H : 0) || 1;
  const fs = (size.w >= 760 ? 14 : 12) / scale / Math.sqrt(view.k);
  const labels = useMemo(() => {
    if (props.labels === 'none') return [];
    const rank = (n: VNode) => (props.selected?.has(n.id) ? 0 : n.named || hubs.has(n.id) ? 1 : props.labels === 'all' || props.labels === 'fit' ? 2 : focus && (n.id === focus || nb.get(focus)?.has(n.id)) ? 3 : 9);
    const items = nodes.filter((n) => rank(n) < 9).sort((a, b) => rank(a) - rank(b) || degree(b) - degree(a) || b.size - a.size);
    return placeLabels(items, nodes, shown, fs, H || NET_H, (id) => props.labels === 'all' || id === focus || !!props.selected?.has(id));
  }, [nodes, shown, fs, H, focus, hubs, nb, props.labels, props.selected]);

  const toLocal = (e: { clientX: number; clientY: number }) => {
    const s = svgRef.current!;
    const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(s.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  /** this point stays where it is, also when the zoom is at its limit */
  const zoomAt = (p: Point, by: number) => {
    const k = Math.max(0.3, Math.min(6, view.k * by));
    setView({ k, x: p.x - ((p.x - view.x) * k) / view.k, y: p.y - ((p.y - view.y) * k) / view.k });
  };
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey && !e.altKey) return; // plain wheel scrolls the page
    e.preventDefault();
    zoomAt(toLocal(e), e.deltaY < 0 ? 1.15 : 1 / 1.15);
  };
  const wheel = useRef(onWheel);
  wheel.current = onWheel;
  useEffect(() => {
    // React listens to wheel and touchmove passively, which cannot stop the browser from zooming or scrolling the page
    const svg = svgRef.current!;
    const zoom = (e: WheelEvent) => wheel.current(e);
    const hold = (e: TouchEvent) => { if (drag.current?.id) e.preventDefault(); };
    svg.addEventListener('wheel', zoom, { passive: false });
    svg.addEventListener('touchmove', hold, { passive: false });
    return () => { svg.removeEventListener('wheel', zoom); svg.removeEventListener('touchmove', hold); };
  }, []);
  const down = (e: React.PointerEvent, id?: string) => {
    e.stopPropagation();
    dragged.current = false;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = toLocal(e);
    drag.current = { id, sx: p.x, sy: p.y, vx: view.x, vy: view.y, touch: e.pointerType === 'touch' };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toLocal(e);
    if (d.id) {
      if (!d.to && Math.hypot(p.x - d.sx, p.y - d.sy) < DRAG_MIN) return;
      d.to = { x: (p.x - view.x) / view.k, y: (p.y - view.y) / view.k };
      setMoving({ id: d.id, ...d.to });
    // a vertical swipe over a network that is not zoomed in scrolls the page
    } else setView({ ...view, x: d.vx + p.x - d.sx, y: d.touch && view.k <= 1 ? view.y : d.vy + p.y - d.sy });
  };
  const up = () => {
    const { id, to } = drag.current ?? {};
    drag.current = null;
    if (!id || !to) return;
    dragged.current = true;
    setPos((p) => new Map(p).set(id, to));
    setMoving(null);
  };

  return (
    <div className="netview">
      {(busy || (in3 && !pos3)) && <div className="netview-busy small" role="status">Computing layout…</div>}
      <div className="netview-tools" style={size.w < 760 ? { position: 'static', justifyContent: 'flex-end', padding: '6px 0' } : undefined}>
        {!props.positions && <DimsPick value={dims} onChange={(d) => { setDims(d); setView({ k: 1, x: 0, y: 0 }); }} />}
        <button className="btn small" onClick={() => zoomAt({ x: NET_W / 2, y: H / 2 }, 1.25)} aria-label="Zoom in" title="Zoom in">＋</button>
        <button className="btn small" onClick={() => zoomAt({ x: NET_W / 2, y: H / 2 }, 1 / 1.25)} aria-label="Zoom out" title="Zoom out">－</button>
        <button className="btn small" onClick={() => { setView({ k: 1, x: 0, y: 0 }); setPos(base); }} title="Reset layout and zoom">Reset</button>
      </div>
      <svg ref={svgRef} viewBox={`0 0 ${NET_W} ${H || NET_H}`} role="img" aria-label={props.title ?? 'Network'}
        {...(in3 ? turn.handlers : { onPointerDown: (e) => down(e), onPointerMove: move, onPointerUp: up, onPointerCancel: up, onPointerLeave: up })} style={{ touchAction: view.k > 1 && !in3 ? 'none' : 'pan-y', cursor: drag.current ? 'grabbing' : 'grab', userSelect: 'none' }}>
        <rect width={NET_W} height={H} fill="transparent" />
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          <g opacity={focus ? 0.11 : undefined}><Edges edges={edges} pos={shown} zoom={view.k} without={moving?.id} /></g>
          {focus && <g>{edges.map((e, k) => {
            if (e.source !== focus && e.target !== focus) return null;
            const a = at(e.source), b = at(e.target);
            return a && b ? edgeLine(e, k, a, b, view.k) : null;
          })}</g>}
          {drawnNodes.map((n) => {
            const p = at(n.id), depth = seen?.get(n.id);
            if (!p) return null;
            const sel = props.selected?.has(n.id);
            const dim = !near(n.id);
            const r = n.size * (depth?.k ?? 1);
            const common = {
              fill: n.color, stroke: sel ? 'var(--ink)' : n.ring ?? 'var(--panel)', strokeWidth: sel ? 3 : n.ring ? 2.5 : 1.2, opacity: dim ? 0.18 : depth ? 0.55 + 0.45 * depth.near : 1, style: { cursor: 'pointer' },
              onPointerDown: in3 ? undefined : (e: React.PointerEvent) => down(e, n.id),
              onClick: () => { if (in3 || !dragged.current) props.onNodeClick?.(n.id); },
              onMouseEnter: () => setHover(n.id),
              onMouseMove: (e: React.MouseEvent) => showTip(e, n.tip ?? `<b>${esc(n.label)}</b><br>${degree(n)} connections`),
              onMouseLeave: () => { setHover(null); hideTip(); },
            };
            return n.shape === 'square'
              ? <rect key={n.id} x={p.x - r} y={p.y - r} width={2 * r} height={2 * r} rx={3} {...common} />
              : <circle key={n.id} cx={p.x} cy={p.y} r={r} {...common} />;
          })}
          {labels.map((l) => {
            const p = shown.get(l.id)!, to = at(l.id)!; // a label follows its node while it is dragged
            return <text key={'l' + l.id} x={l.x + to.x - p.x} y={l.y + to.y - p.y} textAnchor={l.anchor} fontSize={+fs.toFixed(2)} opacity={near(l.id) ? 1 : 0.15}
              style={{ pointerEvents: 'none', paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{l.text}</text>;
          })}
        </g>
      </svg>
      {in3 && <TurnButtons turn={turn} />}
      {!props.noHint && <div className="small muted">Point at a node to see its neighbours. <Hint label="Moving around in the network">{in3 ? 'The 3D view has a force layout of its own; exports to other tools use the 2D one.' : 'Drag a node to move it, or the background to pan; zoom with the buttons or Ctrl/⌘ + scroll.'}</Hint></div>}
    </div>
  );
}
