// What the Machine learning page calculated for the data and settings of now, for the robustness page. That page only reads: it finds a
// finished result again by its key. Other data, groups, settings or choices for the models give another key, and nothing is found.
import type { Ctx } from '../../../app/context';
import type { Processed } from '../../../lib/core/types';
import { useCalculated } from '../../../workers/useTask';

interface Link { analysis: string; key: string }
let compared: (Link & { /** name in the table of the models per lineage: that table has no filter, so a name can differ from the other pages */ names: Map<string, string> }) | null = null;
let crossed: (Link & { /** where the studies are those of the Meta-analysis page */ studies: Ctx['studies'] | null }) | null = null;

export const lineageKey = (lineage: string[]) => lineage.join('|');
/** The Machine learning page calls these whenever its choices change, whether they have a result yet or not. */
export function noteCompared(ctx: Ctx, key: string, proc: Processed) { compared = { analysis: ctx.analysisKey, key, names: new Map(proc.taxa.map((t, i) => [lineageKey(proc.lineage[i]), t])) }; }
export function noteCrossed(ctx: Ctx, key: string, loaded: boolean) { crossed = { analysis: ctx.analysisKey, key, studies: loaded ? ctx.studies : null }; }

export function useSeen(ctx: Ctx) {
  const a = compared?.analysis === ctx.analysisKey ? compared : null, b = crossed?.analysis === ctx.analysisKey && (!crossed.studies || crossed.studies === ctx.studies) ? crossed : null;
  return { comparison: useCalculated('mlCompare', a?.key ?? ''), names: a?.names ?? null, cross: useCalculated('mlCrossStudy', b?.key ?? ''), /** the studies come from the Meta-analysis page */ loaded: !!b?.studies };
}
