import { useTask, idOf } from '../../workers/useTask';
import { useMemo, type MouseEvent } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import type { AlphaMetric, Distance } from '../../lib/stats/diversity';
import { useMatrix } from '../../app/useMatrix';
import { MatrixStatus, DistancePick, depthNote, useAlpha } from '../explore/diversityControls';
import { SEVERAL_GROUPS,
  controlLimits, detectLongitudinal, distanceToBaseline, firstDistances, groupMeans, metricSeries, structure, taxonDynamics,
  type LongSpec, type LongStructure, type TimePoint,
} from '../../lib/methods/longitudinal';
import { fieldTypes } from '../../lib/core/design';
import { isMissing } from '../../lib/core/missing';
import { mean } from '../../lib/stats/stats';
import { openTutorial } from '../data/tutorials';
import { useFocusResults } from '../integrate/AddFiles';
import NoGroups from '../compare/NoGroups';
import { levelName } from '../explore/names';
import { download, toTsv } from '../../lib/io/export';
import { offered } from '../../app/postponed';
import { Interactions, Stability, TrajectoryClusters, timeName } from './CommunityDynamics';
import { Mark, shapeClip } from '../explore/chart';
import { Hint, About, Empty, Field, Figure, GROUP_COLORS, OTHER_COLOR, RowButton, Seg, TAXON_COLORS, esc, fmtPct, hideTip, lin, niceTicks, axisLabels, showTip, trunc, useRowCap, PHONE_W, useNarrow, Covers, CoverPick, DimsPick, Space3D, TurnButtons, coverText, useTurn, type Cover, type Dims, shade } from '../../ui';

