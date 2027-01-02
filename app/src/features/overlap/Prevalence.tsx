// "In how many samples is it, and how much of it is there?" The choices around the dumbbell chart, its table and its file.
import { useMemo, type ReactNode } from 'react';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { share, wilson } from '../../lib/core/occurrence';
import { download } from '../../lib/io/export';
import { figureTable, type Note } from '../../lib/io/figureTable';
import { Empty, Figure, Hint, RowButton, Seg, useRowCap } from '../../ui';
import './overlap.css';
import { Dumbbell, fold, pct, points, QUANTITY, valueOf, type Quantity, type Row } from './Dumbbell';

/** a share of a sample above which a taxon counts as found */
export const DETECTION = [0, 0.0001, 0.001, 0.01];
export const detectionText = (d: number) => (d ? `more than ${+(100 * d).toFixed(4)}% of the sample` : 'any trace');
type Sort = 'size' | 'signed' | 'given';

export function PrevalenceFigure({ ctx, name, title, lead, rows, names, colors, what, rowWord, column = rowWord.toLowerCase(), notes, detection, setDetection, tools, empty, picked, onPick, top: standard = 25 }: {
  ctx: Ctx; name: string; title: string; lead: ReactNode; rows: Row[]; names: [string, string]; colors: [string, string];
  /** "taxa", "studies" */ what: string; rowWord: string; /** first column of the file */ column?: string; notes: Note[]; detection: number; setDetection: (d: number) => void;
  tools?: ReactNode; empty: string; picked?: ReadonlySet<string>; onPick?: (id: string) => void; /** rows drawn at most, 0 for all */ top?: number;
}) {
  const [quantity, setQuantity] = useKept<Quantity>('view prevalence quantity', 'prevalence', oneOf('prevalence', 'mean', 'median')), [interval, setInterval] = useKept('view prevalence interval', false);
  const [log, setLog] = useKept('view prevalence log', true), [sort, setSort] = useKept<Sort>(`view prevalence sort ${name}`, standard ? 'size' : 'given', oneOf('size', 'signed', 'given')), [most, setMost] = useKept(`view prevalence top ${name}`, standard, oneOf(standard, 10, 25, 40, 60));
  const difference = (r: Row) => valueOf(r.b, quantity) - valueOf(r.a, quantity);
  const sorted = useMemo(() => { const key = (r: Row) => { const d = difference(r); return Number.isFinite(d) ? (sort === 'size' ? Math.abs(d) : d) : -Infinity; }; return sort === 'given' ? rows : [...rows].sort((x, y) => key(y) - key(x)); }, [rows, sort, quantity]);
  const shown = most ? sorted.slice(0, most) : sorted, table = useRowCap(sorted);
  const save = () => download(`${name}.tsv`, figureTable([['figure', title], ...notes, [names[0], 'reference'], [names[1], 'compared'], ['found', detectionText(detection)], ['difference', 'percentage points of the share of samples in which it is found'], ['interval', '95% Wilson score interval of each share']],
    [column, ...names.flatMap((n) => [`${n}: found in`, `${n}: samples`, `${n}: prevalence`, `${n}: low`, `${n}: high`, `${n}: mean abundance`, `${n}: median abundance`]), 'prevalence difference (points)', 'ratio of means', 'result of the test', 'selected'],
    sorted.map((r) => r.none ? [r.label, ...Array(16).fill(NaN), r.none, (picked ?? ctx.selected).has(r.id) ? 'yes' : 'no'] : [r.label, ...[r.a, r.b].flatMap((o) => [o.n, o.of, share(o), ...wilson(o.n, o.of), o.mean, o.median]), 100 * (share(r.b) - share(r.a)), r.a.mean > 0 ? r.b.mean / r.a.mean : NaN, r.tip ?? '', (picked ?? ctx.selected).has(r.id) ? 'yes' : 'no'])));
  const ratio = log && quantity !== 'prevalence';
  const drawn = rows.some((r) => !r.none), pick = onPick ?? ((id: string) => ctx.toggle(id));
  return (
    <Figure title={title} name={name} onCsv={drawn ? save : undefined}
      subtitle={<>{lead} {ratio ? 'On this logarithmic axis the distance between the marks is a ratio, and the numbers at the right are percentage points; neither is a test.' : 'The distance between the marks is a difference in percentage points, not a test and not a fold change.'}{' '}
        <Hint label="How to read this chart">The circle is {names[0]}, the square is {names[1]}. Prevalence is the share of samples of a group in which a taxon is found, here as {detectionText(detection)}; mean and median abundance are over all samples of the group, those without the taxon included. Two taxa can have the same fold change and very different marks: from 0.01% to 0.02% is twice as much, but only 0.01 points. A name in bold is a result of the test.</Hint>
        {shown.length < rows.length && ` The first ${shown.length} of ${rows.length} are drawn; the table has all.`}</>}
      tools={<>{tools}
        <Seg value={quantity} options={[{ value: 'prevalence', label: 'Prevalence' }, { value: 'mean', label: 'Mean' }, { value: 'median', label: 'Median' }]} onChange={setQuantity} />
        <select className="input" aria-label="Counts as found" value={detection} onChange={(e) => setDetection(+e.target.value)}>{[...new Set([...DETECTION, detection])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>Found: {d ? `above ${+(100 * d).toFixed(4)}%` : 'any trace'}</option>)}</select>
        {rows.length > 2 && <select className="input" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="size">Largest difference</option><option value="signed">Highest in {names[1]} first</option><option value="given">{standard ? 'Strongest evidence' : 'As listed'}</option></select>}
        {standard > 0 && rows.length > 10 && <select className="input" aria-label="Rows" value={most} onChange={(e) => setMost(+e.target.value)}>{[10, 25, 40, 60].map((n) => <option key={n} value={n}>Top {n}</option>)}</select>}
        {quantity === 'prevalence' ? <label className="small"><input type="checkbox" checked={interval} onChange={(e) => setInterval(e.target.checked)} /> 95% intervals</label> : <label className="small"><input type="checkbox" checked={log} onChange={(e) => setLog(e.target.checked)} /> Log axis</label>}
      </>}>
      {!drawn ? <Empty text={empty} /> : <>
        <Dumbbell rows={shown} quantity={quantity} names={names} colors={colors} interval={interval} log={log} picked={picked ?? ctx.selected} onPick={pick} label={`${title}: ${QUANTITY[quantity]} in ${names[0]} and ${names[1]}`} />
        <details className="about"><summary>See the numbers</summary><div>
          <div className="scroll"><table className="data" {...table.nosort}>
            <thead><tr><th>{rowWord}</th>{names.map((n) => <th key={n}>{n}: samples</th>)}<th>Points</th>{names.map((n) => <th key={n}>{n}: mean</th>)}<th>Ratio of means</th></tr></thead>
            <tbody>{table.shown.map((r) => <tr key={r.id} className={(picked ?? ctx.selected).has(r.id) ? 'sel' : ''}><td><RowButton pressed={(picked ?? ctx.selected).has(r.id)} onClick={() => pick(r.id)}>{r.label}</RowButton></td>
              {r.none ? <td colSpan={6} className="muted">{r.none}</td> : <>{[r.a, r.b].map((o, k) => <td key={k}>{o.n} of {o.of} ({pct(share(o))})</td>)}<td>{points(share(r.b) - share(r.a))}</td>{[r.a, r.b].map((o, k) => <td key={k}>{pct(o.mean)}</td>)}<td>{fold(r.a.mean, r.b.mean)}</td></>}</tr>)}</tbody>
          </table></div>{table.note}
          <p className="small muted">{rows.length} {what}. A ratio is left out where one of the means is zero.</p>
        </div></details>
      </>}
    </Figure>
  );
}
