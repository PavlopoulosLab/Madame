import { MEASURES, asMeasured, measureOf } from '../../lib/core/types';
import { useMemo } from 'react';
import { oneOf, useKept } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { download, toTsv } from '../../lib/io/export';
import { rankLabel } from '../../lib/core/process';
import { mean } from '../../lib/stats/stats';
import { levelName } from './names';
import { hitDirection } from '../../lib/methods/da';
import { hitWord, rowsName, rowsNoun } from '../compare/wording';
import NoGroups from '../compare/NoGroups';
import { CompositionScale } from './CompositionScale';
import { GroupLegend, PAGE_W, overhang, tooWide, widest } from './chart';
import { useTask, idOf } from '../../workers/useTask';
import Hierarchy from './Hierarchy';
import { dendrogramPaths, taxonomyTree } from '../../lib/stats/cluster';
import { Empty, Figure, OTHER_COLOR, Seg, TAXON_COLORS, diverging, esc, fmtPct, hideTip, sequential, shade, shortNames, showTip, trunc, PHONE_W, useNarrow } from '../../ui';

export default function Composition({ ctx }: { ctx: Ctx }) {
  return (
    <>
      <div className="card"><StackedBars ctx={ctx} /></div>
      <div className="card"><Heatmap ctx={ctx} /></div>
      <div className="card"><Hierarchy ctx={ctx} /></div>
    </>
  );
}

function useTop(ctx: Ctx) {
  const { proc, st } = ctx;
  return useMemo(() => {
    const means = proc.rel.map((r) => mean(r));
    return means.map((m, i) => [m, i] as [number, number]).sort((a, b) => b[0] - a[0]).slice(0, st.topN).map(([, i]) => i);
  }, [proc, st.topN]);
}

function sampleOrder(ctx: Ctx, key: number[]) {
  const { proc, levels } = ctx;
  const order: number[] = [];
  for (const l of levels) {
    const idx = [...(ctx.groups.get(l) ?? [])];
    idx.sort((a, b) => key.reduce((s, i) => s + proc.rel[i][b], 0) - key.reduce((s, i) => s + proc.rel[i][a], 0) || proc.rel[key[0]][b] - proc.rel[key[0]][a]);
    order.push(...idx);
  }
  return order;
}

