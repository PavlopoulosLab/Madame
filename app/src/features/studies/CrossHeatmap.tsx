// Taxa by studies: in how many samples of a study a taxon is found, and what its test says. Every kind of "no" has its own mark.
import type { ReactNode } from 'react';
import type { Ctx } from '../../app/context';
import { oneOf, useKept } from '../../app/kept';
import type { Say } from '../../lib/core/studyIdentity';
import { needsTests, resultOf, whole, type CrossTaxon } from '../../lib/methods/crossStudy';
import { Empty, Figure, inkOn, PHONE_W, em, esc, fitName, sequential, useNarrow } from '../../ui';
import { useRoving } from '../overlap/roving';
import { cellText, type Across } from './CrossStudy';
import { useWords } from './words';

type Mark = 'member' | 'found' | 'zero' | 'up' | 'down' | 'ns' | 'filtered' | 'untested' | 'absent' | 'shared';
const KEY: Record<Mark, (b: string, say: Say) => string> = {
  member: (_, say) => say('belongs to the study'), found: () => '% of samples in which it is found', zero: () => 'in the table, no reads', up: (b) => `higher in ${b}`, down: (b) => `lower in ${b}`, ns: () => 'tested, no clear difference',
  filtered: () => 'removed by a filter before the test', untested: () => 'no estimate', absent: (_, say) => say('not in the table of the study'), shared: () => 'several rows carry this name',
};

