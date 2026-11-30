import type { Dataset, Settings } from './types';
import { categoricalFields } from './process';

/** Sensible settings for a freshly loaded dataset (shared by the web app and the REST API). */
export function defaultSettings(ds: Dataset): Settings {
  const cats = categoricalFields(ds);
  const field = cats.find((f) => /diagnos|disease|group|condition|treatment|status/i.test(f)) || cats[0] || '';
  // missing / NA levels (e.g. controls without a group) are never chosen as a default comparison group
  const levels = field ? [...new Set(ds.samples.map((s) => ds.metadata[s]?.[field] ?? 'NA'))].filter((l) => l && !/^(na|nan|none)$/i.test(l)).sort() : [];
  const ctrl = levels.find((l) => /control|healthy|hc|ctrl|baseline|placebo|^no$/i.test(l)) || levels[0] || '';
  // depth cut-off: 1,000 reads, unless that would drop more than 10% of samples
  const depths = ds.samples.map((_, j) => ds.counts.reduce((a, r) => a + r[j], 0)).sort((a, b) => a - b);
  const p10 = depths[Math.floor(depths.length * 0.1)] ?? 0;
  const minDepth = ds.isRelative ? 0 : Math.min(1000, Math.floor(p10 / 100) * 100);
  return {
    rank: ds.kind === 'functions' || ds.kind === 'virome' || ds.mags ? 'Species' : ds.features.some((f) => ds.taxonomy[f]?.[5]) ? 'Genus' : ds.features.some((f) => ds.taxonomy[f]?.[6]) ? 'Species' : 'Genus',
    minPrevalence: 0.1, minRelAbundance: 0, minDepth, normalisation: 'relative',
    groupField: field, groupA: ctrl, groupB: levels.find((l) => l !== ctrl) || '', alpha: 0.05, topN: 15,
  };
}
