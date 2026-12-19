import { useMemo, useState } from 'react';
import * as d3 from 'd3';
import type { Ctx } from '../../app/context';
import type { AlphaMetric, Distance } from '../../lib/stats/diversity';
import { useMatrix } from '../../app/useMatrix';
import { MatrixStatus, DistancePick, treeNote, useAlpha } from './diversityControls';
import ItolExport from './ItolExport';
import Richness from './Richness';
import { DbrdaCard, RpcaCard } from './Ordinations';
import { idOf, useTask } from '../../workers/useTask';
import { colorStrip, simpleBar, treeNodeNewick, type ItolFile } from '../../lib/io/itol';
import { categoricalFields } from '../../lib/core/process';
import { kruskalWallis, mannWhitney, quantile } from '../../lib/stats/stats';
import { download, toTsv } from '../../lib/io/export';
import { leaves, type Linkage, type TreeNode } from '../../lib/stats/cluster';
import type { PermResult } from '../../lib/stats/permanova';
import { Figure, Seg, TAXON_COLORS, TaskProgress, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc, placeLabels } from '../../ui';
import DispersionTest from './DispersionTest';
import AssocTests from './AssocTests';

export default function Diversity({ ctx }: { ctx: Ctx }) {
  const [expanded, setExpanded] = useState<number>();
  const { proc } = ctx;
  const large = proc.samples.length > 500 || proc.samples.length * proc.taxa.length > 5_000_000;
  if (!proc.samples.length) return null;
  return (
    <>
      <div className="card"><Alpha ctx={ctx} /></div>
      <Richness ctx={ctx} />
      {proc.samples.length < 3 ? <p className="note">Beta diversity needs at least three samples to plot two axes.</p> :
        large && expanded !== idOf(proc) ? <div className="card">
          <h2>Beta diversity and clustering</h2>
          <p>Pairwise distances for {proc.samples.length} samples require at least {Math.ceil(proc.samples.length ** 2 * 8 / 2**20)} MiB per matrix. Filtering samples first reduces memory use.</p>
          <button className="btn" onClick={() => setExpanded(idOf(proc))}>Run beta diversity and clustering</button>
        </div> : <>
      <div className="card"><Beta ctx={ctx} /></div>
      <AssocTests ctx={ctx} />
      <RpcaCard ctx={ctx} />
      <DbrdaCard ctx={ctx} />
      {ctx.design && <div className="card"><DesignPermanova ctx={ctx} /></div>}
      <div className="card"><VarianceExplained ctx={ctx} /></div>
      <div className="card"><SampleTree ctx={ctx} /></div>
      </>}
    </>
  );
}