export function CrossHeatmap({ ctx, across, taxa, lead, tools, noun, picked, pick, onCsv }: {
  ctx: Ctx; across: Across; /** in the order to draw */ taxa: CrossTaxon[]; lead: string; tools: ReactNode; noun: (n: number) => string; picked: string | null; pick: (t: string) => void; onCsv: () => void;
}) {
  const say = useWords(), narrow = useNarrow(), [most, setMost] = useKept('view cross study rows', 40, oneOf(20, 40, 80, 150)), shown = most ? taxa.slice(0, most) : taxa;
  const { box, mark } = useRoving<SVGSVGElement>(shown.length, '.cross-row', 'y');
  const { on, studies, eff, groups, rule } = across, tests = needsTests(rule.membership) ? across.tests : null; // a test has no place where only its presence counts
  const names = shown.map((t) => fitName(t.taxon, narrow ? 9 : 24)), heads = on.map((k) => fitName(studies[k], narrow ? 9 : 14));
  const left = Math.ceil(Math.max(70, ...names.map((n) => em(n) * 12)) + 14), headH = Math.ceil(Math.max(...heads.map((h) => em(h) * 12)) * (narrow ? 0.87 : 0.5)) + 20;
  const lean = Math.ceil(em(heads[heads.length - 1]) * 12 * (narrow ? 0.5 : 0.87)), cw = narrow ? Math.max(30, Math.floor((PHONE_W - left - 34) / on.length)) : Math.max(54, Math.min(104, 560 / on.length)), rh = 22;
  const grid = on.length * cw, W = Math.max(narrow ? PHONE_W : 0, left + grid + Math.max(8, lean - cw / 2 + 8));
  const markOf = (t: CrossTaxon, k: number): Mark => { const w = t.in[k], o = whole(t.a[k], t.b[k]), r = tests && resultOf(t, k, eff, tests); return w === 'absent' || w === 'shared' ? w : r ?? (o?.n ? 'found' : 'zero'); };
  const present = new Set(shown.flatMap((t) => on.map((k) => markOf(t, k))));
  const keys: Mark[] = ['member', 'found', ...(['up', 'down', 'ns', 'filtered', 'untested', 'zero', 'absent', 'shared'] as Mark[]).filter((m) => present.has(m))];
  const keyRoom = narrow ? 1 : 2, keyTop = headH + shown.length * rh + 16, keyH = Math.ceil(keys.length / keyRoom) * 20, H = keyTop + keyH + 4;

  /** one cell; the legend draws the same marks in small */
  const cell = (m: Mark, x: number, y: number, w: number, h: number, share: number | null, member: boolean) => {
    const empty = m === 'absent' || m === 'shared' || !share, fill = empty ? 'none' : sequential(share), ink = empty ? 'var(--ink)' : inkOn(fill);
    const sign = m === 'up' ? '▲' : m === 'down' ? '▼' : m === 'filtered' ? '∅' : m === 'untested' ? '…' : m === 'ns' ? '=' : '';
    const text = m === 'absent' ? '' : m === 'shared' ? '?' : [sign, w > 20 && share !== null ? (share > 0 && share < 0.005 ? '<1' : String(Math.round(100 * share))) : ''].filter(Boolean).join(' ');
    return <>
      <rect x={x} y={y} width={w} height={h} rx={2} fill={fill} stroke={member ? 'var(--ink)' : 'var(--line-strong)'} strokeWidth={member ? 2 : empty ? 1 : 0} strokeDasharray={m === 'absent' || m === 'filtered' ? '3 2.5' : undefined} />
      {m === 'absent' && <line x1={x + 2} x2={x + w - 2} y1={y + h - 2} y2={y + 2} stroke="var(--muted)" />}
      {text && <text x={x + w / 2} y={y + h / 2 + 4} textAnchor="middle" fontSize={11} fontWeight={member ? 700 : 400} style={{ fill: ink }}>{text}</text>}
    </>;
  };
  const words = (t: CrossTaxon) => on.map((k) => { const c = cellText(across, t, k); return { name: studies[k], text: [c.found, c.result].filter(Boolean).join(', '), member: c.member }; });
  return (
    <Figure title={say('Every taxon, study by study')} name="cross_study_heatmap" onCsv={onCsv}
      subtitle={<>{lead}{say(' A thick frame marks these. The number is the share of the study’s samples in which the ')}{noun(1)} is found, in percent.{shown.length < taxa.length && ` The first ${shown.length} of ${taxa.length} are drawn; the table has all.`}{say(' Click a row to see it in every study.')}{shown.some((t) => ctx.selected.has(t.taxon)) && ' Names in bold are selected.'}</>}
      tools={<>{tools}{taxa.length > 20 && <select className="input" aria-label="Rows" value={most} onChange={(e) => setMost(+e.target.value)}>{[20, 40, 80, 150].map((n) => <option key={n} value={n}>First {n}</option>)}</select>}</>}>
      {!shown.length ? <Empty text={`No ${noun(1)} fits these choices.`} /> :
        <svg ref={box} viewBox={`0 0 ${W} ${H}`} width={W} role="group" aria-label={say`Heatmap: ${shown.length} ${noun(shown.length)} in ${on.length} studies`} className={narrow && W <= PHONE_W ? 'fit-plot' : W > (narrow ? PHONE_W : 1140) ? 'fixed' : 'small-plot'}>
          {heads.map((h, i) => <text key={on[i]} transform={`translate(${left + i * cw + cw / 2},${headH - 6}) rotate(${narrow ? -60 : -30})`} fontSize={12}>{h}</text>)}
          {shown.map((t, i) => {
            const y = headH + i * rh, now = words(t);
            return (
              <g key={t.taxon} className="roving cross-row" {...mark(i, () => pick(t.taxon), () => `<b>${esc(t.taxon)}</b><br>${now.map((c) => `${esc(c.name)}: ${esc(c.text)}${c.member ? ' ●' : ''}`).join('<br>')}`)} aria-pressed={t.taxon === picked} aria-label={`${t.taxon}. ${now.map((c) => `${c.name}: ${c.text}${c.member ? ', belongs to it' : ''}`).join('; ')}`}>
                <rect className="roving-hit" x={1} y={y} width={W - 2} height={rh} rx={4} fill={t.taxon === picked ? 'var(--teal-soft)' : 'transparent'} />
                <text x={left - 8} y={y + rh / 2 + 4} textAnchor="end" fontSize={12} fontWeight={ctx.selected.has(t.taxon) ? 700 : 400}>{names[i]}</text>
                {on.map((k, c) => { const o = whole(t.a[k], t.b[k]); return <g key={k}>{cell(markOf(t, k), left + c * cw + 1.5, y + 1.5, cw - 3, rh - 3, o?.of ? o.n / o.of : null, now[c].member)}</g>; })}
              </g>
            );
          })}
          {keys.map((m, i) => { const x = 6 + (i % keyRoom) * (W / 2), y = keyTop + Math.floor(i / keyRoom) * 20; return <g key={m}>{cell(m, x, y, 18, 15, m === 'found' ? 0.3 : null, m === 'member')}<text x={x + 26} y={y + 12} fontSize={11.5} style={{ fill: 'var(--muted)' }}>{KEY[m](groups[1], say)}</text></g>; })}
        </svg>}
    </Figure>
  );
}
