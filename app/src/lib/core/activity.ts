// Microbial activity from paired DNA and RNA profiles of the same samples (metatranscriptomics, or 16S rRNA vs rDNA).
//   ratio = log2( (RNA share + ε) / (DNA share + ε) ) per feature and sample, with shares normalised per sample and
//   ε = half the smallest non-zero share. Ratios are only reported where the feature was detected in the DNA
//   (Franzosa et al. 2014 PNAS; Abu-Ali et al. 2018 Nat Microbiol). A high RNA/DNA ratio means more transcription per
//   gene copy, not necessarily higher growth (Blazewicz et al. 2013 ISME J).
import { bh, mannWhitney } from '../stats/stats';
import type { Dataset } from './types';

/** `rnaTotals`: per-sample reads of the whole RNA table, including features not in the DNA table, so that RNA shares
 *  are normalised like DNA shares (over every feature), not only over the matched ones. */
export interface ActivityData { source: string; samples: string[]; features: string[]; counts: number[][]; rnaTotals?: number[] }

const shares = (counts: number[][], nS: number, totals?: number[]) => {
  const tot = Array.from({ length: nS }, (_, j) => totals?.[j] || counts.reduce((s, r) => s + (r[j] || 0), 0) || 1);
  return counts.map((r) => r.map((v, j) => (v || 0) / tot[j]));
};

/** Match an RNA table to the DNA table: shared samples and features. */
export function matchActivity(dna: Dataset, rna: Dataset): ActivityData & { nSamples: number; nFeatures: number } {
  const rS = new Map(rna.samples.map((s, j) => [s, j]));
  const samples = dna.samples.filter((s) => rS.has(s));
  const fIdx = new Map(rna.features.map((f, i) => [f, i]));
  const features = dna.features.filter((f) => fIdx.has(f));
  const sIdx = samples.map((s) => rS.get(s)!);
  const counts = features.map((f) => sIdx.map((j) => rna.counts[fIdx.get(f)!][j]));
  const rnaTotals = sIdx.map((j) => rna.counts.reduce((s, r) => s + (r[j] || 0), 0));
  return { source: rna.name, samples, features, counts, rnaTotals, nSamples: samples.length, nFeatures: features.length };
}

/** log2 RNA/DNA per feature (rows) × sample (columns of `samples`); NaN where the feature is absent from the DNA. */
export function activityRatios(dna: Dataset, act: ActivityData, samples: string[], features: string[]) {
  const dSi = new Map(dna.samples.map((s, j) => [s, j])), aSi = new Map(act.samples.map((s, j) => [s, j]));
  const dS = samples.map((s) => dSi.get(s) ?? -1), rS = samples.map((s) => aSi.get(s) ?? -1);
  const okS = samples.map((_, k) => dS[k] >= 0 && rS[k] >= 0);
  const dnaSh = shares(dna.counts, dna.samples.length), rnaSh = shares(act.counts, act.samples.length, act.rnaTotals);
  const dI = new Map(dna.features.map((f, i) => [f, i])), rI = new Map(act.features.map((f, i) => [f, i]));
  let minNZ = Infinity;
  for (const r of [...dnaSh, ...rnaSh]) for (const v of r) if (v > 0 && v < minNZ) minNZ = v;
  const eps = Number.isFinite(minNZ) ? minNZ / 2 : 1e-9;
  return features.map((f) => samples.map((_, k) => {
    const i = dI.get(f), r = rI.get(f);
    if (!okS[k] || i === undefined) return NaN;
    const d = dnaSh[i][dS[k]];
    if (!(d > 0)) return NaN;
    const x = r === undefined ? 0 : rnaSh[r][rS[k]];
    return Math.log2((x + eps) / (d + eps));
  }));
}

/** Compare RNA/DNA ratios between two groups of samples (Wilcoxon, BH). */
export function activityTest(ratios: number[][], idxA: number[], idxB: number[]) {
  const med = (v: number[]) => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
  const rows = ratios.map((r) => {
    const a = idxA.map((j) => r[j]).filter(Number.isFinite), b = idxB.map((j) => r[j]).filter(Number.isFinite);
    return { medAll: med(r), medA: med(a), medB: med(b), n: r.filter(Number.isFinite).length, p: a.length > 1 && b.length > 1 ? mannWhitney(a, b).p : NaN };
  });
  const q = bh(rows.map((x) => (Number.isFinite(x.p) ? x.p : 1)));
  return rows.map((x, i) => ({ ...x, q: Number.isFinite(x.p) ? q[i] : NaN }));
}
