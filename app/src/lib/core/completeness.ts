// How many samples a comparison can use. Every sample of the file has one fate, in the order in which the analysis drops them.
// Which samples are complete is decided by the model code itself (lackingFields in stats/lm), not by a rule of this file.
import { lackingFields } from '../stats/lm';
import { designSpec, kindOf } from './design';
import { isMissing, notRecorded } from './missing';
import { inNumberOrder } from './order';
import { repeatedSubjects } from './repeats';
import type { Dataset, DesignSettings, Processed, Settings } from './types';

/** used: in the analysis; missing: no value for a field of the model; other: in a group that is not compared; filtered: taken out
 * before, by the subset, the read depth or the feature filters */
export type Fate = 'used' | 'missing' | 'other' | 'filtered';
export const FATES: Fate[] = ['used', 'missing', 'other', 'filtered'];
export const NO_VALUE = 'not recorded';

export interface Fated { sample: string; fate: Fate; /** fields without a value */ lacks: string[]; /** value of the compared field */ group: string }
export interface Completeness {
  /** fields of the model: the comparison, the covariates, the subjects */ fields: string[];
  /** two groups are compared, not a number */ groups: boolean;
  samples: Fated[];
}

/** The design that the chosen fields give: the one in use, or a new one around the two groups. */
export const designWith = (st: Settings, covariates: string[], block = ''): DesignSettings => ({
  standardise: true, mainAsFactor: !st.design?.enabled || undefined, ...(st.design?.enabled ? st.design : {}), enabled: true, main: (st.design?.enabled && st.design.main) || st.groupField, covariates, block,
});

/** `design` null: the two groups are compared without a formula, so only their samples take part. */
export function completeness(all: Dataset, ds: Dataset, proc: Pick<Processed, 'samples'>, st: Settings, design: DesignSettings | null): Completeness {
  const spec = designSpec(ds, st, design ?? { enabled: true, main: st.groupField, mainAsFactor: true, covariates: [], block: '', standardise: false });
  const main = spec.main.name, analysed = new Set(proc.samples);
  return {
    fields: [main, ...spec.covariates.map((c) => c.name), ...(spec.block ? [spec.block] : [])], groups: spec.main.type !== 'numeric',
    samples: all.samples.map((sample) => {
      const meta = all.metadata[sample], group = meta?.[main] ?? '', lacks = lackingFields(meta, spec);
      const fate: Fate = !analysed.has(sample) ? 'filtered' : !design && !isMissing(group) && group !== st.groupA && group !== st.groupB ? 'other' : lacks.length ? 'missing' : 'used';
      return { sample, fate, lacks, group };
    }),
  };
}

export interface Tally { level: string; total: number; n: Record<Fate, number>; /** samples of the comparison before the incomplete ones leave */ eligible: number; /** [reference, compared], before and after */ before: [number, number]; after: [number, number] }
export function tally(c: Completeness, st: Pick<Settings, 'groupA' | 'groupB'>, level: string, rows = c.samples): Tally {
  const n: Record<Fate, number> = { used: 0, missing: 0, other: 0, filtered: 0 }, before: [number, number] = [0, 0], after: [number, number] = [0, 0];
  for (const r of rows) {
    n[r.fate]++;
    if (!c.groups || (r.group !== st.groupA && r.group !== st.groupB)) continue;
    const side = r.group === st.groupA ? 0 : 1;
    if (r.fate === 'used' || r.fate === 'missing') before[side]++;
    if (r.fate === 'used') after[side]++;
  }
  return { level, total: rows.length, n, eligible: n.used + n.missing, before, after };
}
/** One row per value of a field, for example per study. */
export function tallyBy(c: Completeness, all: Dataset, st: Pick<Settings, 'groupA' | 'groupB'>, field: string): Tally[] {
  const levels = new Map<string, Fated[]>();
  for (const r of c.samples) { const v = all.metadata[r.sample]?.[field], level = isMissing(v) ? NO_VALUE : v!.trim(), own = levels.get(level); if (own) own.push(r); else levels.set(level, [r]); }
  return inNumberOrder([...levels.keys()]).sort((a, b) => Number(a === NO_VALUE) - Number(b === NO_VALUE)).map((level) => tally(c, st, level, levels.get(level)!));
}

/** fewer samples than this in a group of one study are called too few, as for the studies of the robustness page */
export const FEW = 3;
/** the tests themselves run from this number in each group (checks.ts says what so few can show) */
const LEAST = 2;
/** the share of complete samples may differ by this much between the groups before it is mentioned */
export const UNEVEN_SHARE = 0.1;
export interface Loss { /** rows that had samples of the comparison and have none left */ gone: string[]; /** rows with too few samples in a group, which had enough before */ thin: string[]; /** complete share of each group, when they differ clearly */ uneven: [number, number] | null; /** samples that lack only an ID of their subject */ noSubject: number; subject: string }
export function losses(c: Completeness, rows: Tally[], whole: Tally, ds: Dataset, proc: Pick<Processed, 'samples'>, block: string): Loss {
  const gone = rows.filter((r) => r.eligible > 0 && !r.n.used), thin = rows.filter((r) => c.groups && r.n.used > 0 && Math.min(...r.before) >= FEW && Math.min(...r.after) < FEW);
  const share = whole.before.map((n, k) => (n ? whole.after[k] / n : NaN)) as [number, number];
  const subject = block || repeatedSubjects(ds, proc.samples)?.field || '';
  return {
    gone: gone.map((r) => r.level), thin: thin.map((r) => r.level), uneven: Math.abs(share[0] - share[1]) >= UNEVEN_SHARE ? share : null, subject,
    noSubject: subject ? c.samples.filter((r) => (r.fate === 'used' || r.fate === 'missing') && notRecorded(ds.metadata[r.sample]?.[subject])).length : 0,
  };
}

