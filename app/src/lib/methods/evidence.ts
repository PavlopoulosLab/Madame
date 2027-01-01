// How robust is each association? Every taxon found by the current comparison is looked at in several ways: agreement of the
// methods, other filters, adjustment for other metadata, and other studies. The kinds of evidence stay apart; there is
// no score, because they are neither independent of each other nor measured on one scale.
import { validLoad } from '../core/absolute';
import { RANKS, type Dataset, type Processed, type Settings } from '../core/types';
import { resolveDesign, fieldTypes, kindOf, namesBatch } from '../core/design';
import { isId } from '../core/fields';
import { isMissing, notRecorded } from '../core/missing';
import { groupsOf, processDataset } from '../core/process';
import { repeatedSubjects } from '../core/repeats';
import { subsetDataset } from '../core/subset';
import { reportProgress, subProgress } from '../progress';
import { olsBasis } from '../stats/lm';
import { direction, hitDirection, runDA, twoGroupMethods, type DARow, type MethodDef, type MethodResult } from './da';
import type { ChangeRow, Comparison, Value } from './changes';
import { designMethods, runDesignDA } from './designDA';
import type { Variant } from './explorers';
import { harmonise, metaAnalyse, studyEffects, type MetaRow, type PoolTest, type Study, type StudyEffects } from './meta';

export type Dir = 'up' | 'down';
/** a change of the effect by this share when a covariate enters the model marks the covariate as a possible confounder */
export const CHANGE = 0.2;
/** The size of a change in percent. Just below the limit it gets a decimal, so that a field that is not named never shows the limit itself. */
export const percentChange = (change: number) => { const x = 100 * Math.abs(change), limit = 100 * CHANGE; return x < limit && Math.round(x) >= limit ? Math.min(limit - 0.1, x).toFixed(1) : String(Math.round(x)); };
const MAX_LEVELS = 10;
/** the field that is compared, and whether it is modelled as a number, which leaves no two groups */
const mainOf = (st: Settings) => (st.design?.enabled && st.design.main) || st.groupField;
export const comparesNumbers = (ds: Dataset, st: Settings) => !!st.design?.enabled && !st.design.mainAsFactor && fieldTypes({ ...ds, metaFields: [mainOf(st)] })[mainOf(st)] === 'numeric';
/** The samples of the comparison: on the absolute scale it uses only those with a measured load. */
export const comparedData = (ds: Dataset, st: Settings) => (st.normalisation !== 'absolute' ? ds : subsetDataset(ds, { filters: [], excluded: ds.samples.filter((s) => !validLoad(ds.sampleLoad?.[s])) }));

// ---------- one comparison, with two groups or a design formula ----------
interface Fit { proc: Processed; rows: DARow[]; methods: MethodDef[]; /** samples in the model */ n: number }
function fit(ds: Dataset, st: Settings, proc = processDataset(ds, { ...st, normalisation: 'relative' })): Fit | string {
  if (st.design?.enabled) {
    const d = resolveDesign(ds, proc, st);
    if (!d) return 'No comparison is chosen.';
    if (!d.ok) return d.error;
    return { proc, rows: runDesignDA(proc, d.d, d.col, st.alpha), methods: designMethods(proc.isRelative, d.d.terms.some((t) => t.type === 'block')), n: d.d.samples.length };
  }
  const g = groupsOf(ds, proc.samples, st.groupField), a = g.get(st.groupA) ?? [], b = g.get(st.groupB) ?? [];
  if (st.groupA === st.groupB || a.length < 2 || b.length < 2 || proc.taxa.length < 2) return 'Too few samples or taxa are left.';
  return { proc, rows: runDA(proc, a, b, st.alpha), methods: twoGroupMethods(proc.isRelative), n: a.length + b.length };
}
const keyOf = (r: DARow) => JSON.stringify(r.lineage);
const anyHit = (f: Fit, alpha: number) => f.rows.some((r) => hitDirection(r, f.methods, alpha) !== 'ns');
const callsOf = (f: Fit, alpha: number) => new Map(f.rows.map((r) => [keyOf(r), hitDirection(r, f.methods, alpha)] as const));

