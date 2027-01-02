// Shared and study-specific taxa: in which studies a taxon is found, is common, or differs. Every study keeps its own samples and
// denominators; nothing is pooled. Where a study says nothing about a taxon, that is kept apart from a "no".
import { isMissing } from '../core/missing';
import { sayer, type Say } from '../core/studyIdentity';
import { groupsOf, processDataset } from '../core/process';
import { occurrence, type Occurrence } from '../core/occurrence';
import type { EntitySet, Unknown } from '../core/sets';
import { RANKS, type Settings } from '../core/types';
import { subProgress } from '../progress';
import { hitDirection, runDA, twoGroupMethods, type DARow } from './da';
import type { Comparison, Value } from './changes';
import { harmonise, type MetaRow, type Study, type StudyEffects } from './meta';

/** zero: the taxon is a row of the study's table and has no read in any sample */
export type Presence = { at: number } | 'zero' | Extract<Unknown, 'absent' | 'shared'>;
export interface CrossTaxon { taxon: string; labels: string[]; lineage: string[]; in: Presence[]; a: (Occurrence | null)[]; b: (Occurrence | null)[] }

const unnamed = (name: string) => /^(unassigned|unclassified)/i.test(name);

/** Taxa matched across the studies by name, as in the meta-analysis, with their occurrence in both groups of each study. `eff` must
 * come from tables without feature filters, so that a rare taxon is not taken for an absent one. */
export function crossTaxa(eff: StudyEffects[], studies: Study[], rank: Settings['rank'], detection: number): { taxa: CrossTaxon[]; unnamed: number } {
  const groups = harmonise(eff, rank), at = RANKS.indexOf(rank);
  // rows without a read leave the table before the analysis: their names are looked up in the file
  const inFile = studies.map((s) => new Set(s.ds.features.map((f) => (s.ds.taxonomy[f]?.some(Boolean) ? s.ds.taxonomy[f][at] : f) ?? '')));
  const taxa = groups.filter((g) => !unnamed(g.name)).map((g): CrossTaxon => {
    const where = g.members.map((i, s): Presence => (i !== null ? { at: i } : g.matched[s].length ? 'shared' : g.labels.some((l) => inFile[s].has(l.replace(/ \(.*\)$/, ''))) ? 'zero' : 'absent'));
    const side = (idx: 'idxA' | 'idxB') => where.map((w, s) => (typeof w === 'object' ? occurrence(eff[s].proc.rel[w.at], eff[s][idx], detection) : w === 'zero' ? { n: 0, of: eff[s][idx].length, mean: 0, median: 0 } : null));
    const first = where.findIndex((w) => typeof w === 'object'), row = where[first];
    return { taxon: g.name, labels: g.labels, lineage: first >= 0 && typeof row === 'object' ? eff[first].proc.lineage[row.at] : [], in: where, a: side('idxA'), b: side('idxB') };
  });
  return { taxa, unnamed: groups.length - taxa.length };
}
/** Both groups of a study together, from their own numbers of samples. */
export const whole = (a: Occurrence | null, b: Occurrence | null): { n: number; of: number } | null => (a && b ? { n: a.n + b.n, of: a.of + b.of } : null);

export type Result = 'up' | 'down' | 'ns' | 'filtered' | 'untested';
/** The comparison inside one study, with the filters, methods and agreement rule of the differential page. `taxa` is keyed by lineage:
 * a name that needs "(Family)" beside it in the whole table may not need it once the filters have removed the other one. */