/** For each field and row, how many of the samples that can take part have no value. */
export function missingBy(c: Completeness, all: Dataset, fields: string[], rowField: string): { levels: { level: string; of: number }[]; rows: { field: string; missing: number[] }[] } {
  const own = new Map<string, string[]>();
  for (const r of c.samples) { if (r.fate !== 'used' && r.fate !== 'missing') continue; const v = all.metadata[r.sample]?.[rowField], level = isMissing(v) ? NO_VALUE : v!.trim(); const had = own.get(level); if (had) had.push(r.sample); else own.set(level, [r.sample]); }
  const levels = inNumberOrder([...own.keys()]).map((level) => [level, own.get(level)!] as const);
  return {
    levels: levels.map(([level, s]) => ({ level, of: s.length })),
    rows: fields.map((field) => { const none = kindOf(all, field) === 'groups' ? isMissing : notRecorded; return { field, missing: levels.map(([, samples]) => samples.filter((s) => none(all.metadata[s]?.[field])).length) }; }),
  };
}

const few = (names: string[]) => `${names.slice(0, 6).join(', ').replace(/, ([^,]*)$/, names.length > 6 ? ', $1' : ' and $1')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}`;
const percent = (x: number) => `${Math.round(100 * x)}%`;
/** What the chosen fields do to the samples, one sentence each; nothing where they do no harm. `field` names the rows. */
export function lossNotes(c: Completeness, rows: Tally[], whole: Tally, loss: Loss, all: Dataset, st: Pick<Settings, 'groupA' | 'groupB'>, field: string): { id: 'few' | 'bare' | 'gone' | 'thin' | 'uneven' | 'subject' | 'population'; text: string }[] {
  const out: ReturnType<typeof lossNotes> = [], own = (level: string) => c.samples.filter((r) => { const v = all.metadata[r.sample]?.[field]; return r.fate === 'missing' && (isMissing(v) ? NO_VALUE : v!.trim()) === level; });
  const small = c.groups ? [st.groupA, st.groupB].filter((_, k) => whole.after[k] < LEAST) : whole.n.used < FEW ? ['the comparison'] : [];
  if (small.length) out.push({ id: 'few', text: `Too few samples are left: ${c.groups ? small.map((g) => `${whole.after[g === st.groupA ? 0 : 1]} in ${g}`).join(' and ') : whole.n.used}. At least ${c.groups ? `${LEAST} are needed in each group` : `${FEW} are needed`}, and a useful comparison needs many more.` });
  // the row of the samples without a value of a field that the model needs is empty by itself
  const bare = c.fields.includes(field) ? own(NO_VALUE).length : 0, gone = bare ? loss.gone.filter((level) => level !== NO_VALUE) : loss.gone;
  if (bare) out.push({ id: 'bare', text: `${bare} ${bare === 1 ? 'sample has' : 'samples have'} no ${field} and ${bare === 1 ? 'is' : 'are'} left out.` });
  if (gone.length) {
    const why = [...new Set(gone.flatMap((level) => { const s = own(level); return c.fields.filter((f) => s.every((r) => r.lacks.includes(f))); }))];
    out.push({ id: 'gone', text: `${few(gone)} ${gone.length === 1 ? 'loses' : 'lose'} every sample${why.length ? `: ${few(why)} ${why.length === 1 ? 'is' : 'are'} not recorded there` : ''}. The result says nothing about ${gone.length === 1 ? 'it' : 'them'}.` });
  }
  if (loss.thin.length) out.push({ id: 'thin', text: `${few(loss.thin)} ${loss.thin.length === 1 ? 'keeps' : 'keep'} fewer than ${FEW} samples in one of the groups.` });
  if (loss.uneven) out.push({ id: 'uneven', text: `The values are not equally complete in the two groups: ${percent(loss.uneven[0])} of ${st.groupA} and ${percent(loss.uneven[1])} of ${st.groupB} can be used. If values are missing for a reason that has to do with the groups, the result can be biased.` });
  if (loss.noSubject) out.push({ id: 'subject', text: `${loss.noSubject} ${loss.noSubject === 1 ? 'sample has' : 'samples have'} no ${loss.subject}, so it is not known whether ${loss.noSubject === 1 ? 'it repeats' : 'they repeat'} a subject${c.fields.includes(loss.subject) ? ', and they are left out' : ''}.` });
  // samples without a value for the comparison itself are not lost to the other fields
  const lost = c.samples.filter((r) => r.fate === 'missing' && !r.lacks.includes(c.fields[0])).length;
  if (lost && whole.n.used) out.push({ id: 'population', text: `Adjusting changes the samples and not only the model: ${whole.n.used} of ${whole.n.used + lost} are left. A result that differs from the one without these fields can come from either.` });
  return out;
}
