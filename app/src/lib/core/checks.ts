// "Are my data fine?" Plain-language checks of the loaded data and current settings, used by the Data check page and by
// the status line of step 2. Each check says what was found and, when something needs attention, what to do.
import { MEASURES, measureOf } from './types';
import { fieldTypes, resolveDesign } from './design';
import { diagnostics, unevenDepth, type DepthByGroup } from './diagnostics';
import { isMissing } from './missing';
import { categoricalFields } from './process';
import { SUBJECT_ID, repeatedSubjects, repeatsNote } from './repeats';
import type { Dataset, Processed, Settings } from './types';
import { median } from '../stats/stats';

/** info: a fact without a verdict, such as that no groups are compared */
export type CheckLevel = 'ok' | 'info' | 'warn' | 'stop';
export interface DataCheck {
  id: 'samples' | 'reads' | 'metadata' | 'groups' | 'repeats' | 'taxonomy' | 'controls' | 'confounding' | 'design';
  level: CheckLevel; title: string; detail: string;
  /** page that deals with it */
  goto?: 'data' | 'metadata' | 'qc' | 'absolute' | 'differential' | 'robustness';
  /** or the section of Settings that does */
  settings?: 'data' | 'compare' | 'features';
  /** 'names': the check is about the spelling of the groups, not about their size */
  about?: 'names';
  /** the button that goes there */
  action?: string;
  /** which point of the study design diagnostic, when id is 'design' */
  kind?: string;
}
export interface LeftOut { sample: string; reads: number; reason: string }

const few = (names: string[], n = 4) => names.slice(0, n).join(', ') + (names.length > n ? ` and ${names.length - n} more` : '');
const num = (v: number) => Math.round(v).toLocaleString('en-US');
export const readTotals = (ds: Dataset): number[] => {
  const sum = new Array<number>(ds.samples.length).fill(0);
  for (const row of ds.counts) for (let j = 0; j < sum.length; j++) sum[j] += row[j];
  return sum;
};

/** Samples the filters removed (not the ones the user excluded by hand or by a metadata rule), each with its reason. */
export function leftOut(ds: Dataset, proc: Processed, st: Settings): LeftOut[] {
  if (!proc.dropped.samples.length) return [];
  const reads = readTotals(ds), at = new Map(ds.samples.map((s, j) => [s, j]));
  return proc.dropped.samples.map((sample) => {
    const n = reads[at.get(sample) ?? -1] ?? 0;
    const reason = n === 0 ? 'no reads' : !ds.isRelative && n < st.minDepth ? `below ${num(st.minDepth)} reads`
      : st.normalisation === 'absolute' ? 'no usable microbial load' : 'nothing left after the feature filters';
    return { sample, reads: n, reason };
  });
}

/** Whether at least two values of a field are shared by two samples or more. */
function twoGroupsIn(ds: Dataset, field: string): boolean {
  const n = new Map<string, number>();
  for (const s of ds.samples) { const v = ds.metadata[s]?.[field]; if (!isMissing(v)) n.set(v!, (n.get(v!) ?? 0) + 1); }
  return [...n.values()].filter((k) => k >= 2).length >= 2;
}

/** Groups of a field whose names differ only in capitals or spaces, with their number of samples, rarest spelling first. */
function lookAlikes(ds: Dataset, field: string): [string, number][][] {
  const n = new Map<string, number>(), same = new Map<string, [string, number][]>();
  for (const s of ds.samples) { const v = ds.metadata[s]?.[field]; if (!isMissing(v)) n.set(v!, (n.get(v!) ?? 0) + 1); }
  for (const [v, k] of n) { const key = v.trim().toLowerCase(); same.set(key, [...(same.get(key) ?? []), [v, k]]); }
  return [...same.values()].filter((names) => names.length > 1).map((names) => names.sort((a, b) => a[1] - b[1]));
}