export interface StudyTest { study: string; taxa: Record<string, Result>; tested: number; error: string }
const lineKey = (lineage: string[]) => lineage.join('|');
export function testStudies(studies: Study[], st: Settings): StudyTest[] {
  return studies.map((s, k) => subProgress(k / studies.length, (k + 1) / studies.length, () => {
    // the covariates of the page's design may not exist in the other studies, so each has the plain two-group comparison
    const proc = processDataset(s.ds, { ...st, design: undefined, normalisation: 'relative' }), g = groupsOf(s.ds, proc.samples, s.field), a = g.get(s.a) ?? [], b = g.get(s.b) ?? [];
    if (a.length < 2 || b.length < 2 || proc.taxa.length < 2) return { study: s.name, taxa: {}, tested: 0, error: 'too few samples or taxa after the filters' };
    const methods = twoGroupMethods(proc.isRelative), rows = runDA(proc, a, b, st.alpha);
    const estimated = (r: DARow) => methods.some((m) => Number.isFinite(r.methods[m.id]?.q));
    return { study: s.name, tested: rows.filter(estimated).length, error: '', taxa: Object.fromEntries(rows.map((r) => [lineKey(r.lineage), estimated(r) ? hitDirection(r, methods, st.alpha) : 'untested'])) };
  }));
}
/** What the test of a study found for a taxon, or null where the study has no row that stands for it. */
export function resultOf(t: CrossTaxon, s: number, eff: StudyEffects[], tests: StudyTest[]): Result | null {
  const w = t.in[s];
  if (w === 'absent' || w === 'shared') return null;
  if (tests[s].error) return 'untested';
  return (w !== 'zero' && tests[s].taxa[lineKey(eff[s].proc.lineage[w.at])]) || 'filtered';
}

export type Membership = 'detected' | 'prevalent' | 'significant' | 'up' | 'down';
/** these need the comparison inside every study */
export const needsTests = (m: Membership) => m !== 'detected' && m !== 'prevalent';
export interface Rule { membership: Membership; /** share of a study's samples */ prevalence: number }

/** What one study says about one taxon under the rule: a member, not a member, or why it cannot tell. */
export function verdict(t: CrossTaxon, s: number, rule: Rule, eff: StudyEffects[], tests: StudyTest[] | null): boolean | Unknown {
  const w = t.in[s];
  if (w === 'absent' || w === 'shared') return w;
  const o = whole(t.a[s], t.b[s])!;
  if (!o.of) return 'untested';
  if (rule.membership === 'detected') return o.n > 0;
  if (rule.membership === 'prevalent') return o.n > 0 && o.n / o.of >= rule.prevalence;
  const r = tests ? resultOf(t, s, eff, tests)! : 'untested';
  return r === 'filtered' || r === 'untested' ? r : rule.membership === 'significant' ? r !== 'ns' : r === rule.membership;
}
export function studySets(taxa: CrossTaxon[], eff: StudyEffects[], rule: Rule, tests: StudyTest[] | null, colors: string[]): EntitySet[] {
  return eff.map((e, s) => {
    const members = new Set<string>(), unknown = new Map<string, Unknown>();
    for (const t of taxa) { const v = verdict(t, s, rule, eff, tests); if (v === true) members.add(t.taxon); else if (v !== false) unknown.set(t.taxon, v); }
    return { id: `${s} ${e.study}`, name: e.study, members, unknown, color: colors[s % colors.length] };
  });
}

