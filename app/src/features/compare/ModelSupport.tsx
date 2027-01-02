// How many of the findings each model of this visit supports. It counts what the part "Predictive evidence" of a taxon says, and never trains.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { MANY, sayer } from '../../lib/core/studyIdentity';
import type { EvidenceRow } from '../../lib/methods/evidence';
import { criterionOf, knownRule, START, type Rule } from './ml/agreement';
import { lineageKey, useSeen } from './ml/seen';
import { inLeftOut, inModels, type Line } from './ml/taxonEvidence';

/** per model: the findings it supports, of those it could say something about */
function tally(rows: Line[][]): { id: string; name: string; k: number; n: number }[] {
  const out = new Map<string, { id: string; name: string; k: number; n: number }>();
  for (const l of rows.flat()) {
    const x = out.get(l.id) ?? { id: l.id, name: l.name, k: 0, n: 0 };
    if (l.word !== 'not available' && l.word !== 'filtered') { x.n++; if (l.word === 'supports') x.k++; }
    out.set(l.id, x);
  }
  return [...out.values()];
}

export default function ModelSupport({ ctx, rows }: { ctx: Ctx; rows: EvidenceRow[] }) {
  const { comparison: e, names, cross: out } = useSeen(ctx), unit = out?.options.unit ?? 'study', [rule] = useKept<Rule>('view ml rule', START, knownRule);
  const own = useMemo(() => (e ? tally(rows.map((r) => inModels(e, names?.get(lineageKey(r.lineage)), r.dir, criterionOf(rule), rule.measure))) : []), [e, names, rows, rule]);
  const left = useMemo(() => (out ? tally(rows.map((r) => inLeftOut(out, names?.get(lineageKey(r.lineage)) ?? r.taxon, r.dir))) : []), [out, names, rows]);
  const models = [...new Map([...own, ...left].map((m) => [m.id, m.name]))], cell = (list: typeof own, id: string) => { const m = list.find((x) => x.id === id); return !m ? '–' : m.n ? `${m.k} of ${m.n}` : 'not available'; };
  return <>
    <p className="lede">How many findings each model uses in the same direction. The models saw the same samples, so this is not independent evidence. <button type="button" className="link-btn" onClick={() => ctx.goto('ml')}>Open Prediction</button></p>
    <div className="scroll"><table className="data" data-nosort><thead><tr><th scope="col">Model</th>{own.length > 0 && <th scope="col">Compared models</th>}{left.length > 0 && <th scope="col">{sayer(unit)('Trained without one study')}</th>}</tr></thead>
      <tbody>{models.map(([id, name]) => <tr key={id}><td>{name}</td>{own.length > 0 && <td>{cell(own, id)}</td>}{left.length > 0 && <td>{cell(left, id)}</td>}</tr>)}</tbody></table></div>
    {!models.length && <p className="small muted">The last run left out none of the {MANY[unit]}, so the models say nothing about single findings yet.</p>}
  </>;
}