function Alpha({ ctx }: { ctx: Ctx }) {
  const { proc, levels, groups } = ctx;
  const [choice, setMetric] = useState<AlphaMetric>('Shannon');
  const { values: alpha, metrics } = useAlpha(ctx);
  const metric = metrics.includes(choice) ? choice : 'Shannon';
  const tests = useMemo(() => Object.fromEntries(metrics.map((m) => {
    const gs = levels.map((l) => (groups.get(l) ?? []).map((j) => alpha[m][j]));
    const kw = gs.length > 1 ? kruskalWallis(gs) : { p: NaN };
    const pair = ctx.idxA.length && ctx.idxB.length ? mannWhitney(ctx.idxA.map((j) => alpha[m][j]), ctx.idxB.map((j) => alpha[m][j])).p : NaN;
    return [m, { kw: kw.p, pair }];
  })), [alpha, levels, groups]);

  const vals = alpha[metric];
  const W = Math.max(420, 120 + levels.length * 120), H = 330, m = { l: 56, r: 16, t: 26, b: 46 };
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const y = lin(lo - (hi - lo) * 0.08, hi + (hi - lo) * 0.12, H - m.b, m.t);
  const bandW = (W - m.l - m.r) / levels.length;
  const jit = (j: number) => ((Math.sin(j * 12.9898) * 43758.5453) % 1) * 0.5;

  return (
    <Figure title="Alpha diversity" name={`alpha_${metric}`}
      subtitle={`Per-sample ${metric}${metric === 'Faith PD' ? " (Faith's phylogenetic diversity)" : ` at ${proc.rank.toLowerCase()} level`}. Kruskal–Wallis across groups; Wilcoxon for ${ctx.st.groupA} vs ${ctx.st.groupB}.${treeNote(ctx, metric)}`}
      tools={<Seg value={metrics.includes(metric) ? metric : 'Shannon'} options={metrics} onChange={setMetric} />}
      onCsv={() => download('alpha_diversity.tsv', toTsv(['sample', 'group', ...metrics], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), ...metrics.map((mm) => alpha[mm][j])])))}>
      <div className="split">
        <svg className={levels.length <= 3 ? "fit-plot" : undefined} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Alpha diversity boxplots">
          {niceTicks(lo, hi).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{+t.toFixed(3)}</text></g>)}
          <text transform={`translate(14,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>{metric}</text>
          {levels.map((l, k) => {
            const idx = groups.get(l) ?? [];
            const v = idx.map((j) => vals[j]);
            const q1 = quantile(v, 0.25), q2 = quantile(v, 0.5), q3 = quantile(v, 0.75), iqr = q3 - q1;
            const wl = Math.min(...v.filter((x) => x >= q1 - 1.5 * iqr)), wh = Math.max(...v.filter((x) => x <= q3 + 1.5 * iqr));
            const cx = m.l + bandW * (k + 0.5), bw = Math.min(60, bandW * 0.5);
            const col = ctx.groupColor(l);
            return (
              <g key={l}>
                <line x1={cx} x2={cx} y1={y(wl)} y2={y(wh)} stroke={col} />
                <rect x={cx - bw / 2} width={bw} y={y(q3)} height={Math.max(1, y(q1) - y(q3))} fill={col} fillOpacity={0.15} stroke={col} rx={4} />
                <line x1={cx - bw / 2} x2={cx + bw / 2} y1={y(q2)} y2={y(q2)} stroke={col} strokeWidth={2.5} />
                {idx.map((j) => (
                  <circle key={j} cx={cx + (jit(j) - 0.25) * bw * 1.4} cy={y(vals[j])} r={3.4} fill={col} fillOpacity={0.8} stroke="var(--panel)" strokeWidth={0.8}
                    onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${esc(l)}<br>${metric}: ${vals[j].toFixed(3)}`)} onMouseLeave={hideTip} />
                ))}
                <text x={cx} y={H - m.b + 18} textAnchor="middle" fontSize={12}>{trunc(l, 16)}</text>
                <text x={cx} y={H - m.b + 33} textAnchor="middle" fontSize={10} style={{ fill: 'var(--muted)' }}>n={idx.length}</text>
              </g>
            );
          })}
          <text x={W - m.r} y={14} textAnchor="end" fontSize={11}>Kruskal–Wallis p = {fmtP(tests[metric].kw)}</text>
        </svg>
        <div>
          <table className="data">
            <thead><tr><th>Metric</th><th>Kruskal–Wallis p</th><th>{trunc(ctx.st.groupA, 10)} vs {trunc(ctx.st.groupB, 10)} p</th></tr></thead>
            <tbody>
              {metrics.map((mm) => (
                <tr key={mm} className={mm === metric ? 'sel' : ''} onClick={() => setMetric(mm)} style={{ cursor: 'pointer' }}>
                  <td>{mm}</td><td>{fmtP(tests[mm].kw)}</td><td>{fmtP(tests[mm].pair)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small muted">Observed = richness; Shannon = entropy (ln); Simpson = 1 − Σp²; Chao1 uses singletons, so it is hidden for relative-abundance inputs; Pielou = evenness. Richness depends on depth: rarefy (Features ▾ in Settings) before comparing it if depths differ a lot.</p>
        </div>
      </div>
    </Figure>
  );
}

function Beta({ ctx }: { ctx: Ctx }) {
  const { proc, levels } = ctx;
  const [dist, setDist] = useState<Distance>('Bray–Curtis');
  const matrix = useMatrix(ctx.div, dist);
  const [axes, setAxes] = useState<'12' | '13' | '23'>('12');
  const [method, setMethod] = useState<'pcoa' | 'nmds'>('pcoa');
  const D = matrix.data;
  const labels = useMemo(() => proc.samples.map((_, j) => ctx.sampleGroup(j)), [proc, ctx.groups]);
  const pc = useTask('ordination', () => D ? { D, k: 3 } : null, String(idOf(D)));
  const pmTask = useTask('permanova', () => D && levels.length > 1 && levels.length < labels.length ? { D, labels, perms: 999 } : null, JSON.stringify([idOf(D), labels]));
  const nm = useTask('nmds', () => D && method === 'nmds' ? { D, k: 2 } : null, JSON.stringify([idOf(D), method]));
  if (!D) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  if (!pc.data) return <p role="status">{pc.error || 'Computing principal coordinates…'}</p>;
  const res = { pc: pc.data, pm: pmTask.data };
  // until NMDS has a result (or if it failed) the PCoA is plotted, and everything is labelled as PCoA
  const isN = method === 'nmds' && !!nm.data, shownM = isN ? 'nmds' : 'pcoa';
  const [ax, ay] = isN || res.pc.explained.length < 3 ? [0, 1] : [Number(axes[0]) - 1, Number(axes[1]) - 1];
  const pts = isN ? nm.data!.coords : res.pc.coords;
  const axLabel = (a: number) => (isN ? `NMDS${a + 1}` : `PCo${a + 1} (${(res.pc.explained[a] * 100).toFixed(1)}%)`);
  const W = 620, H = 460, m = { l: 50, r: 16, t: 16, b: 44 };
  const xs = pts.map((p) => p[ax]), ys = pts.map((p) => p[ay]);
  const pad = (a: number[]) => { const lo = Math.min(...a), hi = Math.max(...a), r = hi - lo || 1; return [lo - r * 0.08, hi + r * 0.08]; };
  const [x0, x1] = pad(xs), [y0, y1] = pad(ys);
  const x = lin(x0, x1, m.l, W - m.r), y = lin(y0, y1, H - m.b, m.t);

  return (
    <>
    <Figure title={isN ? 'Beta diversity (NMDS)' : 'Beta diversity (PCoA)'} name={`${shownM}_${dist}`}
      subtitle={<>{dist} distance.{treeNote(ctx, dist)} {method === 'nmds' && (nm.busy ? <><TaskProgress label="NMDS (several random starts)" progress={nm.progress} compact /> Showing the PCoA until it finishes. </> : isN ? <>NMDS stress = <b>{nm.data!.stress.toFixed(3)}</b> ({nm.data!.stress < 0.1 ? 'good' : nm.data!.stress < 0.2 ? 'usable' : 'poor: read with care'}). </> : nm.error ? <span className="note">NMDS failed ({nm.error}); showing the PCoA. </span> : null)}{pmTask.busy ? <TaskProgress label="PERMANOVA (999 permutations)" progress={pmTask.progress} compact /> : !res.pm ? (pmTask.error || "PERMANOVA requires replicated groups.") : <>PERMANOVA (999 permutations) on <b>{ctx.st.groupField}</b>: pseudo-F = {res.pm.F.toFixed(2)}, R² = {(res.pm.R2 * 100).toFixed(1)}%, p = {fmtP(res.pm.p)}.</>}</>}
      tools={<>
        <DistancePick ctx={ctx} value={dist} onChange={setDist} />
        <Seg value={method} options={[{ value: 'pcoa', label: 'PCoA' }, { value: 'nmds', label: 'NMDS' }]} onChange={setMethod} />
        {!isN && res.pc.explained.length >= 3 && <Seg value={axes} options={[{ value: '12', label: '1·2' }, { value: '13', label: '1·3' }, { value: '23', label: '2·3' }]} onChange={setAxes} />}
      </>}
      onCsv={() => download(`${shownM}_${dist}.tsv`, toTsv(['sample', 'group', ...pts[0].map((_, i) => (isN ? 'NMDS' : 'PCo') + (i + 1))], proc.samples.map((s, j) => [s, ctx.sampleGroup(j), ...pts[j]])))}>
      <div className="split">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={isN ? "NMDS ordination" : "PCoA ordination"}>
          {niceTicks(x0, x1).map((t) => <g key={'x' + t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{+t.toFixed(2)}</text></g>)}
          {niceTicks(y0, y1).map((t) => <g key={'y' + t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{+t.toFixed(2)}</text></g>)}
          <text x={(m.l + W - m.r) / 2} y={H - 6} textAnchor="middle" fontSize={12}>{axLabel(ax)}</text>
          <text transform={`translate(14,${(H - m.b + m.t) / 2}) rotate(-90)`} textAnchor="middle" fontSize={12}>{axLabel(ay)}</text>
          {levels.map((l) => {
            const idx = ctx.groups.get(l) ?? [];
            if (idx.length < 3) return null;
            const hull = d3.polygonHull(idx.map((j) => [x(pts[j][ax]), y(pts[j][ay])] as [number, number]));
            return hull ? <path key={l} d={'M' + hull.join('L') + 'Z'} fill={ctx.groupColor(l)} fillOpacity={0.07} stroke={ctx.groupColor(l)} strokeOpacity={0.4} strokeDasharray="4 3" /> : null;
          })}
          {pts.map((p, j) => (
            <circle key={j} cx={x(p[ax])} cy={y(p[ay])} r={5} fill={ctx.groupColor(ctx.sampleGroup(j))} fillOpacity={0.85} stroke="var(--panel)" strokeWidth={1}
              onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${esc(ctx.sampleGroup(j))}`)} onMouseLeave={hideTip} />
          ))}
          {(() => {
            // group centroids, labelled without overlapping each other or the plot edge
            const cents = levels.map((l) => { const idx = ctx.groups.get(l) ?? []; return { l, idx, cx: x(idx.reduce((s, j) => s + pts[j][ax], 0) / Math.max(1, idx.length)), cy: y(idx.reduce((s, j) => s + pts[j][ay], 0) / Math.max(1, idx.length)) }; }).filter((c) => c.idx.length);
            const labs = placeLabels(cents.map((c) => ({ key: c.l, x: c.cx, y: c.cy, text: trunc(c.l, 18), fontSize: 12, side: c.cx > (m.l + W - m.r) / 2 ? 'left' : 'right' })), { x0: m.l, x1: W - m.r, y0: m.t, y1: H - m.b }, cents.map((c) => ({ x: c.cx, y: c.cy, r: 9 })));
            return <>
              {cents.map((c) => <circle key={'c' + c.l} cx={c.cx} cy={c.cy} r={8} fill="none" stroke={ctx.groupColor(c.l)} strokeWidth={3} />)}
              {labs.map((lb) => <g key={'t' + lb.key}>
                {lb.moved && <line x1={lb.px} y1={lb.py} x2={lb.anchor === 'start' ? lb.x - 2 : lb.x + 2} y2={lb.y - 4} stroke={ctx.groupColor(lb.key)} strokeWidth={0.8} strokeOpacity={0.7} />}
                <text x={lb.x} y={lb.y} fontSize={12} fontWeight={700} textAnchor={lb.anchor} style={{ fill: ctx.groupColor(lb.key), paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 3 }}>{lb.text}</text>
              </g>)}
            </>;
          })()}
        </svg>
        <div>
          <h3 style={{ marginTop: 0 }}>Spread of each group</h3>
          <p className="small" style={{ marginTop: 0 }}>Tested below with PERMDISP (distance of each sample to its group centroid on the same distance).</p>
          <p className="small muted">PERMANOVA is sensitive to differences in spread as well as location; compare dispersions before reading a significant result as a shift in composition. Aitchison = Euclidean distance on CLR values (compositionally valid).</p>
        </div>
      </div>
    </Figure>
    {levels.length > 1 && <DispersionTest ctx={ctx} D={D} distance={dist} />}
    </>
  );
}

/** Hierarchical clustering of samples on a beta-diversity distance, drawn as a rectangular or circular dendrogram. */
function SampleTree({ ctx }: { ctx: Ctx }) {
  const { proc } = ctx;
  const [dist, setDist] = useState<Distance>('Bray–Curtis');
  const matrix = useMatrix(ctx.div, dist);
  const [link, setLink] = useState<Linkage>('average');
  const [layout, setLayout] = useState<'rect' | 'radial'>('rect');
  const task = useTask('clusterSamples', () => matrix.data ? { D: matrix.data, samples: proc.samples, link } : null, JSON.stringify([idOf(matrix.data), link]));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  if (!task.data) return <p role="status">{task.error || 'Clustering samples…'}</p>;
  return <TreeView {...{ctx, proc, dist, setDist, link, setLink, layout, setLayout, tree: task.data}} />;
}

function TreeView({ ctx, proc, dist, setDist, link, setLink, layout, setLayout, tree }: {
  ctx: Ctx; proc: Ctx['proc']; dist: Distance; setDist: (v: Distance) => void;
  link: Linkage; setLink: (v: Linkage) => void; layout: 'rect' | 'radial'; setLayout: (v: 'rect' | 'radial') => void; tree: TreeNode;
}) {
  const lv = leaves(tree);
  const { values: alphaV } = useAlpha(ctx);
  const itol = useMemo(() => {
    const files: ItolFile[] = [];
    const fields = [ctx.st.groupField, ...categoricalFields(ctx.ds).filter((f) => f !== ctx.st.groupField)].filter(Boolean).slice(0, 4);
    fields.forEach((f) => {
      const vals = proc.samples.map((sm) => ctx.ds.metadata[sm]?.[f] || 'NA');
      const lvls = [...new Set(vals)];
      files.push({ name: `madame_samples_itol_${f.replace(/\W+/g, '_')}_strip.txt`, content: colorStrip(f, proc.samples.map((sm, j) => ({ id: sm, cat: vals[j], color: f === ctx.st.groupField ? ctx.groupColor(ctx.sampleGroup(j)) : TAXON_COLORS[lvls.indexOf(vals[j]) % TAXON_COLORS.length] }))) });
    });
    files.push({ name: 'madame_samples_itol_shannon_bars.txt', content: simpleBar('Shannon diversity', '#7C3AED', proc.samples.map((sm, j) => ({ id: sm, value: alphaV.Shannon[j] }))) });
    return { newick: treeNodeNewick(tree, 'heights', false), files };
  }, [tree, proc, ctx.ds, ctx.st.groupField, alphaV, ctx.palette]);
  // purity: how often a sample's nearest neighbour in the tree shares its group
  const n = lv.length;
  const W = layout === 'rect' ? Math.max(700, n * 14 + 80) : 640;
  const H = layout === 'rect' ? 380 : 640;
  const pos = new Map<TreeNode, [number, number]>();
  const maxH = tree.height || 1;
  if (layout === 'rect') {
    const x0 = 50, step = (W - x0 - 20) / n, top = 20, depth = H - 130;
    lv.forEach((l, i) => pos.set(l, [x0 + i * step + step / 2, top + depth]));
    const walk = (t: TreeNode): [number, number] => {
      if (!t.children) return pos.get(t)!;
      const cs = t.children.map(walk);
      const p: [number, number] = [(Math.min(...cs.map((c) => c[0])) + Math.max(...cs.map((c) => c[0]))) / 2, top + depth * (1 - t.height / maxH)];
      pos.set(t, p);
      return p;
    };
    walk(tree);
  } else {
    const R = H / 2 - 70;
    lv.forEach((l, i) => { const a = (i / n) * 2 * Math.PI; pos.set(l, [a, R]); });
    const walk = (t: TreeNode): [number, number] => {
      if (!t.children) return pos.get(t)!;
      const cs = t.children.map(walk);
      const p: [number, number] = [(Math.min(...cs.map((c) => c[0])) + Math.max(...cs.map((c) => c[0]))) / 2, R * (1 - t.height / maxH)];
      pos.set(t, p);
      return p;
    };
    walk(tree);
  }
  const xy = (p: [number, number]): [number, number] => (layout === 'rect' ? p : [W / 2 + p[1] * Math.sin(p[0]), H / 2 - p[1] * Math.cos(p[0])]);
  const segs: string[] = [];
  const draw = (t: TreeNode) => {
    if (!t.children) return;
    const [pa, pr] = pos.get(t)!;
    const kids = t.children.map((c) => pos.get(c)!);
    if (layout === 'rect') {
      for (const [cx, cy] of kids) segs.push(`M${cx},${cy}V${pr}`);
      segs.push(`M${Math.min(...kids.map((k) => k[0]))},${pr}H${Math.max(...kids.map((k) => k[0]))}`);
    } else {
      for (const [ca, cr] of kids) { const [x1, y1] = xy([ca, cr]); const [x2, y2] = xy([ca, pr]); segs.push(`M${x1},${y1}L${x2},${y2}`); }
      const a0 = Math.min(...kids.map((k) => k[0])), a1 = Math.max(...kids.map((k) => k[0]));
      const [sx, sy] = xy([a0, pr]), [ex, ey] = xy([a1, pr]);
      if (pr > 0) segs.push(`M${sx},${sy}A${pr},${pr} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${ex},${ey}`);
    }
    t.children.forEach(draw);
    void pa;
  };
  draw(tree);
  let same = 0;
  lv.forEach((l, i) => { const g = ctx.sampleGroup(l.index!); const nb = [lv[i - 1], lv[i + 1]].filter(Boolean).map((x) => ctx.sampleGroup(x.index!)); if (nb.includes(g)) same++; });
  return (
    <Figure title="Sample clustering" name={`sample_tree_${dist}`}
      subtitle={<>Hierarchical clustering ({link === 'average' ? 'UPGMA' : link} linkage) on {dist} distance; leaves coloured by {ctx.st.groupField || 'group'}. {Math.round((same / Math.max(1, n)) * 100)}% of samples sit next to a sample of the same group.</>}
      tools={<>
        <DistancePick ctx={ctx} value={dist} onChange={setDist} />
        <select className="input" style={{ width: 'auto' }} value={link} onChange={(e) => setLink(e.target.value as Linkage)} aria-label="Linkage">
          <option value="average">UPGMA (average)</option><option value="complete">Complete</option><option value="single">Single</option><option value="ward">Ward</option>
        </select>
        <Seg value={layout} options={[{ value: 'rect', label: 'Rectangular' }, { value: 'radial', label: 'Circular' }]} onChange={setLayout} />
      </>}>
      <svg viewBox={`0 0 ${W} ${H}`} className={W > 1000 ? 'fixed' : ''} width={W > 1000 ? W : undefined} role="img" aria-label="Sample dendrogram" style={layout === 'radial' ? { maxWidth: 640 } : undefined}>
        {segs.map((d, k) => <path key={k} d={d} fill="none" stroke="var(--muted)" strokeWidth={1.1} />)}
        {lv.map((l) => {
          const j = l.index!;
          const [x, y] = xy(pos.get(l)!);
          const col = ctx.groupColor(ctx.sampleGroup(j));
          const tip = (e: React.MouseEvent) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${esc(ctx.sampleGroup(j))}`);
          if (layout === 'rect') return (
            <g key={j} onMouseMove={tip} onMouseLeave={hideTip}>
              <circle cx={x} cy={y} r={4.5} fill={col} />
              <text transform={`translate(${x},${y + 10}) rotate(-70)`} textAnchor="end" fontSize={9} style={{ fill: col }}>{trunc(proc.samples[j], 16)}</text>
            </g>
          );
          const a = pos.get(l)![0];
          const deg = (a * 180) / Math.PI - 90;
          const flip = a > Math.PI;
          return (
            <g key={j} onMouseMove={tip} onMouseLeave={hideTip}>
              <circle cx={x} cy={y} r={4.5} fill={col} />
              <text transform={`translate(${W / 2},${H / 2}) rotate(${deg}) translate(${H / 2 - 64},0) rotate(${flip ? 180 : 0})`} textAnchor={flip ? 'end' : 'start'} dy="0.32em" fontSize={9} style={{ fill: col }}>{trunc(proc.samples[j], 14)}</text>
            </g>
          );
        })}
        {layout === 'rect' && <g className="axis">{[0, 0.25, 0.5, 0.75, 1].map((f) => { const yy = 20 + (H - 130) * (1 - f); return <g key={f}><line x1={40} x2={46} y1={yy} y2={yy} /><text x={36} y={yy + 4} textAnchor="end">{(maxH * f).toFixed(2)}</text></g>; })}</g>}
      </svg>
      <div className="legend">{ctx.levels.map((l) => <span key={l}><i style={{ background: ctx.groupColor(l) }} />{l}</span>)}</div>
      <details style={{ marginTop: 10 }}>
        <summary className="small" style={{ cursor: 'pointer' }}>Export this dendrogram to iTOL</summary>
        <div style={{ marginTop: 8 }}><ItolExport name={`madame_samples_${link}`} newick={itol.newick} datasets={itol.files} note="Metadata fields become colour strips; Shannon diversity is shown as bars." /></div>
      </details>
    </Figure>
  );
}

/** Multi-term PERMANOVA for the current design (adonis2 by = "terms"), permutations within blocks for paired designs. */
function DesignPermanova({ ctx }: { ctx: Ctx }) {
  const { proc, ds } = ctx;
  const [dist, setDist] = useState<Distance>('Bray–Curtis');
  const matrix = useMatrix(ctx.div, dist);
  const des = ctx.design!;
  const block = des.d.terms.find((t) => t.type === 'block');
  const task = useTask('permanovaDesign', () => {
    const D = matrix.data;
    if (!D) return null;
    const blocks = block ? des.d.samples.map((j) => ds.metadata[proc.samples[j]]?.[block.name] ?? '') : undefined;
    return { D, design: des.d, perms: proc.samples.length > 300 ? 199 : 999, blocks };
  }, JSON.stringify([idOf(matrix.data), dist, idOf(des.d), idOf(proc)]));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  const res = task.data;
  if (!res) return <><h2>PERMANOVA for the design</h2>{task.error ? <div className="note">{task.error}</div> : !task.busy ? <button className="btn" onClick={task.run}>Run PERMANOVA</button> : <TaskProgress label="PERMANOVA for the design" progress={task.progress} onCancel={task.cancel} />}</>;
  return (
    <>
      <div className="figure-head">
        <div>
          <h2>PERMANOVA for the design</h2>
          <p className="lede" style={{ margin: 0 }}>Sequential (type I) sums of squares for <code>{des.d.formula.replace(block ? ` + ${block.name}` : '', '')}</code>, as vegan::adonis2(by = "terms"): each term is adjusted for the terms before it, so put confounders first if you want them removed before the variable of interest.{block ? <> Permutations within <b>{block.name}</b> (paired / repeated design).</> : ''} {res.permutations} permutations.</p>
        </div>
        <div className="figure-tools">
          <DistancePick ctx={ctx} value={dist} onChange={setDist} />
          <button className="btn small" onClick={() => download(`permanova_design_${dist}.tsv`, toTsv(['term', 'Df', 'SumOfSqs', 'R2', 'F', 'p'], [...res.rows.map((r) => [r.term, r.df, r.ss, r.r2, r.F, r.p]), ['Residual', res.residual.df, res.residual.ss, res.residual.r2, '', ''], ['Total', res.total.df, res.total.ss, 1, '', '']]))}>TSV</button>
        </div>
      </div>
      <PermTable res={res} />
    </>
  );
}

function PermTable({ res }: { res: PermResult }) {
  return (
    <div className="scroll">
      <table className="data">
        <thead><tr><th>Term</th><th>Df</th><th>Sum of squares</th><th>R²</th><th>F</th><th>p</th></tr></thead>
        <tbody>
          {res.rows.map((r) => <tr key={r.term}><td><b>{r.term}</b></td><td>{r.df}</td><td>{r.ss.toFixed(4)}</td><td>{(r.r2 * 100).toFixed(2)}%</td><td>{r.F.toFixed(3)}</td><td style={{ fontWeight: r.p < 0.05 ? 700 : 400 }}>{fmtP(r.p)}</td></tr>)}
          <tr><td>Residual</td><td>{res.residual.df}</td><td>{res.residual.ss.toFixed(4)}</td><td>{(res.residual.r2 * 100).toFixed(2)}%</td><td /><td /></tr>
          <tr><td>Total</td><td>{res.total.df}</td><td>{res.total.ss.toFixed(4)}</td><td>100%</td><td /><td /></tr>
        </tbody>
      </table>
    </div>
  );
}

/** Variance in community composition explained by each metadata variable on its own (PERMANOVA R², as in Falony 2016). */
function VarianceExplained({ ctx }: { ctx: Ctx }) {
  const { proc, ds } = ctx;
  const [dist, setDist] = useState<Distance>('Bray–Curtis');
  const matrix = useMatrix(ctx.div, dist);
  // one single-term PERMANOVA per metadata field, in a worker with progress
  const task = useTask('varianceExplained', () => !matrix.data ? null : ({
    D: matrix.data, samples: proc.samples, metadata: ds.metadata, fields: ds.metaFields,
    perms: proc.samples.length > 300 ? 99 : proc.samples.length > 120 ? 199 : 499,
  }), JSON.stringify([idOf(matrix.data), dist, idOf(proc), ds.metaFields]));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  const rows = task.data ?? [];
  if (task.error) return <p role="alert">{task.error} <button className="btn" onClick={task.run}>Retry</button></p>;
  if (!task.busy && !task.data) return <button className="btn" onClick={task.run}>Run variance analysis</button>;
  const W = 640, rh = 24, m = { l: 170, r: 90, t: 10, b: 34 };
  const H = m.t + Math.max(1, rows.length) * rh + m.b;
  const maxR = Math.max(0.01, ...rows.map((r) => r.r2));
  const x = lin(0, maxR * 1.1, m.l, W - m.r);
  return (
    <Figure title="Variance explained by metadata" name={`variance_explained_${dist}`}
      subtitle={<>Share of between-sample variation ({dist}) explained by each metadata variable on its own (single-term PERMANOVA R², as in Falony et al. 2016). Variables are not adjusted for each other, so overlapping effects are counted more than once; use the design PERMANOVA for adjusted effects.</>}
      tools={<DistancePick ctx={ctx} value={dist} onChange={setDist} />}
      onCsv={() => download(`variance_explained_${dist}.tsv`, toTsv(['variable', 'type', 'n', 'Df', 'R2', 'p'], rows.map((r) => [r.field, r.type, r.n, r.df, r.r2, r.p])))}>
      {task.busy ? <TaskProgress label={`Single-variable PERMANOVA for ${ds.metaFields.length} metadata fields`} progress={task.progress} onCancel={task.cancel} /> : rows.length === 0 ? <p className="muted">No usable metadata variables.</p> : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Variance explained by metadata">
          {niceTicks(0, maxR * 1.1, 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{(t * 100).toFixed(t < 0.1 ? 1 : 0)}%</text></g>)}
          {rows.map((r, i) => {
            const y = m.t + i * rh;
            const sig = r.p < 0.05;
            return (
              <g key={r.field} onMouseMove={(e) => showTip(e, `<b>${esc(r.field)}</b> (${r.type}, n=${r.n})<br>R² ${(r.r2 * 100).toFixed(2)}% · p ${fmtP(r.p)}`)} onMouseLeave={hideTip}>
                <text x={m.l - 8} y={y + rh * 0.65} textAnchor="end" fontSize={12} fontWeight={sig ? 700 : 400}>{trunc(r.field, 22)}</text>
                <rect x={x(0)} y={y + 4} width={Math.max(1, x(r.r2) - x(0))} height={rh - 8} rx={3} fill={sig ? 'var(--teal)' : 'var(--line-strong)'} />
                <text x={x(r.r2) + 6} y={y + rh * 0.65} fontSize={10.5} style={{ fill: 'var(--muted)' }}>{(r.r2 * 100).toFixed(1)}% {r.p < 0.001 ? '***' : r.p < 0.01 ? '**' : r.p < 0.05 ? '*' : ''}</text>
              </g>
            );
          })}
          <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize={12}>R² (single-variable PERMANOVA)</text>
        </svg>
      )}
    </Figure>
  );
}