export default function Longitudinal({ ctx }: { ctx: Ctx }) {
  const { ds, proc } = ctx;
  const guess = useMemo(() => detectLongitudinal(ds), [ds]);
  // only what the user chose is kept; the rest, and a field that these data do not have, is the guess
  const [own, setOwn] = useKept<Partial<LongSpec>>('longitudinal design', {}, (v) => Object.values(v).every((x) => typeof x === 'string'));
  const choose = (patch: Partial<LongSpec>) => setOwn((old) => ({ ...old, ...patch }));
  const spec = useMemo<LongSpec>(() => {
    const field = (k: 'subject' | 'time' | 'group') => { const f = own[k]; return f === '' || (f && ds.metaFields.includes(f)) ? f : guess[k] ?? ''; };
    const time = field('time');
    return { subject: field('subject'), time, group: field('group'), baseline: own.time === time ? own.baseline ?? '' : '' };
  }, [own, guess, ds]);
  const L = useMemo(() => (spec.subject && spec.time ? structure(ds, proc.samples, spec) : null), [ds, proc, spec]);
  const baseTime = L && spec.baseline !== '' ? L.times[L.timeLabels.indexOf(spec.baseline)] ?? null : null;
  const gcol = (g: string) => (L && L.groups.length > 1 ? isMissing(g) ? OTHER_COLOR : GROUP_COLORS[L.groups.indexOf(g) % GROUP_COLORS.length] : 'var(--teal)');

  const fields = ds.metaFields;
  const ok = L && L.subjects.filter((s) => s.samples.length >= 2).length >= 2;
  useFocusResults(!!ok);
  const example = <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('timecourse', 'longitudinal'))}>Load the time-course example</button>;
  return (
    <>
      <div className="card">
        <h2>{ok ? 'Who was sampled when' : 'Say who was sampled, and when'}</h2>
        {!ok && <p className="lede">Follow each person, animal or site through time: what changed after the start, how fast it recovered, and which taxa moved.</p>}
        {!fields.length ? <NoGroups ctx={ctx} what="Following subjects over time" /> : (
          <div className="fields">
            <Field label="Subject or individual"><select value={spec.subject} onChange={(e) => choose({ subject: e.target.value })}><option value="">not chosen</option>{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
            <Field label="Time"><select value={spec.time} onChange={(e) => choose({ time: e.target.value, baseline: '' })}><option value="">not chosen</option>{fields.map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
            <Field label="Group (between subjects)"><select value={spec.group} onChange={(e) => choose({ group: e.target.value })}><option value="">none</option>{fields.filter((f) => f !== spec.subject && f !== spec.time).map((f) => <option key={f} value={f}>{f}</option>)}</select></Field>
            {L && <Field label="Baseline time"><select value={spec.baseline} onChange={(e) => choose({ time: spec.time, baseline: e.target.value })}><option value="">first of each subject</option>{L.timeLabels.map((t) => <option key={t} value={t}>{t}</option>)}</select></Field>}
          </div>
        )}
        {ok && !L.numericTime && <p className="small">The times are not numbers. Their order is {L.timeLabels.length > 8 ? `${L.timeLabels.slice(0, 8).join(', ')}, …` : L.timeLabels.join(', ')}. If that is not right, <button type="button" className="link-btn" onClick={() => ctx.goto('metadata')}>clean up the values</button> so that they start with a number, such as “1 before”.</p>}
        {ok && L.groups.includes(SEVERAL_GROUPS) && <p className="small">Subjects with samples in more than one group are shown as “{SEVERAL_GROUPS}”.</p>}
        {fields.length > 0 && !ok && (
          <Empty text={!spec.subject || !spec.time
            ? 'This needs two columns in your metadata: one that says who each sample comes from, and one that says when it was taken. Choose them above, or see the page with an example.'
            : 'Fewer than two subjects have two or more samples, so there is nothing to follow over time. Choose other columns, or see the page with an example.'}>{example}</Empty>
        )}
        {ok && L && <SamplingDesign L={L} gcol={gcol} />}
        <About>
          <p>Trajectories, distance from baseline, volatility and individuality are defined as in q2-longitudinal (Bokulich et al. 2018). Statistical tests of change over time use the design-formula engine (subject as a blocking factor).</p>
        </About>
      </div>
      {ok && L && (
        <>
          <div className="card"><TaxaOverTime ctx={ctx} L={L} gcol={gcol} baseTime={baseTime} /></div>
          <div className="grid2">
            <div className="card"><AlphaOverTime ctx={ctx} L={L} gcol={gcol} /></div>
            <div className="card"><BetaOverTime ctx={ctx} L={L} gcol={gcol} baseTime={baseTime} /></div>
          </div>
          <div className="card"><StreamOverTime ctx={ctx} L={L} /></div>
          <div className="grid2">
            <div className="card"><Trajectories ctx={ctx} L={L} gcol={gcol} /></div>
            <TrajectoryClusters ctx={ctx} L={L} baseTime={baseTime} />
          </div>
          <div className="card"><Dynamics ctx={ctx} L={L} baseTime={baseTime} spec={spec} /></div>
          <div className={offered('glv') ? 'grid2' : undefined}>
            <Stability ctx={ctx} L={L} gcol={gcol} baseTime={baseTime} />
            {offered('glv') && <Interactions ctx={ctx} L={L} />}
          </div>
        </>
      )}
    </>
  );
}

function SamplingDesign({ L, gcol }: { L: LongStructure; gcol: (g: string) => string }) {
  const narrow = useNarrow();
  const n = L.subjects.reduce((a, s) => a + s.samples.length, 0);
  const W = narrow ? PHONE_W : 640, rh = 17, m = { l: narrow ? 84 : 110, t: 22, r: 20 };
  const H = m.t + L.subjects.length * rh + 24;
  const x = (t: number) => m.l + (L.times.indexOf(t) + 0.5) * ((W - m.l - m.r) / L.times.length);
  return (
    <>
      <p>{L.subjects.length} subjects, {L.times.length} time points and {n} samples{L.groups.length > 1 && <>: {L.groups.map((g, k) => <span key={g}>{k > 0 && ', '}<span style={{ color: gcol(g) }} aria-hidden>●</span> {L.subjects.filter((s) => s.group === g).length} in {levelName(g)}</span>)}</>}.</p>
      <details className="about">
        <summary>Show every sample</summary>
        <div style={{ overflowX: 'auto' }}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Sampling design" style={{ maxWidth: W * 1.1, minWidth: narrow ? 0 : 600 }}>
          {axisLabels(L.times.map(x), L.timeLabels, W).map((t) => <text key={t.k} x={t.x} y={12} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>{t.text}</text>)}
          {L.subjects.map((s, i) => (
            <g key={s.id}>
              <text x={m.l - 6} y={m.t + i * rh + 10} textAnchor="end" fontSize={11}>{trunc(s.id, narrow ? 12 : 16)}</text>
              <line x1={x(s.times[0])} x2={x(s.times[s.times.length - 1])} y1={m.t + i * rh + 6} y2={m.t + i * rh + 6} stroke={gcol(s.group)} strokeOpacity={0.4} />
              {s.times.map((t) => <circle key={t} cx={x(t)} cy={m.t + i * rh + 6} r={4} fill={gcol(s.group)} />)}
            </g>
          ))}
        </svg>
        </div>
      </details>
    </>
  );
}

/** Generic "value over time" chart: thin line per subject, thick group mean ± SE. */
function TimeLines({ L, pts, gcol, yLabel, W: wide = 500, H: high = 300, refLine, limits, compact = false, title }: {
  L: LongStructure; pts: TimePoint[]; gcol: (g: string) => string; yLabel: string; W?: number; H?: number; refLine?: number; limits?: ReturnType<typeof controlLimits>; compact?: boolean; title?: string;
}) {
  const narrow = useNarrow();
  const W = narrow && !compact ? PHONE_W : wide, H = narrow && !compact ? 260 : high;
  const m = { l: compact ? 36 : 48, r: 10, t: title ? 20 : 10, b: compact ? 24 : 36 };
  const tMin = Math.min(...L.times), tMax = Math.max(...L.times);
  const x = L.numericTime ? lin(tMin, tMax, m.l + 6, W - m.r - 6) : (t: number) => m.l + 6 + (t / Math.max(1, L.times.length - 1)) * (W - m.l - m.r - 12);
  const vals = pts.map((p) => p.value).concat(limits ? [...limits.alarm] : []);
  const lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 1) * 0.06;
  const y = lin(lo - pad, hi + pad, H - m.b, m.t);
  const bySub = d3.group(pts, (p) => p.subject);
  const means = groupMeans(pts);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title ?? yLabel} className={narrow && !compact ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2, minWidth: compact ? 0 : undefined }}>
      {title && <text x={m.l} y={13} fontSize={12} fontWeight={700}>{trunc(title, 40)}</text>}
      {niceTicks(lo - pad, hi + pad, compact ? 3 : 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t}</text></g>)}
      {axisLabels(L.times.map(x), L.timeLabels, W).map((t) => <text key={t.k} x={t.x} y={H - m.b + 13} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>{t.text}</text>)}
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
          onMouseMove={(e) => showTip(e, `<b>${esc(sid)}</b> (${esc(levelName(s[0].group))})<br>${s.map((p) => `${L.numericTime ? p.time : esc(String(L.timeLabels[p.time]))}: ${p.value.toFixed(2)}`).join('<br>')}`)} onMouseLeave={hideTip} />;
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

