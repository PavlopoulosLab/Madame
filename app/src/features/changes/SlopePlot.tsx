// The slopegraph itself: two axes, one line per taxon. A filled mark is below the threshold on that side, an open one is not; the
// dash of a line says whether it crosses it. Only taxa with an estimate on both sides are drawn.
import { useRoving } from '../overlap/roving';
import { apart, type Comparison, type Judged, type Outcome, type Value } from '../../lib/methods/changes';
import { em, esc, fitName, fmtP, lin, niceTicks, PHONE_W, useNarrow } from '../../ui';

/** how the adjusted P is written: as it is, or as −log10; both stand on the same axis */
export type Shown = 'effect' | 'q' | 'log' | 'rank';
/** Smaller values are drawn at this edge: they would press everything near the threshold into one line. The labels, the tooltip and
 * the table have them as they are. */
export const floorOf = (alpha: number) => Math.min(1e-6, alpha / 1000);
export const signed = (x: number) => { const t = Math.abs(x).toFixed(2); return `${!Number(t) ? '' : x > 0 ? '+' : '−'}${t}`; };
type Drawn = Exclude<Outcome, 'apart'>;
const LINE: Record<Drawn, { color: string; dash?: string; width: number; word: string }> = {
  both: { color: 'var(--teal)', width: 1.8, word: 'found on both sides' },
  lost: { color: 'var(--warn-mark)', dash: '7 4', width: 2.2, word: 'only on the left' },
  gained: { color: 'var(--violet)', dash: '2 3.5', width: 2.4, word: 'only on the right' },
  neither: { color: 'var(--line-strong)', width: 1.2, word: 'on neither side' },
};