function StackedBars({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { proc, levels, selected } = ctx;
  const [mode, setMode] = useKept<'samples' | 'groups'>('composition mode', 'samples', oneOf('samples', 'groups'));
  const top = useTop(ctx);
  const color = (k: number) => shade(TAXON_COLORS, k + levels.length); // the first colours are those of the groups in this figure
  const order = useMemo(() => sampleOrder(ctx, top.slice(0, 1)), [ctx.groups, levels, top, proc]);

  // Signed CLR values cannot be stacked. Keep bars compositional in CLR mode.
  const scale = ctx.st.normalisation;
  const relative = scale === 'relative' || scale === 'clr';
  const abs = scale === 'absolute';
  const src = relative ? proc.rel : proc.norm;
  const colTot = useMemo(() => proc.samples.map((_, j) =>
    relative ? 1 : src.reduce((total, row) => total + row[j], 0)), [proc, src, relative]);
  const columns = mode === 'samples'
    ? order.map((j) => ({ label: proc.samples[j], id: proc.samples[j], group: ctx.sampleGroup(j), vals: top.map((i) => src[i][j]), total: colTot[j] }))
    : levels.map((l) => { const idx = ctx.groups.get(l) ?? []; return { label: `${levelName(l)} (n = ${idx.length})`, id: `${l} (n=${idx.length})`, group: l, vals: top.map((i) => mean(idx.map((j) => src[i][j]))), total: mean(idx.map((j) => colTot[j])) }; });
  const ymax = relative ? 1 : columns.reduce((max, c) => Math.max(max, c.total), 1e-300) * 1.02;
  const unit = ctx.st.absolute?.unit;
  const measured = scale === 'none' && asMeasured(ctx.ds); // values that are not reads
  const label = relative ? 'Relative abundance' : abs ? 'Absolute abundance' + (unit ? ` (${unit})` : '') :
    scale === 'rarefy' ? 'Rarefied counts' : measured ? `${MEASURES[measureOf(ctx.ds)].label} as measured` : 'Raw counts';
  const fmtV = (v: number) => relative ? fmtPct(v) : abs ? v.toExponential(2) + (unit ? ' ' + esc(unit) : '') : v.toLocaleString('en') + (measured ? '' : ' reads');
  const tick = (v: number) => relative ? Math.round(v * 100) + '%' : abs ? v.toExponential(1) : Number(v.toPrecision(3)).toLocaleString('en');
  const perSample = mode === 'samples';
  const names = shortNames(columns.map((c) => c.label), 22);
  const m = { l: Math.ceil(Math.max(relative ? 44 : 85, perSample ? overhang(names, 11) : 0)), r: 6, t: 24, b: perSample ? 18 + widest(names) * 0.87 : 34 };
  // a column is as wide as the page allows, within limits; many samples make the chart wider than the page
  const step = perSample ? Math.max(11, Math.min(48, (PAGE_W - m.l - m.r) / columns.length)) : narrow ? Math.max(80, (PHONE_W - m.l - m.r) / columns.length) : Math.max(150, Math.min(240, (660 - m.l - m.r) / columns.length));
  const gap = perSample ? 2 : 24;
  const bw = step - gap;
  const W = Math.round(m.l + m.r + columns.length * step);
  // the names of the groups above the bars, on more than one line when there are many
  let lx = m.l, line = 0;
  const heads = perSample ? levels.map((l) => {
    const w = 34 + widest([trunc(levelName(l), 18)], 12);
    if (lx > m.l && lx + w - 10 > W) { lx = m.l; line++; }
    lx += w;
    return { l, x: lx - w, y: 12 + line * 16 };
  }) : [];
  m.t += line * 16;
  const H = Math.round(m.t + 280 + m.b);
  const ph = H - m.t - m.b;
  const anySel = selected.size > 0;

  const csv = () => download(`composition_${rankLabel(ctx.ds, proc)}_${relative ? 'relative' : scale}.tsv`, toTsv(['column (' + label + ')', ...top.map((i) => proc.taxa[i]), 'Other'], columns.map((c) => [c.id, ...c.vals, Math.max(0, c.total - c.vals.reduce((a, b) => a + b, 0))])));

  return (
    <Figure title={`Composition: top ${top.length} ${rowsName(ctx.ds, ctx.proc, top.length)}`} name="composition_bars" onCsv={csv}
      subtitle={<>{label} {mode === 'samples' ? 'per sample' : 'averaged within groups'}. Ranked by mean relative abundance. {scale === 'clr' && 'CLR values can be negative, so only the heatmap uses CLR.'}</>}
      tools={<>
        <Seg value={mode} options={[{ value: 'samples', label: 'Samples' }, { value: 'groups', label: 'Group means' }]} onChange={setMode} />
        <CompositionScale ctx={ctx} label="Plot scale" />
      </>}>
      <div className={W <= 700 ? 'split' : undefined}>
      <svg viewBox={`0 0 ${W} ${H}`} className={narrow && W <= PHONE_W ? 'fit-plot' : tooWide(W)} width={W} role="img" aria-label="Stacked bar chart">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={m.t + ph * (1 - t)} y2={m.t + ph * (1 - t)} /><text x={m.l - 6} y={m.t + ph * (1 - t) + 4} textAnchor="end">{tick(t * ymax)}</text></g>
        ))}
        {columns.map((c, k) => {
          const x = m.l + k * step + gap / 2;
          let acc = 0;
          const other = Math.max(0, c.total - c.vals.reduce((a, b) => a + b, 0)) / ymax;
          return (
            <g key={c.label}>
              {c.vals.map((v, t) => {
                const y0 = acc;
                acc += v / ymax;
                const taxon = proc.taxa[top[t]];
                const dim = anySel && !selected.has(taxon);
                return (
                  <rect key={t} x={x} width={bw} y={m.t + ph * (1 - acc)} height={Math.max(0, ph * (v / ymax))} fill={color(t)} opacity={dim ? 0.25 : 1} style={{ cursor: 'pointer' }}
                    onClick={() => ctx.toggle(taxon)}
                    onMouseMove={(e) => showTip(e, `<b>${esc(taxon)}</b><br>${esc(c.label)} (${esc(levelName(c.group))})<br>${fmtV(v)}`)} onMouseLeave={hideTip} data-y0={y0} />
                );
              })}
              <rect x={x} width={bw} y={m.t + ph * (1 - acc - other)} height={ph * other} fill={OTHER_COLOR} opacity={anySel ? 0.2 : 0.55}
                onMouseMove={(e) => showTip(e, `<b>Other</b><br>${esc(c.label)}<br>${fmtV(other * ymax)}`)} onMouseLeave={hideTip} />
              <rect x={x} width={bw} y={H - m.b + 3} height={5} fill={ctx.groupColor(c.group)} />
              <text transform={`translate(${x + bw / 2},${H - m.b + (perSample ? 14 : 24)})${perSample ? ' rotate(-60)' : ''}`} textAnchor={perSample ? 'end' : 'middle'} fontSize={perSample ? Math.min(11, step - 1.5) : 12} style={{ fill: 'var(--muted)' }}>{narrow && !perSample ? trunc(c.label, Math.floor(step / 6.2)) : names[k]}</text>
            </g>
          );
        })}
        {heads.map(({ l, x, y }) => <text key={l} x={x} y={y} fontSize={12}><tspan style={{ fill: ctx.groupColor(l) }}>■</tspan> {trunc(levelName(l), 18)}</text>)}
      </svg>
      <div className="legend">
        {top.map((i, t) => (
          <button type="button" aria-pressed={selected.has(proc.taxa[i])} key={i} className={anySel && !selected.has(proc.taxa[i]) ? 'dim' : ''} onClick={() => ctx.toggle(proc.taxa[i])}><i style={{ background: color(t) }} />{proc.taxa[i]}</button>
        ))}
        <span style={{ alignSelf: 'center' }}><i style={{ background: OTHER_COLOR, opacity: 0.55 }} />Other</span>
      </div>
      </div>
    </Figure>
  );
}

