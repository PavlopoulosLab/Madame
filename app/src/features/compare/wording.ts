// Words and lists shared by the pages that compare groups. No React here, so the sentences can be tested in Node.
import { groupsOf, rankLabel } from '../../lib/core/process';
import { isMissing } from '../../lib/core/missing';
import type { Dataset, Processed, Settings } from '../../lib/core/types';
import { hitDirection, requiredVotes, type DARow, type MethodDef } from '../../lib/methods/da';
import { fmtPct } from '../../ui/format';

type Named = Pick<Processed, 'rank' | 'unranked'>;

/** "genus-level taxa", "pathway-level features", or "features" when the table came without a taxonomy */
export function rowsName(ds: Dataset, proc: Named): string {
  if (proc.unranked && !ds.rankNames) return 'features';
  return `${rankLabel(ds, proc).toLowerCase()}-level ${ds.rankNames ? 'features' : 'taxa'}`;
}
/** the plain word for n rows: taxon / taxa, or feature / features */
export function rowsNoun(ds: Dataset, proc: Named, n: number): string {
  const feature = !!ds.rankNames || !!proc.unranked;
  return n === 1 ? (feature ? 'feature' : 'taxon') : feature ? 'features' : 'taxa';
}

/** hitName inside a sentence: "consensus", or the short name of the only method */
export const hitWord = (methods: MethodDef[]) => (methods.length === 1 ? methods[0].short : 'consensus');

/** How to read the sign of an effect: two groups, or the change along a numeric variable. */
export function sides({ contrast, st }: { contrast: { a: string; b: string; numeric: boolean }; st: Settings }): { up: string; down: string } {
  if (!contrast.numeric) return { up: `Higher in ${contrast.b}`, down: `Lower in ${contrast.b}` };
  const variable = st.design?.main || st.groupField;
  return { up: `Increases with ${variable}`, down: `Decreases with ${variable}` };
}
/** The side of a hit inside a sentence: "higher in Control", or "decreases with age" */
export function hitSide(dir: 'up' | 'down', { contrast, st }: Parameters<typeof sides>[0]): string {
  if (contrast.numeric) return `${dir === 'up' ? 'increases' : 'decreases'} with ${st.design?.main || st.groupField}`;
  return `higher in ${dir === 'up' ? contrast.b : contrast.a}`;
}

// ---------- the answer of the differential page ----------
export const NAMED = 5; // taxa named per direction in the answer
export interface AnswerInput { da: DARow[]; methods: MethodDef[]; ds: Dataset; proc: Named; st: Settings; contrast: { a: string; b: string; numeric: boolean } }
export interface Answer { headline: string; rule: string; up: DARow[]; down: DARow[] }

/** Hits in one direction, the best supported first, then the largest change. */
const strongest = (rows: DARow[]) => [...rows].sort((a, b) => b.nSig - a.nSig || Math.abs(b.consensusEffect) - Math.abs(a.consensusEffect));

export function answer({ da, methods, ds, proc, st, contrast }: AnswerInput): Answer {
  const up = strongest(da.filter((r) => hitDirection(r, methods, st.alpha) === 'up'));
  const down = strongest(da.filter((r) => hitDirection(r, methods, st.alpha) === 'down'));
  const n = up.length + down.length, votes = requiredVotes(methods.length), single = methods.length === 1;
  const all = `${da.length.toLocaleString('en-US')} ${rowsNoun(ds, proc, da.length)}`;
  const variable = st.design?.main || st.groupField;
  const headline = !n ? (single ? `No ${rowsNoun(ds, proc, 1)} passed the cut-off` : `No ${rowsNoun(ds, proc, 1)} met the agreement rule`)
    // the vote is an exploratory rule: the sentence says what was met, not that so many taxa truly differ
    : `${n} of ${all} ${single ? `${n === 1 ? 'passes' : 'pass'} the cut-off of the ${methods[0].name}` : `${n === 1 ? 'meets' : 'meet'} the agreement rule`}, ${contrast.numeric ? `change with ${variable}` : `${contrast.b} vs ${contrast.a}`}`;
  const rule = single
    ? `Only one method fits this design, so a ${rowsNoun(ds, proc, 1)} is listed when the ${methods[0].name} finds it (FDR below ${st.alpha}); no second method confirms it.`
    : `A ${rowsNoun(ds, proc, 1)} is listed when at least ${votes} of ${methods.length} methods find it (FDR below ${st.alpha} in each) in the same direction, more than find the opposite, and the median change points that way.`;
  return { headline, rule, up, down };
}

/** The group averages move against the call: a few samples dominate the average, or the covariates explain it. */
export const averagesDisagree = (r: DARow) => r.consensusEffect !== 0 && (r.meanB - r.meanA) * r.consensusEffect < 0;

/** "11.7% → 1.0%" for two groups; "+0.42" (log2, per unit) for a numeric variable */
export const hitChange = (r: DARow, { contrast }: Pick<AnswerInput, 'contrast'>): string => (contrast.numeric
  ? `${r.consensusEffect > 0 ? '+' : ''}${r.consensusEffect.toFixed(2)}`
  : `${fmtPct(r.meanA)} → ${fmtPct(r.meanB)}`);

// ---------- samples without a group ----------
/** two different groups with at least two samples each are chosen */
export const twoGroups = ({ st, idxA, idxB }: { st: Settings; idxA: number[]; idxB: number[] }) => st.groupA !== st.groupB && idxA.length >= 2 && idxB.length >= 2;
export interface UsableGroups { groups: Record<string, number[]>; missing: number; small: string[] }
/** The groups a test can use. Samples without a value, and groups of one, are left out and counted. */
export function usableGroups(ds: Dataset, samples: string[], field: string): UsableGroups {
  const labelled = [...groupsOf(ds, samples, field)].filter(([l]) => !isMissing(l));
  return {
    groups: Object.fromEntries(labelled.filter(([, v]) => v.length >= 2)),
    missing: samples.length - labelled.reduce((n, [, v]) => n + v.length, 0),
    small: labelled.filter(([, v]) => v.length < 2).map(([l]) => l),
  };
}
/** "6 samples without a value for arm are left out." or '' */
export function leftOutText(missing: number, field: string, small: string[] = []): string {
  return [
    missing ? `${missing} ${missing === 1 ? 'sample' : 'samples'} without a value for ${field} ${missing === 1 ? 'is' : 'are'} left out.` : '',
    small.length ? `Groups with a single sample are left out: ${small.slice(0, 5).join(', ')}${small.length > 5 ? '…' : ''}.` : '',
  ].filter(Boolean).join(' ');
}
