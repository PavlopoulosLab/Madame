// Co-occurrence networks from compositional data, module detection and network export formats.
import { NOT_IN_XML, toTsv } from '../io/export';
import type { Processed } from '../core/types';
import { bh, mulberry32, tTwoSided, zTwoSided } from '../stats/stats';
import { sparcc } from './sparcc';

export type Assoc = 'clr-pearson' | 'spearman' | 'rho' | 'sparcc';
export const ASSOC_LABEL: Record<Assoc, string> = {
  sparcc: 'SparCC',
  'clr-pearson': 'Pearson on CLR',
  spearman: 'Spearman on CLR',
  rho: 'Proportionality (ρ)',
};
/** methods without a closed-form test: edges are chosen by |association| (or permutation p-values for SparCC) */
export const NO_TEST: Assoc[] = ['rho', 'sparcc'];

export interface NetNode { id: string; index: number; label: string; phylum: string; abundance: number; degree: number; module: number }
export interface NetEdge { source: string; target: string; weight: number; q: number }
export interface Net {
  nodes: NetNode[]; edges: NetEdge[]; nSamples: number; tested: number;
  /** every tested pair (indices into nodes) with its association and p-value, for differential networks */
  pairs: { a: number; b: number; w: number; p: number }[];
  /** kept taxa (rows of the processed table) and their counts in these samples, for permutation tests */
  keep: number[];
}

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
/** Taxa a network is built on: present in ≥ minPrev of the samples (rare taxa give spurious correlations). SparCC
 * matrices are indexed by these rows, so every caller must take them from here. */
export function networkTaxa(p: Processed, samples: number[], minPrev: number): number[] {
  const input = p.isRelative ? p.rel : p.counts, n = Math.max(1, samples.length);
  return p.taxa.map((_, i) => i).filter((i) => samples.filter((j) => input[i][j] > 0).length / n >= minPrev);
}
const variance = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1); };

/** SparCC correlations as the network view uses them, or null when there is too little data to estimate them. */
export const sparccMatrix = (counts: number[][]) => (counts.length > 2 && counts[0].length > 2 ? sparcc(counts, { iter: 20 }) : null);

/**
 * Association network between taxa over the given samples.
 * `sc` is a SparCC matrix already estimated for the same samples and networkTaxa(): the thresholds do not change it.
 */