/** `marks`: the swatches have the shapes of the points */
function GroupLegend({ L, gcol, lines = true, marks = false }: { L: LongStructure; gcol: (g: string) => string; lines?: boolean; marks?: boolean }) {
  return L.groups.length > 1 ? <div className="legend">{L.groups.map((g, k) => <span key={g}><i style={{ background: gcol(g), clipPath: marks ? shapeClip(k) : undefined }} />{levelName(g)}</span>)}{lines && <span>Thin lines are subjects, thick lines the mean ± SE</span>}</div> : null;
}

function TaxaOverTime({ ctx, L, gcol, baseTime }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string; baseTime: number | null }) {
  const { proc, selected } = ctx;
  const [scale, setScale] = useKept<'clr' | 'rel' | 'change'>('longitudinal taxa scale', 'clr', (v) => ['clr', 'rel', 'change'].includes(v));
  const dyn = useMemo(() => taxonDynamics(proc, L, baseTime), [proc, L, baseTime]);
  // the selected taxa of this table: one can be of another level, or left out by the filters
  const sel = useMemo(() => proc.taxa.flatMap((t, i) => (selected.has(t) ? [i] : [])), [selected, proc]);
  const chosen = useMemo(() => {
    return (sel.length ? sel : [...dyn].sort((a, b) => Math.abs(b.maxChange) - Math.abs(a.maxChange)).map((d) => d.index)).slice(0, 6);
  }, [sel, dyn]);
  return (
    <Figure title="Taxa over time" name={`taxa_over_time_${scale}`}
      subtitle={<>{sel.length > 6 ? 'The first six of your selected taxa' : sel.length ? 'Your selected taxa' : 'The taxa that change most from baseline'}. To see others, <button type="button" className="link-btn" onClick={() => ctx.openSettings('selected')}>choose taxa</button>.</>}
      tools={<Seg value={scale} options={[{ value: 'clr', label: 'CLR' }, { value: 'rel', label: 'Relative (%)' }, { value: 'change', label: 'Change from baseline (log2)' }]} onChange={setScale} />}
      onCsv={() => download('taxa_over_time.tsv', toTsv(['taxon', 'subject', 'group', 'time', 'value'], chosen.flatMap((i) => metricSeries(scale === 'rel' ? proc.rel[i].map((v) => v * 100) : proc.clr[i].map((v) => v / Math.LN2), L, scale === 'change' ? 'baseline' : 'value', baseTime).map((p) => [proc.taxa[i], p.subject, p.group, timeName(L, p.time), p.value]))))}>
      <div className="smallmult" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))' }}>
        {chosen.map((i) => {
          const metric = scale === 'rel' ? proc.rel[i].map((v) => v * 100) : proc.clr[i].map((v) => v / Math.LN2);
          const pts = metricSeries(metric, L, scale === 'change' ? 'baseline' : 'value', baseTime);
          return <div key={i}><TimeLines L={L} pts={pts} gcol={gcol} yLabel="" W={340} H={210} compact title={proc.taxa[i]} refLine={scale === 'change' ? 0 : undefined} /></div>;
        })}
      </div>
      <GroupLegend L={L} gcol={gcol} />
    </Figure>
  );
}

