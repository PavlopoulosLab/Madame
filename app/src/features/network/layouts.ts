// Network layouts. d3 gives force, circle and grouped; the others come from cytoscape.js and its layout
// extensions, run headless (cytoscape is only a layout engine here: drawing stays SVG so figures export as vectors).
// cytoscape is imported lazily, so it is downloaded only when one of its layouts is chosen.
import * as d3 from 'd3';
import { mulberry32 } from '../../lib/stats/stats';

export interface LNode { id: string; size: number; group?: string }
export interface LEdge { source: string; target: string; width?: number }
export type Pos = Map<string, { x: number; y: number }>;

export const LAYOUTS = [
  { value: 'force', label: 'Force (d3)', family: 'Force-directed', hint: 'Spring embedder; quick and stable' },
  { value: 'fcose', label: 'fCoSE', family: 'Force-directed', hint: 'Fast compound spring embedder: clear clusters, few overlaps' },
  { value: 'cose', label: 'CoSE', family: 'Force-directed', hint: 'Classic compound spring embedder' },
  { value: 'cola', label: 'Cola', family: 'Force-directed', hint: 'Constraint-based force layout with no node overlap' },
  { value: 'circle', label: 'Circle', family: 'Circular', hint: 'Nodes on one circle, ordered by group' },
  { value: 'grouped', label: 'Grouped circle', family: 'Circular', hint: 'One circle with a gap between groups' },
  { value: 'cise', label: 'CiSE (clustered circles)', family: 'Circular', hint: 'One small circle per module or phylum' },
  { value: 'avsdf', label: 'AVSDF (fewest crossings)', family: 'Circular', hint: 'Circle ordered to minimise edge crossings' },
  { value: 'concentric', label: 'Concentric (by degree)', family: 'Other', hint: 'Hubs in the centre, rings by number of connections' },
  { value: 'breadthfirst', label: 'Breadth-first tree', family: 'Other', hint: 'Levels outward from the main hub' },
  { value: 'dagre', label: 'Layered (dagre)', family: 'Other', hint: 'Layered drawing; best for bipartite or tree-like graphs' },
  { value: 'grid', label: 'Grid', family: 'Other', hint: 'Regular grid, ordered by group' },
] as const;
export type Layout = (typeof LAYOUTS)[number]['value'];
/** for a layout that comes from a file */
export const isLayout = (v: string): v is Layout => LAYOUTS.some((l) => l.value === v);
type D3Layout = 'force' | 'circle' | 'grouped';
const isD3 = (l: Layout): l is D3Layout => l === 'force' || l === 'circle' || l === 'grouped';
const USES_GROUP = new Set<Layout>(['circle', 'grouped', 'cise', 'grid']);

/** What a layout depends on: nodes, edges and (for some layouts) groups. Colours and sizes are left out, so changing them
 * repaints the network without moving it. */
export function layoutKey(nodes: LNode[], edges: LEdge[], layout: Layout, H: number): string {
  const group = USES_GROUP.has(layout);
  return JSON.stringify([layout, H, nodes.map((n) => (group ? [n.id, n.group] : n.id)), edges.map((e) => [e.source, e.target])]);
}

/** Scale positions uniformly into a W × H canvas with margins (small graphs are not blown up). */
export function fitPositions(pos: Pos, W: number, H: number, maxScale = 1.6): Pos {
  const ps = [...pos.values()];
  if (!ps.length) return pos;
  const xs = ps.map((p) => p.x), ys = ps.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.min((W - 120) / Math.max(1, x1 - x0), (H - 80) / Math.max(1, y1 - y0), maxScale);
  const out: Pos = new Map();
  for (const [id, p] of pos) out.set(id, { x: W / 2 + (p.x - (x0 + x1) / 2) * s, y: H / 2 + (p.y - (y0 + y1) / 2) * s });
  return out;
}

