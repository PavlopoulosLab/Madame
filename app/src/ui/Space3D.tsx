// The 3D view of a chart, and the areas behind the groups of a chart (outlines or fog). Everything is drawn as plain SVG
// shapes, so the colours, the style sliders and every export work as they do in 2D.
import { useEffect, useId, useRef, useState, type PointerEvent, type MouseEvent, type ReactNode } from 'react';
import * as d3 from 'd3';
import { Seg } from './controls';

export type Dims = '2d' | '3d';
export type Cover = 'hulls' | 'fog' | 'none';
type XY = [number, number];

export const DimsPick = ({ value, onChange }: { value: Dims; onChange: (d: Dims) => void }) =>
  <Seg value={value} options={[{ value: '2d', label: '2D' }, { value: '3d', label: '3D' }]} onChange={onChange} />;

export const CoverPick = ({ value, onChange }: { value: Cover; onChange: (c: Cover) => void }) => (
  <select className="input" aria-label="Group areas" value={value} onChange={(e) => onChange(e.target.value as Cover)}>
    <option value="hulls">Groups: convex hulls</option><option value="fog">Groups: fog clouds</option><option value="none">Groups: points only</option>
  </select>
);

/** what the areas show, for the caption of a figure */
export const coverText = (c: Cover) => (c === 'hulls' ? ' The outlines enclose all samples of a group.' : c === 'fog' ? ' The fog is denser where a group has more samples.' : '');

const FOG = 18;
/** The nested outlines of a group's density, from the edge of the cloud to its middle. A normal kernel on the
 * drawn points, a little narrower than Scott's rule, so that two clumps in a group stay apart. */
function fogPaths(pts: XY[], w: number, h: number): string[] {
  const sd = Math.sqrt(((d3.variance(pts, (p) => p[0]) ?? 0) + (d3.variance(pts, (p) => p[1]) ?? 0)) / 2);
  const band = Math.max(8, Math.min(w / 8, 0.8 * sd * pts.length ** (-1 / 6)));
  // `contours` is missing from the types of d3
  const density = d3.contourDensity<XY>().x((p) => p[0]).y((p) => p[1]).size([w, h]).bandwidth(band).cellSize(band > 16 ? 8 : 4) as unknown as { contours: (p: XY[]) => ((level: number) => d3.ContourMultiPolygon) & { max: number } };
  const at = density.contours(pts);
  if (!(at.max > 0)) return [];
  const path = d3.geoPath().digits(1);
  return Array.from({ length: FOG }, (_, i) => path(at(at.max * (0.07 + (0.88 * i) / FOG))) ?? '').filter(Boolean);
}

/** The area behind each group with at least three samples. The points are in the coordinates of the drawing; `frame` is the
 * part of it that the fog may fill. */
export function Covers({ kind, sets, frame }: { kind: Cover; sets: { name: string; color: string; pts: XY[] }[]; frame: { x0: number; x1: number; y0: number; y1: number } }) {
  const clip = 'fog' + useId().replace(/\W/g, '');
  if (kind === 'none') return null;
  const { x0, x1, y0, y1 } = frame;
  return <g className={'covers ' + kind} style={{ pointerEvents: 'none' }} clipPath={kind === 'fog' ? `url(#${clip})` : undefined}>
    {kind === 'fog' && <clipPath id={clip}><rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} /></clipPath>}
    {sets.filter((s) => s.pts.length >= 3).map((s) => {
    if (kind === 'hulls') {
      const hull = d3.polygonHull(s.pts);
      return hull && <path key={s.name} d={'M' + hull.map((p) => p.map((v) => v.toFixed(1)).join()).join('L') + 'Z'} fill={s.color} fillOpacity={0.07} stroke={s.color} strokeOpacity={0.4} strokeDasharray="4 3" />;
    }
    return <g key={s.name} transform={`translate(${x0},${y0})`}>{fogPaths(s.pts.map(([x, y]) => [x - x0, y - y0]), x1 - x0, y1 - y0).map((d, i) => <path key={i} d={d} fill={s.color} fillOpacity={0.036} stroke="none" />)}</g>;
  })}</g>;
}