// ---------- other filters ----------
/** The current filters and, one at a time, other values of each. */
export function filterVariants(st: Settings, relative: boolean): Variant[] {
  const base = { prevalence: st.minPrevalence, detection: st.minRelAbundance, depth: st.minDepth };
  const pct = (v: number) => `${Number((100 * v).toFixed(5))}%`;
  const out: Variant[] = [{ ...base, label: 'your settings' }];
  for (const v of [0.05, 0.1, 0.2, 0.3]) if (v !== base.prevalence) out.push({ ...base, prevalence: v, label: `in at least ${pct(v)} of samples` });
  for (const v of [0, 0.0001, 0.001]) if (v !== base.detection) out.push({ ...base, detection: v, label: v ? `counted from a share of ${pct(v)}` : 'any trace counts' });
  if (!relative) for (const v of [0, 1000, 5000]) if (v !== base.depth) out.push({ ...base, depth: v, label: v ? `samples from ${v.toLocaleString('en-US')} reads` : 'samples with any number of reads' });
  return out;
}

// ---------- other metadata ----------
export interface Covariate {
  field: string; numeric: boolean; levels: number;
  /** compared samples that have a value */
  samples: number;
  /** why it cannot be used, or '' */
  why: string;
  /** it says the same as the groups (or as another field of the design), so no model can tell the two apart */
  tied: boolean;
}
/** The metadata fields beside the comparison, judged on the compared samples. IDs and fields with one value are left out. */
export function covariatesFor(ds: Dataset, proc: Processed, st: Settings): Covariate[] {
  const main = mainOf(st), used = st.design?.enabled ? [main, st.design.block, ...st.design.covariates] : [main];
  const compared = proc.samples.filter((s) => { const v = ds.metadata[s]?.[main]; return st.design?.enabled ? !isMissing(v) : v === st.groupA || v === st.groupB; });
  const numbers = comparesNumbers(ds, st), plain = new Map<string, string>(); // the model without the field, once per set of samples
  return ds.metaFields.filter((f) => !used.includes(f)).flatMap((field): Covariate[] => {
    const kind = kindOf(ds, field), numeric = kind === 'number', lacks = kind === 'groups' ? isMissing : notRecorded;
    const values = compared.map((s) => ds.metadata[s]?.[field]).filter((v) => !lacks(v)), levels = new Set(values).size, samples = values.length;
    if (levels < 2 || isId(ds, field, levels === samples)) return [];
    const row = { field, numeric, levels, samples, why: '', tied: false };
    if (!numeric && levels > MAX_LEVELS) return [{ ...row, why: `${levels} different values` }];
    if (samples < compared.length / 2) return [{ ...row, why: 'missing in more than half of the samples' }];
    // a number that does not overlap between the groups (stage 0 in the controls, 1 to 4 in the cases) can be fitted, but only by guessing beyond the data
    const [low, high] = [st.groupA, st.groupB].map((g) => compared.filter((s) => ds.metadata[s]?.[main] === g).map((s) => ds.metadata[s]?.[field]).filter((v) => !lacks(v)).map(Number));
    if (numeric && !numbers && low.length && high.length && (Math.max(...low) < Math.min(...high) || Math.max(...high) < Math.min(...low))) return [{ ...row, tied: true }];
    const why = cannotFit(proc, modelFor(ds, st, [field], true)).replace(/\.$/, '');
    if (!why) return [row];
    const without = modelFor(ds, st, [field], false);
    if (!plain.has(without.dropped)) plain.set(without.dropped, cannotFit(proc, without));
    return [!plain.get(without.dropped) && /singular/.test(why) ? { ...row, tied: true } : { ...row, why }];
  });
}
/** Offered as chosen: fields that often explain a difference by themselves come first. */
export const usualCovariates = (list: Covariate[], n = 6) => {
  const usual = (c: Covariate) => /(^|[^a-z])(age|sex|gender|bmi|country|nationality|batch|study|cohort|cent(re|er)|site|smok|diet|antibio|medic|drug)/i.test(c.field);
  return list.filter((c) => !c.why && !c.tied).sort((a, b) => Number(usual(b)) - Number(usual(a))).slice(0, n).map((c) => c.field);
};
/** The same comparison written as a design formula, on the samples that have a value for each of the added fields. */
interface Model { ds: Dataset; st: Settings; dropped: string }
function modelFor(ds: Dataset, st: Settings, fields: string[], add: boolean): Model {
  // two groups: the scale of a covariate does not change the difference between them, and scaled numbers are safer to fit
  const own = st.design?.enabled ? st.design : { enabled: true, main: st.groupField, covariates: [], block: '', standardise: true, mainAsFactor: true };
  const main = mainOf(st), metadata: Dataset['metadata'] = {}, dropped: string[] = [];
  const kinds = fields.map((field) => ({ field, kind: kindOf(ds, field) })), codes = kinds.filter((k) => k.kind === 'code');
  for (const s of ds.samples) {
    const m = ds.metadata[s] ?? {}, lost = kinds.some(({ field, kind }) => (kind === 'groups' ? isMissing : notRecorded)(m[field]));
    // without a design formula only the two compared groups are used, as in the comparison itself
    const other = !st.design?.enabled && m[main] !== st.groupA && m[main] !== st.groupB;
    if (lost) dropped.push(s);
    metadata[s] = other || lost ? { ...m, [main]: '' } : codes.length ? { ...m, ...Object.fromEntries(codes.map(({ field }) => [field, `no. ${m[field]}`])) } : m;
  }
  const metaFields = [...new Set([main, ...own.covariates, own.block, ...fields])].filter(Boolean);
  return { ds: { ...ds, metadata, metaFields }, st: { ...st, design: { ...own, main, covariates: add ? [...own.covariates, ...fields] : own.covariates } }, dropped: dropped.join('\n') };
}
/** Why a model cannot be fitted, or ''. Subjects are taken out by centring the other columns within each of them. That gives the
 * same answer as one column per subject, without inverting a matrix of that size, which takes seconds with hundreds of subjects. */
