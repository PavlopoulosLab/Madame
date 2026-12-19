import { useTask, idOf } from '../../workers/useTask';
import { useEffect, useMemo, useState } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import type { AlphaMetric, Distance } from '../../lib/stats/diversity';
import { useMatrix } from '../../app/useMatrix';
import { MatrixStatus, DistancePick, useAlpha } from '../explore/diversityControls';
import {
  controlLimits, detectLongitudinal, distanceToBaseline, firstDistances, groupMeans, metricSeries, structure, taxonDynamics,
  type LongSpec, type LongStructure, type TimePoint,
} from '../../lib/methods/longitudinal';
import { mean } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { Interactions, Stability, TrajectoryClusters } from './CommunityDynamics';
import { Field, Figure, GROUP_COLORS, Seg, TAXON_COLORS, esc, fmtPct, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

export default function Longitudinal({ ctx }: { ctx: Ctx }) {
  const { ds, proc } = ctx;
  const guess = useMemo(() => detectLongitudinal(ds), [ds]);
  const [spec, setSpec] = useState<LongSpec>({ subject: guess.subject ?? '', time: guess.time ?? '', group: guess.group ?? '', baseline: '' });
  useEffect(() => { setSpec({ subject: guess.subject ?? '', time: guess.time ?? '', group: guess.group ?? '', baseline: '' }); }, [ds]);
  const L = useMemo(() => (spec.subject && spec.time ? structure(ds, proc.samples, spec) : null), [ds, proc, spec]);
  const baseTime = L && spec.baseline !== '' ? L.times[L.timeLabels.indexOf(spec.baseline)] ?? null : null;
  const gcol = (g: string) => (L && L.groups.length > 1 ? GROUP_COLORS[L.groups.indexOf(g) % GROUP_COLORS.length] : 'var(--teal)');

  const fields = ds.metaFields;
  const ok = L && L.subjects.filter((s) => s.samples.length >= 2).length >= 2;
  return (
    <>
      <div className="card">
        <h2>Longitudinal and repeated-measures views</h2>
        <p className="lede">Follow each subject over time: trajectories, distance from baseline, volatility and individuality (definitions as in q2-longitudinal, Bokulich et al. 2018). Statistical tests of change over time use the design-formula engine (subject as a blocking factor).</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Field label="Subject / individual ID"><select value={spec.subject} onChange={(e) => setSpec({ ...spec, subject: e.target.value })}><option value="">—</option>{fields.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Time"><select value={spec.time} onChange={(e) => setSpec({ ...spec, time: e.target.value, baseline: '' })}><option value="">—</option>{fields.map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Group (between subjects)"><select value={spec.group} onChange={(e) => setSpec({ ...spec, group: e.target.value })}><option value="">none</option>{fields.filter((f) => f !== spec.subject && f !== spec.time).map((f) => <option key={f}>{f}</option>)}</select></Field>
          <Field label="Baseline time"><select value={spec.baseline} onChange={(e) => setSpec({ ...spec, baseline: e.target.value })}><option value="">each subject's first sample</option>{L?.timeLabels.map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>
        </div>
        {!spec.subject || !spec.time ? <div className="note">Choose the subject and time fields. No repeated measures in this dataset? Load the <a href="#data" onClick={(e) => { e.preventDefault(); ctx.goto('data'); }}>time-course example</a> on the Data › Load page.</div> : !ok ? <div className="note">Fewer than two subjects have two or more samples: nothing to follow over time.</div> : null}
        {ok && L && <SamplingDesign L={L} gcol={gcol} />}
      </div>
      {ok && L && (
        <>
          <div className="card"><TaxaOverTime ctx={ctx} L={L} gcol={gcol} baseTime={baseTime} /></div>
          <div className="grid2">
            <div className="card"><AlphaOverTime ctx={ctx} L={L} gcol={gcol} /></div>
            <div className="card"><BetaOverTime ctx={ctx} L={L} gcol={gcol} baseTime={baseTime} /></div>
          </div>
          <div className="card"><Trajectories ctx={ctx} L={L} gcol={gcol} /></div>
          <div className="card"><StreamOverTime ctx={ctx} L={L} /></div>
          <div className="card"><Dynamics ctx={ctx} L={L} baseTime={baseTime} spec={spec} /></div>
          <TrajectoryClusters ctx={ctx} L={L} baseTime={baseTime} />
          <Stability ctx={ctx} L={L} baseTime={baseTime} />
          <Interactions ctx={ctx} L={L} />
        </>
      )}
    </>
  );
}

function SamplingDesign({ L, gcol }: { L: LongStructure; gcol: (g: string) => string }) {
  const n = L.subjects.reduce((a, s) => a + s.samples.length, 0);
  const W = 640, rh = 13, m = { l: 110, t: 18, r: 20 };
  const H = m.t + L.subjects.length * rh + 24;
  const x = (t: number) => m.l + (L.times.indexOf(t) + 0.5) * ((W - m.l - m.r) / L.times.length);
  return (
    <>
      <div className="row small" style={{ margin: '8px 0' }}>
        <span className="pill">{L.subjects.length} subjects</span><span className="pill">{L.times.length} time points</span><span className="pill">{n} samples</span>
        {L.groups.length > 1 && L.groups.map((g) => <span key={g} className="pill"><span style={{ color: gcol(g) }}>●</span> {g}: {L.subjects.filter((s) => s.group === g).length}</span>)}
      </div>
      <details>
        <summary className="small muted" style={{ cursor: 'pointer' }}>Sampling design (who was sampled when)</summary>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sampling design" style={{ maxWidth: W }}>
          {L.timeLabels.map((t, k) => <text key={t} x={x(L.times[k])} y={12} textAnchor="middle" fontSize={10} style={{ fill: 'var(--muted)' }}>{t}</text>)}
          {L.subjects.map((s, i) => (
            <g key={s.id}>
              <text x={m.l - 6} y={m.t + i * rh + 9} textAnchor="end" fontSize={9.5}>{trunc(s.id, 16)}</text>
              <line x1={x(s.times[0])} x2={x(s.times[s.times.length - 1])} y1={m.t + i * rh + 6} y2={m.t + i * rh + 6} stroke={gcol(s.group)} strokeOpacity={0.4} />
              {s.times.map((t) => <circle key={t} cx={x(t)} cy={m.t + i * rh + 6} r={4} fill={gcol(s.group)} />)}
            </g>
          ))}
        </svg>
      </details>
    </>
  );
}

/** Generic "value over time" chart: thin line per subject, thick group mean ± SE. */
function TimeLines({ L, pts, gcol, yLabel, W = 520, H = 280, refLine, limits, compact = false, title }: {
  L: LongStructure; pts: TimePoint[]; gcol: (g: string) => string; yLabel: string; W?: number; H?: number; refLine?: number; limits?: ReturnType<typeof controlLimits>; compact?: boolean; title?: string;
}) {
  const m = { l: compact ? 36 : 48, r: 10, t: title ? 20 : 10, b: compact ? 24 : 36 };
  const tMin = Math.min(...L.times), tMax = Math.max(...L.times);
  const x = L.numericTime ? lin(tMin, tMax, m.l + 6, W - m.r - 6) : (t: number) => m.l + 6 + (t / Math.max(1, L.times.length - 1)) * (W - m.l - m.r - 12);
  const vals = pts.map((p) => p.value).concat(limits ? [...limits.alarm] : []);
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 1) * 0.06;
  const y = lin(lo - pad, hi + pad, H - m.b, m.t);
  const bySub = d3.group(pts, (p) => p.subject);
  const means = groupMeans(pts);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title ?? yLabel}>
      {title && <text x={m.l} y={13} fontSize={12} fontWeight={700}>{trunc(title, 40)}</text>}
      {niceTicks(lo - pad, hi + pad, compact ? 3 : 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{+t.toFixed(2)}</text></g>)}
      {L.times.map((t, k) => <text key={t} x={x(t)} y={H - m.b + 13} textAnchor="middle" fontSize={compact ? 9 : 10} style={{ fill: 'var(--muted)' }}>{L.timeLabels[k]}</text>)}
      {!compact && <text transform={`translate(12,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>{yLabel}</text>}
      {refLine !== undefined && <line x1={m.l} x2={W - m.r} y1={y(refLine)} y2={y(refLine)} stroke="var(--ink)" strokeOpacity={0.4} />}
      {limits && <>
        {[...limits.warn].map((v, k) => <line key={'w' + k} x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke="var(--amber)" strokeDasharray="5 4" />)}
        {[...limits.alarm].map((v, k) => <line key={'a' + k} x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} stroke="var(--coral)" strokeDasharray="2 3" />)}
        <line x1={m.l} x2={W - m.r} y1={y(limits.mean)} y2={y(limits.mean)} stroke="var(--muted)" />
      </>}
      {[...bySub.entries()].map(([sid, ps]) => {
        const s = [...ps].sort((a, b) => a.time - b.time);
        return <path key={sid} d={'M' + s.map((p) => `${x(p.time).toFixed(1)},${y(p.value).toFixed(1)}`).join('L')} fill="none" stroke={gcol(s[0].group)} strokeOpacity={0.28} strokeWidth={1}
          onMouseMove={(e) => showTip(e, `<b>${esc(sid)}</b> (${esc(s[0].group)})<br>${s.map((p) => `${L.numericTime ? p.time : esc(String(L.timeLabels[p.time]))}: ${p.value.toFixed(2)}`).join('<br>')}`)} onMouseLeave={hideTip} />;
      })}
      {[...d3.group(means, (mm) => mm.group).entries()].map(([g, ms]) => (
        <g key={g}>
          <path d={(d3.area<(typeof ms)[number]>().x((d) => x(d.time)).y0((d) => y(d.mean - d.se)).y1((d) => y(d.mean + d.se)))(ms) ?? ''} fill={gcol(g)} fillOpacity={0.15} />
          <path d={'M' + ms.map((d) => `${x(d.time).toFixed(1)},${y(d.mean).toFixed(1)}`).join('L')} fill="none" stroke={gcol(g)} strokeWidth={2.6} />
          {ms.map((d) => <circle key={d.time} cx={x(d.time)} cy={y(d.mean)} r={3} fill={gcol(g)} />)}
        </g>
      ))}
    </svg>
  );
}

function GroupLegend({ L, gcol }: { L: LongStructure; gcol: (g: string) => string }) {
  return L.groups.length > 1 ? <div className="legend">{L.groups.map((g) => <span key={g}><i style={{ background: gcol(g) }} />{g} (thin = subjects, thick = mean ± SE)</span>)}</div> : null;
}

function TaxaOverTime({ ctx, L, gcol, baseTime }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string; baseTime: number | null }) {
  const { proc, selected } = ctx;
  const [scale, setScale] = useState<'clr' | 'rel' | 'change'>('clr');
  const dyn = useMemo(() => taxonDynamics(proc, L, baseTime), [proc, L, baseTime]);
  const chosen = useMemo(() => {
    const sel = proc.taxa.map((t, i) => [t, i] as const).filter(([t]) => selected.has(t)).map(([, i]) => i);
    return (sel.length ? sel : [...dyn].sort((a, b) => Math.abs(b.maxChange) - Math.abs(a.maxChange)).map((d) => d.index)).slice(0, 6);
  }, [selected, dyn, proc]);
  return (
    <Figure title="Taxa over time" name={`taxa_over_time_${scale}`}
      subtitle={<>{selected.size ? 'Your selected taxa' : 'The taxa that change most from baseline'} (up to 6; select taxa in any view to choose). Thin lines = subjects, thick = group mean ± SE.</>}
      tools={<Seg value={scale} options={[{ value: 'clr', label: 'CLR' }, { value: 'rel', label: 'Rel. %' }, { value: 'change', label: 'Δ baseline (log2)' }]} onChange={setScale} />}
      onCsv={() => download('taxa_over_time.tsv', toTsv(['taxon', 'subject', 'group', 'time', 'value'], chosen.flatMap((i) => metricSeries(scale === 'rel' ? proc.rel[i].map((v) => v * 100) : proc.clr[i].map((v) => v / Math.LN2), L, scale === 'change' ? 'baseline' : 'value', baseTime).map((p) => [proc.taxa[i], p.subject, p.group, p.time, p.value]))))}>
      <div className="smallmult">
        {chosen.map((i) => {
          const metric = scale === 'rel' ? proc.rel[i].map((v) => v * 100) : proc.clr[i].map((v) => v / Math.LN2);
          const pts = metricSeries(metric, L, scale === 'change' ? 'baseline' : 'value', baseTime);
          return <div key={i}><TimeLines L={L} pts={pts} gcol={gcol} yLabel="" W={330} H={190} compact title={proc.taxa[i]} refLine={scale === 'change' ? 0 : undefined} /></div>;
        })}
      </div>
      <GroupLegend L={L} gcol={gcol} />
    </Figure>
  );
}

function AlphaOverTime({ ctx, L, gcol }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string }) {
  const [metric, setMetric] = useState<AlphaMetric>('Shannon');
  const { values: a, metrics } = useAlpha(ctx);
  const pts = metricSeries(a[metric], L, 'value', null);
  return (
    <Figure title="Alpha diversity over time" name={`alpha_over_time_${metric}`}
      tools={<select className="input" style={{ width: 'auto' }} value={metric} onChange={(e) => setMetric(e.target.value as AlphaMetric)}>{metrics.map((m) => <option key={m}>{m}</option>)}</select>}
      onCsv={() => download('alpha_over_time.tsv', toTsv(['subject', 'group', 'time', metric], pts.map((p) => [p.subject, p.group, p.time, p.value])))}>
      <TimeLines L={L} pts={pts} gcol={gcol} yLabel={metric} />
      <GroupLegend L={L} gcol={gcol} />
    </Figure>
  );
}

function BetaOverTime({ ctx, L, gcol, baseTime }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string; baseTime: number | null }) {
  const [dist, setDist] = useState<Distance>('Bray–Curtis');
  const matrix = useMatrix(ctx.div, dist);
  const [mode, setMode] = useState<'baseline' | 'first'>('baseline');
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  const D = matrix.data;
  const pts = mode === 'baseline' ? distanceToBaseline(D, L, baseTime) : firstDistances(D, L);
  const limits = mode === 'first' ? controlLimits(pts.map((p) => p.value)) : undefined;
  return (
    <Figure title={mode === 'baseline' ? 'Distance from baseline' : 'Volatility (first distances)'} name={`beta_over_time_${mode}`}
      subtitle={mode === 'baseline' ? 'How far each subject has moved from its own baseline: disturbance and recovery (resilience).' : 'Distance between consecutive samples of a subject; dashed lines = mean ± 2 SD (amber) and ± 3 SD (coral) control limits, as q2-longitudinal volatility.'}
      tools={<><Seg value={mode} options={[{ value: 'baseline', label: 'From baseline' }, { value: 'first', label: 'Volatility' }]} onChange={setMode} /><DistancePick ctx={ctx} value={dist} onChange={setDist} /></>}
      onCsv={() => download(`beta_${mode}.tsv`, toTsv(['subject', 'group', 'time', dist], pts.map((p) => [p.subject, p.group, p.time, p.value])))}>
      <TimeLines L={L} pts={pts} gcol={gcol} yLabel={`${dist} distance`} limits={limits} />
      <GroupLegend L={L} gcol={gcol} />
    </Figure>
  );
}

function Trajectories({ ctx, L, gcol }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string }) {
  const [dist, setDist] = useState<Distance>('Aitchison');
  const matrix = useMatrix(ctx.div, dist);
  const [show, setShow] = useState<'subjects' | 'means'>('subjects');
  const ord = useTask('ordination', () => matrix.data ? { D: matrix.data, k: 2 } : null, String(idOf(matrix.data)));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  if (!ord.data) return <p role="status">{ord.error || 'Computing principal coordinates…'}</p>;
  const pc = ord.data;
  const W = 680, H = 460, m = { l: 46, r: 16, t: 14, b: 40 };
  const xs = pc.coords.map((c) => c[0]), ys = pc.coords.map((c) => c[1]);
  const pad = (a: number[]) => { const lo = Math.min(...a), hi = Math.max(...a), r = hi - lo || 1; return [lo - r * 0.06, hi + r * 0.06]; };
  const [x0, x1] = pad(xs), [y0, y1] = pad(ys);
  const x = lin(x0, x1, m.l, W - m.r), y = lin(y0, y1, H - m.b, m.t);
  const tScale = (t: number) => (L.times.indexOf(t) / Math.max(1, L.times.length - 1));
  const centroids = L.groups.map((g) => ({ g, path: L.times.map((t) => { const js = L.subjects.filter((s) => s.group === g).flatMap((s) => s.samples.filter((_, k) => s.times[k] === t)); return js.length ? { t, cx: mean(js.map((j) => pc.coords[j][0])), cy: mean(js.map((j) => pc.coords[j][1])) } : null; }).filter(Boolean) as { t: number; cx: number; cy: number }[] }));
  return (
    <Figure title="Trajectories in ordination space" name={`trajectories_${dist}`}
      subtitle={<>PCoA ({dist}) of all samples. {show === 'subjects' ? 'Each line follows one subject through time (dot size grows with time).' : 'Group centroid at each time point, connected in time order.'}</>}
      tools={<><Seg value={show} options={[{ value: 'subjects', label: 'Subjects' }, { value: 'means', label: 'Group centroids' }]} onChange={setShow} /><DistancePick ctx={ctx} value={dist} onChange={setDist} /></>}
      onCsv={() => download('trajectories.tsv', toTsv(['subject', 'group', 'time', 'PCo1', 'PCo2'], L.subjects.flatMap((s) => s.samples.map((j, k) => [s.id, s.group, s.times[k], pc.coords[j][0], pc.coords[j][1]]))))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="PCoA trajectories">
        <defs>{L.groups.map((g, k) => <marker key={g} id={`arr${k}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill={gcol(g)} /></marker>)}</defs>
        {niceTicks(x0, x1).map((t) => <g key={'x' + t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{+t.toFixed(1)}</text></g>)}
        {niceTicks(y0, y1).map((t) => <g key={'y' + t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{+t.toFixed(1)}</text></g>)}
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>PCo1 ({(pc.explained[0] * 100).toFixed(1)}%)</text>
        <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>PCo2 ({(pc.explained[1] * 100).toFixed(1)}%)</text>
        {show === 'subjects' ? L.subjects.map((s) => (
          <g key={s.id} onMouseMove={(e) => showTip(e, `<b>${esc(s.id)}</b> (${esc(s.group)})<br>${s.times.map((t) => (L.numericTime ? t : esc(String(L.timeLabels[t])))).join(' → ')}`)} onMouseLeave={hideTip}>
            <path d={'M' + s.samples.map((j) => `${x(pc.coords[j][0]).toFixed(1)},${y(pc.coords[j][1]).toFixed(1)}`).join('L')} fill="none" stroke={gcol(s.group)} strokeOpacity={0.5} strokeWidth={1.3} markerEnd={`url(#arr${L.groups.indexOf(s.group)})`} />
            {s.samples.map((j, k) => <circle key={j} cx={x(pc.coords[j][0])} cy={y(pc.coords[j][1])} r={2 + 4 * tScale(s.times[k])} fill={gcol(s.group)} fillOpacity={0.75} stroke="var(--panel)" strokeWidth={0.6} />)}
          </g>
        )) : centroids.map(({ g, path }) => (
          <g key={g}>
            <path d={'M' + path.map((c) => `${x(c.cx)},${y(c.cy)}`).join('L')} fill="none" stroke={gcol(g)} strokeWidth={3} markerEnd={`url(#arr${L.groups.indexOf(g)})`} />
            {path.map((c) => <g key={c.t}><circle cx={x(c.cx)} cy={y(c.cy)} r={6} fill={gcol(g)} /><text x={x(c.cx) + 8} y={y(c.cy) - 6} fontSize={10.5} fontWeight={700} style={{ fill: gcol(g), paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{L.numericTime ? c.t : L.timeLabels[c.t]}</text></g>)}
          </g>
        ))}
      </svg>
      <GroupLegend L={L} gcol={gcol} />
    </Figure>
  );
}

function StreamOverTime({ ctx, L }: { ctx: Ctx; L: LongStructure }) {
  const { proc, st } = ctx;
  const top = useMemo(() => proc.rel.map((r, i) => [mean(r), i] as [number, number]).sort((a, b) => b[0] - a[0]).slice(0, Math.min(st.topN, 12)).map(([, i]) => i), [proc, st.topN]);
  const W = 330, H = 230, m = { l: 34, r: 8, t: 22, b: 24 };
  const x = (k: number) => m.l + (k / Math.max(1, L.times.length - 1)) * (W - m.l - m.r);
  return (
    <Figure title="Composition over time" name="composition_over_time"
      subtitle={`Mean relative abundance of the top ${top.length} taxa at each time point, per group (stacked areas).`}
      onCsv={() => download('composition_over_time.tsv', toTsv(['group', 'time', ...top.map((i) => proc.taxa[i])], L.groups.flatMap((g) => L.times.map((t) => { const js = L.subjects.filter((s) => s.group === g).flatMap((s) => s.samples.filter((_, k) => s.times[k] === t)); return [g, t, ...top.map((i) => mean(js.map((j) => proc.rel[i][j])))]; }))))}>
      <div className="smallmult">
        {L.groups.map((g) => {
          const rows = L.times.map((t) => { const js = L.subjects.filter((s) => s.group === g).flatMap((s) => s.samples.filter((_, k) => s.times[k] === t)); return top.map((i) => (js.length ? mean(js.map((j) => proc.rel[i][j])) : 0)); });
          const stack = d3.stack<number[]>().keys(top.map((_, k) => String(k))).value((d, key) => d[Number(key)])(rows);
          const y = lin(0, 1, H - m.b, m.t);
          return (
            <div key={g}>
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Composition over time, ${g}`}>
                <text x={m.l} y={13} fontSize={12} fontWeight={700}>{g}</text>
                {[0, 0.5, 1].map((t) => <g key={t} className="axis"><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t * 100}%</text></g>)}
                {stack.map((layer, k) => (
                  <path key={k} d={(d3.area<d3.SeriesPoint<number[]>>().x((_, idx) => x(idx)).y0((d) => y(d[0])).y1((d) => y(d[1])).curve(d3.curveMonotoneX))(layer) ?? ''} fill={TAXON_COLORS[k % TAXON_COLORS.length]} fillOpacity={0.9}
                    onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[top[k]])}</b><br>${esc(g)}<br>${L.timeLabels.map((t, idx) => `${esc(String(t))}: ${fmtPct(rows[idx][k])}`).join('<br>')}`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(proc.taxa[top[k]])} style={{ cursor: 'pointer' }} />
                ))}
                {L.timeLabels.map((t, k) => <text key={t} x={x(k)} y={H - m.b + 13} textAnchor="middle" fontSize={9} style={{ fill: 'var(--muted)' }}>{t}</text>)}
              </svg>
            </div>
          );
        })}
      </div>
      <div className="legend">{top.map((i, k) => <span key={i} onClick={() => ctx.toggle(proc.taxa[i])}><i style={{ background: TAXON_COLORS[k % TAXON_COLORS.length] }} />{proc.taxa[i]}</span>)}</div>
    </Figure>
  );
}