/** The d3 layouts (force, circle, grouped circle). */
export function layoutD3(nodes: LNode[], edges: LEdge[], layout: D3Layout, W: number, H: number): Pos {
  const pos: Pos = new Map();
  const cx = W / 2, cy = H / 2;
  if (layout === 'circle' || layout === 'grouped') {
    const sorted = [...nodes].sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '') || b.size - a.size);
    const groups = [...new Set(sorted.map((n) => n.group ?? ''))];
    const gap = layout === 'grouped' ? 2 : 0;
    const slots = sorted.length + gap * groups.length;
    let k = 0, prev: string | undefined;
    const R = Math.min(W, H) / 2 - 70;
    sorted.forEach((n) => {
      if (layout === 'grouped' && n.group !== prev) { k += gap; prev = n.group; }
      const a = (k / slots) * 2 * Math.PI - Math.PI / 2;
      pos.set(n.id, { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) });
      k++;
    });
    return pos;
  }
  type SN = d3.SimulationNodeDatum & { id: string; size: number };
  const sn: SN[] = nodes.map((n, i) => ({ id: n.id, size: n.size, x: cx + 200 * Math.cos(i * 2.399), y: cy + 200 * Math.sin(i * 2.399) }));
  const ids = new Set(sn.map((n) => n.id));
  const links = edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ source: e.source, target: e.target }));
  const sim = d3.forceSimulation(sn)
    .force('link', d3.forceLink<SN, { source: string; target: string }>(links).id((d) => d.id).distance(60).strength(0.35))
    .force('charge', d3.forceManyBody().strength(-110))
    .force('collide', d3.forceCollide<SN>().radius((d) => d.size + 3))
    .force('x', d3.forceX(cx).strength(0.06))
    .force('y', d3.forceY(cy).strength(0.08))
    .stop();
  for (let i = 0; i < 320; i++) sim.tick();
  sn.forEach((n) => pos.set(n.id, { x: n.x!, y: n.y! }));
  return fitPositions(pos, W, H);
}

export type Pos3 = Map<string, [number, number, number]>;

/** A force layout in three dimensions, for the 3D view: springs along the edges, repulsion between all nodes and a pull to
 * the middle, as in the 2D one. Fits the cube from -1 to 1. The start is a spiral on a sphere, so it always ends the same. */
export function layout3D(nodes: LNode[], edges: LEdge[]): Pos3 {
  const n = nodes.length, id = new Map(nodes.map((v, i) => [v.id, i]));
  const links = edges.flatMap((e) => { const a = id.get(e.source), b = id.get(e.target); return a === undefined || b === undefined || a === b ? [] : [[a, b]]; });
  const degree = new Float64Array(n);
  for (const [a, b] of links) { degree[a]++; degree[b]++; }
  const p = new Float64Array(3 * n), v = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const h = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - h * h), a = i * 2.399963;
    p[3 * i] = 150 * r * Math.cos(a); p[3 * i + 1] = 150 * h; p[3 * i + 2] = 150 * r * Math.sin(a);
  }
  const steps = n > 600 ? 120 : 260;
  for (let t = 0; t < steps; t++) {
    const heat = 1 - t / steps;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = p[3 * i] - p[3 * j], dy = p[3 * i + 1] - p[3 * j + 1], dz = p[3 * i + 2] - p[3 * j + 2];
      const f = (170 * heat) / Math.max(30, dx * dx + dy * dy + dz * dz);
      v[3 * i] += dx * f; v[3 * i + 1] += dy * f; v[3 * i + 2] += dz * f;
      v[3 * j] -= dx * f; v[3 * j + 1] -= dy * f; v[3 * j + 2] -= dz * f;
    }
    for (const [a, b] of links) {
      const d = [0, 1, 2].map((k) => p[3 * b + k] - p[3 * a + k]), len = Math.hypot(...d) || 1;
      // a hub moves less than a node with one edge
      const f = ((len - 60) / len) * heat * 0.6 / Math.min(degree[a], degree[b]), w = degree[a] / (degree[a] + degree[b]);
      for (let k = 0; k < 3; k++) { v[3 * b + k] -= d[k] * f * w; v[3 * a + k] += d[k] * f * (1 - w); }
    }
    for (let k = 0; k < 3 * n; k++) { v[k] = (v[k] - p[k] * 0.05 * heat) * 0.6; p[k] += v[k]; }
  }
  const mid = [0, 1, 2].map((k) => nodes.reduce((s, _, i) => s + p[3 * i + k], 0) / Math.max(1, n));
  const far = Math.max(1e-9, ...nodes.map((_, i) => Math.hypot(p[3 * i] - mid[0], p[3 * i + 1] - mid[1], p[3 * i + 2] - mid[2])));
  return new Map(nodes.map((v, i) => [v.id, [0, 1, 2].map((k) => (p[3 * i + k] - mid[k]) / far) as [number, number, number]]));
}

