// "How does the result change?" One decision of the analysis, before and after, for every taxon: the chart, its choices, what
// cannot be compared, and the numbers. The comparison itself is made by the page that shows it.
import { useMemo, useState, type ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept } from '../../app/kept';
import { byChange, changesTable, counts, judge, reason, tested, type Comparison, type Judged } from '../../lib/methods/changes';
import { announce } from '../../lib/announce';
import { rankLabel } from '../../lib/core/process';
import { download } from '../../lib/io/export';
import type { Note } from '../../lib/io/figureTable';
import { Empty, Field, Figure, fmtP, Hint, RowButton, useRowCap } from '../../ui';
import { rowsNoun } from '../compare/wording';
import { floorOf, signed, SlopePlot, type Shown } from './SlopePlot';
import './changes.css';

type Which = 'found' | 'changed' | 'turned' | 'selected' | 'all';
const QUANTITIES: [Shown, 'effect' | 'q' | 'rank', (c: Comparison) => string][] = [
  ['q', 'q', (c) => c.pName], ['log', 'q', (c) => `−log10 ${c.pName}`], ['effect', 'effect', () => 'Effect'], ['rank', 'rank', () => 'Rank']];
const CHIPS = 40;
const plural = (n: number, one: string, more: string) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;

export function Changes({ ctx, name, title, comparison: c, tools, notes = [], alpha = ctx.st.alpha, groups = ctx.contrast.title }: {
  ctx: Ctx; /** of the files and the kept choices */ name: string; title: string; comparison: Comparison;
  /** stands before the other choices, such as a menu of comparisons */ tools?: ReactNode; /** more about the settings, for the file */ notes?: Note[]; /** the threshold for `q` */ alpha?: number; /** what is compared, for the file */ groups?: string;
}) {
  const offered = QUANTITIES.filter(([, needs]) => c.quantities.includes(needs));
  const [wanted, setShown] = useKept<Shown>(`view changes ${name} quantity`, 'q'), [which, setWhich] = useKept<Which>(`view changes ${name} taxa`, 'found', oneOf('found', 'changed', 'turned', 'selected', 'all')), [most, setMost] = useKept(`view changes ${name} top`, 20, oneOf(10, 20, 40, 60));
  const [query, search] = useState('');
  const shown = offered.some(([v]) => v === wanted) ? wanted : offered[0][0];
  const rows = useMemo(() => judge(c, alpha).sort(byChange), [c, alpha]), n = counts(rows), [a, b] = tested(c);
  const noun = (k: number) => rowsNoun(ctx.ds, ctx.proc, k), taxa = (k: number) => plural(k, noun(1), noun(2)), effects = c.quantities.includes('effect');
  const wants: Record<Which, (r: Judged) => boolean> = { found: (r) => r.outcome !== 'neither', changed: (r) => r.outcome === 'lost' || r.outcome === 'gained', turned: (r) => r.turned, selected: (r) => ctx.selected.has(r.taxon), all: () => true };
  const match = rows.filter((r) => (query ? r.taxon.toLowerCase().includes(query.trim().toLowerCase()) : r.outcome !== 'apart' && wants[which](r)));
  const both = match.filter((r) => r.outcome !== 'apart'), drawn = both.slice(0, most), table = useRowCap(rows, { first: 100, keep: (r) => ctx.selected.has(r.taxon) });
  const gone = rows.filter((r) => r.outcome === 'apart' && (!query || match.includes(r))).sort((x, y) => Number(ctx.selected.has(y.taxon)) - Number(ctx.selected.has(x.taxon))), reasons = [...new Set(gone.map(reason))];
  const pick = (taxon: string) => { const on = ctx.selected.has(taxon); ctx.toggle(taxon); announce(`${taxon} ${on ? 'no longer selected' : 'selected'}`); };
  const ofAlone = (r: Judged) => (r.from && Number.isFinite(r.from.q) ? `: ${c.pName} ${fmtP(r.from.q)} on the left` : r.to && Number.isFinite(r.to.q) ? `: ${c.pName} ${fmtP(r.to.q)} on the right` : '');
  const save = () => download(`${name}_${c.id}.tsv`, changesTable(c, rows, alpha, ctx.selected, [['figure', title], ['groups', groups], ['level', rankLabel(ctx.ds, ctx.proc)], ...notes, ['drawn', `${drawn.length} taxa, ${which}${query ? `, search "${query}"` : ''}`]]));
  const caution = c.id === 'batch_correction'; // what that comparison cannot know decides how far it can be trusted
  const differs = [
    c.samples && (c.samples[0] === c.samples[1] ? `Both sides use ${c.samples[0]} samples.` : `The two sides use different samples: ${c.samples[0]} on the left, ${c.samples[1]} on the right, so a change can also come from that.`),
    a === b ? '' : `The number of tests that the ${c.pName} is corrected for differs: ${a} on the left, ${b} on the right. The same P can therefore have another ${c.pName}.`].filter(Boolean).join(' ');
  return (
    <Figure title={title} name={`${name}_${c.id}`} onCsv={rows.length ? save : undefined}
      subtitle={<><b>{c.from}</b> on the left, <b>{c.to}</b> on the right. {caution && `${c.why} `}{differs}{' '}
        <Hint label="How to read this chart">{!caution && `${c.why} `}Every line is one {noun(1)}. A filled mark is below {alpha} on that side, an open one is not. A flat line means that the decision does not matter for it; a line that crosses the dashed threshold is a finding on one side only. A small step across the threshold is a small change in evidence, not the difference between an effect and none.{effects && ' A diamond means that the effect points the other way on the other side.'} {noun(2).replace(/^./, (x) => x.toUpperCase())} without an estimate on one side are listed below the chart and never drawn at zero.{(shown === 'q' || shown === 'log') && ` Values below ${floorOf(alpha)} are drawn at the upper edge; their labels have the true value.`}</Hint>
        {both.length > drawn.length && ` The first ${drawn.length} of ${both.length} are drawn, those that change first; the table has all.`}</>}
      tools={<>{tools}
        <select className="input" aria-label="Quantity" value={shown} onChange={(e) => setShown(e.target.value as Shown)}>{offered.map(([v, , label]) => <option key={v} value={v}>{label(c)}</option>)}</select>
        <select className="input" aria-label={`Which ${noun(2)}`} value={which} onChange={(e) => setWhich(e.target.value as Which)}>
          <option value="found">Found on either side</option><option value="changed">Found on one side only</option>{effects && <option value="turned">Direction changes</option>}<option value="selected">Selected ({ctx.selected.size})</option><option value="all">All tested</option></select>
        <select className="input" aria-label="Lines" value={most} onChange={(e) => setMost(+e.target.value)}>{[10, 20, 40, 60].map((k) => <option key={k} value={k}>Top {k}</option>)}</select>
        <input className="input" type="search" aria-label={`Find a ${noun(1)}`} placeholder={`Find a ${noun(1)}`} value={query} onChange={(e) => search(e.target.value)} /></>}>
      <p className="changes-counts">
        <span><b>{n.both}</b> found on both sides</span><span><b>{n.lost}</b> only on the left</span><span><b>{n.gained}</b> only on the right</span>
        {effects && <span><b>{n.turned}</b> {n.turned === 1 ? 'changes' : 'change'} direction{n.turned > 0 && `, ${n.turnedFound || 'none'} of them found on a side`}</span>}
        {n.apart > 0 && <span><b>{n.apart}</b> cannot be compared</span>}
      </p>
      {drawn.length ? <SlopePlot c={c} rows={drawn} shown={shown} alpha={alpha} selected={ctx.selected} onPick={pick} label={`${title} ${c.from} and ${c.to}, ${taxa(drawn.length)}`} />
        : <Empty text={query ? `No ${noun(1)} with an estimate on both sides has this name.` : which === 'selected' ? (ctx.selected.size ? `None of the selected ${noun(2)} has an estimate on both sides.` : `Nothing is selected. Click a line or a name to select it on every page.`) : which === 'found' ? `No ${noun(1)} is found on either side.` : `No ${noun(1)} fits this choice.`}>{which !== 'all' && !query && <button type="button" className="btn small" onClick={() => setWhich('all')}>Show all tested</button>}</Empty>}
      {ctx.selected.size > 0 && <p className="small muted">{ctx.selected.size} selected on every page; the other lines are grey. Selecting changes no test. <button type="button" className="link-btn" onClick={() => ctx.setSelected(new Set())}>Clear the selection</button></p>}
      {gone.length > 0 && <div className="changes-apart">
        <h3>{taxa(gone.length)} cannot be compared</h3>
        {reasons.map((why) => { const own = gone.filter((r) => reason(r) === why); const lone = own.filter((r) => (r.from?.q ?? NaN) < alpha || (r.to?.q ?? NaN) < alpha).length; return <div key={why}><p className="small">{own.length} {why}{lone > 0 && `, ${lone} of them found on the side that has ${lone === 1 ? 'it' : 'them'}`}:</p>
          <div className="taglist">{own.slice(0, CHIPS).map((r) => <button key={r.taxon} type="button" className={'chip' + (ctx.selected.has(r.taxon) ? ' on' : '')} aria-pressed={ctx.selected.has(r.taxon)} title={`${r.taxon}${ofAlone(r)}`} onClick={() => pick(r.taxon)}>{r.taxon}</button>)}{own.length > CHIPS && <span className="small muted">and {own.length - CHIPS} more; the file has all</span>}</div></div>; })}
      </div>}
      {rows.length > 0 && <details className="about"><summary>See the numbers</summary><div>
        <div className="scroll"><table className="data" data-nosort>
          <thead><tr><th>{noun(1).replace(/^./, (x) => x.toUpperCase())}</th>{[c.from, c.to].map((s, k) => <th key={k}>{s}<br /><small>{c.effectName ?? 'effect'}, {c.pName}</small></th>)}<th>Result</th></tr></thead>
          <tbody>{table.shown.map((r) => <tr key={r.taxon} className={ctx.selected.has(r.taxon) ? 'sel' : ''}><td><RowButton pressed={ctx.selected.has(r.taxon)} onClick={() => pick(r.taxon)}>{r.taxon}</RowButton></td>
            {[r.from, r.to].map((v, k) => <td key={k}>{v ? <>{Number.isFinite(v.effect) ? signed(v.effect) : 'no estimate'}{v.ci && ` (${signed(v.ci[0])} to ${signed(v.ci[1])})`}, {fmtP(v.q)}</> : <span className="muted">not tested</span>}</td>)}
            <td>{r.outcome === 'apart' ? reason(r) : { both: 'found on both sides', lost: 'only on the left', gained: 'only on the right', neither: 'not found' }[r.outcome]}{r.turned && ', direction changes'}</td></tr>)}</tbody>
        </table></div>{table.note}
      </div></details>}
    </Figure>
  );
}
