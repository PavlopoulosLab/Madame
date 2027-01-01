import type { Processed } from '../core/types';
import { symEigen } from './eigen';
import { mulberry32, reaches } from './stats';
import type { PhyloDistance } from './phylo';
import { reportProgress } from '../progress';

export const ALPHA_METRICS = ['Observed', 'Shannon', 'Simpson', 'Chao1', 'Pielou'] as const;
/** Faith's PD joins these when a tree is available (computed in lib/stats/phylo.ts) */
export type AlphaMetric = (typeof ALPHA_METRICS)[number] | 'Faith PD';

export function alphaDiversity(p: Processed): Record<(typeof ALPHA_METRICS)[number], number[]> & Partial<Record<'Faith PD', number[]>> {
  const out = { Observed: [], Shannon: [], Simpson: [], Chao1: [], Pielou: [] } as Record<(typeof ALPHA_METRICS)[number], number[]>;
  // Walk each feature row once. Avoid allocating several columns per sample.
  const n = p.samples.length;
  const observed = new Uint32Array(n), singles = new Uint32Array(n), doubles = new Uint32Array(n);
  const logs = new Float64Array(n), squares = new Float64Array(n);
  for (let i = 0; i < p.rel.length; i++) {
    const rel = p.rel[i], counts = p.isRelative ? null : p.counts[i];
    for (let j = 0; j < n; j++) {
      const x = rel[j], c = counts?.[j] ?? 0;
      if ((p.isRelative ? x : c) > 0) observed[j]++;
      if (x > 0) logs[j] += x * Math.log(x);
      squares[j] += x * x;
      if (c === 1) singles[j]++;
      if (c === 2) doubles[j]++;
    }
  }
  for (let j = 0; j < n; j++) {
    const S = observed[j], H = -logs[j], f1 = singles[j], f2 = doubles[j];
    out.Observed.push(S);
    out.Shannon.push(H);
    out.Simpson.push(1 - squares[j]);
    out.Chao1.push(p.isRelative ? NaN : S + (f1 * (f1 - 1)) / (2 * (f2 + 1)));
    out.Pielou.push(S > 1 ? H / Math.log(S) : 0);
  }
  return out;
}

export type BasicDistance = 'Bray–Curtis' | 'Jaccard' | 'Aitchison';
export type Distance = BasicDistance | PhyloDistance;
export const DISTANCES: BasicDistance[] = ['Bray–Curtis', 'Jaccard', 'Aitchison'];
/** So many samples or values that their distances are only computed on request. */
export const manyDistances = (samples: number, taxa: number) => samples > 500 || samples * taxa > 5_000_000;
/** Random starts and iterations of the NMDS, beside the start from the PCoA (workers/tasks.ts), and its seed */
export const nmdsRuns = (n: number) => ({ tries: n > 300 ? 3 : n > 100 ? 10 : 30, iters: n > 300 ? 100 : 200 });
export const NMDS_SEED = 7;

/** Jaccard on presence/absence: only the taxa present in the second sample of a pair are visited. */
function jaccard(rel: number[][], n: number): number[][] {
  const present = Array.from({ length: n }, (_, j) => Int32Array.from(rel.keys()).filter((i) => rel[i][j] > 0));
  const D = Array.from({ length: n }, () => new Array(n).fill(0));
  const mark = new Uint8Array(rel.length);
  for (let a = 0; a < n; a++) {
    for (const i of present[a]) mark[i] = 1;
    for (let b = a + 1; b < n; b++) {
      const y = present[b];
      let inter = 0;
      for (let k = 0; k < y.length; k++) inter += mark[y[k]];
      const uni = present[a].length + y.length - inter;
      D[a][b] = D[b][a] = uni ? 1 - inter / uni : 0;
    }
    for (const i of present[a]) mark[i] = 0;
  }
  return D;
}

export function distanceMatrix(p: Processed, kind: BasicDistance): number[][] {
  const n = p.samples.length;
  if (kind === 'Jaccard') return jaccard(p.rel, n);
  const col = (m: number[][], j: number) => m.map((r) => r[j]);
  const cols = kind === 'Aitchison' ? Array.from({ length: n }, (_, j) => col(p.clr, j)) : Array.from({ length: n }, (_, j) => col(p.rel, j));
  const D = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++) {
      const x = cols[a], y = cols[b];
      let d = 0;
      if (kind === 'Bray–Curtis') {
        let num = 0, den = 0;
        for (let i = 0; i < x.length; i++) { num += Math.abs(x[i] - y[i]); den += x[i] + y[i]; }
        d = den ? num / den : 0;
      } else {
        for (let i = 0; i < x.length; i++) d += (x[i] - y[i]) ** 2;
        d = Math.sqrt(d);
      }
      D[a][b] = D[b][a] = d;
    }
  return D;
}