type RowOrder = 'abundance' | 'taxonomy' | 'cluster';
type ColOrder = 'group' | 'cluster';

function Heatmap({ ctx }: { ctx: Ctx }) {
  const { proc, selected, da } = ctx;
  const [log, setLog] = useKept('composition log', false);
  const scale = ctx.st.normalisation === 'relative' && log ? 'log' : ctx.st.normalisation;
  const label = { clr: 'Centred log-ratio (CLR)', log: 'log10(relative abundance + 0.00001)',
    relative: 'Relative abundance (proportion)', none: asMeasured(ctx.ds) ? `${MEASURES[measureOf(ctx.ds)].label} as measured` : 'Raw counts', rarefy: 'Rarefied counts',
    absolute: 'Absolute abundance' + (ctx.st.absolute?.unit ? ` (${ctx.st.absolute.unit})` : '') }[scale];
  const [rows, setRows] = useKept<'top' | 'selected' | 'da'>('composition rows', 'top', oneOf('top', 'da', 'selected'));
  const [rowOrder, setRowOrder] = useKept<RowOrder>('composition row order', 'taxonomy', oneOf('taxonomy', 'cluster', 'abundance'));
  const [colOrder, setColOrder] = useKept<ColOrder>('composition column order', 'group', oneOf('group', 'cluster'));
  const top = useTop(ctx);
  const hits = useMemo(() => (da ?? []).filter((r) => hitDirection(r, ctx.methods, ctx.st.alpha) !== 'ns'), [da, ctx.methods, ctx.st.alpha]);
  const baseRows = useMemo(() => {
    if (rows === 'selected') return proc.taxa.map((t, i) => [t, i] as const).filter(([t]) => selected.has(t)).map(([, i]) => i);
    if (rows === 'da') return [...hits].sort((a, b) => a.rra - b.rra).slice(0, Math.max(ctx.st.topN, 20)).sort((a, b) => b.consensusEffect - a.consensusEffect).map((r) => r.index);
    return top;
  }, [rows, selected, hits, top, proc]);
  const val = (i: number, j: number) => scale === 'log' ? Math.log10(proc.rel[i][j] + 1e-5) : proc.norm[i][j];

  // Keep distance matrices and cubic linkage off the browser's main thread.
  const clusterRows = rowOrder === 'cluster' && baseRows.length > 1;
  const clusterCols = colOrder === 'cluster' && proc.samples.length > 1;
  const task = useTask('heatmapCluster', () => clusterRows || clusterCols ? {
    rows: clusterRows ? baseRows.map(i => proc.taxa[i]) : [],
    samples: clusterCols ? proc.samples : [], indices: baseRows,
    matrix: proc.norm, log: scale === 'log'
  } : null, JSON.stringify([idOf(proc), scale, clusterRows, clusterCols, baseRows]));
  const rowTree = useMemo(() => {
    if (baseRows.length < 2 || rowOrder === 'abundance') return null;
    if (rowOrder === 'taxonomy') return taxonomyTree(baseRows.map(i => proc.lineage[i]), baseRows.map(i => proc.taxa[i]));
    return task.data?.rows;
  }, [baseRows, rowOrder, proc, task.data]);
  const colTree = task.data?.samples;

  const groupOrder = useMemo(() => sampleOrder(ctx, top.slice(0, 1)), [ctx.groups, ctx.levels, top, proc]);
  const ch = 18;
  const treeW = rowTree ? 120 : 0;
  const rowNames = new Map(baseRows.map((i) => [i, trunc(proc.taxa[i], 32)]));
  const names = shortNames(proc.samples, 22);
  const left = Math.ceil(Math.max(12 + treeW, widest(names) * 0.5)), right = 10 + widest([...rowNames.values()]);
  const cell = Math.max(8, Math.min(32, (PAGE_W - left - right) / proc.samples.length));
  const colTreeH = colTree ? 70 : 0;
  const rowD = rowTree ? dendrogramPaths(rowTree, ch, treeW - 8, rowOrder === 'cluster') : null;
  const colD = colTree ? dendrogramPaths(colTree, cell, colTreeH - 8, true) : null;
  const rowIdx = rowD ? rowD.order.map((k) => baseRows[k]) : baseRows;
  const order = colD ? colD.order : groupOrder;

  let vmin = Infinity, vmx = -Infinity;
  for (const i of rowIdx) for (const j of order) {
    const v = val(i, j);
    vmin = Math.min(vmin, v);
    vmx = Math.max(vmx, v);
  }
  const vmax = Math.max(Math.abs(vmin), Math.abs(vmx), 1e-9);
  const fill = (v: number) => (scale === 'clr' ? diverging(v / vmax) : sequential((v - vmin) / (vmx - vmin || 1)));

  const m = { l: left, t: 26 + colTreeH, r: right, b: 44 + widest(names) * 0.87 };
  const W = Math.round(m.l + Math.max(order.length * cell + m.r, 270)); // the scale needs 270, also below a few samples
  const H = Math.round(m.t + rowIdx.length * ch + m.b);
  const labelX = m.l + order.length * cell + 6;

  return (
    <Figure title="Heatmap" name="heatmap"
      subtitle={<>{label}, on the scale chosen for the bars. {rowOrder === 'taxonomy' ? 'Rows follow the taxonomy tree.' : rowTree ? 'Rows clustered by correlation.' : ''} {colTree && 'Samples clustered by Euclidean distance across all retained taxa.'}{rows === 'da' && hits.length > baseRows.length && ` The ${baseRows.length} of ${hits.length} ${hitWord(ctx.methods)} hits with the strongest evidence are drawn.`}</>}
      onCsv={() => download('heatmap_' + scale + '.tsv', toTsv(['taxon (' + label + ')', ...order.map((j) => proc.samples[j])], rowIdx.map((i) => [proc.taxa[i], ...order.map((j) => val(i, j))])))}
      tools={<>
        <Seg value={rows} options={[{ value: 'top', label: 'Top' }, { value: 'da', label: 'Differential' }, { value: 'selected', label: `Selected (${selected.size})` }]} onChange={setRows} />
        {ctx.st.normalisation === 'relative' && <label><input type="checkbox" checked={log} onChange={e => setLog(e.target.checked)} /> log10 scale</label>}
        <select className="input" value={rowOrder} onChange={(e) => setRowOrder(e.target.value as RowOrder)} aria-label="Row order">
          <option value="taxonomy">Rows: taxonomy tree</option><option value="cluster">Rows: clustered</option><option value="abundance">Rows: as listed</option>
        </select>
        <select className="input" value={colOrder} onChange={(e) => setColOrder(e.target.value as ColOrder)} aria-label="Column order">
          <option value="group">Samples: by group</option><option value="cluster">Samples: clustered</option>
        </select>
      </>}>
      {task.busy && <p role="status">Clustering… <button className="btn small" onClick={() => { task.cancel(); setColOrder('group'); setRowOrder('taxonomy'); }}>Cancel</button></p>}
      {task.error && <p className="note" role="alert">{task.error}</p>}
      {rowIdx.length === 0 && rows === 'da' ? (da ? <Empty text={`No ${rowsNoun(ctx.ds, proc, 1)} is a ${hitWord(ctx.methods)} hit at FDR ${ctx.st.alpha}, so there is none to draw.`} /> : ctx.daStatus.busy ? <Empty text="The taxa are being tested." /> : ctx.idxA.length > 1 && ctx.idxB.length > 1 ? <Empty text="The taxa have not been tested yet."><button className="btn" onClick={() => ctx.goto('differential')}>Open Differential abundance</button></Empty> : <NoGroups ctx={ctx} what="Finding differential taxa" />) : rowIdx.length === 0 ? (
        <Empty text={selected.size ? 'The current filters leave none of the selected taxa.' : 'No taxon is selected yet. Click taxa in the bars above, or choose them from a list.'}><button className="btn" onClick={() => ctx.openSettings('selected')}>Choose taxa</button></Empty>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className={tooWide(W)} width={W} role="img" aria-label="Heatmap">
          {rowD && <g transform={`translate(${m.l - 4},${m.t}) rotate(90)`}>{rowD.paths.map((d, k) => <path key={k} d={d} fill="none" stroke="var(--muted)" strokeWidth={1} />)}</g>}
          {colD && <g transform={`translate(${m.l},${m.t - 14}) scale(1,-1)`}>{colD.paths.map((d, k) => <path key={k} d={d} fill="none" stroke="var(--muted)" strokeWidth={1} />)}</g>}
          {order.map((j, c) => <rect key={j} x={m.l + c * cell} y={m.t - 12} width={cell - 0.5} height={8} fill={ctx.groupColor(ctx.sampleGroup(j))} />)}
          {rowIdx.map((i, r) => {
            const t = proc.taxa[i];
            const sel = selected.has(t);
            return (
              <g key={i}>
                <text x={labelX} y={m.t + r * ch + ch * 0.7} fontSize={11} fontWeight={sel ? 700 : 400} style={{ cursor: 'pointer', fill: sel ? 'var(--teal)' : undefined }} onClick={() => ctx.toggle(t)}>{rowNames.get(i)}</text>
                {order.map((j, c) => {
                  const v = val(i, j);
                  return <rect key={j} x={m.l + c * cell} y={m.t + r * ch} width={cell - 0.5} height={ch - 0.5} fill={fill(v)}
                    onMouseMove={(e) => showTip(e, `<b>${esc(t)}</b><br>${esc(proc.samples[j])} (${esc(levelName(ctx.sampleGroup(j)))})<br>${esc(label)} ${Number(v.toPrecision(5))} (${fmtPct(proc.rel[i][j])} of the sample)`)} onMouseLeave={hideTip} />;
                })}
              </g>
            );
          })}
          {order.map((j, c) => <text key={j} transform={`translate(${m.l + c * cell + cell / 2},${m.t + rowIdx.length * ch + 6}) rotate(-60)`} textAnchor="end" fontSize={Math.min(11, cell - 1)} style={{ fill: 'var(--muted)' }}>{names[j]}</text>)}
          <defs><linearGradient id="hm-grad">{Array.from({ length: 11 }, (_, k) => <stop key={k} offset={`${k * 10}%`} stopColor={scale === 'clr' ? diverging(k / 5 - 1) : sequential(k / 10)} />)}</linearGradient></defs>
          <text x={m.l} y={H - 6} fontSize={11}>{scale === 'clr' ? (-vmax).toFixed(1) : vmin >= 1e6 ? vmin.toExponential(2) : Number(vmin.toPrecision(3))}</text>
          <rect x={m.l + 60} y={H - 16} width={150} height={12} fill="url(#hm-grad)" />
          <text x={m.l + 216} y={H - 6} fontSize={11}>{scale === 'clr' ? vmax.toFixed(1) : vmx >= 1e6 ? vmx.toExponential(2) : Number(vmx.toPrecision(3))}</text>
        </svg>
      )}
      <GroupLegend ctx={ctx} />
    </Figure>
  );
}
