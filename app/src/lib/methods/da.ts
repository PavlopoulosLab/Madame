import { assertContrast, validateAlpha } from '../core/settings';
// Differential abundance: several methods + consensus (Robust Rank Aggregation and vote counting).
import type { Processed } from '../core/types';
import { clrColumn } from '../core/process';
import { bh, ibeta, mannWhitney, mean, median, mulberry32, quantile, randGamma, tTwoSided, welchT } from '../stats/stats';
import { reportProgress } from '../progress';

export interface MethodDef { id: string; name: string; short: string; desc: string; /** counts toward the consensus effect size (false for prevalence models, whose effect is a log-odds) */ inEffect?: boolean }

/** The validated two-group methods. */
export const TWO_GROUP_METHODS: MethodDef[] = [
  { id: 'clr_t', name: 'CLR + Welch t', short: 'CLR-t', desc: 'Centred log-ratio transform (pseudocount 0.5), Welch t-test. Effect: difference of mean CLR, in log2 units.' },
  { id: 'wilcox', name: 'Wilcoxon (rel. abundance)', short: 'Wilcoxon', desc: 'Mann–Whitney U on relative abundances (the LEfSe/metacoder default). Effect: log2 ratio of mean proportions.' },
  { id: 'aldex', name: 'ALDEx2-like', short: 'ALDEx', desc: 'ALDEx2 algorithm: 128 Monte-Carlo Dirichlet instances → log2 CLR → Welch t; expected BH-adjusted p (we.eBH) and diff.btw effect. Validated against ALDEx2 1.44.' },
  { id: 'linda', name: 'LinDA-like', short: 'LinDA', desc: 'LinDA algorithm: winsorised counts + 0.5 → log2 CLR → linear model; compositional bias removed by the mean-shift mode of the effects. Validated against MicrobiomeStat::linda.' },
];
export function twoGroupMethods(relative: boolean) {
  if (!relative) return TWO_GROUP_METHODS;
  return TWO_GROUP_METHODS.filter(m => ['clr_t','wilcox'].includes(m.id)).map(m =>
    m.id === 'clr_t' ? {...m, desc:'Welch test on CLR proportions with half the minimum positive proportion as pseudocount.'} : m);
}

// Require both methods when only two are compatible. A single model cannot establish agreement.
export const requiredVotes = (n: number) => Math.max(2, Math.ceil(n / 2));
export type MethodId = string;

/** Direction of a hit: the consensus call when methods can agree, or the model's own significant direction when a design
 * leaves a single method (a consensus of one does not exist, so `call` stays 'ns' there). */
export function hitDirection(row: DARow, methods: MethodDef[], alpha: number): 'up' | 'down' | 'ns' {
  if (methods.length !== 1) return row.call;
  const r = row.methods[methods[0].id];
  return r && r.q < alpha && r.effect !== 0 ? (r.effect > 0 ? 'up' : 'down') : 'ns';
}
/** What to call those hits on screen. */
export const hitName = (methods: MethodDef[]) => (methods.length === 1 ? methods[0].short : 'Consensus');

export interface MethodResult { effect: number; p: number; q: number }
export interface DARow {
  taxon: string;
  index: number;
  lineage: string[];
  meanA: number;
  meanB: number;
  prevalence: number;
  methods: Record<string, MethodResult>;
  nSig: number;
  consensusEffect: number;
  rra: number; // RRA rho (Bonferroni-corrected), smaller = more consistently top ranked
  rraQ: number;
  call: 'up' | 'down' | 'ns';
}

const LOG2 = Math.log(2);

