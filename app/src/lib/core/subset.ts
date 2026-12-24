// Sample subsetting by metadata rules and manual exclusions, applied before any filtering or normalisation,
// so prevalence filters, CLR, diversity and all tests are computed on the subset only.
import type { Dataset, SampleFilter, Settings } from './types';
import { viralFilterDrops } from './virome';
import { applyCoverage } from './coverage';
import { magFilterDrops } from './mags';
import { applyMarker, describeMarker } from './marker';
import { applyAbsolute, describeAbsolute } from './absolute';

export function sampleMatches(ds: Dataset, sample: string, f: SampleFilter): boolean {
  const v = ds.metadata[sample]?.[f.field] ?? '';
  if (f.kind === 'range') {
    if (v === '' || isNaN(Number(v))) return !!f.keepMissing;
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

/** A view of the dataset restricted to the kept samples (same object when nothing is filtered). */
export function subsetDataset(ds0: Dataset, st: Pick<Settings, 'filters' | 'excluded' | 'removedFeatures' | 'viralFilter' | 'minBreadth' | 'lengthNorm' | 'magQuality' | 'marker' | 'absolute'>): Dataset {
  // read-mapping detection threshold, length normalisation and marker-gene filters act on the counts before anything else
  const ds = applyAbsolute(applyMarker(applyCoverage(ds0, st.minBreadth, st.lengthNorm), st.marker), st.absolute);
  const viral = new Set([...viralFilterDrops(ds, st.viralFilter), ...magFilterDrops(ds, st.magQuality)]);
  if (!(st.filters?.length || st.excluded?.length || st.removedFeatures?.length || viral.size)) return ds;
  const keep = keptSamples(ds, st);
  const kept = new Set(keep);
  const idx = ds.samples.flatMap((s, j) => kept.has(s) ? [j] : []);
  const drop = new Set([...(st.removedFeatures ?? []), ...viral]);
  const fkeep = ds.features.map((f, i) => [f, i] as const).filter(([f]) => !drop.has(f));
  return {
    ...ds,
    samples: keep,
    features: fkeep.map(([f]) => f),
    counts: fkeep.map(([, i]) => idx.map((j) => ds.counts[i][j])),
    metadata: Object.fromEntries(keep.map((s) => [s, ds.metadata[s] ?? {}])),
  };
}

/** Human-readable description of the rules, e.g. "group ∈ {antibiotic}; day 0–28; 2 samples excluded". */
export function describeFilters(st: Pick<Settings, 'filters' | 'excluded' | 'removedFeatures' | 'marker' | 'absolute'>): string {
  const parts = (st.filters ?? []).map((f) => (f.kind === 'range'
    ? `${f.field} ${f.min ?? '−∞'}–${f.max ?? '∞'}`
    : `${f.field} ∈ {${f.values.join(', ')}}`));
  if (st.excluded?.length) parts.push(`${st.excluded.length} sample${st.excluded.length > 1 ? 's' : ''} excluded by hand`);
  if (st.removedFeatures?.length) parts.push(`${st.removedFeatures.length} contaminant feature${st.removedFeatures.length > 1 ? 's' : ''} removed`);
  parts.push(...describeMarker(st.marker));
  if (st.absolute) parts.push(describeAbsolute(st.absolute));
  return parts.join('; ');
}