function cannotFit(proc: Processed, { ds, st }: Model): string {
  const own = st.design!, { main, block } = own;
  const check = (d: Dataset, design: typeof own) => { const r = resolveDesign(d, proc, { ...st, design }); return r?.ok ? r.d : r?.error ?? 'cannot be fitted'; };
  if (!block || block === main || own.covariates.includes(block)) { const d = check(ds, own); return typeof d === 'string' ? d : ''; }
  const metadata = Object.fromEntries(ds.samples.map((s) => { const m = ds.metadata[s] ?? {}; return [s, notRecorded(m[block]) ? { ...m, [main]: '' } : m]; }));
  const d = check({ ...ds, metadata }, { ...own, block: '' });
  if (typeof d === 'string') return d;
  const subjects = new Map<string, number[]>();
  d.samples.forEach((j, i) => { const id = metadata[proc.samples[j]][block], rows = subjects.get(id); if (rows) rows.push(i); else subjects.set(id, [i]); });
  if (subjects.size < 2) return 'At least two subject blocks are required.';
  if (d.X.length - d.X[0].length - subjects.size + 1 < 2) return 'Too few samples for this many model terms.';
  const X = d.X.map((r) => r.slice(1));
  for (const rows of subjects.values()) for (let k = 0; k < X[0].length; k++) { const m = rows.reduce((t, i) => t + X[i][k], 0) / rows.length; for (const i of rows) X[i][k] -= m; }
  try { olsBasis(X); return ''; } catch (e) { return (e as Error).message; }
}

