// The UpSet chart itself: one column per combination of sets, its size above, the sets it is made of as connected dots below
// (Lex et al. 2014). It only draws; counting is in lib/core/sets, the choices and the list of entities are in Overlap.
import { useState } from 'react';
import { nameOf, type Counting, type EntitySet, type Intersection } from '../../lib/core/sets';
import { useRoving } from './roving';
import { em, esc, fitName, hideTip, lin, niceTicks, PHONE_W, showTip, useNarrow } from '../../ui';

const ROW = 26, BAR_H = 150, HEAD = 18;

export function UpSetPlot({ sets, shown, counting, picked, marked, onPick, unit, label }: {
  sets: EntitySet[]; shown: Intersection[]; counting: Counting;
  /** keys of the chosen combinations */ picked: ReadonlySet<string>;
  /** entities selected anywhere in MADAME: the dark part of a bar */ marked: ReadonlySet<string>;
  onPick: (key: string, add: boolean) => void;
  /** "1 taxon", "12 taxa" */ unit: (n: number) => string; label: string;
}) {
  const narrow = useNarrow(), [overSet, setOverSet] = useState(-1);
  const { box, mark } = useRoving<SVGSVGElement>(shown.length, '.upset-col', 'x');
  const numbers = sets.map((s) => String(s.members.size));
  const names = sets.map((s) => fitName(s.name, narrow ? 7.4 : 19));
  const sizeW = narrow ? 22 : 54, numW = Math.max(...numbers.map((n) => em(n) * 11)) + 8;
  const left = Math.ceil(Math.max(44, ...names.map((n) => em(n) * 12)) + 8 + numW + sizeW + 12);
  const digits = Math.max(1, ...shown.map((x) => String(x.entities.length).length));
  const room = (narrow ? PHONE_W - 8 : 640) - left;
  const col = Math.max(narrow ? 16 : 20, digits * (narrow ? 6.3 : 7) + 4, Math.min(46, room / Math.max(1, shown.length)));
  const W = Math.max(narrow ? PHONE_W : 0, Math.ceil(left + shown.length * col + 8)), top = HEAD + BAR_H + 12, H = top + sets.length * ROW + 6;
  const most = Math.max(1, ...shown.map((x) => x.entities.length)), largest = Math.max(1, ...sets.map((s) => s.members.size));
  const y = lin(0, most, HEAD + BAR_H, HEAD), rowY = (k: number) => top + k * ROW + ROW / 2;

  const tell = (x: Intersection) => {
    const unknown = sets.flatMap((s, k) => (x.unknown[k] ? [`${esc(s.name)}: ${x.unknown[k]} not known`] : [])), own = x.entities.filter((e) => marked.has(e)).length;
    return `<b>${unit(x.entities.length)}</b><br>${esc(nameOf(sets, x, counting))}<br>${x.entities.slice(0, 10).map(esc).join(', ')}${x.entities.length > 10 ? '…' : ''}${own ? `<br>${own} selected` : ''}${unknown.length ? `<br><i>${unknown.join('<br>')}</i>` : ''}`;
  };
  return (
    <svg ref={box} viewBox={`0 0 ${W} ${H}`} width={W} role="group" aria-label={label} className={`upset${narrow && W <= PHONE_W ? ' fit-plot' : W > (narrow ? PHONE_W : 1140) ? ' fixed' : ''}`}>
      {sets.map((s, k) => k % 2 === 0 && <rect key={s.id} x={0} y={top + k * ROW} width={W} height={ROW} fill="var(--panel-2)" />)}
      {niceTicks(0, most, 4).filter(Number.isInteger).map((t) => <g key={t} className="axis"><line className="gridline" x1={left} x2={W - 4} y1={y(t)} y2={y(t)} /><text x={left - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
      <text x={left - 6} y={HEAD - 8} textAnchor="end" fontSize={11} style={{ fill: 'var(--muted)' }}>{narrow ? 'size' : 'size of overlap'}</text>
      <text x={left - 18} y={top - 6} textAnchor="end" fontSize={11} style={{ fill: 'var(--muted)' }}>set size</text>
      {shown.map((x, i) => {
        const cx = left + i * col + col / 2, on = picked.has(x.key), n = x.entities.length, own = x.entities.filter((e) => marked.has(e)).length;
        const inside = sets.flatMap((_, k) => (x.key[k] === '1' ? [k] : [])), faint = overSet >= 0 && x.key[overSet] !== '1';
        return (
          <g key={x.key} className="roving upset-col" {...mark(i, (add) => onPick(x.key, add), () => tell(x))} aria-pressed={on} aria-label={`${nameOf(sets, x, counting)}: ${unit(n)}`} opacity={faint ? 0.3 : 1}>
            <rect className="roving-hit" x={cx - col / 2} y={HEAD - 16} width={col} height={H - HEAD + 12} rx={4} fill={on ? 'var(--teal-soft)' : 'transparent'} stroke={on ? 'var(--teal)' : 'none'} />
            <rect x={cx - col * 0.34} width={col * 0.68} y={y(n)} height={y(0) - y(n)} rx={2} fill={x.degree === sets.length ? 'var(--teal)' : 'var(--violet)'} />
            {own > 0 && <rect x={cx - col * 0.12} width={col * 0.24} y={y(own)} height={y(0) - y(own)} fill="var(--ink)" />}
            <text x={cx} y={y(n) - 4} textAnchor="middle" fontSize={11} fontWeight={on ? 700 : 400}>{n}</text>
            {inside.length > 1 && <line x1={cx} x2={cx} y1={rowY(inside[0])} y2={rowY(inside[inside.length - 1])} stroke="var(--ink)" strokeWidth={2} />}
            {sets.map((s, k) => (x.key[k] === '1' ? <circle key={s.id} cx={cx} cy={rowY(k)} r={5.5} fill="var(--ink)" />
              // a ring with a gap: some of these could not be judged here, so the set is open and not a "no"
              : x.unknown[k] ? <circle key={s.id} cx={cx} cy={rowY(k)} r={4.5} fill="var(--panel)" stroke="var(--muted)" strokeWidth={1.4} strokeDasharray="2.4 2.2" /> : <circle key={s.id} cx={cx} cy={rowY(k)} r={4.5} fill="var(--line-strong)" opacity={0.6} />))}
          </g>
        );
      })}
      {sets.map((s, k) => {
        const w = Math.max(s.members.size ? 1.5 : 0, (s.members.size / largest) * sizeW);
        return (
          <g key={s.id} onMouseEnter={() => setOverSet(k)} onMouseMove={(e) => showTip(e, `<b>${esc(s.name)}</b><br>${unit(s.members.size)}${s.unknown?.size ? `<br>${s.unknown.size} not known` : ''}`)} onMouseLeave={() => { setOverSet(-1); hideTip(); }}>
            <rect x={0} y={top + k * ROW} width={left - 6} height={ROW} fill="transparent" />
            <rect x={left - 12 - w} y={rowY(k) - 6} width={w} height={12} fill={s.color ?? 'var(--line-strong)'} />
            <text x={left - 16 - sizeW} y={rowY(k) + 4} textAnchor="end" fontSize={11} style={{ fill: 'var(--muted)' }}>{numbers[k]}</text>
            <text x={left - 16 - sizeW - numW} y={rowY(k) + 4} textAnchor="end" fontSize={12}>{names[k]}</text>
          </g>
        );
      })}
    </svg>
  );
}
