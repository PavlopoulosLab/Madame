// The part "Predictive evidence" of the evidence for one finding. It reads results of this visit and never trains.
import { useMemo } from 'react';
import type { Ctx } from '../../../app/context';
import { useKept } from '../../../app/kept';
import { ONE, sayer } from '../../../lib/core/studyIdentity';
import type { EvidenceRow } from '../../../lib/methods/evidence';
import { rowsNoun } from '../wording';
import { criterionOf, knownRule, ruleText, START, type Rule } from './agreement';
import { lineageKey, useSeen } from './seen';
import { times } from './sentences';
import { crossRule, inLeftOut, inModels, WORDS, type Line, type Word } from './taxonEvidence';

export default function TaxonInModels({ ctx, r }: { ctx: Ctx; r: EvidenceRow }) {
  const { comparison: e, names, cross: out, loaded } = useSeen(ctx), unit = out?.options.unit ?? 'study', say = sayer(unit), [rule] = useKept<Rule>('view ml rule', START, knownRule), name = names?.get(lineageKey(r.lineage)), { a, b } = ctx.contrast;
  const own = useMemo(() => e && inModels(e, name, r.dir, criterionOf(rule), rule.measure), [e, name, r.dir, rule]), left = useMemo(() => out && inLeftOut(out, name ?? r.taxon, r.dir), [out, name, r.taxon, r.dir]);
  const open = <button type="button" className="link-btn" onClick={() => ctx.goto('ml')}>Prediction page</button>, said = [...(own ?? []), ...(left ?? [])], fits = e?.plan.repeats.flat().length ?? 0;
  const table = (head: string[], lines: Line[], cells: (l: Line) => string[]) => <div className="ev-wide"><table className="data" data-nosort><thead><tr>{['Model', ...head, 'Points to', 'Result'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
    <tbody>{lines.map((l) => <tr key={l.id}><td>{l.name}</td>{cells(l).map((c, k) => <td key={k}>{c}</td>)}<td>{l.sign ? (l.sign > 0 ? b : a) : '–'}</td><td>{l.word === 'supports' ? <b>{l.word}</b> : l.word}{l.why && <small>{l.why}</small>}</td></tr>)}</tbody></table></div>;
  return <>
    <p className="small">The models were trained on the same samples as the tests above, so this is not independent evidence. Nothing here is counted into the columns of the table.</p>
    <div className="ev-parts">
      <div><h4>Compared models</h4>{own ? <>{table(['Selected', `In the top ${rule.kind === 'top' ? rule.n : 20}`, 'Median rank'], own, (l) => [l.selected, l.top, l.rank])}
        <p className="small muted">Counts are of {times(fits, 'training set')}. The rule: a {rowsNoun(ctx.ds, ctx.proc, 1)} counts for a model when {ruleText(criterionOf(rule), fits)}. Change it on the tab Candidate biomarkers of the {open}.</p></>
        : <p className="small muted">Not calculated for these data, settings and models. Start it with Compare models on the {open}.</p>}</div>
      <div><h4>{say('Models trained without one study')}</h4>{left?.length ? <>{table(['Selected in', 'Ranks'], left, (l) => [l.selected, l.rank])}
        <p className="small muted">Counts are of the models that could use it, each trained without one {ONE[unit]}. Selected means {[...new Set(left.map((l) => crossRule(l.id)))].join(', or ')}. It supports the finding when more than half selected it. The models share most of their samples.{loaded && say(' The studies are those of the Meta-analysis page: where they hold your current data, they are not independent of it either.')}</p></>
        : <p className="small muted">{out ? say('The last run left out no study. Tick “Leave one study out”') : 'Not calculated for these data, settings and models. Start it with Cross-study validation'} on the {open}.</p>}</div>
    </div>
    {said.length > 0 && <dl className="ev-terms small">{(Object.keys(WORDS) as Word[]).filter((w) => said.some((l) => l.word === w)).map((w) => <div key={w}><dt>{w}</dt><dd>{WORDS[w]}</dd></div>)}</dl>}
    {said.length > 0 && <p className="small muted">A model that does without a taxon does not contradict the test: another taxon that rises and falls with it may stand in its place.</p>}
  </>;
}