// ---------- other studies ----------
const LIKELY = /study|cohort|cent(re|er)|project/i;
/** The values of a field among the compared samples: those with at least three samples in each of the two groups, and the others. */
export function studyLevels(ds: Dataset, st: Settings, field: string): { used: string[]; small: string[] } {
  const n = new Map<string, [number, number]>(), main = mainOf(st);
  for (const s of ds.samples) {
    const m = ds.metadata[s] ?? {}, level = m[field], side = m[main] === st.groupA ? 0 : m[main] === st.groupB ? 1 : -1;
    if (isMissing(level) || side === -1) continue;
    const own = n.get(level) ?? [0, 0];
    own[side]++;
    n.set(level, own);
  }
  const all = [...n.keys()].sort(), enough = (l: string) => Math.min(...n.get(l)!) >= 3;
  return { used: all.filter(enough), small: all.filter((l) => !enough(l)) };
}
/** Fields that split the data into at least two studies, each with both groups; the ones named like a study come first. */
export function studyFields(ds: Dataset, st: Settings): string[] {
  const main = mainOf(st);
  if (!main || st.groupA === st.groupB || comparesNumbers(ds, st)) return [];
  return ds.metaFields.filter((f) => f !== main && kindOf(ds, f) !== 'number' && new Set(ds.samples.map((s) => ds.metadata[s]?.[f])).size <= 20 && studyLevels(ds, st, f).used.length >= 2)
    .sort((a, b) => Number(LIKELY.test(b)) - Number(LIKELY.test(a)));
}
export const likelyStudyField = (fields: string[]) => fields.find((f) => LIKELY.test(f)) ?? '';
/** One study per value of the field, each with the comparison of the page. */
export const splitStudies = (ds: Dataset, st: Settings, field: string): Study[] => studyLevels(ds, st, field).used.map((l) => ({
  id: `${field}=${l}`, name: l, field: mainOf(st), a: st.groupA, b: st.groupB, ds: subsetDataset(ds, { filters: [{ field, kind: 'in', values: [l] }], excluded: [] }),
}));
const sameName = (x: string, y: string) => x.trim().toLowerCase() === y.trim().toLowerCase();
/** at least one group of the study is called like the same group of the page */
export const sameGroups = (s: Study, a: string, b: string) => sameName(s.a, a) || sameName(s.b, b);
/** Studies of the Meta-analysis page that can be used. A study is turned round where a group name of the page stands on the other side; repeated names get a number. */
export function usableStudies(studies: Study[], a: string, b: string): Study[] {
  const names = new Set<string>();
  return studies.filter((s) => { const g = groupsOf(s.ds, s.ds.samples, s.field); return s.a !== s.b && (g.get(s.a)?.length ?? 0) >= 2 && (g.get(s.b)?.length ?? 0) >= 2; }).map((s) => {
    let name = s.name;
    for (let n = 2; names.has(name); n++) name = `${s.name} (${n})`;
    names.add(name);
    const turned = !sameGroups(s, a, b) && (sameName(s.a, b) || sameName(s.b, a));
    return { ...s, name, ...(turned && { a: s.b, b: s.a }) };
  });
}
/** Why a taxon has no pooled effect: an unclassified group, which can hold other taxa in each study; a name that fits several taxa; or too few studies with it */
export type Unpooled = 'unnamed' | 'shared' | 'few';
const unnamed = (taxon: string) => /^(unassigned|unclassified)/i.test(taxon);
/** Studies cut from one table: a taxon is the same row in each of them, found by its lineage. Names would mix two genera called alike. */
function poolSplit(eff: StudyEffects[], rank: string, test: PoolTest): (r: DARow) => MetaRow | Unpooled {
  const ids = new Map<string, string>(), id = (lineage: string[]) => { const k = JSON.stringify(lineage); if (!ids.has(k)) ids.set(k, `#${ids.size}`); return ids.get(k)!; };
  const rows = metaAnalyse(eff.map((e) => ({ ...e, taxa: e.taxa.map((t, i) => (unnamed(t) ? `unclassified ${id(e.proc.lineage[i])}` : id(e.proc.lineage[i]))) })), rank, 'REML', 2, 0.1, test);
  return (r) => (unnamed(r.taxon) ? 'unnamed' : rows.find((x) => x.taxon === id(r.lineage)) ?? 'few');
}
/** Studies of their own are matched by name, as on the Meta-analysis page. Where a name stands for several rows, here or in a study, the row that was pooled must also have the parent of the taxon. */
function poolLoaded(eff: StudyEffects[], rank: string, test: PoolTest, here: Processed): (r: DARow) => MetaRow | Unpooled {
  const rows = metaAnalyse(eff, rank, 'REML', 2, 0.1, test), last = eff.length, at = RANKS.indexOf(rank as Settings['rank']);
  // the current table joins only the matching of the names, not the pooling
  const groups = harmonise([...eff, { ...eff[0], taxa: here.taxa, proc: here }], rank);
  const name = (lineage: string[]) => lineage.slice(Math.max(0, at - 1), at + 1).join('|').toLowerCase();
  return (r) => {
    if (unnamed(r.taxon)) return 'unnamed';
    const i = here.taxa.indexOf(r.taxon), g = groups.find((x) => x.matched[last].includes(i))!;
    const labels = new Set(eff.flatMap((e, s) => g.matched[s].map((k) => e.taxa[k]))), near = rows.filter((x) => x.labels.some((l) => labels.has(l)));
    const row = near.find((x) => x.labels.includes(r.taxon)) ?? (near.length === 1 ? near[0] : null);
    if (!row) return near.length || eff.some((_, s) => g.matched[s].length && g.members[s] === null) ? 'shared' : 'few';
    const twins = g.matched[last].length > 1;
    return row.perStudy.some((x, s) => x && (twins || g.matched[s].length > 1) && name(eff[s].proc.lineage[row.members[s]!]) !== name(r.lineage)) ? 'shared' : row;
  };
}

