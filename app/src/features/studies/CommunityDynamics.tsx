// Community dynamics on the Longitudinal page: clusters of subjects with similar trajectories, stability after a
// disturbance, and microbe–microbe interactions from time series (gLV).
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { baselineOf, type LongStructure } from '../../lib/methods/longitudinal';
import { fitGLV, stability, trajectoryClusters } from '../../lib/methods/dynamics';
import { isMissing } from '../../lib/core/missing';
import { levelName } from '../explore/names';
import { kruskalWallis, mannWhitney, median } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { About, Empty, Field, Figure, TAXON_COLORS, diverging, esc, fmtP, fmtPct, hideTip, lin, niceTicks, axisLabels, showTip, trunc, PHONE_W, phoneName, useNarrow } from '../../ui';
import FigureFields from '../network/FigureFields';

function bray(rel: number[][], a: number, b: number) { let num = 0, den = 0; for (const r of rel) { num += Math.abs(r[a] - r[b]); den += r[a] + r[b]; } return den > 0 ? num / den : 0; }

/** A time as the metadata has it: named visits are numbered inside. */
export const timeName = (L: LongStructure, t: number): string | number => (L.numericTime ? t : L.timeLabels[t]);

function useCurves(ctx: Ctx, L: LongStructure, baseTime: number | null) {
  // as in the figures above, a subject without a sample at the chosen baseline takes no part
  return useMemo(() => L.subjects.filter((s) => s.samples.length >= 2 && baselineOf(s, baseTime) !== null).map((s) => {
    const base = baselineOf(s, baseTime)!;
    return { s, times: s.times, d: s.samples.map((j) => bray(ctx.proc.rel, base, j)) };
  }), [ctx.proc, L, baseTime]);
}

