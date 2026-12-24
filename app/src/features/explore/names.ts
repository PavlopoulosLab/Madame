// What the exploration views call groups and taxa: samples without a value for the grouping field stay visible as
// "no value" (and are left out of every test), and tables without a taxonomy are described as features, not ranks.
import type { Ctx } from '../../app/context';
import { isMissing } from '../../lib/core/missing';
import { rankLabel } from '../../lib/core/process';
import { RANKS } from '../../lib/core/types';
import { fmtP } from '../../ui/format';

export const levelName = (level: string) => (isMissing(level) ? 'no value' : level);

export interface TestedGroups {
  /** the groups that have a value and at least one sample */
  levels: string[];
  /** indices of their samples, and the group of each */
  keep: number[];
  labels: string[];
  /** samples left out because they have no value */
  left: number;
}

/** The groups a test across all groups may use. */
export function testedGroups(ctx: Pick<Ctx, 'levels' | 'groups' | 'proc'>): TestedGroups {
  const levels = ctx.levels.filter((l) => !isMissing(l) && ctx.groups.get(l)?.length);
  const group = new Map(levels.flatMap((l) => ctx.groups.get(l)!.map((j) => [j, l] as const)));
  const keep = ctx.proc.samples.map((_, j) => j).filter((j) => group.has(j));
  return { levels, keep, labels: keep.map((j) => group.get(j)!), left: ctx.proc.samples.length - keep.length };
}
/** A test across groups needs two groups and at least one group with two samples. */
export const testable = (t: TestedGroups) => t.levels.length > 1 && t.levels.length < t.keep.length;
/** " 3 samples without a value for site are not tested." or nothing */
export const leftText = (t: TestedGroups, field: string) =>
  t.left ? ` ${t.left} sample${t.left === 1 ? '' : 's'} without a value for ${field} ${t.left === 1 ? 'is' : 'are'} not tested.` : '';

/** The part of a distance matrix that belongs to some samples (the matrix itself when all are kept). */
export const subMatrix = (D: number[][], keep: number[]) => (keep.length === D.length ? D : keep.map((a) => keep.map((b) => D[a][b])));

/** Names of the levels of the tree down to the analysed one. */
export function depthNames(ctx: Pick<Ctx, 'ds' | 'proc'>): string[] {
  const names: string[] = (ctx.ds.rankNames ?? RANKS).slice(0, RANKS.indexOf(ctx.proc.rank) + 1);
  names[names.length - 1] = rankLabel(ctx.ds, ctx.proc);
  return names;
}

/** "p = 0.023", and "p < 1e-16" where the number is only a bound */
export const pText = (p: number) => { const t = fmtP(p); return t.startsWith('<') ? `p ${t}` : `p = ${t}`; };