/** Why two groups cannot be chosen from these metadata, with the place that changes it; null when they can. */
export function groupProblem({ dsAll, ds, st }: { dsAll: Dataset; ds: Dataset; st: Settings }, what = 'Comparing groups'): Pick<DataCheck, 'title' | 'detail' | 'goto' | 'settings' | 'action'> | null {
  const left = categoricalFields(ds), all = categoricalFields(dsAll);
  // the field is fine, the user's own choice of samples is not
  if (all.length && (!left.length || (all.includes(st.groupField) && !left.includes(st.groupField)))) return {
    title: ds.samples.length ? 'Your sample filter leaves only one group' : 'Your sample filter leaves no sample',
    detail: `${what} needs samples of at least two groups${left.length ? `. Keep a second group of ${st.groupField}, or group the samples by another field.` : ': keep a second group.'}`,
    settings: 'data', action: 'Change the sample filters' };
  const types = fieldTypes(ds), number = ds.metaFields.find((f) => types[f] === 'numeric' && !SUBJECT_ID.test(f));
  // in a small study every age is a "group" of one sample
  if (left.length && (!number || left.some((f) => twoGroupsIn(ds, f)))) return null;
  const problem = { title: 'No metadata field sorts the samples into groups', detail: `${what} needs a field that puts at least two samples into each of two groups.` };
  if (number && !st.design?.enabled) return { ...problem, settings: 'compare', action: 'Use a design formula',
    detail: `${problem.detail} A number, such as ${number}, can be tested on the Differential abundance page with a design formula.` };
  return { ...problem, goto: 'metadata', action: 'Review metadata' };
}