// ---------- turning ----------

const START = { yaw: -0.6, pitch: 0.36 };
const MAX_PITCH = 1.2;
const clampPitch = (p: number) => Math.max(-MAX_PITCH, Math.min(MAX_PITCH, p));
/** a press becomes a turn after this distance in pixels, so a slightly shaky click still selects */
const DRAG_MIN = 4;

/** How a 3D view is turned: by dragging, with the buttons, or by itself. A finger turns it sideways only, because a vertical
 * swipe scrolls the page. */
export function useTurn() {
  const [view, setView] = useState(START), [spin, setSpin] = useState(false);
  const drag = useRef<{ x: number; y: number; from: typeof START; on: boolean } | null>(null), dragged = useRef(false);
  const by = (yaw: number, pitch: number) => { setSpin(false); setView((v) => ({ yaw: v.yaw + yaw, pitch: clampPitch(v.pitch + pitch) })); };
  useEffect(() => {
    if (!spin) return;
    let raf = 0, last = performance.now();
    const step = (t: number) => { const dt = Math.min(60, t - last); last = t; setView((v) => ({ ...v, yaw: v.yaw + dt * 0.0005 })); raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [spin]);
  const end = () => { drag.current = null; };
  const handlers = {
    onPointerDown: (e: PointerEvent) => { if (e.button) return; dragged.current = false; drag.current = { x: e.clientX, y: e.clientY, from: view, on: false }; },
    onPointerMove: (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.on) {
        if (Math.hypot(dx, dy) < DRAG_MIN) return;
        d.on = dragged.current = true;
        d.from = view;
        setSpin(false);
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      setView({ yaw: d.from.yaw + dx * 0.009, pitch: e.pointerType === 'touch' ? d.from.pitch : clampPitch(d.from.pitch + dy * 0.009) });
    },
    onPointerUp: end, onPointerCancel: end,
    onClickCapture: (e: MouseEvent) => { if (dragged.current) { e.stopPropagation(); dragged.current = false; } }, // the click that ends a turn does not select
  };
  return { view, by, spin, setSpin, reset: () => { setSpin(false); setView(START); }, handlers };
}
export type Turn = ReturnType<typeof useTurn>;

export function TurnButtons({ turn, spin = true }: { turn: Turn; spin?: boolean }) {
  const b = (label: string, sign: string, yaw: number, pitch: number) => <button type="button" className="btn small" aria-label={label} title={label} onClick={() => turn.by(yaw, pitch)}>{sign}</button>;
  return (
    <div className="turn-tools" role="group" aria-label="Turn the plot">
      {b('Turn left', '←', -0.26, 0)}{b('Turn right', '→', 0.26, 0)}{b('Tilt up', '↑', 0, 0.2)}{b('Tilt down', '↓', 0, -0.2)}
      {spin && <button type="button" className="btn small" aria-pressed={turn.spin} onClick={() => turn.setSpin(!turn.spin)}>{turn.spin ? 'Stop' : 'Spin'}</button>}
      <button type="button" className="btn small" onClick={turn.reset}>Reset view</button>
      <span className="small muted">Drag the plot to turn it</span>
    </div>
  );
}

export interface Seen { x: number; y: number; /** size at this depth, 1 in the middle */ k: number; /** 0 at the back, 1 at the front */ near: number }
const EYE = 7;
/** Where a point of the cube from -1 to 1 is seen on the screen, around (cx, cy); R is half an edge of the cube. */
export function look([x, y, z]: number[], { yaw, pitch }: Turn['view'], R: number, cx: number, cy: number): Seen {
  const a = x * Math.cos(yaw) + z * Math.sin(yaw), b = z * Math.cos(yaw) - x * Math.sin(yaw);
  const up = y * Math.cos(pitch) - b * Math.sin(pitch), depth = y * Math.sin(pitch) + b * Math.cos(pitch); // towards the eye
  const k = EYE / (EYE - depth);
  return { x: cx + a * R * k, y: cy - up * R * k, k, near: Math.max(0, Math.min(1, (depth + 1.73) / 3.46)) };
}

const HALO = { paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 } as const;
const CORNERS = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z])));
const EDGES = CORNERS.flatMap((a, i) => CORNERS.slice(i + 1).filter((b) => a.filter((v, d) => v !== b[d]).length === 1).map((b) => [a, b]));