export function SlopePlot({ c, rows, shown, alpha, selected, onPick, label }: { c: Comparison; rows: Judged[]; shown: Shown; alpha: number; selected: ReadonlySet<string>; onPick: (taxon: string) => void; label: string }) {
  const floor = floorOf(alpha), logOf = (q: number) => -Math.log10(Math.max(q, floor)), narrow = useNarrow(), { box, mark } = useRoving<SVGSVGElement>(rows.length, '.slope', 'y');
  const value = (r: Judged, k: 0 | 1) => { const v = (k ? r.to : r.from)!; return shown === 'effect' ? v.effect : shown === 'rank' ? r.ranks![k] : logOf(v.q); };
  const print = (r: Judged, k: 0 | 1) => { const v = (k ? r.to : r.from)!; return shown === 'effect' ? signed(v.effect) : shown === 'rank' ? String(r.ranks![k]) : shown === 'log' ? (v.q < 1e-16 ? '> 16' : (-Math.log10(v.q)).toFixed(1)) : fmtP(v.q); };
  const W = narrow ? PHONE_W : 760, fs = narrow ? 11 : 12, gap = fs + 3, top = 54, span = Math.max(narrow ? 250 : 300, rows.length * gap), base = top + span;
  const room = (k: 0 | 1, names: number) => Math.ceil(Math.max(30, ...rows.map((r) => (em(print(r, k)) + (names ? em(fitName(r.taxon, names)) + 0.7 : 0)) * fs)) + 30);
  const nameRoom = narrow ? 8.5 : 17, xa = room(0, nameRoom), xb = W - room(1, narrow ? 0 : nameRoom);
  const values = rows.flatMap((r) => [value(r, 0), value(r, 1)]), onP = shown === 'q' || shown === 'log', cut = logOf(alpha);
  const low = Math.min(...values, onP || shown === 'effect' ? 0 : Infinity), high = Math.max(...values, onP ? cut * 1.15 : shown === 'effect' ? 0 : -Infinity);
  const y = shown === 'rank' ? lin(low, high, top, base) : lin(low, high, base, top);
  const places = ([0, 1] as const).map((k) => apart(rows.map((r) => y(value(r, k))), gap, top, base));
  const any = rows.some((r) => selected.has(r.taxon)), strong = (r: Judged) => !any || selected.has(r.taxon);
  const tell = (v: Value, name: string) => `${esc(name)}: ${Number.isFinite(v.effect) ? `${esc(c.effectName ?? 'effect')} ${signed(v.effect)}${v.ci ? ` (95% interval ${signed(v.ci[0])} to ${signed(v.ci[1])})` : ''}, ` : ''}${Number.isFinite(v.p) ? `P ${fmtP(v.p)}, ` : ''}${esc(c.pName)} ${fmtP(v.q)}`;
  const tip = (r: Judged) => `<b>${esc(r.taxon)}</b><br>${tell(r.from!, c.from)}, rank ${r.ranks![0]}<br>${tell(r.to!, c.to)}, rank ${r.ranks![1]}<br>${({ both: 'found on both sides', lost: `found only with: ${esc(c.from)}`, gained: `found only with: ${esc(c.to)}`, neither: 'found on neither side', apart: '' })[r.outcome]}${r.turned ? '<br>the effect changes direction' : ''}`;
  const edge = onP && rows.some((r) => Math.min(r.from!.q, r.to!.q) < floor), tickText = (t: number) => (shown === 'effect' ? (t ? signed(t) : '0') : `${edge && t >= high - 1e-9 ? (shown === 'q' ? '≤ ' : '≥ ') : ''}${shown === 'log' ? t : t ? `1e-${+t.toFixed(1)}` : '1'}`);
  const ticks = shown === 'rank' ? [] : niceTicks(low, high, 4), turned = rows.some((r) => r.turned);
  const kinds = (['both', 'lost', 'gained', 'neither'] as const).filter((o) => rows.some((r) => r.outcome === o));
  // the legend is part of the drawing, so that it is part of a saved figure
  const keys = [...kinds.map((o) => ({ o, text: LINE[o].word })), { o: 'full', text: `below ${alpha}` }, { o: 'open', text: 'not below' }, ...(turned ? [{ o: 'turned', text: 'direction changes' }] : [])] as const;
  let kx = 4, ky = base + 40;
  const key = keys.map((k) => { const w = 34 + em(k.text) * fs; if (kx + w > W) { kx = 4; ky += 18; } const at = { ...k, x: kx, y: ky }; kx += w + 12; return at; });
  const H = ky + 12, side = (k: 0 | 1) => fitName(k ? c.to : c.from, (2 * Math.min(k ? W - xb : xa, (xb - xa) / 2 - 6)) / (fs + 1));
  const dot = (r: Judged, x: number, v: number, found: boolean, color: string) => { const cy = y(v); const paint = { fill: found ? color : 'var(--panel)', stroke: color, strokeWidth: 1.6 };
    return r.turned ? <path d={`M${x},${cy - 6}L${x + 6},${cy}L${x},${cy + 6}L${x - 6},${cy}Z`} {...paint} /> : <circle cx={x} cy={cy} r={4} {...paint} />; };
  return (
    <svg ref={box} viewBox={`0 0 ${W} ${H}`} width={W} role="group" aria-label={label} className={narrow ? 'fit-plot' : undefined}>
      {ticks.map((t) => <g key={t} className="axis"><line className="gridline" x1={xa} x2={xb} y1={y(t)} y2={y(t)} stroke="var(--grid)" /></g>)}
      {shown === 'effect' && low < 0 && high > 0 && <line x1={xa} x2={xb} y1={y(0)} y2={y(0)} stroke="var(--muted)" />}
      {([0, 1] as const).map((k) => <g key={k}><line x1={k ? xb : xa} x2={k ? xb : xa} y1={top - 8} y2={base + 8} stroke="var(--line-strong)" /><text x={k ? xb : xa} y={top - 30} textAnchor="middle" fontSize={fs + 1} fontWeight={700}>{side(k)}</text></g>)}
      <text x={(xa + xb) / 2} y={top - 12} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>{shown === 'effect' ? c.effectName ?? 'effect' : shown === 'rank' ? 'rank by P, 1 at the top' : `${shown === 'log' ? '−log10 ' : ''}${c.pName}${shown === 'q' ? ', log axis' : ''}`}</text>
      {rows.map((r, i) => {
        const line = LINE[r.outcome as Drawn], a = value(r, 0), b = value(r, 1), on = selected.has(r.taxon), full = strong(r), color = full ? line.color : 'var(--line-strong)', text = full ? undefined : { fill: 'var(--muted)' };
        return (
          <g key={r.taxon} className="slope" {...mark(i, () => onPick(r.taxon), () => tip(r))} aria-pressed={on} aria-label={`${r.taxon}: ${print(r, 0)} with ${c.from}, ${print(r, 1)} with ${c.to}, ${LINE[r.outcome as Drawn].word}${r.turned ? ', direction changes' : ''}`}>
            <path className="slope-hit" d={`M${xa - 14},${places[0][i]}L${xa},${y(a)}L${xb},${y(b)}L${xb + 14},${places[1][i]}`} />
            <rect className="slope-name" x={2} y={places[0][i] - gap / 2} width={xa - 16} height={gap} rx={3} /><rect className="slope-name" x={xb + 14} y={places[1][i] - gap / 2} width={W - xb - 16} height={gap} rx={3} />
            <line className="slope-line" x1={xa} x2={xb} y1={y(a)} y2={y(b)} stroke={color} strokeWidth={on ? line.width + 1.6 : line.width} strokeDasharray={line.dash} opacity={full ? 1 : 0.55} />
            <path d={`M${xa - 16},${places[0][i]}L${xa - 5},${y(a)}M${xb + 5},${y(b)}L${xb + 16},${places[1][i]}`} fill="none" stroke="var(--line-strong)" strokeWidth={0.8} />
            {dot(r, xa, a, r.from!.q < alpha, color)}{dot(r, xb, b, r.to!.q < alpha, color)}
            <text x={xa - 19} y={places[0][i] + 4} textAnchor="end" fontSize={fs} fontWeight={on ? 700 : 400} style={text}>{fitName(r.taxon, nameRoom)}<tspan dx={6} style={{ fill: 'var(--muted)' }}>{print(r, 0)}</tspan></text>
            <text x={xb + 19} y={places[1][i] + 4} fontSize={fs} fontWeight={on ? 700 : 400} style={text}><tspan style={{ fill: 'var(--muted)' }}>{print(r, 1)}</tspan>{!narrow && <tspan dx={6}>{fitName(r.taxon, nameRoom)}</tspan>}</text>
          </g>
        );
      })}
      {/* over the lines, each on a border of the background so that it can be read there */}
      <g className="axis" pointerEvents="none">{ticks.map((t) => <text key={t} x={(xa + xb) / 2} y={y(t) + 4} textAnchor="middle" stroke="var(--panel)" strokeWidth={4} style={{ paintOrder: 'stroke' }}>{tickText(t)}</text>)}</g>
      {onP && <g pointerEvents="none"><line x1={xa} x2={xb} y1={y(cut)} y2={y(cut)} stroke="var(--ink)" strokeDasharray="5 4" /><text x={xa + 8} y={y(cut) - 5} fontSize={11} fontWeight={700} stroke="var(--panel)" strokeWidth={4} style={{ paintOrder: 'stroke' }}>{alpha}</text></g>}
      <g fontSize={fs}>{key.map((k) => <g key={k.o}>
        {k.o === 'full' || k.o === 'open' ? <circle cx={k.x + 13} cy={k.y - 4} r={4} fill={k.o === 'full' ? 'var(--ink)' : 'var(--panel)'} stroke="var(--ink)" strokeWidth={1.6} /> : k.o === 'turned' ? <path d={`M${k.x + 13},${k.y - 10}l6,6l-6,6l-6,-6Z`} fill="var(--panel)" stroke="var(--ink)" strokeWidth={1.6} />
          : <line x1={k.x} x2={k.x + 26} y1={k.y - 4} y2={k.y - 4} stroke={LINE[k.o as Drawn].color} strokeWidth={LINE[k.o as Drawn].width} strokeDasharray={LINE[k.o as Drawn].dash} />}
        <text x={k.x + 31} y={k.y}>{k.text}</text></g>)}</g>
    </svg>
  );
}