const TECHNOLOGY = /platform|sequenc|instrument|primer|hypervariable|library|extraction|assay/i;
/** this share of the names in one table only is called many */
const MANY = 1 / 3;
const list = (x: Iterable<string>) => [...new Set(x)].join(', ');
/** Reasons why the same name, or its absence, may not mean the same in every study. */
export function cautions(studies: Study[], eff: StudyEffects[], taxa: CrossTaxon[], /** the words of what the parts are, see core/studyIdentity */ say: Say = sayer()): string[] {
  const out: string[] = [], of = (test: (s: Study, k: number) => unknown) => studies.filter(test).map((s) => s.name);
  const sample = new Map<string, Set<string>>();
  studies.forEach((s, k) => s.ds.samples.forEach((id, j) => {
    if (s.ds.metadata[id]?.[s.field] !== s.a && s.ds.metadata[id]?.[s.field] !== s.b) return;
    let total = 0, found = 0;
    for (const row of s.ds.counts) { total += row[j]; if (row[j] > 0) found++; }
    const key = `${id}|${found}|${total.toPrecision(9)}`, own = sample.get(key);
    if (own) own.add(String(k)); else sample.set(key, new Set([String(k)]));
  }));
  const twice = [...sample.values()].filter((x) => x.size > 1).length;
  if (twice) out.push(say`${twice} ${twice === 1 ? 'sample is' : 'samples are'} in more than one study. The studies are then not independent: remove one of them.`);

  const a = new Set(studies.map((s) => s.a)), b = new Set(studies.map((s) => s.b));
  if (a.size > 1 || b.size > 1) out.push(`The groups have different names: ${[...new Set(studies.map((s) => `${s.b} vs ${s.a}`))].join('; ')}. Check that they mean the same comparison.`);

  const relative = of((s) => s.ds.isRelative), counts = of((s) => !s.ds.isRelative);
  if (relative.length && counts.length) out.push(`Read counts (${list(counts)}) stand beside proportions (${list(relative)}). Counts are compared as proportions here, but how many reads are behind the proportions is not known, and with fewer reads a rare taxon is missed more often.`);
  const bare = of((_, k) => eff[k].proc.unranked);
  if (bare.length && bare.length < studies.length) out.push(`${list(bare)} ${bare.length === 1 ? 'has' : 'have'} no taxonomy, so rows are matched by their own names.`);

  const tables = new Map(studies.map((s) => [`${s.ds.name}|${s.ds.source}`, s.ds.provenance ? [s.ds.provenance.repository, s.ds.provenance.pipeline].filter(Boolean).join(', ') : s.ds.name]));
  if (tables.size > 1) out.push(say`The studies come from ${tables.size} tables (${list(tables.values())}). Check that they used the same kind of sequencing and the same reference database: a taxon can be missing from one table only because the method cannot see it.`);
  for (const f of new Set(studies.flatMap((s) => s.ds.metaFields))) {
    if (!TECHNOLOGY.test(f)) continue;
    const values = studies.map((s) => list(s.ds.samples.map((id) => s.ds.metadata[id]?.[f] ?? '').filter((v) => !isMissing(v)).sort()));
    const known = values.filter(Boolean);
    if (new Set(known).size > 1 && known.every((v) => v.length <= 80)) out.push(say`The studies differ in ${f}: ${studies.flatMap((s, k) => (values[k] ? [`${s.name}: ${values[k]}`] : [])).join('; ')}.`);
  }
  const single = taxa.filter((t) => t.in.filter((w) => w !== 'absent').length === 1).length;
  if (single > MANY * taxa.length) out.push(say`${single} of ${taxa.length} names are in the table of one study only. Besides biology, this can come from another reference database or from other names for the same taxon.`);
  const shared = taxa.filter((t) => t.in.includes('shared')).length;
  if (shared) out.push(say`${shared} ${shared === 1 ? 'name fits' : 'names fit'} several rows of one study, and none of them holds nearly all of the reads. There it is not judged.`);
  return out;
}

/** The same studies with one of them silent: its samples count nowhere, and every taxon keeps the name it has with all studies. */
export const withoutStudy = (eff: StudyEffects[], left: number): StudyEffects[] => eff.map((e, s) => (s === left ? { ...e, nA: 0, nB: 0 } : e));

const pooled = (r: MetaRow): Value => ({ effect: r.fit.est, p: r.fit.p, q: r.q, ci: r.fit.ci });
/** Two pooled results, side by side. `missing` says why a taxon is pooled on the other side only. */
export function pooledChange(from: MetaRow[], to: MetaRow[], about: Omit<Comparison, 'rows' | 'pName' | 'effectName'>, missing: { from: string; to: string }): Comparison {
  const a = new Map(from.map((r) => [r.taxon, r])), b = new Map(to.map((r) => [r.taxon, r]));
  return { ...about, pName: 'FDR', effectName: 'pooled log2 fold change', rows: [...new Set([...a.keys(), ...b.keys()])].map((taxon) => {
    const x = a.get(taxon), y = b.get(taxon);
    return { taxon, from: x ? pooled(x) : null, to: y ? pooled(y) : null, ...((!x || !y) && { lostBecause: x ? missing.to : missing.from }) };
  }) };
}
