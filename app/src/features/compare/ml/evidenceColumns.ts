// The machine-learning numbers of this visit for the file of "How robust is each finding?". They stand in columns of their own behind
// the evidence, with the words and counts of the page, and nothing is added up. What was not calculated is empty, and a column says so.
import type { Ctx } from '../../../app/context';
import { keptNow } from '../../../app/kept';
import { ONE, sayer } from '../../../lib/core/studyIdentity';
import { fitted } from '../../../lib/io/sessionParts';
import type { EvidenceRow } from '../../../lib/methods/evidence';
import { criterionOf, knownRule, ruleText, START, type Rule } from './agreement';
import { lineageKey, type useSeen } from './seen';
import { times } from './sentences';
import { crossRule, inLeftOut, inModels, type Line } from './taxonEvidence';

const NOT = 'not calculated in this visit for these data, settings and models';
type Part = [name: string, text: (l: Line) => string];

export function modelColumns({ contrast: { a, b } }: Pick<Ctx, 'contrast'>, rows: Pick<EvidenceRow, 'taxon' | 'lineage' | 'dir'>[], { comparison: e, names, cross: out, loaded }: ReturnType<typeof useSeen>): { head: string[]; cells: string[][] } {
  const rule = fitted<Rule>(keptNow()['view ml rule'], START, knownRule), c = criterionOf(rule), fits = e?.plan.repeats.flat().length ?? 0;
  const plain = (s: string) => (s === '–' ? '' : s), result: Part = ['result', (l) => l.word + (l.why ? ` (${l.why})` : '')], points: Part = ['points to', (l) => (l.sign ? (l.sign > 0 ? b : a) : '')];
  const block = (name: string, status: string, lines: Line[][], parts: Part[]) => {
    const models = lines[0]?.map((l) => l.name) ?? []; // the same in every row
    return {
      head: [`${name}: status`, ...(models.length ? models.flatMap((m) => parts.map(([p]) => `${name}, ${m}: ${p}`)) : parts.map(([p]) => `${name}: ${p}`))],
      cells: rows.map((_, i) => [status, ...(models.length ? lines[i].flatMap((l) => parts.map(([, text]) => plain(text(l)))) : parts.map(() => ''))]),
    };
  };
  const name = (r: (typeof rows)[number]) => names?.get(lineageKey(r.lineage));
  const own = block('machine learning, compared models', e ? `calculated on the same samples as the tests, so not independent of them; counts are of ${times(fits, 'training set')}; a taxon counts for a model when ${ruleText(c, fits)}` : NOT,
    e ? rows.map((r) => inModels(e, name(r), r.dir, c, rule.measure)) : [], [result, ['selected in training sets', (l) => l.selected], [`in the top ${rule.kind === 'top' ? rule.n : 20} of training sets`, (l) => l.top], ['median rank', (l) => l.rank], points]);
  const lines = out ? rows.map((r) => inLeftOut(out, name(r) ?? r.taxon, r.dir)) : [], unit = out?.options.unit ?? 'study', say = sayer(unit), left = block('machine learning, trained without one study',
    lines[0]?.length ? `calculated; counts are of the models that could use the taxon, each trained without one ${ONE[unit]}${loaded ? ' of the Meta-analysis page' : ''}; selected means ${[...new Set(lines[0].map((l) => crossRule(l.id)))].join(', or ')}` : out ? say('not calculated: the last run left out no study') : NOT,
    lines, [result, ['selected in', (l) => l.selected], ['ranks', (l) => l.rank], points]);
  return { head: [...own.head, ...left.head], cells: rows.map((_, i) => [...own.cells[i], ...left.cells[i]]) };
}
