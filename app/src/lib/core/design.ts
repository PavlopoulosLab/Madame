import { fieldType, buildDesign, olsBasis, type VarType, type Design } from '../stats/lm';
import type { Dataset, Processed, Settings } from './types';

export function fieldTypes(ds: Dataset): Record<string, VarType> {
  return Object.fromEntries(ds.metaFields.map((f) => [f, fieldType(ds.samples.map((s) => ds.metadata[s]?.[f] ?? ''))]));
}

export type DesignInfo = { ok: true; d: Design; col: number; label: string; numeric: boolean; main: string } | { ok: false; error: string } | null;

export function resolveDesign(ds: Dataset, proc: Processed, st: Settings): DesignInfo {
  const dz = st.design;
  if (!dz?.enabled) return null;
  if (proc.taxa.length < 2) return { ok:false, error:'Differential analysis requires at least two retained taxa.' };
  const main = dz.main || st.groupField;
  if (!main) return { ok: false, error: 'Choose a variable of interest.' };
  if (dz.block === main || dz.covariates.includes(main) || (dz.block && dz.covariates.includes(dz.block)))
    return {ok:false,error:'Use distinct fields for the main variable, covariates and blocking factor.'};
  const types = fieldTypes(ds);
  const numeric = types[main] === 'numeric' && !dz.mainAsFactor;
  try {
    const d = buildDesign(proc.samples, ds.metadata, {
      main: numeric ? { name: main, type: 'numeric' } : { name: main, type: 'categorical', reference: st.groupA },
      covariates: dz.covariates.filter((c) => c !== main && c !== dz.block).map((c) => ({ name: c, type: types[c] ?? 'categorical' })),
      block: dz.block || undefined, standardise: dz.standardise,
    });
    const mc = numeric ? d.mainCols[0] : d.mainCols.find((m) => m.label === st.groupB + ' vs ' + st.groupA);
    if (!mc) return { ok: false, error: `Level "${st.groupB}" has no samples with complete covariates.` };
    if (!d.X.length || d.X.length - d.X[0].length < 2) return { ok: false, error: 'Too few samples for this many model terms.' };
    if (!numeric && !d.samples.some(j=>ds.metadata[proc.samples[j]][main]===st.groupA)) throw Error('Missing reference after excluding incomplete samples.');
    if (dz.block && new Set(d.samples.map(j=>ds.metadata[proc.samples[j]][dz.block])).size < 2) throw Error('At least two subject blocks are required.');
    olsBasis(d.X); // throws when a covariate is constant or repeats another variable
    return { ok: true, d, col: mc.col, label: mc.label, numeric, main };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
}
