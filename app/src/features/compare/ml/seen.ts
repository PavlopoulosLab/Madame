// What the Machine learning page calculated for the data and settings of now, for the robustness page. That page only reads: it finds a
// finished result again by its key. Other data, groups, settings or choices for the models give another key, and nothing is found.
import type { Ctx } from '../../../app/context';
import { useStudyIdentity } from '../../../app/studyIdentity';
import type { Processed } from '../../../lib/core/types';
import { useCalculated } from '../../../workers/useTask';

interface Link { analysis: string; key: string; /** field and kind of the split at that time, '' where the result does not depend on it: the choice can change on another page */ split: string }
let compared: (Link & { /** name in the table of the models per lineage: that table has no filter, so a name can differ from the other pages */ names: Map<string, string> }) | null = null;
let crossed: (Link & { /** where the studies are those of the Meta-analysis page */ studies: Ctx['studies'] | null }) | null = null;

export const lineageKey = (lineage: string[]) => lineage.join('|');
/** The Machine learning page calls these whenever its choices change, whether they have a result yet or not. */
export function noteCompared(ctx: Ctx, key: string, proc: Processed, split: string) { compared = { analysis: ctx.analysisKey, key, split, names: new Map(proc.taxa.map((t, i) => [lineageKey(proc.lineage[i]), t])) }; }
export function noteCrossed(ctx: Ctx, key: string, loaded: boolean, split: string) { crossed = { analysis: ctx.analysisKey, key, split, studies: loaded ? ctx.studies : null }; }

export function useSeen(ctx: Ctx) {
  const now = useStudyIdentity(ctx.ds, ctx.st).key, fits = (l: Link | null) => l?.analysis === ctx.analysisKey && (!l.split || l.split === now);
  const a = fits(compared) ? compared : null, b = crossed && fits(crossed) && (!crossed.studies || crossed.studies === ctx.studies) ? crossed : null;
  return { comparison: useCalculated('mlCompare', a?.key ?? ''), names: a?.names ?? null, cross: useCalculated('mlCrossStudy', b?.key ?? ''), /** the studies come from the Meta-analysis page */ loaded: !!b?.studies };
}