export function dataChecks({ dsAll, ds, proc, st, idxA, idxB }: { dsAll: Dataset; ds: Dataset; proc: Processed; st: Settings; idxA: number[]; idxB: number[] }): DataCheck[] {
  const out: DataCheck[] = [];
  const dropped = leftOut(ds, proc, st), kept = proc.samples.length;
  // the way to get samples back depends on what removed them
  const lost = (reason: string) => dropped.some((d) => d.reason.startsWith(reason));
  const fix: Pick<DataCheck, 'goto' | 'settings' | 'action'> = !ds.samples.length ? { settings: 'data', action: 'Change the sample filters' }
    : lost('below') || lost('nothing left') ? { settings: 'features', action: 'Change the cut-offs' }
      : lost('no usable') ? { goto: 'absolute', action: 'Check the loads' } : { goto: 'data', action: 'Review the files' };
  if (!kept) out.push({ id: 'samples', level: 'stop', title: 'No sample is left to analyse', ...fix,
    detail: !ds.samples.length ? 'Your sample filters, or the samples you unticked, leave nothing.' : `Every sample is left out: ${[...new Set(dropped.map((d) => d.reason))].join('; ')}.` });
  else if (dropped.length) {
    const why = [...new Set(dropped.map((d) => d.reason))].join('; ');
    out.push({ id: 'samples', level: 'warn', title: `${dropped.length} of ${ds.samples.length} samples left out`,
      detail: `${few(dropped.map((d) => ds.isRelative ? d.sample : `${d.sample} (${num(d.reads)} reads)`))}: ${why}. The full list is below.`, ...fix });
  } else out.push({ id: 'samples', level: 'ok', title: kept === 1 ? 'The sample can be analysed' : `All ${kept} samples can be analysed`, detail: ds.samples.length < dsAll.samples.length ? `${dsAll.samples.length - ds.samples.length} more ${dsAll.samples.length - ds.samples.length === 1 ? 'was' : 'were'} excluded by you.` : 'None was removed by the filters.' });

  if (ds.isRelative) out.push({ id: 'reads', level: 'ok', title: `${MEASURES[measureOf(ds)].label}, not read counts`, detail: 'Read depth cannot be checked here. If one group was sequenced much more deeply, its rare taxa are found more often, and this can look like a difference. If you know the reads per sample, compare the two groups. Methods that need counts (ALDEx2, LinDA, rarefaction, richness estimates) are switched off.' });
  else if (kept) {
    const lo = proc.depth.reduce((a, b) => Math.min(a, b), Infinity), hi = proc.depth.reduce((a, b) => Math.max(a, b), 0), mid = median(proc.depth);
    const uneven = hi > 10 * lo;
    // the same limit as the study design checks of Differential abundance
    const per = (idx: number[]) => idx.reduce((a, j) => a + proc.depth[j], 0) / idx.length;
    const a = per(idxA), b = per(idxB), between = !st.design?.enabled && idxA.length > 1 && idxB.length > 1 && unevenDepth(a, b);
    const rarefied = st.normalisation === 'rarefy';
    out.push({ id: 'reads', level: uneven || between ? 'warn' : 'ok', title: kept === 1 ? `${num(lo)} reads in the sample` : `${num(lo)} to ${num(hi)} reads per sample (median ${num(mid)})`,
      detail: uneven ? 'The deepest sample has more than ten times the reads of the shallowest. Compare richness only on rarefied data, and prefer methods made for proportions.'
        : between ? `${a > b ? st.groupA : st.groupB} has ${(Math.max(a, b) / Math.min(a, b)).toFixed(1)} times the reads per sample of ${a > b ? st.groupB : st.groupA} (${num(Math.max(a, b))} against ${num(Math.min(a, b))} on average). Rare taxa are easier to find in the deeper group: compare richness only on rarefied data, and expect false differences among rare taxa.` : kept === 1 ? 'With one sample there is no other depth to compare with.' : 'Depth is reasonably even across the analysed samples.', ...((uneven || between) && !rarefied ? { settings: 'features' as const, action: 'Rarefy in Settings' } : {}) });
  }

  const control = /\b(blank|ntc|negative[ _-]?control|mock)\b/i;
  const controls = ds.samples.filter((s) => control.test(s.replace(/_/g, ' ')) || dsAll.metaFields.some((f) => /type|control|blank/i.test(f) && control.test((ds.metadata[s]?.[f] ?? '').replace(/_/g, ' '))));
  // the field whose values decide the comparison
  const compared = (st.design?.enabled && st.design.main) || st.groupField;
  const found = repeatedSubjects(ds, proc.samples, compared);
  // the block deals with the repeats, unless each subject is in one group: such a model cannot be fitted
  const repeats = found?.crossed && st.design?.enabled && st.design.block === found.field ? null : found;
  if (!dsAll.metaFields.length) out.push({ id: 'metadata', level: 'warn', title: 'No sample metadata', detail: 'You can explore the communities, but not compare groups. Add a table with one row per sample.', goto: 'data', action: 'Add metadata' });
  else {
    const without = ds.samples.filter((s) => dsAll.metaFields.every((f) => isMissing(ds.metadata[s]?.[f])));
    const gaps = dsAll.metaFields.filter((f) => ds.samples.some((s) => isMissing(ds.metadata[s]?.[f])));
    const noGroup = compared ? ds.samples.filter((s) => isMissing(ds.metadata[s]?.[compared]) && !controls.includes(s)) : []; // blanks belong to no group
    if (without.length) out.push({ id: 'metadata', level: 'warn', title: without.length === 1 ? '1 sample has no metadata' : `${without.length} samples have no metadata`, detail: `${few(without)}. Check that the sample names are spelled the same in both files. Samples without metadata are left out of comparisons.${noGroup.length > without.length ? ` ${noGroup.length - without.length} more ${noGroup.length - without.length === 1 ? 'has' : 'have'} no ${compared}.` : ''}`, goto: 'data', action: 'Load a corrected file' });
    else if (noGroup.length) out.push({ id: 'metadata', level: 'warn', title: `${noGroup.length} ${noGroup.length === 1 ? 'sample has' : 'samples have'} no ${compared}`, detail: `${few(noGroup)}. ${noGroup.length === 1 ? 'It is' : 'They are'} left out of the comparison.`, goto: 'metadata', action: 'Clean up metadata' });
    else out.push({ id: 'metadata', level: 'ok', title: `${dsAll.metaFields.length} metadata ${dsAll.metaFields.length === 1 ? 'field' : 'fields'}${gaps.length ? '' : ' for every sample'}`,
      detail: gaps.length ? `Some values are missing in ${few(gaps)}; those samples are left out only where that field is used.` : 'No missing values.', ...(gaps.length ? { goto: 'metadata' as const, action: 'Clean up metadata' } : {}) });
  }

  if (dsAll.metaFields.length && kept) {
    const choose = { settings: 'compare' as const, action: 'Choose groups' };
    const problem = groupProblem({ dsAll, ds, st }), main = st.design?.main || st.groupField;
    const byNumber = !!st.design?.enabled && !st.design.mainAsFactor && fieldTypes(ds)[main] === 'numeric', design = byNumber ? resolveDesign(ds, proc, st) : null;
    if (design?.ok) out.push({ id: 'groups', level: 'ok', title: `A design formula tests ${main}`, detail: 'Pages that compare two groups stay empty.', settings: 'compare', action: 'Change the design' });
    else if (design) out.push({ id: 'groups', level: 'warn', title: `The design formula for ${main} cannot be used`, detail: design.error, settings: 'compare', action: 'Change the design' });
    else if (problem) out.push({ id: 'groups', level: 'warn', ...problem });
    else {
      const a = idxA.length, b = idxB.length, small = Math.min(a, b), [alike, ...more] = lookAlikes(ds, st.groupField);
      const title = `${st.groupB} (${b}) vs ${st.groupA} (${a}), by ${st.groupField}`;
      if (alike) out.push({ id: 'groups', level: 'warn', title: `“${alike[0][0]}” (${alike[0][1]} ${alike[0][1] === 1 ? 'sample' : 'samples'}) looks like “${alike[alike.length - 1][0]}”`,
        detail: `MADAME treats them as different groups of the field ${st.groupField}.${more.length ? ` The same is true of ${few(more.map((names) => names.map(([v]) => `“${v}”`).join(' and ')))}.` : ''} If they mean the same, give them one name.`, goto: 'metadata', action: 'Clean up metadata', about: 'names' });
      else if (st.groupA === st.groupB || small < 2) out.push({ id: 'groups', level: 'warn', title: 'Choose two groups with at least two samples each', detail: `${st.groupField ? `Currently ${title}` : 'None are chosen yet'}.`, ...choose });
      else out.push({ id: 'groups', level: small < 6 ? 'warn' : 'ok', title, ...choose, detail: small < 6 ? `The smaller group has only ${small} samples, so only very large differences can be found.` : repeats ? 'Judge the size of the groups by the number of subjects, not samples.' : 'Enough samples in both groups for a first comparison.' });
    }
  }
  if (repeats) out.push({ id: 'repeats', level: 'warn', title: 'Some subjects gave more than one sample', ...(repeats.crossed
    ? { detail: `${repeatsNote(repeats)} Add ${repeats.field} as the block of a design formula, or keep one sample per subject.`, settings: 'compare', action: 'Use a design formula' }
    : { detail: `${repeatsNote(repeats)} Keep one sample per subject, for example from one time point.`, settings: 'data', action: 'Change the sample filters' }) });

  if (proc.unranked && !ds.rankNames) out.push({ id: 'taxonomy', level: 'warn', title: 'No taxonomy', detail: 'Rows are analysed as supplied. Add a taxonomy file to summarise by genus or family.', goto: 'data', action: 'Add a taxonomy' });
  if (controls.length) out.push({ id: 'controls', level: 'warn', title: `${controls.length} control ${controls.length === 1 ? 'sample' : 'samples'} among the data`, detail: `${few(controls)}. Use them to find contaminants, then leave them out of the comparisons.`, goto: 'qc', action: 'Check contamination' });
  return out;
}

