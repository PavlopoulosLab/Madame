// Training study against test study, one value in each square. The diagonal is another kind of test and is drawn in another way.
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { download } from '../../../lib/io/export';
import { figureTable } from '../../../lib/io/figureTable';
import type { CrossCell, CrossOutput } from '../../../lib/ml/crossStudy';
import type { MetricId, ModelId } from '../../../lib/ml/types';
import { Figure, GROUP_COLORS, Hint, PHONE_W, diverging, esc, hideTip, inkOn, sequential, showTip, trunc, useNarrow } from '../../../ui';
import { cellTitle, chanceOf, crossNotes, strength, wordsOf } from './CrossText';
import { metricInfo, modelInfo } from './models';
import { num, range } from './sentences';

const plain = (v: number) => v.toFixed(2);

export function CrossMatrix({ out, model, metric, picked, onPick, tools }: { out: CrossOutput; model: ModelId; metric: MetricId; picked: string; onPick: (id: string) => void; tools: ReactNode }) {
  const say = wordsOf(out), narrow = useNarrow(), box = useRef<SVGSVGElement>(null), [at, setAt] = useState(0), m = metricInfo(metric), names = out.studies.map((s) => s.name), k = names.length;
  const left = out.cells.some((c) => c.scheme === 'loso'), single = out.cells.some((c) => c.scheme !== 'loso'), guessing = metricInfo(metric).chance;
  const L = narrow ? 88 : 170, top = narrow ? 84 : 96, w = narrow ? Math.max(48, Math.floor((PHONE_W - L - 12) / k)) : 92, h = 46, gap = single ? 12 : 0;
  const rows = single ? k : 0, W = Math.max(L + k * w + (narrow ? 12 : 44), guessing ? L + 260 : 0), // room for the last slanted name, and for the words below
     H = top + (rows + (left ? 1 : 0)) * h + gap + 30;
  const order = [...out.cells].sort((a, b) => Number(a.scheme === 'loso') - Number(b.scheme === 'loso')); // as they stand, row by row
  const place = (c: CrossCell) => ({ x: L + c.test * w, y: top + (c.scheme === 'loso' ? rows * h + gap : c.train[0] * h) });
  const now = Math.min(at, order.length - 1);
  const go = (e: KeyboardEvent, c: CrossCell, i: number) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(c.id); return; }
    const p = place(c), d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!d) return;
    e.preventDefault();
    // the next square in this direction: rows can have holes
    const next = order.map((q, n) => ({ n, q: place(q) })).filter(({ n, q }) => n !== i && (d[0] ? q.y === p.y && (q.x - p.x) * d[0] > 0 : q.x === p.x && (q.y - p.y) * d[1] > 0)).sort((a, b) => Math.abs(a.q.x - p.x) + Math.abs(a.q.y - p.y) - Math.abs(b.q.x - p.x) - Math.abs(b.q.y - p.y))[0];
    if (next) { setAt(next.n); box.current?.querySelectorAll<SVGElement>('.cross-cell')[next.n]?.focus(); }
  };
  const tip = (c: CrossCell) => {
    const e = c.metrics[model]?.[metric], chance = chanceOf(metric, c), t = out.studies[c.test];
    return `<b>${esc(cellTitle(out, c))}</b><br>${c.error ? `Not calculated: ${esc(c.error)}` : e ? `${m.label} ${num(e.value)}, 95% interval ${range(e.ci)}${chance === undefined ? '' : `<br>guessing would give ${num(chance, 2)}`}` : 'This model failed here.'}<br>${c.scheme === 'within' ? '' : `training: ${c.nTrain[1]} and ${c.nTrain[0]} samples, ${c.panel.taxa.length} taxa<br>`}test: ${c.nTest[1]} ${esc(t.b)}, ${c.nTest[0]} ${esc(t.a)}${c.warnings.length ? `<br>${c.warnings.length} ${c.warnings.length === 1 ? 'note' : 'notes'} below` : ''}`;
  };
  const save = () => download('ml_cross_matrix.tsv', figureTable([['figure', say`${m.label} across studies`], ['model', modelInfo(model)!.name], ...crossNotes(out), ['diagonal', say('cross-validation inside the study, not a test on another study')], ['last row', say('the study is left out and a model of all other studies is tested on it')]],
    ['trained_on', ...names.flatMap((n) => [n, `${n} low`, `${n} high`])], [...(single ? names.map((_, a) => a) : []), ...(left ? [-1] : [])].map((a) => [a < 0 ? say('all other studies') : names[a], ...names.flatMap((_, b): (string | number)[] => { const c = out.cells.find((x) => x.test === b && (a < 0 ? x.scheme === 'loso' : x.scheme !== 'loso' && x.train[0] === a)), e = c?.metrics[model]?.[metric]; return e ? [e.value, ...e.ci].map((v): string | number => (Number.isFinite(v) ? v : 'not defined')) : ['not calculated', '', '']; })])));
  return (
    <Figure title={say`${m.label} across studies`} name="ml_cross_matrix" tools={tools} onCsv={save} subtitle={<>{modelInfo(model)!.name}. {say('Rows: the study that the model learned from. Columns: the study it was tested on.')} {single && out.cells.some((c) => c.scheme === 'within') && say('Dashed squares are cross-validation inside one study. ')}Click a square for its details. <Hint label="How to read the colours">{guessing ? say(`Coral is better than guessing in that test study, teal is worse${m.less ? '; a lower Brier score is better' : ''}. What guessing gives ${metric === 'ap' || metric === 'brier' ? 'depends on the share of the compared group in the test study, so compare values within a column, not between columns' : 'is the same in every study'}.`) : 'A darker square is a higher value. Sensitivity and specificity depend on the cut of the probability: read them together.'} The small numbers are 95% intervals. {say('They describe the chance in the test samples, not how much another study would differ.')}</Hint></>}>
      <svg ref={box} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={say`${m.label} by training and test study, ${modelInfo(model)!.name}`} className={narrow && k <= 5 ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
        <text x={L - 8} y={top - 10} textAnchor="end" fontSize={11} style={{ fill: 'var(--muted)' }}>trained on ↓</text>
        <text x={L} y={12} fontSize={11} style={{ fill: 'var(--muted)' }}>tested on →</text>
        {names.map((n, b) => <text key={b} transform={`translate(${L + b * w + w / 2 - 4},${top - 8}) rotate(${narrow ? -50 : -30})`} fontSize={narrow ? 11 : 12}>{trunc(n, narrow ? 11 : 18)}<title>{n}</title></text>)}
        {single && names.map((n, a) => <text key={a} x={L - 8} y={top + a * h + h / 2 + 3} textAnchor="end" fontSize={narrow ? 11 : 12}><tspan style={{ fill: GROUP_COLORS[a % GROUP_COLORS.length] }}>■ </tspan>{trunc(n, narrow ? 10 : 20)}<title>{n}</title></text>)}
        {left && <text x={L - 8} y={top + rows * h + gap + h / 2 + 3} textAnchor="end" fontSize={narrow ? 11 : 12} fontWeight={700}>{narrow ? 'all others' : say('all other studies')}</text>}
        {order.map((c, i) => {
          const e = c.metrics[model]?.[metric], known = !!e && Number.isFinite(e.value), { x, y } = place(c), s = known ? strength(metric, e.value, c) : 0, fill = guessing ? diverging(s) : sequential(s), ink = inkOn(fill), own = c.scheme === 'within';
          return <g key={c.id} className="cross-cell" role="button" tabIndex={i === now ? 0 : -1} aria-pressed={picked === c.id} aria-label={`${cellTitle(out, c)}: ${known ? `${m.label} ${num(e.value)}, ${range(e.ci)}` : 'not calculated'}`}
            onClick={() => { setAt(i); onPick(c.id); }} onKeyDown={(ev) => go(ev, c, i)} onMouseMove={(ev) => showTip(ev, tip(c))} onMouseLeave={hideTip} onBlur={hideTip}>
            <rect className="cross-box" x={x + 1.5} y={y + 1.5} width={w - 4} height={h - 4} rx={5} fill={known ? fill : 'var(--panel-2)'} stroke={picked === c.id || own ? 'var(--ink)' : 'none'} strokeWidth={picked === c.id ? 3 : 1.3} strokeDasharray={own && picked !== c.id ? '4 3' : undefined} />
            {known ? <><text x={x + w / 2} y={y + (narrow ? 27 : 21)} textAnchor="middle" fontSize={14} fontWeight={700} style={{ fill: ink }}>{plain(e.value)}</text>
              {!narrow && e.ci.every(Number.isFinite) && <text x={x + w / 2} y={y + 36} textAnchor="middle" fontSize={11} style={{ fill: ink }}>{plain(e.ci[0])} to {plain(e.ci[1])}</text>}</>
              : <text x={x + w / 2} y={y + 27} textAnchor="middle" fontSize={12} style={{ fill: 'var(--muted)' }}>none</text>}
          </g>;
        })}
        {guessing && <g><text x={L} y={H - 6} fontSize={11} style={{ fill: 'var(--muted)' }}>worse</text>{[-1, -0.6, -0.2, 0.2, 0.6, 1].map((v, i) => <rect key={v} x={L + 36 + i * 16} y={H - 15} width={16} height={10} fill={diverging(v)} />)}<text x={L + 138} y={H - 6} fontSize={11} style={{ fill: 'var(--muted)' }}>better than guessing</text></g>}
      </svg>
    </Figure>
  );
}
