import type { Dataset, Settings } from './types';
import { categoricalFields, columnTotals } from './process';
import { isMissing } from './missing';

/** Sensible settings for a freshly loaded dataset (shared by the web app and the REST API). */
export function defaultSettings(ds: Dataset): Settings {
  const cats = categoricalFields(ds);
  const field = cats.find((f) => /diagnos|disease|group|condition|treatment|status/i.test(f)) || cats[0] || '';
  // samples without a value are never a default comparison group; "none" is a real level (treatment: none) and a reference
  const levels = field ? [...new Set(ds.samples.map((s) => ds.metadata[s]?.[field] ?? ''))].filter((l) => !isMissing(l)).sort() : [];
  const ctrl = levels.find((l) => /control|healthy|hc|ctrl|baseline|placebo|^(no|none)$/i.test(l)) || levels[0] || '';
  // depth cut-off: 1,000 reads, unless that would drop more than 10% of samples
  const depths = columnTotals(ds.counts,ds.samples.length).sort((a, b) => a - b);
  const p10 = depths[Math.floor(depths.length * 0.1)] ?? 0;
  const minDepth = ds.isRelative ? 0 : Math.min(1000, Math.floor(p10 / 100) * 100);
  // the example with loads opens with its loads in use; uploaded data never switch to amounts by themselves
  const loads = ds.ref?.kind === 'example' && ds.ref.example === 'absolute';
  return {
    rank: ds.kind === 'functions' || ds.kind === 'virome' || ds.mags ? 'Species' : ds.features.some((f) => ds.taxonomy[f]?.[5]) ? 'Genus' : ds.features.some((f) => ds.taxonomy[f]?.[6]) ? 'Species' : 'Genus',
    minPrevalence: 0.1, minRelAbundance: 0, minDepth, normalisation: loads ? 'absolute' : 'relative', ...(loads ? { absolute: { method: 'load', loadField: 'cells_per_g', unit: 'cells/g' } } : {}),
    groupField: field, groupA: ctrl, groupB: levels.find((l) => l !== ctrl) || '', alpha: 0.05, topN: 15,
  };
}