/** The checks of the study design are shown apart from those of the input files. */
const ABOUT_DESIGN: DataCheck['id'][] = ['groups', 'repeats'];
export const inputChecks = (checks: DataCheck[]) => checks.filter((c) => !ABOUT_DESIGN.includes(c.id));

export interface StudyDesign {
  /** none: there is no comparison, so nothing was assessed; points then say why a chosen one cannot be made. ok: assessed, nothing found. */
  level: 'none' | 'ok' | 'warn'; checks: DataCheck[]; /** how many need a look */ points: number;
  /** read depth of the compared groups, also when it is even; null without read counts */
  depth?: DepthByGroup | null;
}
const isOpen = (c: DataCheck) => c.level === 'warn' || c.level === 'stop';
export type OpenPoint = DataCheck & { from: 'input' | 'design'; key: string };
/** Every point that needs a look, once. The Check data step, its page, the Load data page and the report all count this list. */
export const openPoints = ({ input, design }: { input: DataCheck[]; design: StudyDesign }): OpenPoint[] =>
  ([['input', input], ['design', design.checks]] as const).flatMap(([from, checks]) => checks.filter(isOpen).map((c) => ({ ...c, from, key: [from, c.id, c.kind].filter(Boolean).join(' ') })));
/** What the chosen comparison can and cannot show, from the same diagnostic as the Differential abundance page. */
export function studyDesign(ctx: Parameters<typeof diagnostics>[0], checks: DataCheck[], comparable: boolean): StudyDesign {
  const own = checks.filter((c) => ABOUT_DESIGN.includes(c.id));
  if (!comparable) {
    const { st, ds, proc } = ctx, asked = !!st.design?.enabled || !!(st.groupField && (st.groupA || st.groupB));
    // a descriptive analysis has no comparison: that is a fact, not a fault
    if (!asked) return { level: 'none', checks: own.map((c) => (isOpen(c) ? { ...c, level: 'info' } : c)), points: 0 };
    if (!own.some(isOpen)) {
      const design = st.design?.enabled ? resolveDesign(ds, proc, st) : null;
      own.unshift({ id: 'groups', level: 'warn', title: design ? 'The design formula cannot be used' : 'The chosen groups cannot be compared', detail: design && !design.ok ? design.error : 'Choose two groups with at least two samples each.', settings: 'compare', action: design ? 'Change the design' : 'Choose groups' });
    }
    return { level: 'none', checks: own, points: own.filter(isOpen).length };
  }
  const review = diagnostics(ctx), see = { goto: 'differential' as const, action: 'See the design checks' };
  if (review.confoundingTitle) own.push({ id: 'confounding', level: 'warn', title: review.confoundingTitle, detail: review.confoundingDetail, ...see });
  // every point of the diagnostic counts, so that this page and Differential abundance agree; some are among the checks above
  const said = (id: DataCheck['id']) => checks.some((c) => c.id === id && c.level !== 'ok' && c.about !== 'names');
  for (const p of review.points) if (!(p.kind === 'repeats' ? said('repeats') : p.kind === 'missing' ? said('metadata') : ['choose', 'small'].includes(p.kind) && said('groups'))) own.push({ id: 'design', kind: p.kind, level: 'warn', title: p.title, detail: p.detail, ...(p.kind === 'spread' ? { goto: 'robustness' as const, action: 'See what changes' } : see) });
  const points = own.filter(isOpen).length;
  return { level: points ? 'warn' : 'ok', checks: own, points, depth: review.depth };
}
export const worst = (checks: DataCheck[]): CheckLevel => checks.some((c) => c.level === 'stop') ? 'stop' : checks.some((c) => c.level === 'warn') ? 'warn' : 'ok';
