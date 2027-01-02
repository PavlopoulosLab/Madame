// What the models of this visit say about one finding, each with its counts and one of a few fixed words. Nothing is added up: the models
// saw the same samples as the tests.
import { MANY, ONE } from '../../../lib/core/studyIdentity';
import { crossSelection, SELECTION_RULE, type CrossOutput } from '../../../lib/ml/crossStudy';
import { foldRanks, stability, TOP, type Criterion } from '../../../lib/ml/stability';
import type { Evaluation, ModelId } from '../../../lib/ml/types';
import { measureFor, modelSets, type Measure } from './agreement';
import { LEARNS_FEW, modelInfo } from './models';
import { listed } from './sentences';

export type Word = 'supports' | 'tested without support' | 'not selected' | 'filtered' | 'not available';
export const WORDS: Record<Word, string> = {
  supports: 'the taxon counts for the model under the rule, and does not point to the other group',
  'tested without support': 'the model could use it, but it does not count under the rule, or it points to the other group',
  'not selected': 'the model could use it and never gave it a weight',
  filtered: 'removed by the filter in every training set, so the model never saw it',
  'not available': 'the model says nothing about its taxa, or the taxon has no row that could be used',
};
export interface Line { id: ModelId; name: string; word: Word; /** counts, in words */ selected: string; top: string; rank: string; /** 1: the compared group, -1: the reference, 0: the model gives no direction */ sign: number; why?: string }

/** `taxon`: its name in the table of the models, or undefined when that has no such row. `dir`: the direction of the finding. */
export function inModels(e: Evaluation, taxon: string | undefined, dir: 'up' | 'down', rule: Criterion, measure: Measure): Line[] {
  const { sets, without } = modelSets(e.runs.filter((r) => !r.error), rule, measure, e.taxa, () => ''), top = rule.kind === 'top' ? rule.n : TOP;
  return e.runs.map((run): Line => {
    const name = modelInfo(run.id)!.name, n = run.folds.length, line = { id: run.id, name, selected: '–', top: '–', rank: '–', sign: 0 };
    if (run.error) return { ...line, word: 'not available', why: 'the model could not be fitted' };
    if (!taxon) return { ...line, word: 'not available', why: 'no row with this name in the table of the models' };
    const by = measureFor(run, measure), row = stability(run, { by, top }).find((r) => r.feature === taxon), few = LEARNS_FEW.includes(run.id);
    if (!row) return { ...line, word: 'filtered' };
    const ranks = foldRanks(run, by), offered = run.folds.filter((f) => f.features.includes(taxon)).length, set = sets.find((s) => s.id === run.id);
    const known = { ...line, sign: row.sign, selected: few ? `${Math.round(row.selected * n)} of ${n}` : `keeps all, ${offered} of ${n}`,
      ...(Number.isFinite(row.inTop) ? { top: `${Math.round(row.inTop * n)} of ${n}`, rank: `${+row.medianRank.toFixed(1)} of ${ranks.features.length}` } : {}) };
    if (few && !row.selected) return { ...known, rank: '–', word: 'not selected' };
    if (!set) return { ...known, word: 'not available', why: `it ${without.find((w) => w.name === name)?.why ?? 'has no importance for its taxa'}` };
    if (!set.members.has(taxon)) return { ...known, word: 'tested without support' };
    return row.sign && row.sign > 0 !== (dir === 'up') ? { ...known, word: 'tested without support', why: 'it points to the other group' } : { ...known, word: 'supports' };
  });
}

export const crossRule = (id: ModelId) => (LEARNS_FEW.includes(id) ? SELECTION_RULE.sparse : SELECTION_RULE.other(TOP));
/** How many models that were trained without one study selected the taxon; it counts when more than half of those that could did. */
export function inLeftOut(out: CrossOutput, taxon: string, dir: 'up' | 'down'): Line[] {
  const cells = out.cells.filter((c) => c.scheme === 'loso'), ids = [...new Set(cells.flatMap((c) => c.runs.map((r) => r.id)))], j = out.taxa.indexOf(taxon);
  return ids.map((id): Line => {
    const fitted = cells.filter((c) => c.runs.some((r) => r.id === id && !r.error)).length, line = { id, name: modelInfo(id)!.name, selected: '–', top: '', rank: '–', sign: 0 };
    if (!fitted) return { ...line, word: 'not available', why: 'the model could not be fitted' };
    if (j < 0) return { ...line, word: 'not available', why: `no row with this name in the tables of the ${MANY[out.options.unit]}` };
    const t = crossSelection(out, id).find((x) => x.taxon === taxon);
    if (!t) return cells.some((c) => c.panel.rare.includes(j)) ? { ...line, word: 'filtered' } : { ...line, word: 'not available', why: `no row in the table of a training ${ONE[out.options.unit]}` };
    const chosen = t.studies.filter((s) => s.status === 'selected'), missed = t.studies.filter((s) => s.status === 'not selected').map((s) => s.leftOut), never = t.studies.filter((s) => s.status === 'not offered' || s.status === 'no row').map((s) => s.leftOut);
    const signed = out.cells.some((c) => c.runs.some((r) => r.id === id && r.folds.some((f) => f.weights))), way = signed ? Math.sign(chosen.reduce((n, s) => n + Math.sign(s.value), 0)) : 0, ranks = chosen.map((s) => s.rank).sort((a, b) => a - b);
    const known = { ...line, selected: `${t.selected} of ${t.of}`, sign: way, rank: ranks.length ? (ranks[0] === ranks[ranks.length - 1] ? `${ranks[0]}` : `${ranks[0]} to ${ranks[ranks.length - 1]}`) : '–',
      why: [missed.length && chosen.length && `not without ${listed(missed)}`, never.length && `not offered without ${listed(never)}`].filter(Boolean).join('; ') || undefined };
    if (!t.selected) return { ...known, word: LEARNS_FEW.includes(id) ? 'not selected' : 'tested without support' };
    return { ...known, word: t.selected > t.of / 2 && (!way || way > 0 === (dir === 'up')) ? 'supports' : 'tested without support' };
  });
}