/** Up to this many samples all axes are computed exactly; above it, power iteration finds the largest ones much faster. */
const EXACT_AXES = 300;
/** Classical MDS (PCoA): the eigenpairs of the double-centred matrix with the largest eigenvalues. */
export function pcoa(D: number[][], k = 3): { coords: number[][]; explained: number[] } {
  const n = D.length;
  // Center and deflate one private matrix. The input may be shared by multiple plots.
  const M = D.map((r) => r.map((d) => -0.5 * d * d));
  const rowM = M.map((r) => r.reduce((s, x) => s + x, 0) / n);
  const all = rowM.reduce((s, x) => s + x, 0) / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
    M[i][j] = M[i][j] - rowM[i] - rowM[j] + all;
  const trace = M.reduce((s, r, i) => s + r[i], 0); // the sum of all eigenvalues, as in vegan: single terms can be negative
  const rng = mulberry32(7);
  const start = () => Array.from({ length: n }, () => rng() - 0.5);
  const vecs: number[][] = [], vals: number[] = [], axes = Math.min(k, n - 1);
  if (n <= EXACT_AXES) {
    const { d, V } = symEigen(Float64Array.from(M.flat()), n), order = Array.from(d.keys()).sort((a, b) => d[b] - d[a]);
    for (let c = 0; c < axes; c++) {
      const v = Array.from(V.subarray(order[c] * n, order[c] * n + n)), s = start();
      const way = v.reduce((t, x, i) => t + x * s[i], 0) < 0 ? -1 : 1; // an axis can point either way: the one that power iteration gives
      vals.push(d[order[c]]);
      vecs.push(v.map((x) => way * x));
    }
  } else for (let negative = 0; vals.length < axes;) {
    let v = start();
    for (let it = 0; it < 500; it++) {
      const w = M.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
      const norm = Math.hypot(...w) || 1;
      const nv = w.map((x) => x / norm);
      const diff = nv.reduce((s, x, i) => s + Math.abs(x - v[i]), 0);
      v = nv;
      if (diff < 1e-10) break;
    }
    // sign of eigenvalue (Rayleigh quotient)
    const Mv = M.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
    const lambda = Mv.reduce((s, x, i) => s + x * v[i], 0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) M[i][j] -= lambda * v[i] * v[j];
    if (lambda < 0 && negative++ < 20) continue; // the largest by size, but not an axis (the distance is not Euclidean): look for the next
    vals.push(lambda);
    vecs.push(v);
  }
  const coords = Array.from({ length: n }, (_, i) => vecs.map((v, c) => v[i] * Math.sqrt(Math.max(0, vals[c]))));
  return { coords, explained: vals.map((l) => (trace > 0 ? Math.max(0, l) / trace : 0)) };
}

/** Sums of squared distances, over all samples and within the groups (Anderson 2001). */
export function groupSquares(D: number[][], labels: string[]): { total: number; within: number; levels: number } {
  const of = (idx: number[]) => {
    let s = 0;
    for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) s += D[idx[x]][idx[y]] ** 2;
    return s / idx.length;
  };
  const levels = [...new Set(labels)];
  return { total: of(labels.map((_, i) => i)), within: levels.reduce((s, l) => s + of(labels.flatMap((x, i) => (x === l ? [i] : []))), 0), levels: levels.length };
}

/** PERMANOVA (Anderson 2001) with label permutations. NaN where there is nothing to test: fewer than two groups, no
 * replicates in any group or identical profiles. F = Infinity (perfect separation) is a valid result. */
export function permanova(D: number[][], labels: string[], perms = 999, seed = 1): { F: number; R2: number; p: number } {
  const n = D.length;
  const levels = [...new Set(labels)];
  const a = levels.length;
  if (a < 2 || n <= a || !D.some((r) => r.some((d) => d >= 1e-12))) return { F: NaN, R2: NaN, p: NaN };
  let SST = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) SST += D[i][j] ** 2;
  SST /= n;
  const ssw = (lab: string[]) => {
    let s = 0;
    for (const lv of levels) {
      const idx = lab.map((l, i) => (l === lv ? i : -1)).filter((i) => i >= 0);
      let g = 0;
      for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) g += D[idx[x]][idx[y]] ** 2;
      if (idx.length) s += g / idx.length;
    }
    return s;
  };
  const fstat = (lab: string[]) => {
    const W = ssw(lab);
    return ((SST - W) / (a - 1)) / (W / (n - a));
  };
  const F = fstat(labels);
  const rng = mulberry32(seed);
  let ge = 0;
  const lab = [...labels];
  for (let p = 0; p < perms; p++) {
    if ((p & 15) === 0) reportProgress(p / perms);
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [lab[i], lab[j]] = [lab[j], lab[i]]; }
    if (reaches(fstat(lab), F)) ge++;
  }
  const W = ssw(labels);
  return { F, R2: 1 - W / SST, p: (ge + 1) / (perms + 1) };
}

/** Betadisper-style dispersion: distance of each sample to its group centroid in PCoA space. */
export function dispersion(coords: number[][], labels: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const lv of new Set(labels)) {
    const pts = coords.filter((_, i) => labels[i] === lv);
    const c = pts[0].map((_, k) => pts.reduce((s, p) => s + p[k], 0) / pts.length);
    out[lv] = pts.reduce((s, p) => s + Math.hypot(...p.map((x, k) => x - c[k])), 0) / pts.length;
  }
  return out;
}
