// Charts of models that were tested on the same samples: performance with intervals, ROC and precision-recall curves, the
// prediction of every sample, and the table of right and wrong calls.
import { useMemo, type ReactNode } from 'react';
import { useKept } from '../../../app/kept';
import { download } from '../../../lib/io/export';
import { figureTable, type Note } from '../../../lib/io/figureTable';
import type { Estimate, MetricId } from '../../../lib/ml/types';
import { Figure, GROUP_COLORS, Hint, esc, fitName, fmtPct, hideTip, lin, niceTicks, showTip, trunc, PHONE_W, useNarrow } from '../../../ui';
import { useRoving } from '../../overlap/roving';
import { confusion, meanPr, meanRoc } from './curves';
import { metricInfo } from './models';
import { num, range } from './sentences';

/** One line or row of a chart: a model, or one of the three tables of predictors. */
export interface Line { id: string; name: string; colour: number; dash: string; prob: number[][]; metrics: Record<MetricId, Estimate> }
export interface Classes { y: number[]; /** reference and compared group */ names: [string, string]; colours: [string, string] }
export const inkOf = (l: Pick<Line, 'colour'>) => GROUP_COLORS[l.colour % GROUP_COLORS.length];
const share = (y: number[]) => y.filter(Boolean).length / y.length;
const rows = (pts: [number, number][]) => 'M' + pts.join('L');