// ---------- before and after one decision, taxon by taxon ----------
const CLR_MODEL = 'clr_lm';
/** The CLR linear model of a design alone, which takes no time: the numbers it has among the other methods. */
function clrFit(proc: Processed, { ds, st }: Model): { rows: DARow[]; n: number } | string {
  const d = resolveDesign(ds, proc, st);
  return d?.ok ? { rows: runDesignDA({ ...proc, isRelative: true }, d.d, d.col, st.alpha), n: d.d.samples.length } : d?.error ?? 'No comparison is chosen.';
}
/** Every taxon tested in either fit, with the numbers of one method. `absent`: why a taxon of one fit is not in the other. */
function pair(from: DARow[], to: DARow[], method: string, absent: [inFrom: string, inTo: string] = ['not tested', 'not tested']): ChangeRow[] {
  const a = new Map(from.map((r) => [keyOf(r), r])), b = new Map(to.map((r) => [keyOf(r), r]));
  const value = (r?: DARow): Value | null => (r && r.prevalence > 0 && (Number.isFinite(r.methods[method].p) || r.meanA || r.meanB) ? { effect: r.methods[method].effect, p: r.methods[method].p, q: r.methods[method].q } : null);
  return [...new Set([...a.keys(), ...b.keys()])].map((key) => {
    const x = a.get(key), y = b.get(key), own = { taxon: (x ?? y)!.taxon, from: value(x), to: value(y) };
    return own.from && own.to ? own : { ...own, lostBecause: !x ? absent[0] : !y ? absent[1] : 'not seen in any sample that is used' };
  });
}
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
/** The chart reads one method, so that both sides mean the same, while a finding of the table can need the agreement of several. */
const alone = (one: string, votes: boolean) => ` A finding here is one of ${one} alone${votes ? '; the table above uses the vote of several methods' : ''}.`;
function covariateChange(st: Settings, fields: string[], before: { rows: DARow[]; n: number }, after: { rows: DARow[]; n: number }, votes: boolean, own = false, /** the field that the table was corrected for beforehand */ corrected = ''): Comparison {
  const batch = fields.filter((f) => f !== corrected && namesBatch(f)), base = !own && !!st.design?.enabled && st.design.covariates.length > 0, names = list(fields);
  return {
    id: `${own ? 'design' : 'with'}_${fields.join('_')}`, label: own ? `Your design, without and with ${names}` : `Without and with ${names}`, from: base ? 'Your design' : 'Unadjusted', to: base ? `Your design and ${names}` : `Adjusted for ${names}`,
    why: `Both sides are the CLR linear model on the samples that have a value for ${names}, so a change comes from adjusting, not from missing values.${batch.length ? ` If ${list(batch)} ${batch.length === 1 ? 'names a batch, a centre or a study' : 'name batches, centres or studies'}, this is also the result before and after a batch correction, made inside the model.` : ''}${corrected && fields.includes(corrected) ? ` The table was already corrected for ${corrected}, so this model adjusts for it a second time.` : ''}${alone('this model', votes)}`,
    rows: pair(before.rows, after.rows, CLR_MODEL), quantities: ['q', 'effect', 'rank'], pName: 'FDR', effectName: 'log2 change', samples: [before.n, after.n],
  };
}
function filterChange(st: Settings, main: Fit, other: { label: string; fit: Fit }, numbers: boolean): Comparison {
  // the effect of LinDA is corrected for the rest of the community; a plain log-ratio is measured against the taxa that are kept
  const method = main.methods.find((m) => m.id === 'linda') ?? main.methods[0], perSd = numbers && !!st.design?.standardise && main.n !== other.fit.n, effect = method.id === 'linda' && !perSd;
  return {
    id: `filter_${other.label.replace(/[^a-z0-9.]+/gi, '_')}`, label: `Filter: ${other.label}`, from: 'Your filters', to: other.label.replace(/^./, (c) => c.toUpperCase()),
    why: `Only the filter differs.${alone(method.name, main.methods.length > 1)}${effect ? '' : perSd ? ' Effects are not compared: they are per standard deviation, which is not the same in other samples.' : ' Effects are not compared: a log-ratio is measured against the average of the taxa that are kept, and these differ.'}`,
    rows: pair(main.rows, other.fit.rows, method.id, ['removed by your filters', 'removed by the other filter']), quantities: effect ? ['q', 'effect', 'rank'] : ['q', 'rank'], pName: 'FDR', effectName: 'log2 change', samples: [main.n, other.fit.n],
  };
}
/** The table before a batch correction against the corrected one. Both hold the same kind of values, so the same method reads them. */
function batchChange(st: Settings, before: Fit, after: Fit, { field, covariates }: NonNullable<Dataset['batchCorrection']>, metadata: Dataset['metadata'], numbers: boolean): Comparison {
  const method = after.methods.find((m) => m.id === 'linda') ?? after.methods[0], main = mainOf(st), lineages = (f: Fit) => JSON.stringify(f.proc.lineage.map((l) => l.join('|')).sort());
  const perSd = numbers && !!st.design?.standardise && before.n !== after.n, effect = !perSd && (method.id === 'linda' || lineages(before) === lineages(after));
  const asBefore = after.proc.samples.filter((s) => [field, ...covariates].some((f) => isMissing(metadata[s]?.[f]))).length;
  return {
    id: 'batch_correction', label: `Before and after the correction for ${field}`, from: 'Before the correction', to: `Corrected for ${field}`,
    why: `Only the table differs: before the batch correction for ${field}${covariates.length ? `, which protected ${list(covariates)},` : ''} and after it. The comparison, the filters and the method are the same.${alone(method.name, after.methods.length > 1)} ${
      after.proc.isRelative ? 'Corrected values are estimates, not measured proportions.' : 'Corrected values are estimates, not read counts, although the method reads them as counts.'} The test does not know that the table was corrected. ${
      covariates.includes(main) ? `Because ${main} was protected, it can find too much after the correction where the groups are unevenly spread over the batches.` : `Because ${main} was not protected, the correction can also have removed a part of the difference that is tested.`}${
      asBefore ? ` ${asBefore} ${asBefore === 1 ? 'sample has' : 'samples have'} no value for ${covariates.length ? 'the batch or a protected field' : 'the batch'} and ${asBefore === 1 ? 'was' : 'were'} not corrected.` : ''}${
      effect ? '' : perSd ? ' Effects are not compared: they are per standard deviation, which is not the same in other samples.' : ' Effects are not compared: a log-ratio is measured against the average of the taxa that are kept, and these differ.'}`,
    rows: pair(before.rows, after.rows, method.id, ['removed by your filters in the table before the correction', 'removed by your filters in the corrected table']), quantities: effect ? ['q', 'effect', 'rank'] : ['q', 'rank'], pName: 'FDR', effectName: 'log2 change', samples: [before.n, after.n],
  };
}

