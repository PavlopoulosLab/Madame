import type { Dataset, Settings } from './types';
import { categoricalFields, columnTotals } from './process';
import { isMissing } from './missing';
import { inNumberOrder } from './order';

/** Whether a level names the control group. “HCC”, “unhealthy” and “uncontrolled” hold such a word and mean the opposite. */
export function isReference(level: string): boolean {
  const l = level.replace(/(un|non?|not)[-_ ]?healthy|(un[-_ ]?)?controlled/gi, '');
  return /control|healthy|ctrl|baseline|placebo|(^|[^a-z])hcs?([^a-z]|$)|^(no|none)$/i.test(l);
}

/** The group that others are compared with: the control group, or the first level. */
export const referenceOf = (levels: string[]): string => levels.find(isReference) ?? levels[0] ?? '';

/** Names of groups in the order of their numbers (1, 2, 10; week 2, week 10), or else of the alphabet. */
export function sortLevels(levels: string[]): string[] {
  const numbers = levels.every((l) => l.trim() !== '' && Number.isFinite(Number(l)));
  const named = inNumberOrder(levels);
  return numbers ? named.sort((a, b) => Number(a) - Number(b)) : named;
}
/** The groups of a field, in their order; samples without a value are no group. */
export const levelsOf = (ds: Dataset, field: string, samples = ds.samples): string[] => (field ? sortLevels([...new Set(samples.map((s) => ds.metadata[s]?.[field] ?? ''))].filter((l) => !isMissing(l))) : []);

/** The comparison of two groups when only these levels are left. A group that is still there keeps its side, so that no sign of a result turns round. */
export function groupsAmong(levels: string[], { groupA, groupB }: Pick<Settings, 'groupA' | 'groupB'>): Pick<Settings, 'groupA' | 'groupB'> {
  const b = levels.includes(groupB) && groupB !== groupA ? groupB : '', a = levels.includes(groupA) ? groupA : referenceOf(levels.filter((l) => l !== b));
  return { groupA: a, groupB: b || (levels.find((l) => l !== a) ?? '') };
}

/** Sensible settings for a freshly loaded dataset (shared by the web app and the REST API). */
export function defaultSettings(ds: Dataset): Settings {
  const cats = categoricalFields(ds);
  const field = cats.find((f) => /diagnos|disease|group|condition|treatment|status/i.test(f)) || cats[0] || '';
  // samples without a value are never a default comparison group; "none" is a real level (treatment: none) and a reference
  const levels = levelsOf(ds, field);
  const ctrl = referenceOf(levels);
  // depth cut-off: 1,000 reads, unless that would drop more than 10% of samples
  const depths = columnTotals(ds.counts,ds.samples.length).sort((a, b) => a - b);
  const p10 = depths[Math.floor(depths.length * 0.1)] ?? 0;
  const minDepth = ds.isRelative ? 0 : Math.min(1000, Math.floor(p10 / 100) * 100);
  // the examples with loads open with their loads in use; uploaded data never switch to amounts by themselves
  const loads = (ds.ref?.kind === 'example' && ds.ref.example === 'absolute') || (ds.ref?.kind === 'public' && ds.ref.id === 'tito2024_qmp');
  return {
    rank: ds.kind === 'functions' || ds.kind === 'virome' || ds.mags ? 'Species' : ds.features.some((f) => ds.taxonomy[f]?.[5]) ? 'Genus' : ds.features.some((f) => ds.taxonomy[f]?.[6]) ? 'Species' : 'Genus',
    minPrevalence: 0.1, minRelAbundance: 0, minDepth, normalisation: loads ? 'absolute' : 'relative', ...(loads ? { absolute: { method: 'load', loadField: 'cells_per_g', unit: 'cells/g' } } : {}),
    groupField: field, groupA: ctrl, groupB: levels.find((l) => l !== ctrl) ?? '', alpha: 0.05, topN: 15,
  };
}
