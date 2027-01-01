// Microbial source tracking: the share of each sink sample that comes from each source sample, and from an unknown one.
// Model and EM updates: Shenhav et al. 2019, Nature Methods 16:627-632, doi:10.1038/s41592-019-0431-x, with its
// Supplementary Note; EM in general: Dempster, Laird & Rubin 1977, J R Stat Soc B 39:1-22, doi:10.1111/j.2517-6161.1977.tb01600.x.
// Written from the papers, not from the R package.
//
// Sink reads are a multinomial draw from a mixture of the source profiles; the unknown source has a free profile.
// The likelihood alone cannot fix the unknown share (an unknown equal to the sink always fits perfectly) and the papers
// do not say how the unknown starts. Our choice: it may hold only taxa that no source has, or that the sink has in
// significant excess over the fitted sources. Zeros stay zero under EM, so this set and the data decide the shares.
// The unknown share is therefore a cautious, usually low estimate: an unseen source that resembles the listed ones is
// partly credited to them (validation/ordination/sources_check.ts).
import { reportProgress } from '../progress';

const EXCESS_SE = 2.5;    // standard errors above the expected reads that count as excess (a compromise found by simulation)
const MAX_ROUNDS = 5;     // rounds of finding the excess taxa
const FIT_TOL = 1e-4, FIT_ITER = 200;   // fits with fixed source profiles
const FINAL_TOL = 1e-6;   // threshold of the paper, applied to the largest change of a share

const reads = (v: number) => (v > 0 && Number.isFinite(v) ? v : 0);

/** counts: taxa × samples. Returns one row per sink: shares over sourceIdx, then the unknown; each row sums to 1.
 *  iterations: limit of the final EM run. coverage: samples with more reads are scaled down to this depth (no random
 *  subsampling), because very deep sinks turn small source differences into "signal"; 0 or Infinity = no limit.
 *  seed: has no effect, as no step is random; it is kept for callers that store it. */