// ---------- the matrix ----------
/** kept: found in the same direction; lost: tested, not found; turned: found in the opposite direction; gone: removed before the test */
export type Kept = 'kept' | 'lost' | 'turned' | 'gone';
export interface Adjusted {
  state: Kept;
  /** found by the same model without the covariate, on the same samples; when it is not, a loss says nothing about the covariate */
  before: boolean;
  /** the effect in the CLR linear model without and with the covariate, and its change as a share: -0.3 is 30% smaller, below -1 it points the other way */
  without: number; effect: number; change: number;
}
export interface Pooled { k: number; same: number; effects: (number | null)[]; est: number; ci: [number, number]; q: number; I2: number; /** pooled effects that keep the direction of the finding with P < 0.05 when one study is left out */ leftOut: { /** its place in the list of studies: names can repeat */ study: number; kept: boolean }[] }
export interface EvidenceRow {
  key: string; taxon: string; lineage: string[]; dir: Dir; effect: number; meanA: number; meanB: number; methods: Record<string, MethodResult>;
  votes: { for: number; against: number; of: number };
  /** methods whose effect points the way of the finding, of those that point anywhere, and whether the group averages do */
  sameSign: number; signs: number; averages: boolean | null;
  filters: Kept[]; covariates: (Adjusted | null)[]; pooled: Pooled | null; /** why `pooled` is missing, when there are studies */ unpooled: Unpooled | null;
}
export interface Evidence {
  alpha: number; methods: MethodDef[];
  filters: { label: string; taxa: number; samples: number }[];
  /** filter settings that leave the same table as another one, or too little to test */
  skipped: { label: string; why: string }[];
  /** the model with a covariate has fewer methods when the values are proportions */
  model: string[]; covariates: { field: string; samples: number; error: string }[];
  studies: { name: string; a: string; b: string; nA: number; nB: number }[];
  test: PoolTest; rows: EvidenceRow[];
  /** the same comparison before and after one decision, for every taxon that was tested */ changes: Comparison[]; /** why all covariates together have no such comparison, or '' */ together: string; /** the same for the table before the batch correction */ uncorrected: string;
}
export interface EvidenceArgs { ds: Dataset; st: Settings; variants: Variant[]; covariates: string[]; /** a field that names the study, or studies of their own */ studies: string | Study[]; test: PoolTest; /** the same samples and features before the batch correction that `ds` has */ uncorrected?: Dataset }

