// Microbial source tracking, ported from FEAST (Shenhav et al. 2019, Nature Methods; R package FEAST):
// for each sink, sources and sink are rarefied to a common coverage, an "unknown" source is initialised from the
// sink taxa the sources do not explain (unknown_initialize_1), and do_EM estimates the mixing proportions while
// updating the source profiles (observed source counts act as data). Random steps use a seeded generator.
import { reportProgress } from '../progress';
import { mulberry32 } from '../stats/stats';

type Rng = () => number;

/** FEAST_rarefy: if depth > maxdepth, draw maxdepth reads with replacement in proportion to the counts. */
function rarefy(x: number[], maxdepth: number, rng: Rng): number[] {
  const tot = x.reduce((a, b) => a + b, 0);
  if (tot <= maxdepth) return [...x];
  const cum: number[] = []; let c = 0;
  for (const v of x) { c += v; cum.push(c); }
  const out = new Array(x.length).fill(0);
  for (let s = 0; s < maxdepth; s++) {
    const u = rng() * tot;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > u) hi = mid; else lo = mid + 1; }
    out[lo]++;
  }
  return out;
}
function rpoisHalf(rng: Rng): number { const L = Math.exp(-0.5); let k = 0, p = 1; do { k++; p *= rng(); } while (p > L); return k - 1; }

function unknownInitialize(sources: number[][], sink: number[], rng: Rng): number[] {
  const p = sink.length, n = sources.length;
  const unknown = new Array(p).fill(0);
  const sums = Array.from({ length: p }, (_, j) => sources.reduce((s, r) => s + r[j], 0));
  if (n > 1) {
    for (let j = 0; j < p; j++) unknown[j] = Math.max(sink[j] - sums[j], 0);
    const present = Array.from({ length: p }, (_, j) => sources.filter((r) => r[j] > 0).length);
    const half = Math.round(n * 0.5);
    const cor = present.map((v, j) => (v >= half ? j : -1)).filter((j) => j >= 0);
    if (cor.length > 1) for (const j of cor) unknown[j] = Math.round(Math.min(...sources.map((r) => r[j])) / 2);
  }
  for (let j = 0; j < p; j++) if (sums[j] === 0) unknown[j] = Math.max(sink[j] - rpoisHalf(rng), 0);
  return unknown;
}

/** do_EM: proportions over sources (last = unknown) with source-profile updates. */
function doEM(alphas: number[], sources: number[][], observed: number[][], sink: number[], iterations: number): number[] {
  const relSink = (() => { const t = sink.reduce((a, b) => a + b, 0) || 1; return sink.map((v) => v / t); })();
  let src = sources.map((s) => [...s]);
  let alpha = [...alphas];
  let prev = alpha[0];
  for (let it = 0; it < iterations; it++) {
    // E: α_n · total_n, normalised
    const nums = alpha.map((a, n) => a * src[n].reduce((s, v) => s + v, 0));
    const den = nums.reduce((a, b) => a + b, 0);
    alpha = nums.map((v) => v / den);
    // M: source profiles (proportions), sink responsibilities + observed counts
    if (src[0].reduce((a, b) => a + b, 0) > 1) src = src.map((s) => { const t = s.reduce((a, b) => a + b, 0) || 1; return s.map((v) => v / t); });
    const mix = relSink.map((_, j) => src.reduce((t, s, n) => t + alpha[n] * s[j], 0));
    src = src.map((s, n) => {
      const num = s.map((v, j) => { const x = (alpha[n] * v * relSink[j]) / mix[j]; return Number.isFinite(x) ? x : 0; });
      const tot = num.map((v, j) => v + observed[n][j]);
      const d = tot.reduce((a, b) => a + b, 0);
      return tot.map((v) => (d ? v / d : 0));
    });
    const mix2 = relSink.map((_, j) => src.reduce((t, s, n) => t + alpha[n] * s[j], 0));
    const newA = src.map((s, n) => s.reduce((t, v, j) => { const x = (alpha[n] * v * relSink[j]) / mix2[j]; return t + (Number.isFinite(x) ? x : 0); }, 0));
    const tot = newA.reduce((a, b) => a + b, 0);
    alpha = newA.map((v) => v / tot);
    if (Math.abs(alpha[0] - prev) <= 1e-6) break;
    prev = alpha[0];
  }
  return alpha;
}

export interface FeastResult { sinks: string[]; sources: string[]; proportions: number[][] }

/**
 * FEAST(C, metadata, different_sources_flag = 0): counts are taxa × samples; `sources` and `sinks` are sample indices;
 * every sink is explained by all sources plus an unknown source. Returns proportions (sinks × [sources…, unknown]).
 */
export function feast(counts: number[][], sourceIdx: number[], sinkIdx: number[], o: { iterations?: number; seed?: number; coverage?: number } = {}): number[][] {
  const iterations = o.iterations ?? 1000;
  const rng = mulberry32(o.seed ?? 1);
  const col = (j: number) => counts.map((r) => r[j]);
  const depth = (j: number) => counts.reduce((s, r) => s + r[j], 0);
  const out: number[][] = [];
  sinkIdx.forEach((si, k) => {
    reportProgress(k / sinkIdx.length);
    const coverage = o.coverage ?? Math.min(...[...sourceIdx, si].map(depth));
    if (coverage <= 0) { out.push(new Array(sourceIdx.length + 1).fill(NaN)); return; }
    const srcAll = sourceIdx.map((j) => rarefy(col(j), coverage, rng));
    const sink = rarefy(col(si), coverage, rng);
    // sources with zero reads are left out of the EM and get proportion 0
    const use = srcAll.map((s, i) => (s.some((v) => v > 0) ? i : -1)).filter((i) => i >= 0);
    const src = use.map((i) => srcAll[i]);
    const unknown = rarefy(unknownInitialize(src, sink, rng), coverage, rng);
    const samps = [...src, unknown];
    const observed = [...src, new Array(sink.length).fill(0)];
    const init = samps.map(() => rng());
    const s0 = init.reduce((a, b) => a + b, 0);
    const alpha = doEM(init.map((v) => v / s0), samps, observed, sink, iterations);
    const row = new Array(sourceIdx.length + 1).fill(0);
    use.forEach((i, t) => (row[i] = alpha[t]));
    row[sourceIdx.length] = alpha[use.length];
    out.push(row);
  });
  return out;
}
