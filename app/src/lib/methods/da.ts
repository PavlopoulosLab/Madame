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

/** Methods that find a change at the FDR threshold, by the direction that their test supports. */
export interface Votes { up: number; down: number }

/**
 * The agreement rule, for n methods and a taxon with votes u (more in B) and d (less in B):
 *   called up   when u ≥ max(2, ⌈n/2⌉), u > d and the median effect is above 0;
 *   called down when d ≥ max(2, ⌈n/2⌉), d > u and the median effect is below 0;
 *   not called otherwise.
 * The votes say whether the methods agree; the median effect says how large the change is and must not contradict them.
 * A method without an estimate (undefined test) has no vote but still counts in n.
 */
export function consensusCall({ up, down }: Votes, medianEffect: number, need: number): 'up' | 'down' | 'ns' {
  if (up >= need && up > down && medianEffect > 0) return 'up';
  if (down >= need && down > up && medianEffect < 0) return 'down';
  return 'ns';
}
const votesAt = (methods: Record<string, MethodResult>, defs: MethodDef[], pass: (q: number) => boolean): Votes => {
  const votes = { up: 0, down: 0 };
  for (const m of defs) {
    const r = methods[m.id];
    const way = r && Number.isFinite(r.q) && pass(r.q) ? direction(r) : 0;
    if (way) votes[way > 0 ? 'up' : 'down']++;
  }
  return votes;
};
/** Enough methods find the taxon, but in different directions or against the median effect. */
export const disputed = (row: DARow, methods: MethodDef[]) => methods.length > 1 && row.call === 'ns' && row.votes.up + row.votes.down >= requiredVotes(methods.length);
/** "3/4", or "2↑ 1↓ of 4" when methods find opposite changes */
export const voteText = (row: DARow, n: number) => (row.votes.up && row.votes.down ? `${row.votes.up}↑ ${row.votes.down}↓ of ${n}` : `${row.nSig}/${n}`);

/** Direction of a hit: the consensus call when methods can agree, or the model's own significant direction when a design
 * leaves a single method (a consensus of one does not exist, so `call` stays 'ns' there). */
export function hitDirection(row: DARow, methods: MethodDef[], alpha: number): 'up' | 'down' | 'ns' {
  if (methods.length !== 1) return row.call;
  const r = row.methods[methods[0].id];
  const way = r && r.q < alpha ? direction(r) : 0;
  return way > 0 ? 'up' : way < 0 ? 'down' : 'ns';
}
/** What to call those hits on screen. */
export const hitName = (methods: MethodDef[]) => (methods.length === 1 ? methods[0].short : 'Consensus');

export interface MethodResult { effect: number; p: number; q: number;
  /** which way the test itself points (1 up, -1 down), where that is not the sign of the reported effect: Wilcoxon compares ranks
   * and reports a ratio of means, ALDEx2 tests means and reports a median difference */
  toward?: number }
/** The direction that the test of a method supports. */
export const direction = (r: MethodResult) => r.toward ?? Math.sign(r.effect);
export interface DARow {
  taxon: string;
  index: number;
  lineage: string[];
  meanA: number;
  meanB: number;
  prevalence: number;
  methods: Record<string, MethodResult>;
  votes: Votes;
  /** votes for the direction that most methods find */
  nSig: number;
  /** median effect over the methods; a summary of size, not a test */
  consensusEffect: number;
  rra: number; // RRA rho (Bonferroni-corrected), smaller = more consistently top ranked
  rraQ: number;
  call: 'up' | 'down' | 'ns';
}

const LOG2 = Math.log(2);

/** `test` on the taxa that have a read in at least one of the samples `idx`. The prevalence filter looks at the whole study, so a taxon
 * of another group can be in the table with nothing but zeros here. Its CLR value only follows the sequencing depth, which the
 * CLR test and LinDA would report as a difference. Such rows get no estimate and count in no correction, as ALDEx2 removes them. */
export function testFound(p: Processed, idx: number[], defs: MethodDef[], test: (found: Processed) => DARow[], among = p.samples.map((_, j) => j)): DARow[] {
  const at = p.rel.flatMap((r, i) => (idx.some((j) => r[j] > 0) ? [i] : []));
  if (at.length === p.taxa.length) return test(p);
  const of = <T>(rows: T[]) => at.map((i) => rows[i]);
  // the CLR of the table without these rows
  const clr = of(p.clr), mid = p.samples.map((_, j) => mean(clr.map((r) => r[j])));
  const rows = test({ ...p, taxa: of(p.taxa), lineage: of(p.lineage), counts: of(p.counts), rel: of(p.rel), clr: clr.map((r) => r.map((v, j) => v - mid[j])) });
  const out = p.taxa.map((taxon, index): DARow => ({
    taxon, index, lineage: p.lineage[index], meanA: 0, meanB: 0, prevalence: among.filter((j) => p.rel[index][j] > 0).length / among.length,
    methods: Object.fromEntries(defs.map((m) => [m.id, { effect: 0, p: NaN, q: NaN }])), votes: { up: 0, down: 0 }, nSig: 0, consensusEffect: 0, rra: 1, rraQ: 1, call: 'ns',
  }));
  rows.forEach((r, k) => { out[at[k]] = { ...r, index: at[k] }; });
  return out;
}

export function runDA(p: Processed, idxA: number[], idxB: number[], alpha = 0.05, seed = 11): DARow[] {
  validateAlpha(alpha);
  assertContrast(idxA,idxB,p.samples.length);
  return testFound(p, [...idxA, ...idxB], twoGroupMethods(p.isRelative), (found) => compareTwo(found, idxA, idxB, alpha, seed));
}