/** The first of `variants` holds the filters in use. */
export function evidence({ ds, st, variants, covariates, studies: source, test, uncorrected }: EvidenceArgs): Evidence {
  ds = comparedData(ds, st);
  const corrected = uncorrected && ds.batchCorrection, steps = variants.length + 2 * covariates.length + (corrected ? 3 : 2);
  let step = 0;
  const next = <T>(run: () => T): T => { const r = subProgress(step / steps, (step + 1) / steps, run); step++; reportProgress(step / steps); return r; };
  const same = (state: string | undefined, dir: Dir): Kept => (state === undefined ? 'gone' : state === dir ? 'kept' : state === 'ns' ? 'lost' : 'turned');

  // 1. the comparison as set, and the same with other filters; settings that leave the same table are one test
  const seen = new Set<string>(), fits: { label: string; fit: Fit }[] = [], skipped: Evidence['skipped'] = [];
  for (const v of variants) next(() => {
    if (fits.length === 1 && !anyHit(fits[0].fit, st.alpha)) return; // nothing found, nothing to check
    const own = { ...st, minPrevalence: v.prevalence, minRelAbundance: v.detection, minDepth: v.depth };
    const proc = processDataset(ds, { ...own, normalisation: 'relative' });
    const table = JSON.stringify([proc.samples, proc.lineage]);
    if (seen.has(table)) { skipped.push({ label: v.label, why: 'gives the same table as another setting' }); return; }
    seen.add(table);
    const f = fit(ds, own, proc);
    if (typeof f === 'string') { if (!fits.length) throw Error(f); skipped.push({ label: v.label, why: f }); } else fits.push({ label: v.label, fit: f });
  });
  const main = fits[0].fit, calls = fits.map((f) => callsOf(f.fit, st.alpha));
  const found = main.rows.filter((r) => calls[0].get(keyOf(r)) !== 'ns');
  if (!found.length) { covariates = []; source = []; }

  // 2. each covariate on its own, against the same model without it on the same samples
  const without = new Map<string, Fit | string>(), changes: Comparison[] = [];
  const adjusted = covariates.map((field) => {
    const plain = modelFor(ds, st, [field], false), full = modelFor(ds, st, [field], true);
    const before = next(() => { if (!without.has(plain.dropped)) without.set(plain.dropped, fit(plain.ds, plain.st, main.proc)); return without.get(plain.dropped)!; });
    const after = next(() => fit(full.ds, full.st, main.proc));
    if (typeof after === 'string' || typeof before === 'string') return { field, samples: 0, error: typeof after === 'string' ? after : before as string, model: [], before: null, after: null };
    changes.push(covariateChange(st, [field], before, after, main.methods.length > 1, false, ds.batchCorrection?.field));
    return { field, samples: after.n, error: '', model: after.methods.map((m) => m.short), before: { calls: callsOf(before, st.alpha), rows: new Map(before.rows.map((r) => [keyOf(r), r])) }, after: { calls: callsOf(after, st.alpha), rows: new Map(after.rows.map((r) => [keyOf(r), r])) } };
  });

  // the same for the covariates of the design in use, and for all chosen ones together; these come first
  let together = '';
  next(() => {
    const fields = adjusted.filter((a) => !a.error).map((a) => a.field), dz = st.design, own = found.length && dz?.enabled ? dz.covariates.filter((c) => c !== dz.block && c !== mainOf(st)) : [];
    const both = (at: Settings, names: string[]) => [clrFit(main.proc, modelFor(ds, at, names, false)), clrFit(main.proc, modelFor(ds, at, names, true))] as const, votes = main.methods.length > 1;
    if (fields.length > 1) {
      const [before, after] = both(st, fields);
      if (typeof before === 'string' || typeof after === 'string') together = typeof after === 'string' ? after : before as string; else changes.unshift(covariateChange(st, fields, before, after, votes, false, ds.batchCorrection?.field));
    }
    if (own.length) {
      const [before, after] = both({ ...st, design: { ...dz!, covariates: [] } }, own);
      if (typeof before !== 'string' && typeof after !== 'string') changes.unshift(covariateChange(st, own, before, after, votes, true, ds.batchCorrection?.field));
    }
  });
  // also when nothing is found: the correction may be the reason
  let noBefore = '';
  if (corrected) next(() => {
    const before = fit(comparedData(uncorrected, st), st);
    if (typeof before === 'string') noBefore = before; else changes.push(batchChange(st, before, main, corrected, ds.metadata, comparesNumbers(ds, st)));
  });
  if (found.length) changes.push(...fits.slice(1).map((f) => filterChange(st, main, f, comparesNumbers(ds, st))));

  // 3. the studies, each analysed on its own and pooled with a random-effects model, as on the Meta-analysis page
  const studies = comparesNumbers(ds, st) ? [] : typeof source !== 'string' ? source : source ? splitStudies(ds, st, source) : [];
  const eff = next(() => (studies.length >= 2 ? studies.map((s) => studyEffects(s, { ...st, design: undefined, minPrevalence: 0, minRelAbundance: 0 }, 'linda')) : []));
  const pool = eff.length < 2 ? null : typeof source === 'string' ? poolSplit(eff, st.rank, test) : poolLoaded(eff, st.rank, test, main.proc);

  const rows = found.map((r): EvidenceRow => {
    const key = keyOf(r), dir = calls[0].get(key) as Dir, sign = dir === 'up' ? 1 : -1;
    const tested = main.methods.map((m) => r.methods[m.id]).filter((m) => m && Number.isFinite(m.p) && direction(m) !== 0);
    const hits = tested.filter((m) => m.q < st.alpha);
    const x = pool?.(r) ?? null, p = typeof x === 'string' ? null : x, at = p?.perStudy.flatMap((s, i) => (s ? [i] : [])) ?? [];
    return {
      key, taxon: r.taxon, lineage: r.lineage, dir, effect: r.consensusEffect, meanA: r.meanA, meanB: r.meanB, methods: r.methods,
      votes: { for: hits.filter((m) => direction(m) === sign).length, against: hits.filter((m) => direction(m) === -sign).length, of: main.methods.length },
      sameSign: tested.filter((m) => direction(m) === sign).length, signs: tested.length,
      averages: Number.isFinite(r.meanA) && Number.isFinite(r.meanB) && r.meanA !== r.meanB ? Math.sign(r.meanB - r.meanA) === sign : null,
      filters: calls.map((c) => same(c.get(key), dir)),
      covariates: adjusted.map((a): Adjusted | null => {
        const x = a.before?.rows.get(key)?.methods.clr_lm, y = a.after?.rows.get(key)?.methods.clr_lm;
        if (!a.before || !a.after || !x || !y) return null;
        return { state: same(a.after.calls.get(key), dir), before: a.before.calls.get(key) === dir, without: x.effect, effect: y.effect, change: x.effect ? y.effect / x.effect - 1 : NaN };
      }),
      pooled: p && {
        k: p.k, same: p.perStudy.filter((s) => s && Math.sign(s.effect) === sign).length, effects: p.perStudy.map((s) => s?.effect ?? null),
        est: p.fit.est, ci: p.fit.ci, q: p.q, I2: p.fit.I2, leftOut: p.loo.map((l, j) => ({ study: at[j], kept: l.p < 0.05 && Math.sign(l.est) === sign })),
      },
      unpooled: typeof x === 'string' ? x : null,
    };
  }).sort((a, b) => a.taxon.localeCompare(b.taxon, 'en', { numeric: true })); // by name: any other order would look like a ranking
  return {
    alpha: st.alpha, methods: main.methods, model: adjusted.find((a) => a.model.length)?.model ?? [],
    filters: fits.map((f) => ({ label: f.label, taxa: f.fit.proc.taxa.length, samples: f.fit.n })), skipped,
    covariates: adjusted.map(({ field, samples, error }) => ({ field, samples, error })),
    studies: eff.map((e, i) => ({ name: e.study, a: studies[i].a, b: studies[i].b, nA: e.nA, nB: e.nB })), test, rows, changes, together, uncorrected: noBefore,
  };
}