function AlphaOverTime({ ctx, L, gcol }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string }) {
  const [choice, setMetric] = useKept<AlphaMetric>('longitudinal index', 'Shannon');
  const { values: a, metrics, depth } = useAlpha(ctx);
  const metric = metrics.includes(choice) ? choice : 'Shannon';
  const pts = metricSeries(a[metric], L, 'value', null);
  return (
    <Figure title="Alpha diversity over time" name={`alpha_over_time_${metric}`} subtitle={depthNote(metric, depth) || undefined}
      tools={<select className="input" aria-label="Diversity index" value={metric} onChange={(e) => setMetric(e.target.value as AlphaMetric)}>{metrics.map((m) => <option key={m} value={m}>{m}</option>)}</select>}
      onCsv={() => download('alpha_over_time.tsv', toTsv(['subject', 'group', 'time', metric], pts.map((p) => [p.subject, p.group, timeName(L, p.time), p.value])))}>
      <TimeLines L={L} pts={pts} gcol={gcol} yLabel={metric} />
      <GroupLegend L={L} gcol={gcol} />
    </Figure>
  );
}

function BetaOverTime({ ctx, L, gcol, baseTime }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string; baseTime: number | null }) {
  const [wanted, setDist] = useKept<Distance>('longitudinal distance', 'Bray–Curtis'), dist = ctx.div.distances.includes(wanted) ? wanted : 'Bray–Curtis';
  const matrix = useMatrix(ctx.div, dist);
  const [mode, setMode] = useKept<'baseline' | 'first'>('longitudinal change', 'baseline', (v) => ['baseline', 'first'].includes(v));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  const D = matrix.data;
  const pts = mode === 'baseline' ? distanceToBaseline(D, L, baseTime) : firstDistances(D, L);
  const limits = mode === 'first' ? controlLimits(pts.map((p) => p.value)) : undefined;
  return (
    <Figure title={mode === 'baseline' ? 'Distance from baseline' : 'Volatility (first distances)'} name={`beta_over_time_${mode}`}
      subtitle={mode === 'baseline' ? 'How far each subject has moved from its own start: up is disturbance, down is recovery.' : <>Distance between consecutive samples of a subject. <Hint>Dashed lines are control limits: mean ± 2 SD (amber) and ± 3 SD (red), as in q2-longitudinal.</Hint></>}
      tools={<><Seg value={mode} options={[{ value: 'baseline', label: 'From baseline' }, { value: 'first', label: 'Volatility' }]} onChange={setMode} /><DistancePick ctx={ctx} value={dist} onChange={setDist} /></>}
      onCsv={() => download(`beta_${mode}.tsv`, toTsv(['subject', 'group', 'time', dist], pts.map((p) => [p.subject, p.group, timeName(L, p.time), p.value])))}>
      <TimeLines L={L} pts={pts} gcol={gcol} yLabel={`${dist} distance`} limits={limits} />
      <GroupLegend L={L} gcol={gcol} />
    </Figure>
  );
}

