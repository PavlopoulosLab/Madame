import { fieldType, buildDesign, olsBasis, type VarType, type Design, type DesignSpec, type Term } from '../stats/lm';
import type { Dataset, DesignSettings, Processed, Settings } from './types';
import { isMissing, notRecorded } from './missing';

export function fieldTypes(ds: Dataset): Record<string, VarType> {
  return Object.fromEntries(ds.metaFields.map((f) => [f, fieldType(ds.samples.map((s) => ds.metadata[s]?.[f] ?? ''))]));
}

// batch 1, 2, 3 names a batch: fitted as a straight line, a jump in batch 2 alone would go unseen. "days_on_study" and "cohort_age" are measurements.
const CODE = /(^|[^a-z])(batch|plate|run|lane|pool|cent(re|er)|site|study|cohort|project|hospital|clinic|lab|laboratory)([^a-z]*(id|no|nr|num|number|code))?[^a-z]*$/;
const MEASURED = /(^|[^a-z])(age|days?|weeks?|months?|years?|hours?|minutes?|time|duration|distance|size|count|n)([^a-z]|$)/;
/** The field is named like a batch, a plate, a centre or a study. */
export function namesBatch(field: string): boolean {
  const name = field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return CODE.test(name) && !MEASURED.test(name);
}
/** How a field enters a model beside the comparison. Whole numbers in a field named like a batch or a study are names, so they are groups. */
export const kindOf = (ds: Dataset, field: string): Kind => kindOfValues(field, ds.samples.map((s) => ds.metadata[s]?.[field] ?? ''));
export type Kind = 'number' | 'code' | 'groups';
export function kindOfValues(field: string, values: string[]): Kind {
  if (fieldType(values) !== 'numeric') return 'groups';
  return namesBatch(field) && values.every((v) => notRecorded(v) || Number.isInteger(Number(v))) ? 'code' : 'number';
}
/** What counts as no value in a field with these values: among numbers also "none". */
export const absentAmong = (field: string, values: string[]) => (kindOfValues(field, values) === 'groups' ? isMissing : notRecorded);
const term = (name: string, kind: Kind): Term => ({ name, type: kind === 'number' ? 'numeric' : 'categorical', code: kind === 'code' });
/** A field with these values as a term of a model, for tests of one field or of fields beside an outcome. */
export const termOf = (field: string, values: string[]): Term => term(field, kindOfValues(field, values));

/** The fields that can be adjusted for beside the comparison: numbers, and fields with 2 to 20 values. */
export const covariateFields = (ds: Dataset, main: string, block = '') => ds.metaFields.filter((f) => {
  if (f === main || f === block) return false;
  if (kindOf(ds, f) === 'number') return true;
  const levels = new Set(ds.samples.map((s) => ds.metadata[s]?.[f]).filter((v) => !isMissing(v))).size;
  return levels >= 2 && levels <= 20;
});

/** The fields of a design and how each enters the model. Which samples are complete follows from this (completeSamples). */
export function designSpec(ds: Dataset, st: Settings, dz: DesignSettings): DesignSpec {
  const main = dz.main || st.groupField, numeric = !dz.mainAsFactor && fieldTypes({ ...ds, metaFields: [main] })[main] === 'numeric';
  return {
    main: numeric ? { name: main, type: 'numeric' } : { name: main, type: 'categorical', reference: st.groupA },
    covariates: dz.covariates.filter((c) => c !== main && c !== dz.block).map((c) => term(c, kindOf(ds, c))),
    block: dz.block || undefined, standardise: dz.standardise,
  };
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
  const spec = designSpec(ds, st, dz), numeric = spec.main.type === 'numeric';
  try {
    const d = buildDesign(proc.samples, ds.metadata, spec);
    const mc = numeric ? d.mainCols[0] : d.mainCols.find((m) => m.label === st.groupB + ' vs ' + st.groupA);
    if (!mc) return { ok: false, error: `Level "${st.groupB}" has no samples with complete covariates.` };
    if (!d.X.length || d.X.length - d.X[0].length < 2) return { ok: false, error: 'Too few samples for this many model terms.' };
    if (!numeric && !d.samples.some(j=>ds.metadata[proc.samples[j]][main]===st.groupA)) throw Error('Missing reference after excluding incomplete samples.');
    if (dz.block && new Set(d.samples.map(j=>ds.metadata[proc.samples[j]][dz.block])).size < 2) throw Error('At least two subject blocks are required.');
    olsBasis(d.X); // throws when a covariate is constant or repeats another variable
    return { ok: true, d, col: mc.col, label: mc.label, numeric, main };
  } catch (e) { return { ok: false, error: (e as Error).message }; }
}