/** How often a finding was kept, of the times it could be: k of n. */
export type Count = [k: number, n: number];
export const filtersKept = (r: EvidenceRow): Count => [r.filters.filter((f) => f === 'kept').length, r.filters.length];
/** Only covariates for which the model finds the taxon before they enter it. */
export const covariatesKept = (r: EvidenceRow): Count => [r.covariates.filter((c) => c?.before && c.state === 'kept').length, r.covariates.filter((c) => c?.before).length];
export const studiesLeftOut = (r: EvidenceRow): Count => [r.pooled?.leftOut.filter((l) => l.kept).length ?? 0, r.pooled?.leftOut.length ?? 0];
export const lostWith = (r: EvidenceRow, covariates: Evidence['covariates']) => r.covariates.flatMap((c, i) => (c?.before && c.state !== 'kept' ? [covariates[i].field] : []));
/** Covariates that may explain a finding: it is lost or turned, or its effect changes by at least CHANGE, when they enter the model. */
export const suspects = (r: EvidenceRow, covariates: Evidence['covariates']) => r.covariates.flatMap((c, i) => (c && ((c.before && c.state !== 'kept') || Math.abs(c.change) >= CHANGE) ? [{ field: covariates[i].field, ...c }] : []));
/** I² in words, cut at the usual 25%, 50% and 75% */
export const heterogeneity = (I2: number) => (I2 < 25 ? 'low' : I2 < 50 ? 'moderate' : I2 < 75 ? 'substantial' : 'high');