// ---------- cytoscape (lazy) ----------
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cyLoad: Promise<any> | null = null;
function loadCytoscape() {
  cyLoad ??= (async () => {
    const [{ default: cytoscape }, fcose, cola, cise, avsdf, dagre] = await Promise.all([
      import('cytoscape'), import('cytoscape-fcose'), import('cytoscape-cola'), import('cytoscape-cise'), import('cytoscape-avsdf'), import('cytoscape-dagre'),
    ]);
    for (const ext of [fcose, cola, cise, avsdf, dagre]) cytoscape.use(ext.default ?? ext);
    return cytoscape;
  })();
  return cyLoad;
}

/** Run a cytoscape layout headless and return positions fitted to the canvas. Deterministic: Math.random is seeded while it runs. */
export async function layoutCytoscape(nodes: LNode[], edges: LEdge[], layout: Layout, W: number, H: number, seed = 7): Promise<Pos> {
  const cytoscape = await loadCytoscape();
  const ids = new Set(nodes.map((n) => n.id));
  const es = edges.filter((e) => ids.has(e.source) && ids.has(e.target) && e.source !== e.target);
  const cy = cytoscape({
    headless: true, styleEnabled: true,
    style: [{ selector: 'node', style: { width: 'data(d)', height: 'data(d)' } }],
    elements: [
      ...nodes.map((n, i) => ({ data: { id: n.id, d: 2 * n.size, group: n.group ?? '' }, position: { x: W / 2 + 200 * Math.cos(i * 2.399), y: H / 2 + 200 * Math.sin(i * 2.399) } })),
      ...es.map((e, k) => ({ data: { id: `e${k}`, source: e.source, target: e.target } })),
    ],
  });
  const groups = new Map<string, string[]>();
  nodes.forEach((n) => { const g = n.group ?? ''; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(n.id); });
  const hub = [...nodes].sort((a, b) => cy.getElementById(b.id).degree() - cy.getElementById(a.id).degree())[0]?.id;
  const common = { animate: false, fit: false, randomize: true, nodeDimensionsIncludeLabels: false };
  const opts: Record<Layout, Record<string, unknown>> = {
    force: {}, circle: {}, grouped: {},
    fcose: { name: 'fcose', quality: 'proof', nodeRepulsion: 6000, idealEdgeLength: 60, nodeSeparation: 40, packComponents: true },
    cose: { name: 'cose', nodeRepulsion: () => 40000, idealEdgeLength: () => 60, numIter: 1500 },
    cola: { name: 'cola', maxSimulationTime: 2500, edgeLength: 70, nodeSpacing: 6, avoidOverlap: true, infinite: false, randomize: false },
    cise: { name: 'cise', clusters: [...groups.values()].filter((g) => g.length > 1), nodeSeparation: 8, allowNodesInsideCircle: false, packComponents: true },
    avsdf: { name: 'avsdf', nodeSeparation: 40 },
    concentric: { name: 'concentric', concentric: (n: { degree: () => number }) => n.degree(), levelWidth: () => 2, minNodeSpacing: 12, randomize: false },
    breadthfirst: { name: 'breadthfirst', roots: hub ? [hub] : undefined, spacingFactor: 1.1, circle: false, randomize: false },
    dagre: { name: 'dagre', rankDir: 'TB', nodeSep: 20, rankSep: 60, randomize: false },
    grid: { name: 'grid', avoidOverlap: true, sort: (a: { data: (k: string) => string }, b: { data: (k: string) => string }) => a.data('group').localeCompare(b.data('group')), randomize: false },
  };
  const rnd = Math.random;
  Math.random = mulberry32(seed);
  try {
    const l = cy.layout({ ...common, ...opts[layout] });
    const done = l.promiseOn('layoutstop');
    l.run();
    await done;
  } finally { Math.random = rnd; }
  const pos: Pos = new Map();
  cy.nodes().forEach((n: { id: () => string; position: () => { x: number; y: number } }) => { const p = n.position(); pos.set(n.id(), { x: p.x, y: p.y }); });
  cy.destroy();
  return fitPositions(pos, W, H, layout === 'grid' || layout === 'concentric' ? 1.2 : 1.6);
}

/** Any layout; runs in a worker (see useLayout). */
export async function computeLayout(nodes: LNode[], edges: LEdge[], layout: Layout, W: number, H: number): Promise<Pos> {
  if (!nodes.length) return new Map();
  if (isD3(layout)) return layoutD3(nodes, edges, layout, W, H);
  try { return await layoutCytoscape(nodes, edges, layout, W, H); }
  catch (e) { console.warn(`Layout ${layout} failed, using force:`, e); return layoutD3(nodes, edges, 'force', W, H); }
}
