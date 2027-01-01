// Sample subsetting by metadata rules and manual exclusions, applied before any filtering or normalisation,
// so prevalence filters, CLR, diversity and all tests are computed on the subset only.
import type { Dataset, SampleFilter, Settings } from './types';
import { viralFilterDrops } from './virome';
import { applyCoverage } from './coverage';
import { magFilterDrops } from './mags';
import { applyMarker, describeMarker } from './marker';
import { applyAbsolute, describeAbsolute } from './absolute';
import { columnTotals } from './process';

export function sampleMatches(ds: Dataset, sample: string, f: SampleFilter): boolean {
  const v = ds.metadata[sample]?.[f.field] ?? '';
  if (f.kind === 'range') {
    if (v.trim() === '' || isNaN(Number(v))) return !!f.keepMissing;
    const x = Number(v);
    return (f.min === undefined || f.min === null || x >= f.min) && (f.max === undefined || f.max === null || x <= f.max);
  }
  return f.values.includes(v);
}

/** Samples kept by all rules and not excluded by hand. */
export function keptSamples(ds: Dataset, st: Pick<Settings, 'filters' | 'excluded'>): string[] {
  const ex = new Set(st.excluded ?? []);
  return ds.samples.filter((s) => !ex.has(s) && (st.filters ?? []).every((f) => sampleMatches(ds, s, f)));
}

/** Filters by name after the metadata were changed: a value that was renamed is kept under its new name. A value merged into another one follows the rule of that one. */
export function renamedFilters(filters: SampleFilter[], before: Dataset, after: Dataset): SampleFilter[] {
  const next = filters.map((f) => {
    if (f.kind === 'range') return f;
    const old = (s: string) => before.metadata[s]?.[f.field] ?? '', now = (s: string) => after.metadata[s]?.[f.field] ?? '';
    const was = new Set(before.samples.map(old)), is = new Set(after.samples.map(now));
    if (f.values.every((v) => is.has(v) || !was.has(v))) return f;
    return { ...f, values: [...new Set(f.values.flatMap((v) => is.has(v) ? [v] : before.samples.filter((s) => old(s) === v).map(now).filter((w) => !was.has(w) || f.values.includes(w))))] };
  });
  return next.some((f, i) => f !== filters[i]) ? next : filters;
}

/** What part of the load the features that are left hold (`left`: their reads per sample). Genomes of low quality keep their part. Contaminants
 *  (`foreign`) have none in a load that was measured in the sample, but reads per spike-in read count them. */
function loadShare(ds: Dataset, samples: string[], left: number[], idx: number[], foreign: string[]): Record<string, number> {
  const out = new Set(foreign), all = columnTotals(ds.counts.filter((_, i) => !out.has(ds.features[i])), ds.samples.length);
  return Object.fromEntries(samples.map((s, k) => [s, all[idx[k]] > 0 ? left[k] / all[idx[k]] * (ds.loadShare?.[s] ?? 1) : 1]));
}

/** A view of the dataset restricted to the kept samples (same object when nothing is filtered). */
export function subsetDataset(ds0: Dataset, st: Pick<Settings, 'filters' | 'excluded' | 'removedFeatures' | 'viralFilter' | 'minBreadth' | 'lengthNorm' | 'magQuality' | 'marker' | 'absolute'>): Dataset {
  // read-mapping detection threshold, length normalisation and marker-gene filters act on the counts before anything else
  const spikes = st.absolute?.method === 'spike' ? st.absolute.spike : undefined;
  const ds = applyAbsolute(applyMarker(applyCoverage(ds0, st.minBreadth, st.lengthNorm), st.marker, spikes), st.absolute);
  const viral = new Set([...viralFilterDrops(ds, st.viralFilter), ...magFilterDrops(ds, st.magQuality)]);
  if (!(st.filters?.length || st.excluded?.length || st.removedFeatures?.length || viral.size)) return ds;
  const keep = keptSamples(ds, st);
  const kept = new Set(keep);
  const idx = ds.samples.flatMap((s, j) => kept.has(s) ? [j] : []);
  const drop = new Set([...(st.removedFeatures ?? []), ...viral]);
  const fkeep = ds.features.map((f, i) => [f, i] as const).filter(([f]) => !drop.has(f));
  const counts = fkeep.map(([, i]) => idx.map((j) => ds.counts[i][j]));
  return {
    ...ds,
    ...(ds.sampleLoad && drop.size ? { loadShare: loadShare(ds, keep, columnTotals(counts, keep.length), idx, spikes ? [] : st.removedFeatures ?? []) } : {}),
    samples: keep,
    features: fkeep.map(([f]) => f),
    counts,
    metadata: Object.fromEntries(keep.map((s) => [s, ds.metadata[s] ?? {}])),
  };
}

/** 12.5, not 13, and 0.4, not 0 */
export const percentText = (share: number): string => String(Number((share * 100).toFixed(4)));

/** Human-readable description of the rules, e.g. "group ∈ {antibiotic}; day 0–28; 2 samples excluded". */
export function describeFilters(st: Pick<Settings, 'filters' | 'excluded' | 'removedFeatures' | 'marker' | 'absolute' | 'viralFilter' | 'magQuality' | 'minBreadth' | 'lengthNorm'>): string {
  const parts = (st.filters ?? []).map((f) => (f.kind === 'range'
    ? `${f.field} ${f.min ?? '−∞'}–${f.max ?? '∞'}${f.keepMissing ? ' or without a value' : ''}`
    : `${f.field} ∈ {${f.values.join(', ')}}`));
  if (st.excluded?.length) parts.push(`${st.excluded.length} sample${st.excluded.length > 1 ? 's' : ''} excluded by hand`);
  if (st.removedFeatures?.length) parts.push(`${st.removedFeatures.length} contaminant feature${st.removedFeatures.length > 1 ? 's' : ''} removed`);
  parts.push(...describeMarker(st.marker));
  const { minQuality, minLength, minCompleteness } = st.viralFilter ?? {};
  const viral = [minQuality && minQuality !== 'Not-determined' && `CheckV quality “${minQuality.replace('-', ' ')}”${minQuality === 'Complete' ? '' : ' or better'}`, minLength && `a length of at least ${minLength / 1000} kb`, minCompleteness && `at least ${minCompleteness}% completeness`].filter(Boolean);
  if (viral.length) parts.push(`only vOTUs with ${viral.join(' and ')}`);
  if (st.magQuality) parts.push(`genomes below ${st.magQuality} MIMAG quality removed`);
  if (st.minBreadth) parts.push(`features covered by reads over less than ${percentText(st.minBreadth)}% of their length counted as absent`);
  if (st.lengthNorm) parts.push('reads divided by the length of each feature (reads per kb)');
  if (st.absolute) parts.push(describeAbsolute(st.absolute));
  return parts.join('; ');
}
