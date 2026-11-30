// Co-occurrence networks from compositional data, module detection and network export formats.
import type { Processed } from '../core/types';
import { bh, mulberry32, tTwoSided } from '../stats/stats';

export type Assoc = 'clr-pearson' | 'spearman' | 'rho';
export const ASSOC_LABEL: Record<Assoc, string> = {
  'clr-pearson': 'Pearson on CLR',
  spearman: 'Spearman on CLR',
  rho: 'Proportionality (ρ)',
};

export interface NetNode { id: string; index: number; label: string; phylum: string; abundance: number; degree: number; module: number }
export interface NetEdge { source: string; target: string; weight: number; q: number }
export interface Net { nodes: NetNode[]; edges: NetEdge[]; nSamples: number; tested: number }

function ranks(v: number[]): number[] {
  const idx = v.map((x, i) => [x, i] as [number, number]).sort((a, b) => a[0] - b[0]);
  const r = new Array(v.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
}
function standardise(v: number[]) {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const c = v.map((x) => x - m);
  const s = Math.sqrt(c.reduce((a, b) => a + b * b, 0)) || 1;
  return c.map((x) => x / s);
}
const variance = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1); };

/**
 * Association network between taxa over the given samples.
 * Only taxa present in ≥ minPrev of those samples are tested (rare taxa give spurious correlations).
 */
export function cooccurrence(p: Processed, samples: number[], o: { method: Assoc; minAbs: number; alpha: number; minPrev: number }): Net {
  const n = samples.length;
  const keep = p.taxa.map((_, i) => i).filter((i) => samples.filter((j) => p.counts[i][j] > 0).length / Math.max(1, n) >= o.minPrev);
  // recompute CLR within the kept taxa so the network is not driven by the filtered tail
  const clr = keep.map(() => new Array(n).fill(0));
  samples.forEach((j, k) => {
    const logs = keep.map((i) => Math.log(p.counts[i][j] + 0.5));
    const g = logs.reduce((a, b) => a + b, 0) / Math.max(1, logs.length);
    keep.forEach((_, t) => (clr[t][k] = logs[t] - g));
  });
  const vecs = o.method === 'spearman' ? clr.map((r) => standardise(ranks(r))) : clr.map(standardise);
  const pairs: { a: number; b: number; w: number; p: number }[] = [];
  for (let a = 0; a < keep.length; a++)
    for (let b = a + 1; b < keep.length; b++) {
      let w: number, pv: number;
      if (o.method === 'rho') {
        const diff = clr[a].map((x, k) => x - clr[b][k]);
        const den = variance(clr[a]) + variance(clr[b]);
        w = den > 0 ? 1 - variance(diff) / den : 0;
        pv = NaN; // ρ has no closed-form test; a threshold is used instead
      } else {
        w = vecs[a].reduce((s, x, k) => s + x * vecs[b][k], 0);
        const t = w * Math.sqrt((n - 2) / Math.max(1e-12, 1 - w * w));
        pv = n > 3 ? tTwoSided(t, n - 2) : 1;
      }
      pairs.push({ a, b, w, p: pv });
    }
  const q = o.method === 'rho' ? pairs.map(() => 0) : bh(pairs.map((x) => x.p));
  const edges: NetEdge[] = [];
  pairs.forEach((x, k) => {
    if (Math.abs(x.w) >= o.minAbs && q[k] < o.alpha) edges.push({ source: p.taxa[keep[x.a]], target: p.taxa[keep[x.b]], weight: x.w, q: q[k] });
  });
  const deg = new Map<string, number>();
  edges.forEach((e) => { deg.set(e.source, (deg.get(e.source) || 0) + 1); deg.set(e.target, (deg.get(e.target) || 0) + 1); });
  const nodes: NetNode[] = keep.map((i) => ({
    id: p.taxa[i], index: i, label: p.taxa[i], phylum: p.lineage[i][1] ?? p.lineage[i][0] ?? '',
    abundance: samples.reduce((s, j) => s + p.rel[i][j], 0) / Math.max(1, n), degree: deg.get(p.taxa[i]) || 0, module: -1,
  }));
  const mods = modules(nodes.map((x) => x.id), edges.filter((e) => e.weight > 0));
  nodes.forEach((x) => (x.module = mods.get(x.id) ?? -1));
  return { nodes, edges, nSamples: n, tested: pairs.length };
}

