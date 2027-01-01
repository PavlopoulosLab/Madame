// Safeguards for very large tables (e.g. > 20,000 features × 1,000 samples = 20 million cells). Everything runs in
// the browser, so the table is reduced before loading: features seen in only one sample are dropped (they carry no
// information for comparisons and most are sequencing noise), then the most abundant features (mean relative
// abundance) are kept up to a cap. The other features are removed, not pooled: a pooled row would enter diversity,
// distances and DA as one huge fake taxon. Depths therefore shrink; the dataset note records by how much.
import type { Dataset } from './types';

export const LARGE_CELLS = 20_000 * 1_000;
export const HEAVY_CELLS = 5_000_000;
export const MAX_FEATURES = 20_000;
/** Largest table that is read at all (features × samples), checked before memory is reserved for it: a sparse BIOM file
 *  of a few hundred KB can describe a table of a billion cells. */
export const MAX_CELLS = 100_000_000;

export class TableTooLargeError extends Error {}
export function assertCells(features: number, samples: number, max = MAX_CELLS): void {
  if (features * samples <= max) return;
  throw new TableTooLargeError(`This table has ${features.toLocaleString('en-US')} features × ${samples.toLocaleString('en-US')} samples; the limit is ${(max / 1e6).toLocaleString('en-US')} million cells. Remove rare features or split the table, then load it again.`);
}

export const cellsOf = (ds: Dataset) => ds.features.length * ds.samples.length;

export function reduceLarge(ds: Dataset, maxFeatures = MAX_FEATURES, minSamples = 2): { ds: Dataset; dropped: number } {
  const nS = ds.samples.length;
  minSamples = Math.min(minSamples, nS); // every feature of a single sample is seen in one sample only
  const tot = Array.from({ length: nS }, (_, j) => ds.counts.reduce((s, r) => s + (r[j] || 0), 0) || 1);
  const score = ds.counts.map((r) => { let prev = 0, m = 0; for (let j = 0; j < nS; j++) { if (r[j] > 0) prev++; m += r[j] / tot[j]; } return { prev, m: m / nS }; });
  const order = ds.features.map((_, i) => i).filter((i) => score[i].prev >= minSamples).sort((a, b) => score[b].m - score[a].m);
  const keep = new Set(order.slice(0, maxFeatures));
  if (keep.size === ds.features.length) return { ds, dropped: 0 };
  // share of each sample's reads that the removed features held
  const lost = new Array(nS).fill(0);
  ds.counts.forEach((r, i) => { if (!keep.has(i)) for (let j = 0; j < nS; j++) lost[j] += r[j] || 0; });
  const loadShare = Object.fromEntries(ds.samples.map((s, j) => [s, 1 - lost[j] / tot[j]]));
  const share = lost.map((v, j) => v / tot[j]).sort((a, b) => a - b);
  const medShare = nS ? (nS % 2 ? share[(nS - 1) / 2] : (share[nS / 2 - 1] + share[nS / 2]) / 2) : 0;
  const idx = [...keep].sort((a, b) => a - b);
  const features = idx.map((i) => ds.features[i]);
  const counts = idx.map((i) => ds.counts[i]);
  const taxonomy: Record<string, string[]> = Object.create(null);
  features.forEach((f) => { if (ds.taxonomy[f]) taxonomy[f] = ds.taxonomy[f]; });
  const dropped = ds.features.length - idx.length;
  const sequences = ds.sequences ? Object.fromEntries(features.filter((f) => ds.sequences![f]).map((f) => [f, ds.sequences![f]])) : undefined;
  // the breadth of coverage is a table in the order of the features
  const coverage = ds.coverage?.breadth ? { ...ds.coverage, breadth: idx.map((i) => ds.coverage!.breadth![i]) } : ds.coverage;
  const pct = medShare * 100;
  return {
    ds: { ...ds, features, counts, taxonomy, sequences, coverage, loadShare, notes: [...ds.notes, `Large table reduced in the browser: ${dropped.toLocaleString('en')} of ${ds.features.length.toLocaleString('en')} features (seen in fewer than ${minSamples} ${minSamples === 1 ? 'sample' : 'samples'}, or beyond the ${maxFeatures.toLocaleString('en')} most abundant) were removed; they held a median of ${pct < 0.1 && pct > 0 ? '< 0.1' : pct.toFixed(1)}% of the reads per sample.`] },
    dropped,
  };
}