export function TrajectoryClusters({ ctx, L, baseTime }: { ctx: Ctx; L: LongStructure; baseTime: number | null }) {
  const narrow = useNarrow();
  const curves = useCurves(ctx, L, baseTime);
  const grid = useMemo(() => [...new Set(curves.flatMap((c) => c.times))].sort((a, b) => a - b), [curves]);
  const res = useMemo(() => (curves.length >= 4 && grid.length >= 3 ? trajectoryClusters(curves, grid) : null), [curves, grid]);
  if (!res) return <div className="card" data-closed><h2>Trajectory clusters</h2><Empty text="This needs at least four subjects and three time points." /></div>;
  const W = narrow ? PHONE_W : 500, H = narrow ? 260 : 300, m = { l: 48, r: 12, t: 12, b: 36 };
  const x = lin(grid[0], grid[grid.length - 1], m.l, W - m.r), y = lin(0, Math.max(0.1, ...res.X.flat()) * 1.05, H - m.b, m.t);
  const col = (k: number) => TAXON_COLORS[(k + 2) % TAXON_COLORS.length]; // not the first two colours: those are the groups beside this figure
  const groups = L.groups;
  return (
    <div className="card" data-closed>
      <Figure title="Trajectory clusters" name="trajectory_clusters" subtitle="Subjects whose community moves away from its baseline in a similar way. Cluster 1 stays closest to it."
        onCsv={() => download('trajectory_clusters.tsv', toTsv(['subject', 'group', 'cluster', ...grid.map((t) => `d_${timeName(L, t)}`)], curves.map((c, i) => [c.s.id, c.s.group, res.labels[i] + 1, ...res.X[i]])))}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Trajectory clusters" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
            {niceTicks(0, Math.max(0.1, ...res.X.flat())).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
            {axisLabels(grid.map((t) => x(t)), grid.map((t) => timeName(L, t)), W).map((t) => <text key={t.k} x={t.x} y={H - m.b + 16} textAnchor="middle" fontSize={11} className="axis">{t.text}</text>)}
            {res.X.map((v, i) => <path key={i} d={v.map((d, k) => `${k ? 'L' : 'M'}${x(grid[k]).toFixed(1)},${y(d).toFixed(1)}`).join('')} fill="none" stroke={col(res.labels[i])} strokeOpacity={0.28} strokeWidth={1}
              onMouseMove={(e) => showTip(e, `<b>${esc(curves[i].s.id)}</b> (${esc(levelName(curves[i].s.group))})<br>cluster ${res.labels[i] + 1}`)} onMouseLeave={hideTip} />)}
            {res.centers.map((c, k) => <path key={'c' + k} d={c.map((d, q) => `${q ? 'L' : 'M'}${x(grid[q]).toFixed(1)},${y(d).toFixed(1)}`).join('')} fill="none" stroke={col(k)} strokeWidth={3.5} />)}
            <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={12}>time</text>
          </svg>
          <div className="scroll"><table className="data"><thead><tr><th>Cluster</th><th>Subjects</th>{groups.length > 1 && groups.map((g) => <th key={g}>{trunc(levelName(g), 12)}</th>)}</tr></thead>
            <tbody>{res.centers.map((_, k) => <tr key={k}><td><span style={{ color: col(k) }}>●</span> {k + 1}</td><td>{res.labels.filter((l) => l === k).length}</td>{groups.length > 1 && groups.map((g) => <td key={g}>{curves.filter((c, i) => res.labels[i] === k && c.s.group === g).length}</td>)}</tr>)}</tbody></table></div>
      </Figure>
      <About><p>Curves are Bray–Curtis distances from each subject's baseline, clustered with k-means; k = {res.k} chosen by the silhouette ({Number.isFinite(res.silhouette) ? res.silhouette.toFixed(2) : 'not available'}). Thin lines are subjects, thick lines cluster means.</p></About>
    </div>
  );
}

export function Stability({ ctx, L, gcol, baseTime }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string; baseTime: number | null }) {
  const narrow = useNarrow();
  const curves = useCurves(ctx, L, baseTime);
  const times = useMemo(() => [...new Set(curves.flatMap((c) => c.times))].sort((a, b) => a - b), [curves]);
  const label = (t: number) => (L.numericTime ? String(t) : L.timeLabels[t]);
  // kept by name: the numbers of named visits change with the samples that are left
  const [start, setStart] = useKept<string | null>('recovery start', null);
  const [end, setEnd] = useKept<string | null>('recovery end', null);
  // a time chosen earlier may not exist in another time field
  const s0 = times.find((t) => label(t) === start) ?? times[1] ?? times[0], e0 = Math.max(s0, times.find((t) => label(t) === end) ?? times[Math.min(times.length - 2, 2)] ?? times[times.length - 1]); // a window does not end before it starts
  const rows = curves.map((c) => ({ c, ...stability(c.times, c.d, s0, e0) })).filter((r) => Number.isFinite(r.recovery));
  const groups = [...new Set(rows.map((r) => r.c.s.group))];
  const by = groups.map((g) => rows.filter((r) => r.c.s.group === g).map((r) => r.recovery));
  // Test only the groups that have a value and at least 2 recovery values; tested names stay aligned with okBy for the subtitle.
  const ok = groups.map((g, k) => ({ g, v: by[k] })).filter((o) => !isMissing(o.g) && o.v.length >= 2), okBy = ok.map((o) => o.v);
  const p = okBy.length === 2 ? mannWhitney(okBy[0], okBy[1]).p : okBy.length > 2 ? kruskalWallis(okBy).p : NaN;
  const tested = ok.length < groups.length ? ` (${ok.map((o) => o.g).join(', ')}; groups without a value or with fewer than 2 subjects are left out)` : '';
  // a group that was not disturbed has nothing to recover from: its ratio is the usual variation between its samples
  const moved = groups.map((g) => `${groups.length > 1 ? levelName(g) + ' ' : ''}${median(rows.filter((r) => r.c.s.group === g).map((r) => r.displacement)).toFixed(2)}`).join(', ');
  const W = narrow ? PHONE_W : 500, H = narrow ? 260 : 300, m = { l: 48, r: 10, t: 10, b: 34 };
  const y = lin(Math.min(-0.2, ...rows.map((r) => r.recovery)), 1.05, H - m.b, m.t), bw = (W - m.l - m.r) / Math.max(1, groups.length);
  return (
    <div className="card" data-closed>
      <Figure title="Stability after a disturbance" name="stability" subtitle={`How far each subject has come back after a disturbance such as antibiotics: 100% is back to baseline.${rows.length < 2 ? '' : ` Largest distance from baseline in the chosen window (median): ${moved}. Recovery has a meaning only for a group that was disturbed.`}${Number.isFinite(p) ? ` Difference in recovery between groups${tested}: p = ${fmtP(p)}.` : ''}`}
        tools={<FigureFields>
          <Field label="Disturbance from"><select value={s0} onChange={(e) => setStart(label(+e.target.value))}>{times.map((t) => <option key={t} value={t}>{label(t)}</option>)}</select></Field>
          <Field label="Disturbance to"><select value={e0} onChange={(e) => setEnd(label(+e.target.value))}>{times.map((t) => <option key={t} value={t} disabled={t < s0}>{label(t)}</option>)}</select></Field>
        </FigureFields>}
        onCsv={() => download('stability.tsv', toTsv(['subject', 'group', 'displacement', 'final_distance', 'recovery'], rows.map((r) => [r.c.s.id, r.c.s.group, r.displacement, r.final, r.recovery])))}>
        {rows.length < 2 ? <Empty text="Too few subjects have samples inside and after the window. Choose an earlier window." /> : (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Recovery by group" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
            {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{fmtPct(t)}</text></g>)}
            {by.map((v, k) => { const cx = m.l + (k + 0.5) * bw, cl = gcol(groups[k]), md = median(v); return <g key={k}>
              <line x1={cx - bw * 0.25} x2={cx + bw * 0.25} y1={y(md)} y2={y(md)} stroke={cl} strokeWidth={3} />
              {v.map((r, i) => <circle key={i} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.4} cy={y(r)} r={3.6} fill={cl} fillOpacity={0.7} />)}
              <text x={cx} y={H - 10} textAnchor="middle" fontSize={12}>{trunc(levelName(groups[k]), 16)}</text></g>; })}
          </svg>
        )}
      </Figure>
      <About><p>Displacement is the largest Bray–Curtis distance from baseline inside the window; recovery = 1 − (distance at the last time ÷ displacement), so 1 (100%) means back to baseline.</p></About>
    </div>
  );
}