/** Label propagation on positive edges (weighted), deterministic; modules renumbered by size. */
export function modules(ids: string[], edges: { source: string; target: string; weight: number }[], seed = 3): Map<string, number> {
  const adj = new Map<string, { id: string; w: number }[]>(ids.map((i) => [i, []]));
  edges.forEach((e) => { adj.get(e.source)?.push({ id: e.target, w: Math.abs(e.weight) }); adj.get(e.target)?.push({ id: e.source, w: Math.abs(e.weight) }); });
  const label = new Map(ids.map((id, k) => [id, k]));
  const rng = mulberry32(seed);
  for (let it = 0; it < 30; it++) {
    let changed = false;
    const order = [...ids].sort(() => rng() - 0.5);
    for (const id of order) {
      const nb = adj.get(id)!;
      if (!nb.length) continue;
      const score = new Map<number, number>();
      nb.forEach(({ id: o, w }) => score.set(label.get(o)!, (score.get(label.get(o)!) || 0) + w));
      let best = label.get(id)!, bs = -1;
      for (const [l, s] of score) if (s > bs || (s === bs && l < best)) { best = l; bs = s; }
      if (best !== label.get(id)) { label.set(id, best); changed = true; }
    }
    if (!changed) break;
  }
  const size = new Map<number, number>();
  for (const [id, l] of label) if (adj.get(id)!.length) size.set(l, (size.get(l) || 0) + 1);
  const ranked = [...size.entries()].filter(([, s]) => s >= 2).sort((a, b) => b[1] - a[1]).map(([l]) => l);
  const out = new Map<string, number>();
  for (const [id, l] of label) out.set(id, ranked.indexOf(l));
  return out;
}

// ---------- export formats ----------
export function edgeListTsv(net: { edges: NetEdge[] }) {
  return ['source\ttarget\tweight\tq', ...net.edges.map((e) => `${e.source}\t${e.target}\t${e.weight.toFixed(4)}\t${e.q.toPrecision(4)}`)].join('\n');
}
/** NORMA: unweighted network file (two tab-separated columns). */
export function normaNetwork(net: { edges: NetEdge[] }) {
  return net.edges.map((e) => `${e.source}\t${e.target}`).join('\n');
}
/** NORMA annotation file: one line per group, tab-separated: group name then members. */
export function normaAnnotation(net: { nodes: NetNode[] }, by: 'module' | 'phylum') {
  const g = new Map<string, string[]>();
  net.nodes.forEach((n) => { if (by === 'module' && n.module < 0) return; const k = by === 'module' ? `Module ${n.module + 1}` : n.phylum || 'Unassigned'; if (!g.has(k)) g.set(k, []); g.get(k)!.push(n.id); });
  return [...g.entries()].map(([k, v]) => [k, ...v].join('\t')).join('\n');
}
export function cytoscapeJson(net: { nodes: NetNode[]; edges: NetEdge[] }, pos?: Map<string, { x: number; y: number }>) {
  return JSON.stringify({
    format_version: '1.0', generated_by: 'MADAME', data: { name: 'MADAME co-occurrence network' },
    elements: {
      nodes: net.nodes.map((n) => ({ data: { id: n.id, name: n.label, phylum: n.phylum, abundance: n.abundance, degree: n.degree, module: n.module + 1 }, position: pos?.get(n.id) })),
      edges: net.edges.map((e, k) => ({ data: { id: `e${k}`, source: e.source, target: e.target, weight: e.weight, sign: e.weight > 0 ? 'positive' : 'negative', q: e.q } })),
    },
  }, null, 1);
}
export function graphml(net: { nodes: NetNode[]; edges: NetEdge[] }) {
  const x = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  return `<?xml version="1.0" encoding="UTF-8"?>
<graphml xmlns="http://graphml.graphdrawing.org/xmlns">
  <key id="phylum" for="node" attr.name="phylum" attr.type="string"/>
  <key id="abundance" for="node" attr.name="abundance" attr.type="double"/>
  <key id="module" for="node" attr.name="module" attr.type="int"/>
  <key id="weight" for="edge" attr.name="weight" attr.type="double"/>
  <graph id="G" edgedefault="undirected">
${net.nodes.map((n) => `    <node id="${x(n.id)}"><data key="phylum">${x(n.phylum)}</data><data key="abundance">${n.abundance}</data><data key="module">${n.module + 1}</data></node>`).join('\n')}
${net.edges.map((e) => `    <edge source="${x(e.source)}" target="${x(e.target)}"><data key="weight">${e.weight}</data></edge>`).join('\n')}
  </graph>
</graphml>`;
}