/** The points of an ordination in 3D: the first three columns of `pts`, every axis over its own range as in 2D. `dot`
 * draws the j-th point; `under` and `over` draw what lies behind and in front of the points. */
export function Space3D({ label, W, H, pts, axes, turn, cover = 'none', sets = [], dot, under, over, narrow, inner, x0 = 0, y0 = 0 }: {
  label: string; W: number; H: number; pts: number[][]; axes: string[]; turn: Turn;
  cover?: Cover; sets?: { name: string; color: string; idx: number[] }[];
  dot: (j: number, at: Seen) => ReactNode; under?: (at: (p: number[]) => Seen) => ReactNode; over?: (at: (p: number[]) => Seen) => ReactNode;
  narrow?: boolean;
  /** a part of a larger drawing, at (x0, y0), instead of a drawing of its own */ inner?: boolean; x0?: number; y0?: number;
}) {
  const ext = [0, 1, 2].map((d) => { const v = pts.map((p) => p[d] ?? 0), lo = Math.min(...v), hi = Math.max(...v), mid = (lo + hi) / 2; return { mid, half: ((hi - lo) / 2 || 1) * 1.06 }; });
  const R = Math.min(W / 3.3, H / 3.6), cx = W / 2, cy = H / 2;
  const see = (p: number[]) => look(p, turn.view, R, cx, cy);
  const at = (p: number[]) => see(ext.map((e, d) => ((p[d] ?? 0) - e.mid) / e.half));
  const seen = pts.map(at);
  const order = seen.map((_, j) => j).sort((a, b) => seen[a].near - seen[b].near);
  const origin = see([-1, -1, -1]);
  const body = <>
    <rect width={W} height={H} fill="transparent" />
    {EDGES.map(([a, b], i) => { const p = see(a), q = see(b); return <line key={i} className="gridline" x1={p.x} y1={p.y} x2={q.x} y2={q.y} />; })}
    {axes.map((name, d) => {
      const tip = see([0, 1, 2].map((i) => (i === d ? 1 : -1))), end = see([0, 1, 2].map((i) => (i === d ? 1.14 : -1)));
      const side = end.x > origin.x + 12 ? 'start' : end.x < origin.x - 12 ? 'end' : 'middle';
      // a name stays inside the drawing
      const w = name.length * 6.2, x = side === 'start' ? Math.min(end.x, W - w - 2) : side === 'end' ? Math.max(end.x, w + 2) : end.x;
      return <g key={d}><line x1={origin.x} y1={origin.y} x2={tip.x} y2={tip.y} stroke="var(--muted)" strokeWidth={1.4} />
        <text x={x} y={Math.max(12, Math.min(H - 4, end.y + 4))} textAnchor={side} fontSize={12} style={HALO}>{name}</text></g>;
    })}
    <Covers kind={cover} frame={{ x0: 0, x1: W, y0: 0, y1: H }} sets={sets.map((s) => ({ name: s.name, color: s.color, pts: s.idx.map((j) => [seen[j].x, seen[j].y] as XY) }))} />
    {under?.(at)}
    {order.map((j) => dot(j, seen[j]))}
    {over?.(at)}
  </>;
  const hold = { touchAction: 'pan-y', cursor: 'grab', userSelect: 'none' } as const;
  return inner ? <g transform={`translate(${x0} ${y0})`} {...turn.handlers} style={hold}>{body}</g>
    : <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="group" aria-label={label} style={hold} {...turn.handlers}>{body}</svg>;
}