/** One row per model: the mean over the repeats, its interval, and the repeats themselves. */
export function PerformancePlot({ lines, classes, metric, notes, name = 'ml_performance', title = 'Performance of each model', tools, picked, onPick }: { lines: Line[]; classes: Classes; metric: MetricId; notes: Note[]; name?: string; title?: string; tools?: ReactNode; picked?: string; onPick?: (id: string) => void }) {
  const narrow = useNarrow(), m = metricInfo(metric), chance = m.chance?.(share(classes.y));
  const order = useMemo(() => [...lines].sort((a, b) => { const v = (l: Line) => { const x = l.metrics[metric].value; return Number.isFinite(x) ? (m.less ? -x : x) : -Infinity; }; return v(b) - v(a); }), [lines, metric]);
  const box = useRoving<SVGSVGElement>(order.length, '.dot-row', 'y');
  const W = narrow ? PHONE_W : 620, rh = narrow ? 42 : 32, left = narrow ? 12 : 190, right = narrow ? 12 : 132, top = 26, H = top + order.length * rh + 40;
  const ends = order.flatMap((l) => { const e = l.metrics[metric]; return [e.value, ...e.ci, ...e.repeats]; }).concat(chance ?? []).filter(Number.isFinite);
  const lo = Math.min(...ends), hi = Math.max(...ends), pad = (hi - lo) * 0.06 || 0.05, x = lin(lo - pad, hi + pad, left, W - right);
  const save = () => download(`${name}.tsv`, figureTable([['figure', title], ...notes, ['measure', m.label], ['value', 'mean over the repeats'], ['interval', INTERVAL]],
    ['model', m.label, 'low', 'high', ...(order[0]?.metrics[metric].repeats.map((_, k) => `repeat ${k + 1}`) ?? [])], order.map((l) => { const e = l.metrics[metric]; return [l.name, e.value, ...e.ci, ...e.repeats]; })));
  return (
    <Figure title={title} name={name} tools={tools} onCsv={save} subtitle={<>{m.label}. {m.what} <Hint label="How to read this chart">The dot is the mean over the repeats, the line its 95% interval. The small ticks are the repeats: how much the value moves when only the folds change. {chance !== undefined && `The dashed line is ${m.chanceText}. `}Intervals of two models may overlap although the models differ, or not: the comparison of two models is in the table of differences.</Hint></>}>
      <svg ref={box.box} viewBox={`0 0 ${W} ${H}`} role="group" aria-label={`${m.label} of ${order.length} models`} className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
        {niceTicks(lo - pad, hi + pad, narrow ? 4 : 6).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={top} y2={H - 36} /><text x={x(t)} y={H - 22} textAnchor="middle">{t}</text></g>)}
        {chance !== undefined && <g><line x1={x(chance)} x2={x(chance)} y1={top - 4} y2={H - 36} stroke="var(--muted)" strokeDasharray="4 3" /><text x={Math.min(Math.max(x(chance), left + 24), W - right - 24)} y={top - 9} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>{chance === 0 || chance === 0.5 ? 'guessing' : `no information ${num(chance)}`}</text></g>}
        {order.map((l, i) => {
          const e = l.metrics[metric], y = top + (i + 0.5) * rh + (narrow ? 8 : 0), known = Number.isFinite(e.value), on = picked === l.id;
          return <g key={l.id} className="roving dot-row" {...(onPick ? { ...box.mark(i, () => onPick(l.id), () => tip(l, metric)), 'aria-pressed': on } : { onMouseMove: (ev) => showTip(ev, tip(l, metric)), onMouseLeave: hideTip })} aria-label={`${l.name}: ${m.label} ${num(e.value)}, ${range(e.ci)}`}>
            <rect className="roving-hit" x={0} y={top + i * rh} width={W} height={rh} rx={6} fill="transparent" />
            <text x={narrow ? left : left - 12} y={narrow ? y - 12 : y + 4} textAnchor={narrow ? 'start' : 'end'} fontSize={12.5} fontWeight={on ? 700 : 400} {...(narrow ? { stroke: 'var(--panel)', strokeWidth: 5, strokeLinejoin: 'round', paintOrder: 'stroke' } : {})}>{l.name}{narrow && known && <tspan style={{ fill: 'var(--muted)' }}>{'  '}{num(e.value)} ({range(e.ci)})</tspan>}</text>
            {known ? <>
              {Number.isFinite(e.ci[0]) && <line x1={x(e.ci[0])} x2={x(e.ci[1])} y1={y} y2={y} stroke={inkOf(l)} strokeWidth={3} strokeLinecap="round" />}
              {e.repeats.length > 1 && e.repeats.map((v, k) => <line key={k} x1={x(v)} x2={x(v)} y1={y - 8} y2={y - 4} stroke="var(--ink)" strokeOpacity={0.6} />)}
              <circle cx={x(e.value)} cy={y} r={5.5} fill={inkOf(l)} stroke="var(--panel)" strokeWidth={1.5} />
              {!narrow && <text x={W - right + 10} y={y + 4} fontSize={12}>{num(e.value)} <tspan style={{ fill: 'var(--muted)' }}>({range(e.ci)})</tspan></text>}
            </> : <text x={left + 6} y={y + 4} fontSize={12} style={{ fill: 'var(--muted)' }}>not available</text>}
          </g>;
        })}
        <text x={(left + W - right) / 2} y={H - 5} textAnchor="middle" fontSize={12}>{m.label}{m.less ? ' (lower is better)' : ''}</text>
      </svg>
    </Figure>
  );
}
export const INTERVAL = '95% percentile interval from samples (or whole subjects) drawn again within the groups; the fitted models are taken as given';
const tip = (l: Line, metric: MetricId) => { const e = l.metrics[metric]; return `<b>${esc(l.name)}</b><br>${metricInfo(metric).label} ${num(e.value)}, 95% interval ${range(e.ci)}${e.repeats.length > 1 ? `<br>repeats from ${num(Math.min(...e.repeats))} to ${num(Math.max(...e.repeats))}` : ''}`; };