function Dynamics({ ctx, L, baseTime, spec }: { ctx: Ctx; L: LongStructure; baseTime: number | null; spec: LongSpec }) {
  const { proc } = ctx;
  const dyn = useMemo(() => taxonDynamics(proc, L, baseTime), [proc, L, baseTime]);
  const [sort, setSort] = useState<'change' | 'icc' | 'volatility'>('change');
  const rows = [...dyn].sort((a, b) => (sort === 'change' ? Math.abs(b.maxChange) - Math.abs(a.maxChange) : sort === 'icc' ? b.icc - a.icc : b.volatility - a.volatility));
  const meanIcc = mean(dyn.map((d) => d.icc));
  const firstLevel = L.timeLabels[0], secondLevel = L.timeLabels[Math.min(2, L.timeLabels.length - 1)];
  const testTrend = () => { ctx.setSt({ design: { enabled: true, main: spec.time, covariates: [], block: spec.subject, standardise: true, mainAsFactor: false } }); ctx.goto('differential'); };
  const testLevels = () => { ctx.setSt({ groupField: spec.time, groupA: spec.baseline || firstLevel, groupB: secondLevel, design: { enabled: true, main: spec.time, covariates: [], block: spec.subject, standardise: true, mainAsFactor: true } }); ctx.goto('differential'); };
  return (
    <>
      <div className="figure-head">
        <div>
          <h2>Taxon dynamics and tests</h2>
          <p className="lede" style={{ margin: 0 }}>
            <b>Individuality</b> = share of a taxon's CLR variance that lies between subjects (ICC from a one-way ANOVA on subject); mean {meanIcc.toFixed(2)} here{meanIcc > 0.5 ? ', so each person mostly keeps their own community: analyse within-subject change, not raw group differences' : ''}. <b>Volatility</b> = mean absolute change between consecutive samples (log2). <b>Max change</b> = largest group-mean change from baseline (log2).
          </p>
        </div>
        <div className="figure-tools">
          <Seg value={sort} options={[{ value: 'change', label: 'By change' }, { value: 'icc', label: 'By individuality' }, { value: 'volatility', label: 'By volatility' }]} onChange={setSort} />
          <button className="btn small" onClick={() => download('taxon_dynamics.tsv', toTsv(['taxon', 'ICC', 'volatility_log2', 'max_change_log2', 'group'], dyn.map((d) => [d.taxon, d.icc, d.volatility, d.maxChange, d.changeGroup])))}>TSV</button>
        </div>
      </div>
      <div className="row" style={{ margin: '6px 0 10px' }}>
        <button className="btn" onClick={testTrend}>Test trend over {spec.time} (within subjects)</button>
        <button className="btn" onClick={testLevels}>Compare each {spec.time} with baseline (paired)</button>
        <span className="small muted">Sets the design formula (<code>~ {spec.time} + {spec.subject}</code>, subject as block) and opens Differential; change the compared level there. Add {spec.group || 'a group'} as a covariate or subset for between-group questions.</span>
      </div>
      <div className="scroll" style={{ maxHeight: 420 }}>
        <table className="data">
          <thead><tr><th>Taxon</th><th>individuality (ICC)</th><th>volatility</th><th>max change from baseline</th><th>in group</th></tr></thead>
          <tbody>{rows.map((d) => (
            <tr key={d.taxon} className={ctx.selected.has(d.taxon) ? 'sel' : ''} onClick={() => ctx.toggle(d.taxon)} style={{ cursor: 'pointer' }}>
              <td><b>{trunc(d.taxon, 34)}</b></td>
              <td><span className="bar-mini"><i style={{ width: `${Math.max(0, Math.min(1, d.icc)) * 100}%` }} /></span> {d.icc.toFixed(2)}</td>
              <td>{d.volatility.toFixed(2)}</td>
              <td style={{ color: d.maxChange > 0 ? 'var(--coral)' : 'var(--teal)' }}>{d.maxChange > 0 ? '+' : ''}{d.maxChange.toFixed(2)}</td>
              <td className="muted">{d.changeGroup}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
