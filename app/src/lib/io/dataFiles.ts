// The open data written as the files that "Your files" accepts, so that a published study can be looked at, saved and opened again.
import type { Dataset } from '../core/types';

export const lineage = (ds: Dataset, feature: string) => (ds.taxonomy[feature] ?? []).map((t) => t.trim()).join('; ').replace(/(; )+$/, '');
export interface Grid { head: string[]; rows: (string | number)[][] }
export const abundanceGrid = (ds: Dataset): Grid => {
  const named = ds.features.some((f) => lineage(ds, f));
  return { head: ['feature-id', ...ds.samples, ...(named ? ['taxonomy'] : [])], rows: ds.features.map((f, i) => [f, ...ds.counts[i], ...(named ? [lineage(ds, f)] : [])]) };
};
export const metadataGrid = (ds: Dataset): Grid => ({ head: ['sample-id', ...ds.metaFields], rows: ds.samples.map((s) => [s, ...ds.metaFields.map((f) => ds.metadata[s]?.[f] ?? '')]) });