/** ROC or precision-recall curves of several models over each other. The list under the chart belongs to the picture, so that a saved figure has it, and hides a line when it is clicked. */
export function ComparedCurves({ lines, classes, kind, notes, name = 'ml_compare' }: { lines: Line[]; classes: Classes; kind: 'roc' | 'pr'; notes: Note[]; name?: string }) {
  const narrow = useNarrow(), roc = kind === 'roc', metric = roc ? 'auroc' : 'ap', base = share(classes.y);
  const [hidden, setHidden] = useKept<string[]>(`view ${name} hidden`, []), usable = lines.filter((l) => l.prob.length);
  const curves = useMemo(() => new Map(usable.map((l) => [l.id, roc ? meanRoc(l.prob, classes.y) : meanPr(l.prob, classes.y)])), [lines, classes.y, roc]);
  const box = useRoving<SVGSVGElement>(usable.length, '.curve-key', 'y');
  const S = narrow ? PHONE_W : 420, m = 46, key = 20, H = S + 10 + usable.length * key + 20, x = lin(0, 1, m, S - 10), y = lin(0, 1, S - m, 10);
  const draw = (pts: [number, number][]) => rows(pts.map(([a, b]) => [+x(a).toFixed(1), +y(b).toFixed(1)]));
  const title = roc ? 'ROC curves' : 'Precision and recall', axis = roc ? ['false positive rate', 'true positive rate (sensitivity)'] : ['recall (sensitivity)', 'precision'];
  const flip = (id: string) => setHidden((h) => (h.includes(id) ? h.filter((v) => v !== id) : [...h, id]));
  const save = () => download(`${name}_${kind}.tsv`, figureTable([['figure', title], ...notes, ['curve', roc ? 'mean sensitivity of the repeats at each false positive rate' : 'mean precision of the repeats at each recall, in steps'], ...(roc ? [] : [['baseline', base] as Note])], ['model', roc ? 'false_positive_rate' : 'recall', roc ? 'true_positive_rate' : 'precision'], usable.flatMap((l) => curves.get(l.id)!.map((p) => [l.name, ...p]))));
  return (
    <Figure title={title} name={`${name}_${kind}`} onCsv={save} subtitle={<>{roc ? 'The closer a line comes to the upper left corner, the better. The dashed diagonal is guessing.' : <>The higher a line stays, the better. The dashed line is guessing: {fmtPct(base)} of the samples are {classes.names[1]}.</>} <Hint>Predictions of samples that the model had not seen, averaged over the repeats. Click a name under the chart to hide or show its line.</Hint></>}>
      <svg ref={box.box} viewBox={`0 0 ${S} ${H}`} role="group" aria-label={`${title} of ${usable.length} models`} className="small-plot" style={{ maxWidth: 480 }}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={y(0)} y2={y(1)} /><line className="gridline" x1={x(0)} x2={x(1)} y1={y(t)} y2={y(t)} /><text x={x(t)} y={S - m + 15} textAnchor="middle">{t}</text><text x={m - 5} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
        <line x1={x(0)} x2={x(1)} y1={y(roc ? 0 : base)} y2={y(roc ? 1 : base)} stroke="var(--muted)" strokeDasharray="4 3" />
        {usable.filter((l) => !hidden.includes(l.id)).map((l) => <path key={l.id} d={draw(curves.get(l.id)!)} fill="none" stroke={inkOf(l)} strokeWidth={2} strokeDasharray={l.dash} strokeLinejoin="round" />)}
        <text x={(m + S) / 2} y={S - 8} textAnchor="middle" fontSize={12}>{axis[0]}</text>
        <text transform={`translate(12,${(S - m) / 2 + 5}) rotate(-90)`} textAnchor="middle" fontSize={12}>{axis[1]}</text>
        <text x={S - 10} y={S + 14} textAnchor="end" fontSize={11} style={{ fill: 'var(--muted)' }}>{metricInfo(metric).label} (95% interval)</text>
        {usable.map((l, i) => {
          const e = l.metrics[metric], off = hidden.includes(l.id), yy = S + 20 + i * key;
          return <g key={l.id} className="roving curve-key" {...box.mark(i, () => flip(l.id), () => tip(l, metric))} aria-pressed={!off} aria-label={`${l.name}, ${metricInfo(metric).label} ${num(e.value)}, ${range(e.ci)}`} opacity={off ? 0.45 : 1}>
            <rect className="roving-hit" x={m - 6} y={yy} width={S - m} height={key} rx={4} fill="transparent" />
            <line x1={m} x2={m + 30} y1={yy + 10} y2={yy + 10} stroke={inkOf(l)} strokeWidth={2.5} strokeDasharray={l.dash} />
            <text x={m + 38} y={yy + 14} fontSize={12} textDecoration={off ? 'line-through' : undefined}>{fitName(l.name, narrow ? 10 : 14)}</text>
            <text x={S - 10} y={yy + 14} textAnchor="end" fontSize={12}>{num(e.value)} ({range(e.ci)})</text>
          </g>;
        })}
      </svg>
    </Figure>
  );
}