const NTAXA = [8, 12, 16, 20], LAMBDA = [0.01, 0.1, 1];
export function Interactions({ ctx, L }: { ctx: Ctx; L: LongStructure }) {
  const narrow = useNarrow();
  const { proc } = ctx;
  const [nTaxa, setNTaxa] = useKept('interactions taxa', 12, (v) => NTAXA.includes(v));
  const [lambda, setLambda] = useKept('interactions lambda', 0.1, (v) => LAMBDA.includes(v));
  const top = useMemo(() => proc.taxa.map((_, i) => ({ i, m: proc.rel[i].reduce((a, b) => a + b, 0) })).sort((a, b) => b.m - a.m).slice(0, nTaxa).map((x) => x.i), [proc, nTaxa]);
  const fit = useMemo(() => {
    const floor = 1e-4;
    const series = L.subjects.filter((s) => s.samples.length >= 3).map((s) => ({ times: s.times, x: top.map((i) => s.samples.map((j) => Math.max(floor, proc.rel[i][j]))) }));
    return series.length >= 2 ? fitGLV(series, lambda) : null;
  }, [L, top, proc, lambda]);
  if (!fit) return <div className="card"><h2>Interactions from time series</h2><Empty text="This needs at least two subjects with three or more time points." /></div>;
  const n = top.length, lw = narrow ? 112 : 185, cell = narrow ? Math.max(14, (PHONE_W - lw - 56) / n) : 22, W = lw + n * cell + (narrow ? 56 : 70), H = 120 + n * cell;
  const max = Math.max(1e-9, ...fit.A.flat().map(Math.abs));
  return (
    <div className="card">
      <Figure title="Interactions from time series (gLV)" name="glv_interactions" subtitle="Effect of the column taxon on the growth of the row taxon: red promotes, teal inhibits. With relative abundances these are hypotheses, not measured interactions."
        tools={<FigureFields>
          <Field label="Taxa"><select value={nTaxa} onChange={(e) => setNTaxa(+e.target.value)}>{NTAXA.map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
          <Field label="Ridge λ"><select value={lambda} onChange={(e) => setLambda(+e.target.value)}>{LAMBDA.map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
        </FigureFields>}
        onCsv={() => download('glv_interactions.tsv', toTsv(['affected', 'growth_rate', ...top.map((i) => proc.taxa[i])], top.map((i, r) => [proc.taxa[i], fit.growth[r], ...fit.A[r]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Interaction matrix" className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
          {top.map((i, c) => <text key={'c' + i} transform={`translate(${lw + c * cell + cell / 2},110) rotate(-55)`} fontSize={11.5}>{trunc(proc.taxa[i], 18)}</text>)}
          {top.map((i, r) => <g key={'r' + i} transform={`translate(0 ${114 + r * cell})`}>
            <text x={lw - 6} y={cell * 0.68} textAnchor="end" fontSize={11.5}>{narrow ? phoneName(proc.taxa[i]) : trunc(proc.taxa[i], 26)}</text>
            {fit.A[r].map((v, c) => <rect key={c} x={lw + c * cell} y={1} width={cell - 2} height={cell - 2} rx={2} fill={r === c ? 'var(--panel-2)' : diverging(v / max)}
              onMouseMove={(e) => showTip(e, `effect of <b>${esc(proc.taxa[top[c]])}</b><br>on <b>${esc(proc.taxa[i])}</b>: ${v.toExponential(2)}${r === c ? ' (self-limitation)' : ''}`)} onMouseLeave={hideTip} />)}
          </g>)}
        </svg>
      </Figure>
      <About><p>Generalised Lotka–Volterra model, ridge-regularised (λ = {lambda}), fitted to {fit.transitions} consecutive-sample transitions of the {n} most abundant taxa; it explains {Number.isFinite(fit.r2) ? fmtPct(fit.r2) : 'an unknown share'} of the variance in growth.</p></About>
    </div>
  );
}
