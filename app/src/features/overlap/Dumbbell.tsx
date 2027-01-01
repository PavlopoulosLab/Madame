// Two groups side by side on one axis: a circle for the reference, a square for the compared group, joined by a line. A row is a
// taxon (many taxa, one comparison) or a study (one taxon, its comparison in every study).
import { share, wilson, type Occurrence } from '../../lib/core/occurrence';
import { em, esc, fitName, fmtPct, lin, niceTicks, PHONE_W, roomFor, useNarrow } from '../../ui';
import { useRoving } from './roving';

export type Quantity = 'prevalence' | 'mean' | 'median';
export const QUANTITY: Record<Quantity, string> = { prevalence: 'Prevalence', mean: 'Mean relative abundance', median: 'Median relative abundance' };
export interface Row { id: string; label: string; a: Occurrence; b: Occurrence; /** bold: a result of the test, not of the distance */ strong?: boolean; tip?: string; /** why there is nothing to draw: an empty row that says so is not a zero */ none?: string }
export const valueOf = (o: Occurrence, q: Quantity) => (q === 'prevalence' ? share(o) : o[q]);

/** "+41.3" percentage points between two shares */
export const points = (x: number) => !Number.isFinite(x) ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(100 * x) >= 0.05 || x === 0 ? Math.abs(100 * x).toFixed(1) : (Math.abs(100 * x)).toPrecision(1)}`;
export const fold = (a: number, b: number) => (a > 0 && b > 0 ? `×${(b / a) >= 10 ? (b / a).toFixed(0) : (b / a).toPrecision(2)}` : '–');
/** a share as text; a group without samples has none */
export const pct = (v: number) => (!Number.isFinite(v) ? '–' : v === 0 ? '0%' : v === 1 ? '100%' : fmtPct(v));
const tick = (v: number) => `${+(100 * v).toPrecision(3)}%`;

export function Dumbbell({ rows, quantity, names, colors, interval, log, picked, onPick, label }: {
  rows: Row[]; quantity: Quantity; names: [string, string]; colors: [string, string];
  /** 95% intervals of the shares (prevalence only) */ interval: boolean; /** logarithmic axis (abundance only) */ log: boolean;
  picked: ReadonlySet<string>; onPick: (id: string) => void; label: string;
}) {
  const narrow = useNarrow(), { box, mark } = useRoving<SVGSVGElement>(rows.length, '.bell-row', 'y');
  const byCount = quantity === 'prevalence', rh = 24, top = 46;
  const texts = rows.map((r) => fitName(r.label, narrow ? 9 : 20)), left = Math.ceil(Math.max(60, ...texts.map((t) => em(t) * 12)) + 16);
  const right = narrow ? 62 : byCount ? 226 : 212, W = narrow ? PHONE_W : 760, H = top + rows.length * rh + 40;
  const values = rows.flatMap((r) => [valueOf(r.a, quantity), valueOf(r.b, quantity)]).filter((v) => v > 0);
  const most = Math.max(...values, 1e-9), least = Math.min(...values, most), onLog = log && !byCount && values.length > 0;
  // on a logarithmic axis zero has no place: it gets its own at the left, before the break
  const from = Math.floor(Math.log10(least)), to = Math.max(from + 1, Math.ceil(Math.log10(most))), zeroX = left + 10, start = onLog ? left + 30 : left + 6;
  const linear = lin(0, byCount ? 1 : most, start, W - right), power = lin(from, to, start, W - right);
  const x = (v: number) => (!onLog ? linear(v) : v > 0 ? power(Math.log10(v)) : zeroX);
  const ticks = byCount ? [0, 0.25, 0.5, 0.75, 1] : onLog ? Array.from({ length: to - from + 1 }, (_, k) => 10 ** (from + k)) : niceTicks(0, most, narrow ? 3 : 5);
  const labelled = new Set(roomFor(ticks.map(x), ticks.map(tick)));
  const sides = (r: Row) => [r.a, r.b] as const;
  const col = [W - right + (byCount ? 72 : 76), W - right + (byCount ? 152 : 146), W - 6];
  // the number of samples stands in the key where it is the same in every row
  const size = (k: 0 | 1) => { const n = new Set(rows.filter((r) => !r.none).map((r) => sides(r)[k].of)); return n.size === 1 ? ` (n = ${[...n][0]})` : ''; };
  const key = narrow ? 4 : left, keys = ([0, 1] as const).map((k) => fitName(names[k], narrow ? 7 : 11) + size(k)), second = key + 34 + em(keys[0]) * 12;
  const tell = (r: Row) => r.none ? `<b>${esc(r.label)}</b><br>${esc(r.none)}` : `<b>${esc(r.label)}</b><br>${sides(r).map((o, k) => `${esc(names[k])}: found in ${o.n} of ${o.of} samples (${pct(share(o))})<br>mean ${pct(o.mean)}, median ${pct(o.median)}`).join('<br>')}<br>difference ${points(valueOf(r.b, quantity) - valueOf(r.a, quantity))} percentage points${r.tip ? `<br>${esc(r.tip)}` : ''}`;
  return (
    <svg ref={box} viewBox={`0 0 ${W} ${H}`} width={W} role="group" aria-label={label} className={narrow ? 'fit-plot' : undefined}>
      <g fontSize={12}>
        <circle cx={key + 6} cy={12} r={5} fill={colors[0]} /><text x={key + 16} y={16}>{keys[0]}</text>
        <rect x={second} y={7} width={10} height={10} fill={colors[1]} /><text x={second + 16} y={16}>{keys[1]}</text>
      </g>
      <g fontSize={11} textAnchor="end" style={{ fill: 'var(--muted)' }}>{!narrow && names.map((n, k) => <text key={k} x={col[k]} y={top - 8} style={{ fill: 'var(--muted)' }}>{fitName(n, 6)}</text>)}<text x={col[2]} y={top - 8} style={{ fill: 'var(--muted)' }}>points</text></g>
      {ticks.map((t, k) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={top} y2={H - 38} />{labelled.has(k) && <text x={x(t)} y={H - 24} textAnchor="middle">{tick(t)}</text>}</g>)}
      {onLog && rows.some((r) => sides(r).some((o) => valueOf(o, quantity) === 0)) && <g className="axis"><line className="gridline" x1={zeroX} x2={zeroX} y1={top} y2={H - 38} /><text x={zeroX} y={H - 24} textAnchor="middle">0</text></g>}
      <text x={(start + W - right) / 2} y={H - 6} textAnchor="middle" fontSize={12}>{byCount ? 'samples in which it is found' : `${QUANTITY[quantity].toLowerCase()}${onLog ? ', log axis' : ''}`}</text>
      {rows.map((r, i) => {
        const y = top + i * rh + rh / 2, [va, vb] = sides(r).map((o) => valueOf(o, quantity)), on = picked.has(r.id);
        const lift = Math.abs(x(va) - x(vb)) < 9 ? 3 : 0; // marks that would cover each other stand one above the other
        return (
          <g key={r.id} className="roving bell-row" {...mark(i, () => onPick(r.id), () => tell(r))} aria-pressed={on}
            aria-label={r.none ? `${r.label}: ${r.none}` : `${r.label}: ${names[0]} ${pct(va)}, ${names[1]} ${pct(vb)}, ${r.a.n} of ${r.a.of} and ${r.b.n} of ${r.b.of} samples`}>
            <rect className="roving-hit" x={1} y={y - rh / 2} width={W - 2} height={rh} rx={4} fill={on ? 'var(--teal-soft)' : 'transparent'} />
            <text x={left - 8} y={y + 4} textAnchor="end" fontSize={12} fontWeight={r.strong ? 700 : 400}>{texts[i]}</text>
            {interval && byCount && sides(r).map((o, k) => { const [lo, hi] = wilson(o.n, o.of), yy = y + (k ? 3 : -3); return o.of > 0 && <line key={k} x1={x(lo)} x2={x(hi)} y1={yy} y2={yy} stroke={colors[k]} strokeWidth={1.4} opacity={0.75} />; })}
            {Number.isFinite(va + vb) && <line x1={x(va)} x2={x(vb)} y1={y} y2={y} stroke="var(--line-strong)" strokeWidth={3} />}
            {Number.isFinite(va) && <circle cx={x(va)} cy={y - lift} r={5} fill={colors[0]} stroke="var(--panel)" />}
            {Number.isFinite(vb) && <rect x={x(vb) - 4.6} y={y - 4.6 + lift} width={9.2} height={9.2} fill={colors[1]} stroke="var(--panel)" />}
            {r.none ? <text x={start + 4} y={y + 4} fontSize={11.5} style={{ fill: 'var(--muted)' }}>{r.none}</text> : <g fontSize={11} textAnchor="end">{!narrow && sides(r).map((o, k) => <text key={k} x={col[k]} y={y + 4}>{byCount ? `${o.n}/${o.of}` : pct([va, vb][k])}</text>)}<text x={col[2]} y={y + 4} fontWeight={700}>{Number.isFinite(va + vb) ? points(vb - va) : '–'}</text></g>}
          </g>
        );
      })}
    </svg>
  );
}