export function runDA(p: Processed, idxA: number[], idxB: number[], alpha = 0.05, seed = 11): DARow[] {
  const nT = p.taxa.length;
  validateAlpha(alpha);
  assertContrast(idxA,idxB,p.samples.length);
  const pick = (row: number[], idx: number[]) => idx.map((j) => row[j]);
  const res: Record<string, MethodResult[]> = { clr_t: [], wilcox: [], aldex: [], linda: [] };

  // 1. CLR + Welch
  const clrT = p.clr.map((r) => welchT(pick(r, idxA), pick(r, idxB)));
  res.clr_t = clrT.map((t) => ({ effect: (t.effect ?? 0) / LOG2, p: t.p, q: 0 }));

  // 2. Wilcoxon on relative abundances (effect pseudocount = half the smallest non-zero proportion)
  let minNZ = Infinity;
  for (const r of p.rel) for (const v of r) if (v > 0 && v < minNZ) minNZ = v;
  if (!isFinite(minNZ)) minNZ = 1e-6;
  res.wilcox = p.rel.map((r) => {
    const a = pick(r, idxA), b = pick(r, idxB);
    const t = mannWhitney(a, b);
    return { effect: Math.log2((mean(b) + minNZ / 2) / (mean(a) + minNZ / 2)), p: t.p, q: 0 };
  });

  const defs = twoGroupMethods(p.isRelative);
  if (!p.isRelative) {
    // 3. ALDEx2-like, following ALDEx2 (aldex.clr / aldex.ttest / aldex.effect, denom = "all"):
    //    128 Dirichlet(counts + 0.5) instances per sample → log2 CLR → Welch t per instance;
    //    per-instance BH on both one-sided tails; we.ep / we.eBH = min over tails of the mean across instances;
    //    effect = diff.btw = median of random between-group differences pooled over all instances.
    const ald = aldexLike(p.counts, idxA, idxB, 128, seed);
    res.aldex = ald.map((x) => ({ effect: x.diffBtw, p: x.ep, q: x.eBH }));

    // 4. LinDA-like, following MicrobiomeStat::linda defaults: winsorise proportions at the 97th percentile,
    //    pseudocount 0.5, log2 CLR, OLS (pooled variance, df = n − 2), bias = mean-shift mode of √n·β (Gaussian kernel, nrd0 bandwidth).
    res.linda = lindaLike(p.counts, idxA, idxB);

  }
  for (const m of defs) {
    if (m.id === 'aldex') continue; // ALDEx2 reports its own expected BH (we.eBH)
    const q = bh(res[m.id].map((r) => r.p));
    res[m.id].forEach((r, i) => (r.q = q[i]));
  }

  return consensusRows(p, defs, res, alpha, p.rel.map((r) => mean(pick(r, idxA))), p.rel.map((r) => mean(pick(r, idxB))));
}

/** Vote + Robust Rank Aggregation over any set of methods (shared by two-group and design-formula analyses). */
/** Smallest method threshold supporting a directional vote. This is not a combined q-value. */
export function voteThreshold(row: Pick<DARow, 'methods' | 'consensusEffect'>, defs: MethodDef[]) {
  const sign = Math.sign(row.consensusEffect);
  if (!sign || !defs.length) return NaN;
  const values = defs.map(m => row.methods[m.id])
    .filter(r => r && Number.isFinite(r.q) && Math.sign(r.effect) === sign)
    .map(r => r.q).sort((a,b) => a-b);
  return values[requiredVotes(defs.length)-1] ?? NaN;
}

export function consensusRows(p: Processed, defs: MethodDef[], res: Record<string, MethodResult[]>, alpha: number, meanA: number[], meanB: number[]): DARow[] {
  const nT = p.taxa.length;
  const k = defs.length;
  const normRanks: number[][] = defs.map((m) => {
    const order = res[m.id].map((r, i) => [Number.isFinite(r.p) ? r.p : Infinity, i] as [number, number]).sort((a, b) => a[0] - b[0]);
    const rk = new Array(nT);
    order.forEach(([value, i], pos) => (rk[i] = Number.isFinite(value) ? (pos + 1) / nT : 1));
    return rk;
  });
  const rho = Array.from({ length: nT }, (_, i) => {
    const r = normRanks.map((x) => x[i]).sort((a, b) => a - b);
    let best = 1;
    r.forEach((x, j) => { best = Math.min(best, ibeta(x, j + 1, k - j)); });
    return Math.min(1, best * k);
  });
  const rraQ = bh(rho);
  return p.taxa.map((taxon, i) => {
    const methods = Object.fromEntries(defs.map((m) => [m.id, res[m.id][i]])) as Record<string, MethodResult>;
    const eff = defs.filter((m) => m.inEffect !== false).map((m) => methods[m.id].effect);
    const consensusEffect = median(eff);
    const nSig = defs.filter((m) => methods[m.id].q < alpha && Math.sign(methods[m.id].effect) === Math.sign(consensusEffect)).length;
    const call = consensusEffect !== 0 && k > 0 && nSig >= requiredVotes(k) ? (consensusEffect > 0 ? 'up' : 'down') : 'ns';
    return {
      taxon, index: i, lineage: p.lineage[i], meanA: meanA[i], meanB: meanB[i],
      prevalence: p.rel[i].filter((v) => v > 0).length / p.samples.length,
      methods, nSig, consensusEffect, rra: rho[i], rraQ: rraQ[i], call,
    };
  });
}

/** Per-node test across the whole taxonomy (for heat trees): Wilcoxon on summed proportions, log2 ratio of medians (metacoder style). */
export interface TreeNodeStat { id: string; name: string; depth: number; parent: string | null; meanAll: number; log2fc: number; q: number }