export function cooccurrence(p: Processed, samples: number[], o: { method: Assoc; minAbs: number; alpha: number; minPrev: number; perm?: number[][] | null; sc?: number[][] | null }): Net {
  const n = samples.length;
  if (p.isRelative && o.method==='sparcc') throw Error('SparCC requires original counts in MADAME.');
  const input = p.isRelative ? p.rel : p.counts;
  const keep = networkTaxa(p, samples, o.minPrev);
  // recompute CLR within the kept taxa so the network is not driven by the filtered tail
  let smallest=Infinity;
  if (p.isRelative) for(const i of keep) for(const j of samples) {
    const v=input[i][j];
    if(v>0 && v<smallest) smallest=v;
  }
  const offset = Number.isFinite(smallest) ? Math.max(Number.MIN_VALUE,smallest/2) : .5;
  const clr = keep.map(() => new Array(n).fill(0));
  samples.forEach((j, k) => {
    const logs = keep.map((i) => Math.log(input[i][j] + offset));
    const g = logs.reduce((a, b) => a + b, 0) / Math.max(1, logs.length);
    keep.forEach((_, t) => (clr[t][k] = logs[t] - g));
  });
  const vecs = o.method === 'spearman' ? clr.map((r) => standardise(ranks(r))) : clr.map(standardise);
  const sc = o.method === 'sparcc' ? o.sc ?? sparccMatrix(keep.map((i) => samples.map((j) => p.counts[i][j]))) : null;
  const pairs: { a: number; b: number; w: number; p: number }[] = [];
  for (let a = 0; a < keep.length; a++)
    for (let b = a + 1; b < keep.length; b++) {
      let w: number, pv: number;
      if (o.method === 'sparcc') {
        w = sc ? sc[a][b] : 0;
        pv = o.perm ? o.perm[a][b] : NaN;
      } else if (o.method === 'rho') {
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
  const tested = !NO_TEST.includes(o.method) || (o.method === 'sparcc' && !!o.perm);
  const q = tested ? bh(pairs.map((x) => x.p)) : pairs.map(() => NaN);
  const edges: NetEdge[] = [];
  pairs.forEach((x, k) => {
    if (Math.abs(x.w) >= o.minAbs && (!tested || q[k] < o.alpha)) edges.push({ source: p.taxa[keep[x.a]], target: p.taxa[keep[x.b]], weight: x.w, q: q[k] });
  });
  const deg = new Map<string, number>();
  edges.forEach((e) => { deg.set(e.source, (deg.get(e.source) || 0) + 1); deg.set(e.target, (deg.get(e.target) || 0) + 1); });
  const nodes: NetNode[] = keep.map((i) => ({
    id: p.taxa[i], index: i, label: p.taxa[i], phylum: p.lineage[i][1] ?? p.lineage[i][0] ?? '',
    abundance: samples.reduce((s, j) => s + p.rel[i][j], 0) / Math.max(1, n), degree: deg.get(p.taxa[i]) || 0, module: -1,
  }));
  const mods = modules(nodes.map((x) => x.id), edges.filter((e) => e.weight > 0));
  nodes.forEach((x) => (x.module = mods.get(x.id) ?? -1));
  return { nodes, edges, nSamples: n, tested: pairs.length, pairs, keep };
}

const pairKey = (e: { source: string; target: string }) => `${e.source}\u241f${e.target}`; // both ends in table order
/**
 * The edges to draw of networks too dense to show: the `limit` strongest pairs, ranked by the larger |association| over
 * the networks given, plus the strongest edge of every connected taxon, so that none looks unconnected. The same pairs
 * are chosen for all networks: an edge missing from one picture is then really absent from that network. Null: draw all.
 */
export function strongestEdges(nets: Pick<Net, 'edges'>[], limit: number): NetEdge[][] | null {
  if (nets.reduce((s, n) => s + n.edges.length, 0) <= limit) return null;
  const weight = new Map<string, number>();
  for (const { edges } of nets) for (const e of edges) { const k = pairKey(e); weight.set(k, Math.max(weight.get(k) ?? 0, Math.abs(e.weight))); }
  if (weight.size <= limit) return null;
  const drawn = new Set([...weight].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([k]) => k));
  for (const { edges } of nets) {
    const best = new Map<string, NetEdge>();
    for (const e of edges) for (const id of [e.source, e.target]) if (Math.abs(e.weight) > Math.abs(best.get(id)?.weight ?? 0)) best.set(id, e);
    best.forEach((e) => drawn.add(pairKey(e)));
  }
  return nets.map((n) => n.edges.filter((e) => drawn.has(pairKey(e))));
}

/**
 * Differential associations between two networks built on the same taxa (e.g. one per group).
 * Fisher z test of r1 = r2 (z = (atanh r1 − atanh r2) / sqrt(1/(n1−3) + 1/(n2−3))), BH-adjusted over all pairs.
 * Needs at least 4 samples in each group, else z, p and q are NaN. Exact for Pearson; approximate for Spearman, SparCC and ρ (treat as a ranking of changes).
 */
export interface DiffPair { a: string; b: string; wA: number; wB: number; delta: number; z: number; p: number; q: number; kind: 'gained' | 'lost' | 'sign flip' | 'stronger' | 'weaker' }
export function differentialAssociations(A: Net, B: Net, minAbs: number): { pairs: DiffPair[]; edgeJaccard: number; moduleARI: number } {
  const idA = new Map(A.nodes.map((n, k) => [n.id, k]));
  const wB = new Map(B.pairs.map((x) => [`${B.nodes[x.a].id}\u241f${B.nodes[x.b].id}`, x.w]));
  const out: DiffPair[] = [];
  const atanh = (r: number) => Math.atanh(Math.max(-0.999999, Math.min(0.999999, r)));
  const se = Math.min(A.nSamples, B.nSamples) > 3 ? Math.sqrt(1 / (A.nSamples - 3) + 1 / (B.nSamples - 3)) : NaN;
  for (const x of A.pairs) {
    const a = A.nodes[x.a].id, b = A.nodes[x.b].id;
    const w2 = wB.get(`${a}\u241f${b}`) ?? wB.get(`${b}\u241f${a}`);
    if (w2 === undefined || !idA.has(a)) continue;
    const z = (atanh(x.w) - atanh(w2)) / se;
    const p = zTwoSided(z);
    const inA = Math.abs(x.w) >= minAbs, inB = Math.abs(w2) >= minAbs;
    const kind: DiffPair['kind'] = inA !== inB ? (inB ? 'gained' : 'lost') : x.w * w2 < 0 ? 'sign flip' : Math.abs(w2) > Math.abs(x.w) ? 'stronger' : 'weaker';
    out.push({ a, b, wA: x.w, wB: w2, delta: w2 - x.w, z, p, q: 1, kind });
  }
  const q = bh(out.map((d) => d.p));
  out.forEach((d, k) => (d.q = q[k]));
  out.sort((x, y) => x.p - y.p);
  const key = (e: NetEdge) => [e.source, e.target].sort().join('\u241f');
  const ea = new Set(A.edges.map(key)), eb = new Set(B.edges.map(key));
  const inter = [...ea].filter((k) => eb.has(k)).length;
  const edgeJaccard = ea.size + eb.size - inter > 0 ? inter / (ea.size + eb.size - inter) : 1;
  // adjusted Rand index of the two module assignments over taxa connected in both networks
  const mB = new Map(B.nodes.map((n) => [n.id, n.module]));
  const both = A.nodes.filter((n) => n.module >= 0 && (mB.get(n.id) ?? -1) >= 0).map((n) => [n.module, mB.get(n.id)!] as const);
  return { pairs: out, edgeJaccard, moduleARI: adjustedRand(both) };
}

function adjustedRand(pairs: readonly (readonly [number, number])[]): number {
  const n = pairs.length;
  if (n < 2) return NaN;
  const c2 = (x: number) => (x * (x - 1)) / 2;
  const tab = new Map<string, number>(), ra = new Map<number, number>(), rb = new Map<number, number>();
  for (const [a, b] of pairs) { tab.set(`${a},${b}`, (tab.get(`${a},${b}`) || 0) + 1); ra.set(a, (ra.get(a) || 0) + 1); rb.set(b, (rb.get(b) || 0) + 1); }
  const sij = [...tab.values()].reduce((s, x) => s + c2(x), 0);
  const sa = [...ra.values()].reduce((s, x) => s + c2(x), 0), sb = [...rb.values()].reduce((s, x) => s + c2(x), 0);
  const exp = (sa * sb) / c2(n), max = (sa + sb) / 2;
  return max === exp ? 1 : (sij - exp) / (max - exp);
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
  return toTsv(['source', 'target', 'weight', 'q'], net.edges.map((e) => [e.source, e.target, e.weight.toFixed(4), Number.isFinite(e.q) ? e.q.toPrecision(4) : 'NA']));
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
  const x = (s: string) => s.replace(NOT_IN_XML, '\ufffd').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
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