export function feast(
  counts: number[][], sourceIdx: number[], sinkIdx: number[],
  o: { iterations?: number; seed?: number; coverage?: number } = {},
): number[][] {
  const iterations = Number.isFinite(o.iterations) ? Math.max(1, Math.floor(o.iterations!)) : 1000;
  const coverage = o.coverage === undefined ? 10000 : o.coverage > 0 ? o.coverage : Infinity;
  const N = counts.length;
  const total = (col: number) => { let t = 0; for (const row of counts) t += reads(row[col]); return t; };

  // sources with reads, sparse by taxon: entries start[j]..start[j + 1] hold source number and (scaled) reads
  const totals = sourceIdx.map(total);
  const live = sourceIdx.map((_, i) => i).filter(i => totals[i] > 0);
  const L = live.length;
  const depth = live.map(i => Math.min(totals[i], coverage));
  const start = new Int32Array(N + 1);
  for (let j = 0; j < N; j++) {
    start[j + 1] = start[j];
    for (const i of live) if (reads(counts[j][sourceIdx[i]]) > 0) start[j + 1]++;
  }
  const src = new Int32Array(start[N]), y = new Float64Array(start[N]);
  for (let j = 0, e = 0; j < N; j++) for (let k = 0; k < L; k++) {
    const v = reads(counts[j][sourceIdx[live[k]]]);
    if (v > 0) { src[e] = k; y[e++] = v * (depth[k] / totals[live[k]]); }
  }

  // work arrays, reused for every sink; the unknown is number L in alpha
  const x = new Float64Array(N), taxa = new Int32Array(N), inUnknown = new Uint8Array(N);
  const excess = new Float64Array(N);     // sink reads that start the unknown
  const h = new Float64Array(N);          // alpha of the unknown × its profile
  const s = new Float64Array(start[N]);   // source reads + sink reads assigned to them
  const alpha = new Float64Array(L + 1), coef = new Float64Array(L), got = new Float64Array(L + 1);

  /** EM for one sink with C reads in the first n of taxa. free: also update the source profiles. */
  const em = (n: number, C: number, S: number, free: boolean, tol: number, maxIter: number) => {
    for (let a = 0; a < n; a++) { const j = taxa[a]; h[j] = S > 0 ? alpha[L] * excess[j] / S : 0; }
    for (let k = 0; k < L; k++) coef[k] = alpha[k] / depth[k];
    s.set(y);
    for (let it = 0, change = Infinity; it < maxIter && change >= tol; it++) {
      got.fill(0);
      for (let a = 0; a < n; a++) {
        const j = taxa[a], end = start[j + 1];
        let b = h[j];
        for (let e = start[j]; e < end; e++) b += coef[src[e]] * s[e];
        if (!(b > 0)) continue;
        const w = x[j] / b;
        for (let e = start[j]; e < end; e++) {
          const r = coef[src[e]] * s[e] * w;
          got[src[e]] += r;
          if (free) s[e] = y[e] + r;
        }
        got[L] += h[j] * w;
        h[j] *= w / C;
      }
      change = 0;
      for (let k = 0; k <= L; k++) {
        change = Math.max(change, Math.abs(got[k] / C - alpha[k]));
        alpha[k] = got[k] / C;
        if (k < L) coef[k] = alpha[k] / (depth[k] + (free ? got[k] : 0));
      }
    }
  };

  return sinkIdx.map((sink, done) => {
    const reported = total(sink), C = Math.min(reported, coverage);
    const row = new Array<number>(sourceIdx.length + 1).fill(0);
    if (C > 0 && L > 0) {
      // first fit: the unknown has only the taxa that no source contains
      let n = 0, S = 0;
      for (let j = 0; j < N; j++) {
        const v = reads(counts[j][sink]) * (C / reported);
        if (!(v > 0)) continue;
        x[j] = v; taxa[n++] = j;
        inUnknown[j] = start[j] === start[j + 1] ? 1 : 0;
        excess[j] = inUnknown[j] ? v : 0;
        S += excess[j];
      }
      alpha.fill(Math.max(0, 1 - S / C) / L);
      alpha[L] = S / C;
      em(n, C, S, false, FIT_TOL, FIT_ITER);

      // add the taxa in significant excess, refit, repeat until the set is stable
      for (let round = 0; round < MAX_ROUNDS; round++) {
        let changed = false;
        S = 0;
        for (let a = 0; a < n; a++) {
          const j = taxa[a];
          let m = 0, v = 0;   // expected reads from the sources, and variance (Poisson: sink reads and source reads)
          for (let e = start[j]; e < start[j + 1]; e++) {
            const t = C * alpha[src[e]] / depth[src[e]];
            m += t * y[e]; v += t * t * y[e];
          }
          const d = x[j] - m, over = d > EXCESS_SE * Math.sqrt(m + v) ? 1 : 0;
          if (over !== inUnknown[j]) { inUnknown[j] = over; changed = true; }
          excess[j] = over ? d : 0;
          S += excess[j];
        }
        if (!changed) break;
        // restart from the last shares; a tenth is spread evenly so that every source can come back
        let known = 0;
        for (let k = 0; k < L; k++) known += alpha[k];
        const rest = Math.max(0, 1 - S / C);
        for (let k = 0; k < L; k++) alpha[k] = rest * (known > 0 ? 0.9 * alpha[k] / known + 0.1 / L : 1 / L);
        alpha[L] = S / C;
        em(n, C, S, false, FIT_TOL, FIT_ITER);
      }

      em(n, C, S, true, FINAL_TOL, iterations);
      let sum = 0;
      for (let k = 0; k <= L; k++) sum += alpha[k];
      if (sum > 0) live.forEach((i, k) => { row[i] = Math.min(1, alpha[k] / sum); });
      row[sourceIdx.length] = sum > 0 ? Math.min(1, alpha[L] / sum) : 1;   // sum is 0 or NaN only if the numbers overflow
    } else row[sourceIdx.length] = 1;
    reportProgress((done + 1) / sinkIdx.length);
    return row;
  });
}