export function treeStats(p: Processed, idxA: number[], idxB: number[]): TreeNodeStat[] {
  assertContrast(idxA,idxB,p.samples.length);
  const nodes = new Map<string, { name: string; depth: number; parent: string | null; row: number[] }>();
  p.lineage.forEach((path, i) => {
    for (let d = 0; d < path.length; d++) {
      const id = path.slice(0, d + 1).join('|');
      if (!nodes.has(id)) nodes.set(id, { name: path[d], depth: d, parent: d ? path.slice(0, d).join('|') : null, row: new Array(p.samples.length).fill(0) });
      const n = nodes.get(id)!;
      p.rel[i].forEach((v, j) => (n.row[j] += v));
    }
  });
  const arr = [...nodes.entries()];
  const pv = arr.map(([, n]) => mannWhitney(idxA.map((j) => n.row[j]), idxB.map((j) => n.row[j])).p);
  const q = bh(pv);
  return arr.map(([id, n], k) => {
    const a = idxA.map((j) => n.row[j]), b = idxB.map((j) => n.row[j]);
    const eps = 1e-5;
    return { id, name: n.name, depth: n.depth, parent: n.parent, meanAll: mean(n.row), log2fc: Math.log2((median(b) + eps) / (median(a) + eps)), q: q[k] };
  });
}


// ---------- ALDEx2-like ----------
export function aldexLike(counts: number[][], idxA: number[], idxB: number[], MC = 128, seed = 11) {
  const nT = counts.length;
  const rng = mulberry32(seed);
  const all = [...idxA, ...idxB], n = all.length, nA = idxA.length, nB = idxB.length;
  // clr[k][m*nT + i]: k-th sample of `all` (group A first), instance m, feature i (log2 CLR over all features)
  const clr = all.map((j, k) => {
    reportProgress((0.5 * k) / n);
    const inst = new Float64Array(MC * nT);
    for (let m = 0; m < MC; m++) {
      const g = inst.subarray(m * nT, (m + 1) * nT);
      let tot = 0;
      for (let i = 0; i < nT; i++) { g[i] = randGamma(counts[i][j] + 0.5, rng); tot += g[i]; }
      let s = 0;
      for (let i = 0; i < nT; i++) { g[i] = Math.log2(g[i] / tot); s += g[i]; }
      const mu = s / nT;
      for (let i = 0; i < nT; i++) g[i] -= mu;
    }
    return inst;
  });
  const sumG = new Float64Array(nT), sumL = new Float64Array(nT), sumBG = new Float64Array(nT), sumBL = new Float64Array(nT);
  const meanA = new Float64Array(nT), meanB = new Float64Array(nT), ssA = new Float64Array(nT), ssB = new Float64Array(nT);
  for (let m = 0; m < MC; m++) {
    reportProgress(0.5 + (0.5 * m) / MC);
    // samples outside, features inside: one pass over each sample's instance for the means and one for the variances
    const o = m * nT;
    for (const a of [meanA, meanB, ssA, ssB]) a.fill(0);
    clr.forEach((g, k) => { const s = k < nA ? meanA : meanB; for (let i = 0; i < nT; i++) s[i] += g[o + i]; });
    for (let i = 0; i < nT; i++) { meanA[i] /= nA; meanB[i] /= nB; }
    clr.forEach((g, k) => {
      const s = k < nA ? ssA : ssB, mu = k < nA ? meanA : meanB;
      for (let i = 0; i < nT; i++) { const d = g[o + i] - mu[i]; s[i] += d * d; }
    });
    const pg = new Array(nT), pl = new Array(nT);
    for (let i = 0; i < nT; i++) {
      const va = ssA[i] / (nA - 1), vb = ssB[i] / (nB - 1);
      const se2 = va / nA + vb / nB;
      let lower = 0.5; // one-sided P(T <= t)
      if (se2 > 0) {
        const t = (meanB[i] - meanA[i]) / Math.sqrt(se2);
        const df = se2 ** 2 / ((va / nA) ** 2 / (nA - 1) + (vb / nB) ** 2 / (nB - 1));
        const two = tTwoSided(t, df);
        lower = t < 0 ? two / 2 : 1 - two / 2;
      }
      pg[i] = 2 * lower; pl[i] = 2 * (1 - lower);
      sumG[i] += Math.min(1, pg[i]); sumL[i] += Math.min(1, pl[i]);
    }
    const bg = bh(pg), bl = bh(pl);
    for (let i = 0; i < nT; i++) { sumBG[i] += bg[i]; sumBL[i] += bl[i]; }
  }
  // diff.btw: random draws (without replacement) from each group's pooled instance values
  const size = Math.min(nA * MC, nB * MC, 10000);
  const draw = (pool: Float64Array) => { for (let k = 0; k < size; k++) { const r = k + Math.floor(rng() * (pool.length - k)); const t = pool[k]; pool[k] = pool[r]; pool[r] = t; } };
  // pools are filled for a block of features at a time, so each pass over the instances serves all of them
  const BLOCK = 32;
  const poolA = Array.from({ length: BLOCK }, () => new Float64Array(nA * MC)), poolB = Array.from({ length: BLOCK }, () => new Float64Array(nB * MC));
  const diff = new Float64Array(size);
  return counts.map((_, i) => {
    const b = i % BLOCK;
    if (!b) clr.forEach((g, k) => {
      const pools = k < nA ? poolA : poolB, at = (k < nA ? k : k - nA) * MC, w = Math.min(BLOCK, nT - i);
      for (let m = 0; m < MC; m++) for (let x = 0; x < w; x++) pools[x][at + m] = g[m * nT + i + x];
    });
    const a = poolA[b], c = poolB[b];
    draw(a); draw(c);
    for (let k = 0; k < size; k++) diff[k] = c[k] - a[k];
    diff.sort();
    const pos = (size - 1) / 2, lo = diff[Math.floor(pos)], hi = diff[Math.ceil(pos)];
    return { ep: Math.min(sumG[i], sumL[i]) / MC, eBH: Math.min(sumBG[i], sumBL[i]) / MC, diffBtw: lo + (hi - lo) * (pos - Math.floor(pos)) };
  });
}