const jitter = (i: number) => ((i * 9301 + 49297) % 233280) / 233280 - 0.5; // the same place for a sample every time
/** The probability of every sample while it was left out of training, in two strips by true group. */
export function PredictionStrips({ line, pred, samples, classes, cut, notes, label, onPick }: { line: Line; pred: number[]; samples: string[]; classes: Classes; /** where the calls change, or NaN when every fold has its own */ cut: number; notes: Note[]; /** what the probability is */ label: string; onPick: (sample: string) => void }) {
  const narrow = useNarrow(), W = narrow ? PHONE_W : 420, H = narrow ? 320 : 380, left = 46, y = lin(0, 1, H - 40, 12), x = (c: number) => left + (c + 0.5) * ((W - left - 8) / 2);
  const spread = (i: number) => { const v = line.prob.map((r) => r[i]); return [Math.min(...v), Math.max(...v)]; };
  const save = () => download('ml_predictions_one_model.tsv', figureTable([['figure', `Predictions of ${line.name}`], ...notes, ['probability', `of ${classes.names[1]}, ${label}; mean over the repeats`]], ['sample', 'true_group', 'probability', 'lowest_repeat', 'highest_repeat'], samples.map((s, i) => [s, classes.names[classes.y[i]], pred[i], ...spread(i)])));
  return (
    <Figure title="Prediction of each sample" name="ml_strips" onCsv={save} subtitle={<>Probability of {classes.names[1]} for every sample while it was left out of training. <Hint>{line.prob.length > 1 ? 'Mean over the repeats. ' : ''}The probability is {label}. {Number.isFinite(cut) ? 'Samples above the dashed line are called ' + classes.names[1] + '.' : 'Every training set has its own cut, so no single line is drawn.'} Click a point to open the sample.</Hint></>}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Probability of ${classes.names[1]} by true group, ${line.name}`} className="small-plot" style={{ maxWidth: 480 }}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={left} x2={W - 8} y1={y(t)} y2={y(t)} /><text x={left - 5} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
        {Number.isFinite(cut) && <line x1={left} x2={W - 8} y1={y(cut)} y2={y(cut)} stroke="var(--ink)" strokeDasharray="5 4" />}
        {pred.map((p, i) => <circle key={i} cx={x(classes.y[i]) + jitter(i) * (W - left) * 0.36} cy={y(p)} r={3.4} fill={classes.colours[classes.y[i]]} fillOpacity={0.7} style={{ cursor: 'pointer' }} onClick={() => onPick(samples[i])}
          onMouseMove={(e) => showTip(e, `<b>${esc(samples[i])}</b><br>${esc(classes.names[classes.y[i]])}<br>probability ${num(p)}${line.prob.length > 1 ? `, repeats from ${num(spread(i)[0])} to ${num(spread(i)[1])}` : ''}`)} onMouseLeave={hideTip} />)}
        {classes.names.map((c, k) => <text key={k} x={x(k)} y={H - 18} textAnchor="middle" fontSize={12}>{trunc(c, 18)} (n = {classes.y.filter((v) => v === k).length})</text>)}
        <text transform={`translate(12,${(H - 28) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>probability of {trunc(classes.names[1], 18)}</text>
      </svg>
    </Figure>
  );
}

/** True group against called group: numbers of samples and the share of each true group. */
export function ConfusionTable({ call, classes, notes, name, tools, how }: { call: number[][]; classes: Classes; notes: Note[]; name: string; tools?: ReactNode; how: string }) {
  const c = confusion(call, classes.y), text = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  const sums = c.map((r) => r[0] + r[1]);
  const save = () => download('ml_confusion.tsv', figureTable([['table', `True and called groups, ${name}`], ...notes, ['numbers', 'mean over the repeats'], ['called by', how]], ['true_group', 'called_group', 'samples', 'percent_of_true_group'], c.flatMap((r, t) => r.map((v, k) => [classes.names[t], classes.names[k], v, (100 * v) / sums[t]]))));
  return (
    <Figure title="Right and wrong calls" name="ml_confusion" tools={tools} onCsv={save} subtitle={<>Rows: the true group. Columns: the group that the model calls. {call.length > 1 && 'Numbers are means over the repeats. '}{how}</>}>
      <div className="scroll"><table className="data confusion" data-nosort>
        <thead><tr><th>True group</th>{classes.names.map((n) => <th key={n}>Called {trunc(n, 16)}</th>)}<th>Samples</th></tr></thead>
        <tbody>{c.map((r, t) => <tr key={t}><td><i className="dot" style={{ background: classes.colours[t] }} />{trunc(classes.names[t], 20)}</td>
          {r.map((v, k) => <td key={k} className={k === t ? 'right' : 'wrong'} style={{ ['--share' as string]: `${(100 * v) / sums[t]}%` }}><b>{text(v)}</b> <span>{fmtPct(v / sums[t])}{k === t ? ' right' : ''}</span></td>)}<td>{sums[t]}</td></tr>)}</tbody>
      </table></div>
    </Figure>
  );
}