function compareTwo(p: Processed, idxA: number[], idxB: number[], alpha: number, seed: number): DARow[] {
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
    return { effect: Math.log2((mean(b) + minNZ / 2) / (mean(a) + minNZ / 2)), p: t.p, q: 0, toward: t.p < 1 ? Math.sign(t.effect! - 0.5) : 0 };
  });

  const defs = twoGroupMethods(p.isRelative);
  if (!p.isRelative) {
    // 3. ALDEx2-like, following ALDEx2 (aldex.clr / aldex.ttest / aldex.effect, denom = "all"):
    //    128 Dirichlet(counts + 0.5) instances per sample → log2 CLR → Welch t per instance;
    //    per-instance BH on both one-sided tails; we.ep / we.eBH = min over tails of the mean across instances;
    //    effect = diff.btw = median of random between-group differences pooled over all instances.
    const ald = aldexLike(p.counts, idxA, idxB, 128, seed);
    res.aldex = ald.map((x) => ({ effect: x.diffBtw, p: x.ep, q: x.eBH, toward: x.toward }));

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
/** Smallest per-method FDR at which the agreement rule calls the taxon (NaN when none does). This is not a combined q-value.
 * An opposing vote that joins below alpha cancels a call, so for a taxon that is not called at alpha only cut-offs from alpha on count:
 * the value is below alpha exactly when the taxon is called. */
export function voteThreshold(row: Pick<DARow, 'methods' | 'consensusEffect' | 'call'>, defs: MethodDef[], alpha: number) {
  const need = requiredVotes(defs.length);
  const values = defs.map((m) => row.methods[m.id]?.q).filter(Number.isFinite).sort((a, b) => a - b);
  return values.find((t) => (row.call !== 'ns' || t >= alpha) && consensusCall(votesAt(row.methods, defs, (q) => q <= t), row.consensusEffect, need) !== 'ns') ?? NaN;
}

export function consensusRows(p: Processed, defs: MethodDef[], res: Record<string, MethodResult[]>, alpha: number, meanA: number[], meanB: number[]): DARow[] {
  const nT = p.taxa.length;
  const k = defs.length;
  const normRanks: number[][] = defs.map((m) => {
    const order = res[m.id].map((r, i) => [Number.isFinite(r.p) ? r.p : Infinity, i] as [number, number]).sort((a, b) => a[0] - b[0]);
    // Normalised rank = share of taxa with a p-value as small or smaller. Taxa with equal p-values share the largest rank of
    // their tie, so the score does not depend on the order of the table; a taxon without a p-value ranks last.
    const rk: number[] = new Array(nT);
    for (let from = 0, to = 0; from < nT; from = to) {
      while (to < nT && order[to][0] === order[from][0]) to++;
      for (let k = from; k < to; k++) rk[order[k][1]] = Number.isFinite(order[k][0]) ? to / nT : 1;
    }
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
    const votes = votesAt(methods, defs, (q) => q < alpha);
    const call = consensusCall(votes, consensusEffect, requiredVotes(k));
    return {
      taxon, index: i, lineage: p.lineage[i], meanA: meanA[i], meanB: meanB[i],
      prevalence: p.rel[i].filter((v) => v > 0).length / p.samples.length,
      methods, votes, nSig: Math.max(votes.up, votes.down), consensusEffect, rra: rho[i], rraQ: rraQ[i], call,
    };
  });
}

/** Per-node test across the whole taxonomy (for heat trees): Wilcoxon on summed proportions, log2 ratio of medians (metacoder style). */
export interface TreeNodeStat { id: string; name: string; depth: number; parent: string | null; meanAll: number; log2fc: number; q: number;
  /** where the clade is higher: 1 in B, -1 in A. The ranks decide when the medians are equal, such as 0 and 0 for a taxon in fewer than half of the samples */ side: number }

export function treeStats(p: Processed, idxA: number[], idxB: number[]): TreeNodeStat[] {
  assertContrast(idxA,idxB,p.samples.length);
  const nodes = new Map<string, { name: string; depth: number; parent: string | null; row: number[] }>();
  p.lineage.forEach((path, i) => {
    for (let d = 0; d < path.length; d++) {
      const id = path.slice(0, d + 1).join('|');
      if (!nodes.has(id)) nodes.set(id, { name: d === path.length - 1 ? p.taxa[i] : path[d], depth: d, parent: d ? path.slice(0, d).join('|') : null, row: new Array(p.samples.length).fill(0) });
      const n = nodes.get(id)!;
      p.rel[i].forEach((v, j) => (n.row[j] += v));
    }
  });
  const arr = [...nodes.entries()];
  // sums of proportions carry rounding noise (a kingdom with every read is 1 or 0.9999999999999999), which must not be ranked
  const tidy = (v: number) => Math.round(v * 1e12);
  const tests = arr.map(([, n]) => mannWhitney(idxA.map((j) => tidy(n.row[j])), idxB.map((j) => tidy(n.row[j]))));
  const q = bh(tests.map((t) => t.p));
  return arr.map(([id, n], k) => {
    const a = idxA.map((j) => n.row[j]), b = idxB.map((j) => n.row[j]);
    const eps = 1e-5;
    const log2fc = Math.log2((median(b) + eps) / (median(a) + eps));
    return { id, name: n.name, depth: n.depth, parent: n.parent, meanAll: mean(n.row), log2fc, q: q[k], side: Math.sign(log2fc) || (tests[k].p < 1 ? Math.sign(tests[k].effect! - 0.5) : 0) };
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
    return { ep: Math.min(sumG[i], sumL[i]) / MC, eBH: Math.min(sumBG[i], sumBL[i]) / MC, toward: Math.sign(sumBG[i] - sumBL[i]) || Math.sign(sumG[i] - sumL[i]), diffBtw: lo + (hi - lo) * (pos - Math.floor(pos)) };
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