// ---------- LinDA-like ----------
function bwNrd0(x: number[]) {
  const n = x.length;
  const sd = Math.sqrt(x.reduce((s, v) => s + (v - mean(x)) ** 2, 0) / (n - 1));
  let lo = Math.min(sd, (quantile(x, 0.75) - quantile(x, 0.25)) / 1.34);
  if (!(lo > 0)) lo = sd || Math.abs(x[0]) || 1;
  return 0.9 * lo * n ** -0.2;
}
/** modeest::mlv(method = "meanshift"): Gaussian kernel, nrd0 bandwidth, started at the shorth. */
export function meanShiftMode(x: number[]) {
  const n = x.length;
  const y = [...x].sort((a, b) => a - b);
  const k = Math.ceil(n / 2) - 1;
  let best = Infinity, bi = 0;
  for (let i = 0; i + k < n; i++) if (y[i + k] - y[i] < best) { best = y[i + k] - y[i]; bi = i; }
  let par = mean(y.slice(bi, bi + k + 1));
  const bw = bwNrd0(x);
  for (let it = 0; it < 1000; it++) {
    let num = 0, den = 0;
    for (const v of x) { const z = (v - par) / bw; const w = Math.exp(-0.5 * z * z); num += v * w; den += w; }
    const M = num / den;
    if (Math.abs(M / par - 1) < Math.sqrt(2.220446e-16)) { par = M; break; }
    par = M;
  }
  return par;
}
export function lindaLike(counts: number[][], idxA: number[], idxB: number[]): { effect: number; p: number; q: number }[] {
  const all = [...idxA, ...idxB];
  const nT = counts.length, n = all.length;
  const N = all.map((j) => counts.reduce((s, r) => s + r[j], 0));
  // winsorise each feature's proportions at its 97th percentile, back to counts
  const Y = counts.map((r) => {
    const P = all.map((j, k) => r[j] / N[k]);
    const cut = quantile(P, 0.97);
    return P.map((v, k) => Math.round(Math.min(v, cut) * N[k]));
  });
  const anyZero = Y.some((r) => r.some((v) => v === 0));
  const logY = Y.map((r) => r.map((v) => Math.log2(v + (anyZero ? 0.5 : 0))));
  const colMean = all.map((_, k) => logY.reduce((s, r) => s + r[k], 0) / nT);
  const W = logY.map((r) => r.map((v, k) => v - colMean[k]));
  const nA = idxA.length, nB = idxB.length;
  const fits = W.map((r) => {
    const a = r.slice(0, nA), b = r.slice(nA);
    const ma = mean(a), mb = mean(b);
    const ss = a.reduce((s, v) => s + (v - ma) ** 2, 0) + b.reduce((s, v) => s + (v - mb) ** 2, 0);
    const sigma = Math.sqrt(ss / (n - 2));
    return { beta: mb - ma, se: sigma * Math.sqrt(1 / nA + 1 / nB) };
  });
  const bias = meanShiftMode(fits.map((f) => Math.sqrt(n) * f.beta)) / Math.sqrt(n);
  const df = n - 2;
  return fits.map((f) => {
    const lfc = f.beta - bias;
    const stat = f.se > 0 ? lfc / f.se : 0;
    return { effect: lfc, p: f.se > 0 ? tTwoSided(stat, df) : 1, q: 0 };
  });
}
