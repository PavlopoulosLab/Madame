// Sloan neutral community model (Sloan et al. 2006, Environ Microbiol 8:732), fitted as in Burns et al. 2016
// (ISME J 10:655): N = mean reads per sample, p = mean count / N (pooled relative abundance), freq = share
// of samples where the taxon is detected; freq ≈ pbeta(d, N·m·p, N·m·(1−p), lower.tail = FALSE) with d = 1/N is
// fitted by least squares for the migration rate m. R² = 1 − SSE/SST, 95% prediction band from Wilson score intervals
// (Hmisc::binconf on freq.pred × samples), and each taxon is above, within or below that band.
// Optional rarefaction draws each sample's reads from a multivariate hypergeometric (sequential univariate draws,
// numpy's HRUA sampler; Stadlober 1990), so its cost is O(taxa) per sample whatever the sequencing depth.
import { reportProgress, subProgress } from '../progress';
import { rhyper } from '../core/rarefy';
import { goldenMin, ibeta, mulberry32, zTwoSided } from '../stats/stats';
export { rhyper };

export type NeutralClass = 'above' | 'within' | 'below';
export interface NeutralTaxon { taxon: string; index: number; p: number; freq: number; pred: number; lwr: number; upr: number; cls: NeutralClass }
export interface NeutralFit {
  m: number;
  /** asymptotic standard error of m (as summary.nls); Burns reports a profile CI instead */
  mSE: number;
  Nm: number;
  /** no interior optimum in m ∈ [1e-8, 1e3]: SSE keeps falling towards that edge, so m is the search limit and not an
   *  estimate. 'high' (m → ∞) typically when nearly every taxon is in nearly every sample; 'low' (m → 0) when taxa are
   *  found far more rarely than their abundance predicts even with almost no immigration */
  boundary: 'low' | 'high' | null;
  /** mean reads per sample, detection limit 1/N, number of samples */
  N: number; d: number; nSamples: number;
  /** R² = 1 − SSE/SST; NaN when every taxon has the same occurrence (SST = 0) */
  rsq: number; rmse: number; sse: number;
  taxa: NeutralTaxon[];
  counts: Record<NeutralClass, number>;
  /** fitted curve and Wilson band on a log grid of p, for plotting */
  curve: { p: number; pred: number; lwr: number; upr: number }[];
}

const Z975 = 1.959963984540054; // qnorm(0.975)
const CLS_TOL = 1e-9;

/** P(X > d) for X ~ Beta(N·m·p, N·m·(1−p)): the expected occurrence frequency of a taxon of mean abundance p. */
export function neutralPred(p: number, N: number, m: number): number {
  const a = N * m * p, b = N * m * (1 - p), d = 1 / N;
  if (!(a > 0) || !(b > 0)) return p >= 1 ? 1 : 0;
  return 1 - ibeta(d, a, b);
}