function Trajectories({ ctx, L, gcol }: { ctx: Ctx; L: LongStructure; gcol: (g: string) => string }) {
  const narrow = useNarrow();
  const [wanted, setDist] = useKept<Distance>('trajectories distance', 'Aitchison'), dist = ctx.div.distances.includes(wanted) ? wanted : 'Aitchison';
  const matrix = useMatrix(ctx.div, dist);
  const [show, setShow] = useKept<'subjects' | 'means'>('view trajectories show', 'subjects', (v) => ['subjects', 'means'].includes(v));
  const [dims, setDims] = useKept<Dims>('view trajectories dims', '2d', (v) => ['2d', '3d'].includes(v)), [cover, setCover] = useKept<Cover>('view trajectories cover', 'none', (v) => ['hulls', 'fog', 'none'].includes(v)), turn = useTurn();
  const ord = useTask('ordination', () => matrix.data ? { D: matrix.data, k: 3 } : null, JSON.stringify([idOf(matrix.data), 3]), { cache: true });
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  if (!ord.data) return <><h2>Trajectories in ordination space</h2><p role="status">{ord.error || 'Computing principal coordinates…'}</p></>;
  const pc = ord.data;
  const W = narrow ? PHONE_W : 500, H = narrow ? 320 : 400, m = { l: 46, r: 16, t: 14, b: 40 };
  const xs = pc.coords.map((c) => c[0]), ys = pc.coords.map((c) => c[1]);
  const pad = (a: number[]) => { const lo = Math.min(...a), hi = Math.max(...a), r = hi - lo || 1; return [lo - r * 0.06, hi + r * 0.06]; };
  const [x0, x1] = pad(xs), [y0, y1] = pad(ys);
  const x = lin(x0, x1, m.l, W - m.r), y = lin(y0, y1, H - m.b, m.t);
  const tScale = (t: number) => (L.times.indexOf(t) / Math.max(1, L.times.length - 1));
  const centroids = L.groups.map((g) => ({ g, path: L.times.map((t) => { const js = L.subjects.filter((s) => s.group === g).flatMap((s) => s.samples.filter((_, k) => s.times[k] === t)); return js.length ? { t, cx: mean(js.map((j) => pc.coords[j][0])), cy: mean(js.map((j) => pc.coords[j][1])), cz: mean(js.map((j) => pc.coords[j][2] ?? 0)) } : null; }).filter(Boolean) as { t: number; cx: number; cy: number; cz: number }[] }));
  const has3 = pc.explained.length >= 3, in3 = dims === '3d' && has3;
  const of = new Map(L.subjects.flatMap((s) => s.samples.map((j, k) => [j, { s, k }] as const)));
  const sets = L.groups.map((g) => ({ name: g, color: gcol(g), idx: L.subjects.filter((s) => s.group === g).flatMap((s) => s.samples) }));
  const markers = <defs>{L.groups.map((g, k) => <marker key={g} id={`arr${k}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill={gcol(g)} /></marker>)}</defs>;
  const about = (s: LongStructure['subjects'][number]) => ({ onMouseMove: (e: MouseEvent) => showTip(e, `<b>${esc(s.id)}</b> (${esc(levelName(s.group))})<br>${s.times.map((t) => (L.numericTime ? t : esc(String(L.timeLabels[t])))).join(', ')}`), onMouseLeave: hideTip });
  type At = (p: number[]) => { x: number; y: number };
  const flat: At = (p) => ({ x: x(p[0]), y: y(p[1]) });
  const lines = (at: At) => L.subjects.map((s) => <path key={s.id} d={'M' + s.samples.map((j) => { const p = at(pc.coords[j]); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join('L')} fill="none" stroke={gcol(s.group)} strokeOpacity={0.5} strokeWidth={1.3} markerEnd={`url(#arr${L.groups.indexOf(s.group)})`} {...about(s)} />);
  const means = (at: At) => centroids.map(({ g, path }) => { const ps = path.map((c) => ({ ...at([c.cx, c.cy, c.cz]), t: c.t })); return (
    <g key={g}>
      <path d={'M' + ps.map((p) => `${p.x},${p.y}`).join('L')} fill="none" stroke={gcol(g)} strokeWidth={3} markerEnd={`url(#arr${L.groups.indexOf(g)})`} />
      {ps.map((p) => <g key={p.t}><circle cx={p.x} cy={p.y} r={6} fill={gcol(g)} /><text x={p.x + (p.x > W / 2 ? -8 : 8)} y={p.y - 6} textAnchor={p.x > W / 2 ? 'end' : undefined} fontSize={11.5} fontWeight={700} style={{ paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{L.numericTime ? p.t : L.timeLabels[p.t]}</text></g>)}
    </g>); });
  return (
    <Figure title="Trajectories in ordination space" name={`trajectories_${dist}`}
      subtitle={<>PCoA ({dist}) of all samples. {show === 'subjects' ? 'Each line follows one subject through time (dot size grows with time).' : 'Group centroid at each time point, connected in time order.'}{coverText(cover)}</>}
      tools={<><Seg value={show} options={[{ value: 'subjects', label: 'Subjects' }, { value: 'means', label: 'Group centroids' }]} onChange={setShow} />{has3 && <DimsPick value={dims} onChange={setDims} />}<CoverPick value={cover} onChange={setCover} /><DistancePick ctx={ctx} value={dist} onChange={setDist} /></>}
      onCsv={() => download('trajectories.tsv', toTsv(['subject', 'group', 'time', 'PCo1', 'PCo2', ...(has3 ? ['PCo3'] : [])], L.subjects.flatMap((s) => s.samples.map((j, k) => [s.id, s.group, timeName(L, s.times[k]), ...pc.coords[j]]))))}>
      {in3 ? <>
        <Space3D label="PCoA trajectories in 3D" W={W} H={H} narrow={narrow} pts={pc.coords} axes={pc.explained.slice(0, 3).map((v, d) => `PCo${d + 1} (${(v * 100).toFixed(1)}%)`)} turn={turn} cover={cover} sets={sets}
          under={(at) => <>{markers}{show === 'subjects' && lines(at)}</>}
          dot={(j, p) => { const o = of.get(j); return o && show === 'subjects' ? <Mark key={j} ctx={ctx} group={o.s.group} shape={L.groups.indexOf(o.s.group)} x={p.x} y={p.y} r={(2 + 4 * tScale(o.s.times[o.k])) * p.k} fill={gcol(o.s.group)} fillOpacity={0.4 + 0.5 * p.near} {...about(o.s)} /> : null; }}
          over={(at) => show === 'means' && means(at)} />
        <TurnButtons turn={turn} />
      </> :
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="PCoA trajectories" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
        {markers}
        {niceTicks(x0, x1).map((t) => <g key={'x' + t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}</text></g>)}
        {niceTicks(y0, y1).map((t) => <g key={'y' + t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t}</text></g>)}
        <text x={(m.l + W) / 2} y={H - 6} textAnchor="middle" fontSize={12}>PCo1 ({(pc.explained[0] * 100).toFixed(1)}%)</text>
        <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>PCo2 ({(pc.explained[1] * 100).toFixed(1)}%)</text>
        <Covers kind={cover} frame={{ x0: m.l, x1: W - m.r, y0: m.t, y1: H - m.b }} sets={sets.map((s) => ({ ...s, pts: s.idx.map((j) => [x(pc.coords[j][0]), y(pc.coords[j][1])] as [number, number]) }))} />
        {show === 'subjects' ? <>{lines(flat)}{L.subjects.flatMap((s) => s.samples.map((j, k) => <Mark key={j} ctx={ctx} group={s.group} shape={L.groups.indexOf(s.group)} x={x(pc.coords[j][0])} y={y(pc.coords[j][1])} r={2 + 4 * tScale(s.times[k])} fill={gcol(s.group)} fillOpacity={0.75} {...about(s)} />))}</> : means(flat)}
      </svg>}
      <GroupLegend L={L} gcol={gcol} lines={false} marks />
    </Figure>
  );
}

function StreamOverTime({ ctx, L }: { ctx: Ctx; L: LongStructure }) {
  const narrow = useNarrow();
  const { proc, st } = ctx;
  const top = useMemo(() => proc.rel.map((r, i) => [mean(r), i] as [number, number]).sort((a, b) => b[0] - a[0]).slice(0, Math.min(st.topN, 12)).map(([, i]) => i), [proc, st.topN]);
  const taxonColor = (k: number) => shade(TAXON_COLORS, k + L.groups.length); // the first colours are those of the groups
  const small = narrow || L.groups.length > 2; // narrow enough for a phone
  const W = small ? 340 : 500, H = small ? 240 : 300, m = { l: 40, r: 12, t: 22, b: 24 };
  const x = (k: number) => m.l + (k / Math.max(1, L.times.length - 1)) * (W - m.l - m.r);
  return (
    <Figure title="Composition over time" name="composition_over_time"
      subtitle={`Mean relative abundance of the top ${top.length} taxa at each time point. Click a taxon to select it.`}
      onCsv={() => download('composition_over_time.tsv', toTsv(['group', 'time', ...top.map((i) => proc.taxa[i])], L.groups.flatMap((g) => L.times.map((t) => { const js = L.subjects.filter((s) => s.group === g).flatMap((s) => s.samples.filter((_, k) => s.times[k] === t)); return [g, timeName(L, t), ...top.map((i) => mean(js.map((j) => proc.rel[i][j])))]; }))))}>
      <div className={L.groups.length > 2 ? 'smallmult' : 'grid2'} style={L.groups.length > 2 ? { gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))' } : undefined}>
        {L.groups.map((g) => {
          const rows = L.times.map((t) => { const js = L.subjects.filter((s) => s.group === g).flatMap((s) => s.samples.filter((_, k) => s.times[k] === t)); return js.length ? top.map((i) => mean(js.map((j) => proc.rel[i][j]))) : null; });
          // a time without samples of this group is not 0%: the areas run between the times that have some
          const known = rows.flatMap((r, k) => (r ? [{ r, px: x(k) }] : [])), drawn = known.length === 1 ? [{ ...known[0], px: Math.max(m.l, known[0].px - 8) }, { ...known[0], px: Math.min(W - m.r, known[0].px + 8) }] : known;
          const stack = d3.stack<number[]>().keys(top.map((_, k) => String(k))).value((d, key) => d[Number(key)])(drawn.map((d) => d.r));
          const y = lin(0, 1, H - m.b, m.t);
          return (
            <div key={g}>
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Composition over time, ${levelName(g)}`} style={{ maxWidth: W * 1.2, minWidth: W < 400 ? 0 : undefined }}>
                <text x={m.l} y={13} fontSize={12} fontWeight={700}>{levelName(g)}</text>
                {[0, 0.5, 1].map((t) => <g key={t} className="axis"><text x={m.l - 4} y={y(t) + 3} textAnchor="end">{t * 100}%</text></g>)}
                <rect x={drawn[0].px} y={m.t} width={drawn[drawn.length - 1].px - drawn[0].px} height={H - m.t - m.b} fill="var(--panel-2)" />
                {stack.map((layer, k) => (
                  <path key={k} d={(d3.area<d3.SeriesPoint<number[]>>().x((_, idx) => drawn[idx].px).y0((d) => y(d[0])).y1((d) => y(d[1])).curve(d3.curveMonotoneX))(layer) ?? ''} fill={taxonColor(k)} fillOpacity={0.9}
                    onMouseMove={(e) => showTip(e, `<b>${esc(proc.taxa[top[k]])}</b><br>${esc(levelName(g))}<br>${L.timeLabels.map((t, idx) => `${esc(String(t))}: ${rows[idx] ? fmtPct(rows[idx]![k]) : 'no samples'}`).join('<br>')}`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(proc.taxa[top[k]])} style={{ cursor: 'pointer' }} />
                ))}
                {axisLabels(L.timeLabels.map((_, k) => x(k)), L.timeLabels, W).map((t) => <text key={t.k} x={t.x} y={H - m.b + 13} textAnchor="middle" fontSize={11} style={{ fill: 'var(--muted)' }}>{t.text}</text>)}
              </svg>
            </div>
          );
        })}
      </div>
      <div className="legend">{top.map((i, k) => <button type="button" key={i} aria-pressed={ctx.selected.has(proc.taxa[i])} onClick={() => ctx.toggle(proc.taxa[i])}><i style={{ background: taxonColor(k) }} />{proc.taxa[i]}</button>)}<span><i style={{ background: 'var(--panel-2)' }} />All other taxa</span></div>
    </Figure>
  );
}

function Dynamics({ ctx, L, baseTime, spec }: { ctx: Ctx; L: LongStructure; baseTime: number | null; spec: LongSpec }) {
  const { proc } = ctx;
  const dyn = useMemo(() => taxonDynamics(proc, L, baseTime), [proc, L, baseTime]);
  const [sort, setSort] = useKept<'change' | 'icc' | 'volatility'>('view longitudinal sort', 'change', (v) => ['change', 'icc', 'volatility'].includes(v));
  const rows = useMemo(() => [...dyn].sort((a, b) => (sort === 'change' ? Math.abs(b.maxChange) - Math.abs(a.maxChange) : sort === 'icc' ? b.icc - a.icc : b.volatility - a.volatility)), [dyn, sort]);
  const table = useRowCap(rows, { keep: (d) => ctx.selected.has(d.taxon) });
  const meanIcc = mean(dyn.map((d) => d.icc));
  // two different times: the chosen baseline or the first one, and the second of the others
  const baseline = L.timeLabels.includes(spec.baseline) ? spec.baseline : L.timeLabels[0], others = L.timeLabels.filter((t) => t !== baseline);
  const isNumber = fieldTypes(ctx.ds)[spec.time] === 'numeric'; // names, or only two different numbers, have no trend
  const testTrend = () => { ctx.setSt({ design: { enabled: true, main: spec.time, covariates: [], block: spec.subject, standardise: true, mainAsFactor: false } }); ctx.goto('differential'); };
  const testLevels = () => { ctx.setSt({ groupField: spec.time, groupA: baseline, groupB: others[Math.min(1, others.length - 1)] ?? '', design: { enabled: true, main: spec.time, covariates: [], block: spec.subject, standardise: true, mainAsFactor: true } }); ctx.goto('differential'); };
  return (
    <>
      <div className="figure-head">
        <div>
          <h2>Which taxa change over time?</h2>
          <p className="lede">On average {fmtPct(Math.max(0, meanIcc))} of a taxon's variance lies between subjects{meanIcc > 0.5 ? ': each person mostly keeps their own community, so analyse within-subject change, not raw group differences' : ''}.</p>
        </div>
        <div className="figure-tools">
          <Seg value={sort} options={[{ value: 'change', label: 'By change' }, { value: 'icc', label: 'By individuality' }, { value: 'volatility', label: 'By volatility' }]} onChange={setSort} />
          <button className="btn small" onClick={() => download('taxon_dynamics.tsv', toTsv(['taxon', 'ICC', 'volatility_log2', 'max_change_log2', 'group'], dyn.map((d) => [d.taxon, d.icc, d.volatility, d.maxChange, d.changeGroup])))}>TSV</button>
        </div>
      </div>
      <div className="row" style={{ margin: '6px 0 14px' }}>
        {isNumber && <button className="btn" onClick={testTrend}>Test trend over {spec.time} (within subjects)</button>}
        <button className="btn" onClick={testLevels}>Compare each {spec.time} with baseline (paired)</button>
      </div>
      <div className="scroll">
        <table className="data" {...table.nosort}>
          <thead><tr><th>Taxon</th><th>Individuality (ICC)</th><th>Volatility</th><th>Max change from baseline</th><th>In group</th></tr></thead>
          <tbody>{table.shown.map((d) => (
            <tr key={d.taxon} className={ctx.selected.has(d.taxon) ? 'sel' : ''} onClick={() => ctx.toggle(d.taxon)} style={{ cursor: 'pointer' }}>
              <td><RowButton pressed={ctx.selected.has(d.taxon)} onClick={() => ctx.toggle(d.taxon)}><b>{trunc(d.taxon, 34)}</b></RowButton></td>
              <td><span className="bar-mini"><i style={{ width: `${Math.max(0, Math.min(1, d.icc)) * 100}%` }} /></span> {d.icc.toFixed(2)}</td>
              <td>{d.volatility.toFixed(2)}</td>
              <td style={{ color: d.maxChange > 0 ? 'var(--coral-ink)' : 'var(--teal)' }}>{d.maxChange > 0 ? '+' : ''}{d.maxChange.toFixed(2)}</td>
              <td className="muted">{levelName(d.changeGroup)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {table.note}
      <About title="What the columns and the tests mean">
        <p><b>Individuality</b> is the share of a taxon's CLR variance that lies between subjects (ICC from a one-way ANOVA on subject); mean {meanIcc.toFixed(2)} here. <b>Volatility</b> is the mean absolute change between consecutive samples (log2). <b>Max change</b> is the largest group-mean change from baseline (log2).</p>
        <p>The two test buttons set the design formula (<code>~ {spec.time} + {spec.subject}</code>, subject as block) and open Differential abundance; change the compared level there. Add {spec.group || 'a group'} as a covariate or subset for between-group questions.</p>
      </About>
    </>
  );
}