/** Wilson score interval for x successes in n trials (x may be fractional), exactly as Hmisc::binconf. */
export function wilson(x: number, n: number, alpha = 0.05): [number, number] {
  const z = alpha === 0.05 ? Z975 : wilsonZ(alpha), z2 = z * z, p = x / n;
  const half = z * Math.sqrt((p * (1 - p) + z2 / 4 / n) / n), c = p + z2 / 2 / n, den = 1 + z2 / n;
  let lo = (c - half) / den, hi = (c + half) / den;
  if (x === 1) lo = -Math.log(1 - alpha) / n;
  if (x === n - 1) hi = 1 + Math.log(1 - alpha) / n;
  return [lo, hi];
}
function wilsonZ(alpha: number) { // bisection on the two-sided normal tail (only for non-default alpha)
  let lo = 0, hi = 10;
  for (let k = 0; k < 100; k++) { const mid = (lo + hi) / 2; if (zTwoSided(mid) > alpha) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/**
 * Fit the neutral model to counts (taxa × samples; columns = the samples to use). Taxa never observed are dropped,
 * as in their procedure. One parameter, so SSE(m) is scanned on a log grid and refined by a golden-section search in log m, which
 * reaches the same least-squares optimum as nlsLM (start m = 0.1) without depending on the start.
 */
export function neutralModel(counts: number[][], taxa: string[], alpha = 0.05): NeutralFit | null {
  const nS = counts[0]?.length ?? 0;
  if (nS < 2) return null;
  let tot = 0;
  for (const r of counts) for (const v of r) tot += v;
  const N = tot / nS, d = 1 / N;
  if (!(N > 0)) return null;
  const idx: number[] = [], p: number[] = [], freq: number[] = [];
  counts.forEach((r, i) => {
    let s = 0, k = 0;
    for (const v of r) { s += v; if (v > 0) k++; }
    if (s > 0 && k > 0) { idx.push(i); p.push(s / nS / N); freq.push(k / nS); }
  });
  const n = p.length;
  if (n < 3) return null;
  const sse = (m: number) => { let s = 0; for (let i = 0; i < n; i++) { const e = freq[i] - neutralPred(p[i], N, m); s += e * e; } return s; };
  // coarse scan of log10 m in [-8, 3]
  const G: number[] = [], F: number[] = [];
  for (let x = -8; x <= 3 + 1e-9; x += 0.25) { G.push(x); F.push(sse(10 ** x)); reportProgress(0.6 * G.length / 45); }
  let b = 0;
  for (let k = 1; k < F.length; k++) if (F[k] < F[b]) b = k;
  const [lx] = goldenMin((x) => sse(10 ** x), G[Math.max(0, b - 1)], G[Math.min(G.length - 1, b + 1)]);
  // m is resolved to ~1e-7 (relative): SSE is flat at the optimum and pbeta here is accurate to ~1e-13
  // a flat SSE reaching the edge of the scan (e.g. every taxon in every sample) is a boundary too, not a fitted m
  const m = 10 ** lx, edge = b === 0 || F[0] <= F[b] ? 'low' as const : b === G.length - 1 || F[F.length - 1] <= F[b] ? 'high' as const : null;
  reportProgress(0.9);
  const pred = p.map((q) => neutralPred(q, N, m));
  let S = 0, mf = 0, T = 0, J2 = 0;
  for (let i = 0; i < n; i++) { S += (freq[i] - pred[i]) ** 2; mf += freq[i]; }
  mf /= n;
  for (let i = 0; i < n; i++) T += (freq[i] - mf) ** 2;
  // asymptotic SE: sqrt(s² / Σ J²), J = ∂pred/∂m by central difference
  const h = m * 1e-5;
  for (let i = 0; i < n; i++) J2 += ((neutralPred(p[i], N, m + h) - neutralPred(p[i], N, m - h)) / (2 * h)) ** 2;
  const out: NeutralTaxon[] = idx.map((i, k) => {
    const [lwr, upr] = wilson(pred[k] * nS, nS, alpha);
    // tolerance so that floating-point ties (freq = 1 against an upper bound of 1 ± 1e-16) count as within
    return { taxon: taxa[i], index: i, p: p[k], freq: freq[k], pred: pred[k], lwr, upr, cls: freq[k] > upr + CLS_TOL ? 'above' : freq[k] < lwr - CLS_TOL ? 'below' : 'within' };
  });
  const cnt = { above: 0, within: 0, below: 0 };
  for (const t of out) cnt[t.cls]++;
  let pMin = Infinity;
  for (const q of p) if (q < pMin) pMin = q;
  const curve = Array.from({ length: 121 }, (_, k) => {
    const q = 10 ** (Math.log10(pMin) - 0.3 + (k / 120) * (0.3 - Math.log10(pMin)));
    const pr = neutralPred(Math.min(q, 1), N, m), [lwr, upr] = wilson(pr * nS, nS, alpha);
    return { p: Math.min(q, 1), pred: pr, lwr, upr };
  });
  reportProgress(1);
  return { m, mSE: Math.sqrt(S / (n - 1) / J2), Nm: N * m, boundary: edge, N, d, nSamples: nS, rsq: T > 1e-12 * n ? 1 - S / T : NaN, rmse: Math.sqrt(S / (n - 1)), sse: S, taxa: out, counts: cnt, curve };
}

export interface NeutralRun {
  fit: NeutralFit | null;
  /** rarefaction depth (smallest sample total), or null when not rarefied */
  depth: number | null;
  /** samples with no reads (after MADAME's taxon filters) */
  emptySamples: number;
  /** some counts were not integers and were rounded before rarefying */
  rounded: boolean;
  /** why there is no fit, in plain words */
  problem: string | null;
}

/** The card's task: optionally rarefy counts (taxa × the samples to use) to the smallest sample total, then fit. */
export function neutralRun(counts: number[][], taxa: string[], opts: { rarefy?: boolean; seed?: number; alpha?: number } = {}): NeutralRun {
  const nS = counts[0]?.length ?? 0;
  const tot = new Array(nS).fill(0);
  let rounded = false;
  for (const r of counts) for (let j = 0; j < nS; j++) { tot[j] += r[j]; if (!rounded && r[j] !== Math.round(r[j])) rounded = true; }
  const emptySamples = tot.filter((t) => !(t > 0)).length;
  const none = (problem: string): NeutralRun => ({ fit: null, depth: null, emptySamples, rounded, problem });
  if (nS < 2) return none('Needs at least two samples.');
  let X = counts, depth: number | null = null;
  if (opts.rarefy) {
    if (emptySamples) return none(`${emptySamples} of these samples ${emptySamples === 1 ? 'has' : 'have'} no reads after the taxon filters, so there is no depth to rarefy to. Use Counts, or loosen the filters.`);
    const R = rarefyTo(counts, opts.seed ?? 42);
    X = R.counts; depth = R.depth; rounded = R.rounded;
    if (depth < 1) return none('The smallest sample has less than one read after rounding, so it cannot be rarefied. Use Counts.');
  }
  const fit = subProgress(opts.rarefy ? 0.3 : 0, 1, () => neutralModel(X, taxa, opts.alpha));
  return { fit, depth, emptySamples, rounded, problem: fit ? null : 'Fewer than three taxa are detected in these samples.' };
}

/** Rarefy every sample (column) to the smallest column total, counts rounded to integers first. */
export function rarefyTo(counts: number[][], seed = 42): { counts: number[][]; depth: number; rounded: boolean } {
  const nT = counts.length, nS = counts[0]?.length ?? 0, rng = mulberry32(seed);
  let rounded = false, depth = Infinity;
  const C = counts.map((r) => r.map((v) => { const c = Math.max(0, Math.round(v)); if (c !== v) rounded = true; return c; }));
  const tot = new Array(nS).fill(0);
  for (const r of C) for (let j = 0; j < nS; j++) tot[j] += r[j];
  for (const t of tot) if (t < depth) depth = t;
  const out = C.map((r) => r.map(() => 0));
  if (!(depth >= 1)) return { counts: out, depth: Number.isFinite(depth) ? depth : 0, rounded };
  for (let j = 0; j < nS; j++) {
    // multivariate hypergeometric as a chain of univariate draws: taxon i gets x of the s reads still to draw
    let s = depth, R = tot[j];
    for (let i = 0; i < nT && s > 0; i++) {
      const c = C[i][j];
      if (!c) continue;
      const x = rhyper(c, R - c, s, rng);
      out[i][j] = x; s -= x; R -= c;
    }
    if (j % 16 === 0) reportProgress(0.3 * j / nS);
  }
  return { counts: out, depth, rounded };
}
