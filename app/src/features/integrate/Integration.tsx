// Multi-omics integration: the microbiome (CLR of the processed table) with a second table on the same samples.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { multiOmicsExample } from '../../data/multiomics';
import { parseGrid } from '../../lib/core/parse';
import type { OmicsLayer } from '../../lib/core/types';
import { download, toTsv } from '../../lib/io/export';
import { layerFromGrid, transformLayer, type crossCorrelation, type Transform } from '../../lib/methods/integration';
import { idOf, useTask } from '../../workers/useTask';
import { correlationDistance, hclust, leaves } from '../../lib/stats/cluster';
import type { Distance } from '../../lib/stats/diversity';
import { Field, Figure, Seg, TAXON_COLORS, TaskProgress, diverging, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';
import { useMatrix } from '../../app/useMatrix';
import { MatrixStatus, DistancePick } from '../explore/diversityControls';
import LabExports from '../network/LabExports';
import LayoutPick from '../network/LayoutPick';
import NetworkView, { type VEdge, type VNode } from '../network/NetworkView';
import type { Layout } from '../network/layouts';

export default function Integration({ ctx }: { ctx: Ctx }) {
  const layers = ctx.dsAll.omics ?? [];
  const [k, setK] = useState(0);
  const [err, setErr] = useState('');
  const layer = layers[Math.min(k, layers.length - 1)];

  const upload = async (f: File) => {
    setErr('');
    try {
      const g = parseGrid(await f.text());
      const l = layerFromGrid(g.header, g.rows, f.name.replace(/\.(tsv|csv|txt)$/i, ''), ctx.dsAll.samples);
      ctx.patchDataset({ ...ctx.dsAll, omics: [...layers, l] });
      setK(layers.length);
    } catch (e) { setErr((e as Error).message); }
  };
  const remove = (i: number) => { ctx.patchDataset({ ...ctx.dsAll, omics: layers.filter((_, j) => j !== i) }); setK(0); };

  return (
    <>
      <div className="card">
        <h2>Multi-omics integration</h2>
        <p className="lede">Add a second table measured on the same samples (metabolites, host transcripts, proteins, cytokines, clinical chemistry) and link it to the microbiome: global agreement (Mantel, Procrustes), every taxon–feature correlation, a bipartite network and a sparse PLS. Tables can have samples as rows or columns; IDs are matched to the loaded samples. Everything runs in your browser.</p>
        <div className="row" style={{ alignItems: 'center' }}>
          <label className="btn small"><input type="file" accept=".tsv,.csv,.txt" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />Add a table…</label>
          <button className="btn small" onClick={() => ctx.loadDataset(multiOmicsExample())}>Load the 16S + metabolome example</button>
          {layers.map((l, i) => (
            <span key={i} className={'chip' + (l === layer ? ' on' : '')} onClick={() => setK(i)} style={{ cursor: 'pointer' }}>
              {trunc(l.name, 30)} · {l.features.length} features <b onClick={(e) => { e.stopPropagation(); remove(i); }} title="Remove">×</b>
            </span>
          ))}
        </div>
        {err && <div className="note">{err}</div>}
      </div>
      {layer ? <LayerAnalysis key={layer.name + k} ctx={ctx} layer={layer} /> : <div className="card"><p className="muted">No second table yet.</p></div>}
    </>
  );
}

function LayerAnalysis({ ctx, layer }: { ctx: Ctx; layer: OmicsLayer }) {
  const { proc } = ctx;
  const [transform, setTransform] = useState<Transform>('log');
  const [method, setMethod] = useState<'spearman' | 'pearson'>('spearman');
  const [topTaxa, setTopTaxa] = useState(30);
  const [fdr, setFdr] = useState(0.05);
  const [minR, setMinR] = useState(0.3);
  // shared samples, in processed order
  const shared = useMemo(() => {
    const pos = new Map(layer.samples.map((s, j) => [s, j]));
    return proc.samples.map((s, j) => ({ j, l: pos.get(s) })).filter((x): x is { j: number; l: number } => x.l !== undefined);
  }, [proc, layer]);
  const taxaIdx = useMemo(() => proc.taxa.map((_, i) => i).sort((a, b) => proc.rel[b].reduce((s, v) => s + v, 0) - proc.rel[a].reduce((s, v) => s + v, 0)).slice(0, topTaxa), [proc, topTaxa]);
  const Xt = useMemo(() => taxaIdx.map((i) => shared.map((x) => proc.clr[i][x.j])), [taxaIdx, shared, proc]); // taxa × samples
  const Yt = useMemo(() => {
    const T = transformLayer(layer.values, transform);
    return T.map((r) => shared.map((x) => r[x.l]));
  }, [layer, transform, shared]); // features × samples
  const corrTask = useTask('crossCorrelation', () => ({ X: Xt, Y: Yt, method }), JSON.stringify([idOf(Xt), idOf(Yt), method]));
  const pairs = useMemo(() => corrTask.data ?? [], [corrTask.data]);
  const hits = useMemo(() => pairs.filter((p) => p.q < fdr && Math.abs(p.r) >= minR).sort((a, b) => a.p - b.p), [pairs, fdr, minR]);
  const taxon = (i: number) => proc.taxa[taxaIdx[i]];

  if (shared.length < 5) return <div className="card"><p className="note">Only {shared.length} samples are in both tables (after the sample filters): at least 5 are needed.</p></div>;

  return (
    <>
      <div className="card">
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
          <Field label="Transform the second table"><select value={transform} onChange={(e) => setTransform(e.target.value as Transform)}><option value="log">log10 (half-min pseudocount)</option><option value="clr">CLR (compositional)</option><option value="none">None (already scaled)</option></select></Field>
          <Field label="Correlation"><select value={method} onChange={(e) => setMethod(e.target.value as 'spearman' | 'pearson')}><option value="spearman">Spearman</option><option value="pearson">Pearson</option></select></Field>
          <Field label={`Most abundant taxa: ${topTaxa}`}><input type="range" min={10} max={Math.max(10, Math.min(150, proc.taxa.length))} step={5} value={topTaxa} onChange={(e) => setTopTaxa(+e.target.value)} /></Field>
          <Field label="FDR"><select value={fdr} onChange={(e) => setFdr(+e.target.value)}>{[0.01, 0.05, 0.1, 0.2].map((v) => <option key={v}>{v}</option>)}</select></Field>
          <Field label={`|r| ≥ ${minR.toFixed(2)}`}><input type="range" min={0} max={0.8} step={0.05} value={minR} onChange={(e) => setMinR(+e.target.value)} /></Field>
        </div>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', marginTop: 4 }}>
          <div className="stat"><b>{shared.length}</b><span>shared samples</span></div>
          <div className="stat"><b>{taxaIdx.length} × {layer.features.length}</b><span>taxa × features</span></div>
          <div className="stat"><b>{pairs.length.toLocaleString()}</b><span>pairs tested</span></div>
          <div className="stat"><b>{hits.length}</b><span>associations (FDR &lt; {fdr})</span></div>
        </div>
        <p className="small muted">Microbiome: CLR of the processed table ({proc.rank.toLowerCase()} level, current filters). Second table: {transform === 'log' ? 'log10' : transform === 'clr' ? 'CLR' : 'untransformed'}; missing values are skipped pair by pair. P-values as R <code>cor.test</code>{method === 'spearman' ? ' (exact = FALSE)' : ''}, Benjamini–Hochberg over all pairs.</p>
      </div>
      <GlobalAgreement ctx={ctx} shared={shared} Yt={Yt} />
      {corrTask.busy && <div className="card"><TaskProgress label={`Correlating ${Xt.length} taxa with ${Yt.length} features`} progress={corrTask.progress} onCancel={corrTask.cancel} /></div>}
      <CorrHeatmap ctx={ctx} pairs={pairs} hits={hits} taxon={taxon} features={layer.features} fdr={fdr} method={method} />
      <Bipartite ctx={ctx} hits={hits} taxon={taxon} features={layer.features} layerName={layer.name} />
      <Spls ctx={ctx} Xt={Xt} Yt={Yt} taxon={taxon} features={layer.features} shared={shared} />
    </>
  );
}

function GlobalAgreement({ ctx, shared, Yt }: { ctx: Ctx; shared: { j: number; l: number }[]; Yt: number[][] }) {
  const [dist, setDist] = useState<Distance>('Aitchison');
  const matrix = useMatrix(ctx.div, dist);
  const task = useTask('omicsAgreement', () => {
    const Dm = matrix.data;
    if (!Dm) return null;
    return { D1: shared.map((a) => shared.map((b) => Dm[a.j][b.j])), Yt };
  }, JSON.stringify([idOf(matrix.data), dist, idOf(shared), idOf(Yt)]));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  const res = task.data;
  if (!res) return <div className="card"><h2>Do the two tables tell the same story?</h2>{task.error ? <div className="note">{task.error}</div> : <TaskProgress label="Mantel test and Procrustes (999 permutations each)" progress={task.progress} onCancel={task.cancel} />}</div>;
  const W = 520, H = 420, mg = 30;
  const all = [...res.pr.Xs, ...res.pr.rotated];
  const ext = Math.max(...all.flatMap((p) => [Math.abs(p[0]), Math.abs(p[1])])) * 1.1 || 1;
  const x = lin(-ext, ext, mg, W - mg), y = lin(-ext, ext, H - mg, mg);
  return (
    <div className="card">
      <Figure title="Do the two tables tell the same story?" name="procrustes"
        subtitle={<>Mantel (Spearman) between the microbiome {dist} distances and Euclidean distances of the scaled second table: r = {res.m.r.toFixed(3)}, p = {fmtP(res.m.p)}. Procrustes (PROTEST, 3 axes): r = {res.pr.r.toFixed(3)}, p = {fmtP(res.pr.p)}. Each segment joins a sample's microbiome position (dot) to its rotated second-table position (end); short segments = agreement.</>}
        tools={<DistancePick ctx={ctx} value={dist} onChange={setDist} />}
        onCsv={() => download('procrustes.tsv', toTsv(['sample', 'group', 'micro_1', 'micro_2', 'omics_1', 'omics_2'], shared.map((s, k) => [ctx.proc.samples[s.j], ctx.sampleGroup(s.j), res.pr.Xs[k][0], res.pr.Xs[k][1], res.pr.rotated[k][0], res.pr.rotated[k][1]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Procrustes superimposition" style={{ maxWidth: 560 }}>
          <line className="gridline" x1={x(0)} x2={x(0)} y1={mg} y2={H - mg} /><line className="gridline" x1={mg} x2={W - mg} y1={y(0)} y2={y(0)} />
          {shared.map((s, k) => {
            const col = ctx.groupColor(ctx.sampleGroup(s.j));
            const [a, b] = [res.pr.Xs[k], res.pr.rotated[k]];
            return <g key={k} onMouseMove={(e) => showTip(e, `<b>${esc(ctx.proc.samples[s.j])}</b><br>${esc(ctx.sampleGroup(s.j))}`)} onMouseLeave={hideTip}>
              <line x1={x(a[0])} y1={y(a[1])} x2={x(b[0])} y2={y(b[1])} stroke={col} strokeOpacity={0.6} />
              <circle cx={x(a[0])} cy={y(a[1])} r={4} fill={col} /><circle cx={x(b[0])} cy={y(b[1])} r={2} fill="var(--panel)" stroke={col} />
            </g>;
          })}
        </svg>
        <div className="legend">{ctx.levels.map((l) => <span key={l}><i style={{ background: ctx.groupColor(l) }} />{l}</span>)}<span>● microbiome · ○ second table</span></div>
      </Figure>
    </div>
  );
}

function CorrHeatmap({ ctx, pairs, hits, taxon, features, fdr, method }: { ctx: Ctx; pairs: ReturnType<typeof crossCorrelation>; hits: ReturnType<typeof crossCorrelation>; taxon: (i: number) => string; features: string[]; fdr: number; method: string }) {
  const rowsT = [...new Set(hits.map((h) => h.taxon))].slice(0, 30), colsF = [...new Set(hits.map((h) => h.feature))].slice(0, 30);
  const R = useMemo(() => { const m = new Map(pairs.map((p) => [`${p.taxon},${p.feature}`, p])); return m; }, [pairs]);
  const order = useMemo(() => {
    if (rowsT.length < 2 || colsF.length < 2) return { r: rowsT, c: colsF };
    const M = rowsT.map((t) => colsF.map((f) => R.get(`${t},${f}`)?.r ?? 0));
    const rt = leaves(hclust(correlationDistance(M), rowsT.map(String), 'average')).map((l) => rowsT[l.index!]);
    const Mt = colsF.map((_, c) => M.map((r) => r[c]));
    const ct = leaves(hclust(correlationDistance(Mt), colsF.map(String), 'average')).map((l) => colsF[l.index!]);
    return { r: rt, c: ct };
  }, [rowsT.join(), colsF.join(), R]);
  if (!rowsT.length) return <div className="card"><h2>Taxon–feature correlations</h2><p className="muted">No pair passes FDR &lt; {fdr} and the |r| threshold. Relax them, or include more taxa.</p></div>;
  const cell = 18, ml = 190, mt = 150;
  const W = ml + order.c.length * cell + 20, H = mt + order.r.length * cell + 10;
  return (
    <div className="card">
      <Figure title="Taxon–feature correlations" name="omics_correlation_heatmap"
        subtitle={`${method === 'spearman' ? 'Spearman' : 'Pearson'} r for taxa and features with at least one association (FDR < ${fdr}); rows and columns clustered. • = FDR < ${fdr}. Click a row to select the taxon.`}
        onCsv={() => download('omics_correlations.tsv', toTsv(['taxon', 'feature', 'r', 'p', 'q', 'n'], [...pairs].sort((a, b) => a.p - b.p).map((p) => [taxon(p.taxon), features[p.feature], p.r, p.p, p.q, p.n])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Correlation heatmap" className={W > 1000 ? 'fixed' : ''} width={W > 1000 ? W : undefined} style={{ maxWidth: W }}>
          {order.c.map((f, c) => <text key={f} transform={`translate(${ml + c * cell + cell / 2},${mt - 6}) rotate(-55)`} fontSize={10}>{trunc(features[f], 26)}</text>)}
          {order.r.map((t, r) => (
            <g key={t} onClick={() => ctx.toggle(taxon(t))} style={{ cursor: 'pointer' }}>
              <text x={ml - 6} y={mt + r * cell + cell * 0.7} textAnchor="end" fontSize={10.5} fontWeight={ctx.selected.has(taxon(t)) ? 700 : 400}>{trunc(taxon(t), 30)}</text>
              {order.c.map((f, c) => { const p = R.get(`${t},${f}`); const v = p?.r ?? 0; return <g key={f}>
                <rect x={ml + c * cell} y={mt + r * cell} width={cell - 1} height={cell - 1} fill={Number.isFinite(v) ? diverging(v) : 'var(--panel-2)'}
                  onMouseMove={(e) => showTip(e, `<b>${esc(taxon(t))}</b> × <b>${esc(features[f])}</b><br>r = ${v.toFixed(2)} · q ${fmtP(p?.q ?? NaN)} · n ${p?.n}`)} onMouseLeave={hideTip} />
                {p && p.q < fdr && <circle cx={ml + c * cell + cell / 2 - 0.5} cy={mt + r * cell + cell / 2 - 0.5} r={2} fill="var(--ink)" pointerEvents="none" />}
              </g>; })}
            </g>
          ))}
        </svg>
        <div className="legend"><span><i style={{ background: diverging(-1) }} />r = −1</span><span><i style={{ background: diverging(0) }} />0</span><span><i style={{ background: diverging(1) }} />+1</span></div>
      </Figure>
    </div>
  );
}

function Bipartite({ ctx, hits, taxon, features, layerName }: { ctx: Ctx; hits: ReturnType<typeof crossCorrelation>; taxon: (i: number) => string; features: string[]; layerName: string }) {
  const [layout, setLayout] = useState<Layout>('fcose');
  const top = hits.slice(0, 300);
  const view = useMemo(() => {
    const call = new Map(ctx.da?.map((r) => [r.taxon, r.call]) ?? []);
    const tset = [...new Set(top.map((h) => h.taxon))], fset = [...new Set(top.map((h) => h.feature))];
    const deg = new Map<string, number>();
    top.forEach((h) => { deg.set('t' + h.taxon, (deg.get('t' + h.taxon) ?? 0) + 1); deg.set('f' + h.feature, (deg.get('f' + h.feature) ?? 0) + 1); });
    const nodes: VNode[] = [
      ...tset.map((t) => { const c = call.get(taxon(t)); return { id: taxon(t), label: taxon(t), size: 4 + Math.sqrt(deg.get('t' + t)!) * 2.2, group: 'taxa', color: c === 'up' ? ctx.groupColor(ctx.st.groupB) : c === 'down' ? ctx.groupColor(ctx.st.groupA) : TAXON_COLORS[0], tip: `<b>${esc(taxon(t))}</b><br>${deg.get('t' + t)} associations` }; }),
      ...fset.map((f) => ({ id: 'omic:' + features[f], label: features[f], size: 4 + Math.sqrt(deg.get('f' + f)!) * 2.2, group: 'omics', shape: 'square' as const, color: '#7C3AED', tip: `<b>${esc(features[f])}</b><br>${deg.get('f' + f)} associations` })),
    ];
    const edges: VEdge[] = top.map((h) => ({ source: taxon(h.taxon), target: 'omic:' + features[h.feature], color: h.r > 0 ? '#0EA5E9' : '#E11D48', dash: h.r < 0, width: 0.6 + Math.abs(h.r) * 3, tip: `${esc(taxon(h.taxon))} — ${esc(features[h.feature])}<br>r = ${h.r.toFixed(2)} · q ${fmtP(h.q)}` }));
    return { nodes, edges };
  }, [top, ctx.da, ctx.palette]);
  const lab = useMemo(() => ({
    edges: top.map((h) => ({ source: taxon(h.taxon), target: features[h.feature], weight: Math.abs(h.r), sourceLayer: 'Microbiome', targetLayer: layerName })),
    groups: Object.fromEntries([...new Set(top.map((h) => h.feature))].map((f) => [features[f], top.filter((h) => h.feature === f).map((h) => taxon(h.taxon))])),
  }), [top, layerName]);
  if (!top.length) return null;
  return (
    <div className="card">
      <Figure title="Taxon–feature network" name="omics_network"
        subtitle={<>Circles = taxa (coloured by differential call, {ctx.st.groupB} vs {ctx.st.groupA}), violet squares = {layerName} features; blue = positive, coral dashed = negative correlation. {hits.length > 300 ? `Strongest 300 of ${hits.length} associations shown.` : ''}</>}
        tools={<LayoutPick value={layout} onChange={setLayout} />}>
        <NetworkView nodes={view.nodes} edges={view.edges} layout={layout} labels="hubs" selected={ctx.selected} onNodeClick={(id) => !id.startsWith('omic:') && ctx.toggle(id)} title="Taxon–feature network" />
      </Figure>
      <div style={{ marginTop: 10 }}><LabExports name="madame_multiomics" edges={lab.edges} layered groupings={{ features: lab.groups }} note={`Arena3D: microbiome and ${layerName} as two layers joined by the associations (weight = |r|). NORMA: one group per feature (its correlated taxa).`} /></div>
    </div>
  );
}

function Spls({ ctx, Xt, Yt, taxon, features, shared }: { ctx: Ctx; Xt: number[][]; Yt: number[][]; taxon: (i: number) => string; features: string[]; shared: { j: number; l: number }[] }) {
  const [keepX, setKeepX] = useState(10);
  const [keepY, setKeepY] = useState(8);
  const [comp, setComp] = useState<'1' | '2'>('1');
  const task = useTask('spls', () => {
    const X = Xt[0].map((_, s) => Xt.map((r) => r[s]));
    // missing values in the second table → feature median
    const Yfill = Yt.map((r) => { const v = r.filter(Number.isFinite).sort((a, b) => a - b); const med = v[v.length >> 1] ?? 0; return r.map((x) => (Number.isFinite(x) ? x : med)); });
    const Y = Yfill[0].map((_, s) => Yfill.map((r) => r[s]));
    return { X, Y, ncomp: 2, keepX: [Math.min(keepX, Xt.length), Math.min(keepX, Xt.length)], keepY: [Math.min(keepY, Yt.length), Math.min(keepY, Yt.length)] };
  }, JSON.stringify([idOf(Xt), idOf(Yt), keepX, keepY]));
  const res = task.data;
  if (!res) return <div className="card"><h2>Sparse PLS (canonical)</h2>{task.error ? <div className="note">{task.error}</div> : <TaskProgress label="Fitting sparse PLS" progress={task.progress} />}</div>;
  const h = +comp - 1;
  const corr = (a: number[], b: number[]) => { const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n; let sab = 0, saa = 0, sbb = 0; a.forEach((v, i) => { sab += (v - ma) * (b[i] - mb); saa += (v - ma) ** 2; sbb += (b[i] - mb) ** 2; }); return sab / Math.sqrt(saa * sbb); };
  const lx = res.loadingsX[h].map((v, i) => ({ name: taxon(i), v, kind: 'taxon' })).filter((x) => x.v !== 0);
  const ly = res.loadingsY[h].map((v, i) => ({ name: features[i], v, kind: 'feature' })).filter((x) => x.v !== 0);
  const bars = [...lx, ...ly].sort((a, b) => b.v - a.v);
  const W = 560, rowH = 16, ml = 210, H = 20 + bars.length * rowH;
  const mx = Math.max(...bars.map((b) => Math.abs(b.v)), 1e-9);
  const x = lin(-mx, mx, ml, W - 20);
  const sc = (vx: number[], vy: number[]) => {
    const S = 260, m = 26, ex = Math.max(...vx.map(Math.abs)) * 1.1 || 1, ey = Math.max(...vy.map(Math.abs)) * 1.1 || 1;
    const px = lin(-ex, ex, m, S - 10), py = lin(-ey, ey, S - m, 10);
    return { S, px, py };
  };
  const panels = [{ title: 'Microbiome variates', v: res.variatesX }, { title: 'Second-table variates', v: res.variatesY }];
  return (
    <div className="card">
      <Figure title="Sparse PLS (canonical)" name="spls"
        subtitle={<>mixOmics-style sPLS (both tables centred and scaled; canonical deflation), keeping {keepX} taxa and {keepY} features per component. Correlation between the two variates: comp 1 r = {corr(res.variatesX[0], res.variatesY[0]).toFixed(2)}, comp 2 r = {corr(res.variatesX[1], res.variatesY[1]).toFixed(2)}. Bars: loadings of the selected variables (component {comp}).</>}
        tools={<>
          <Seg value={comp} options={[{ value: '1', label: 'Comp 1' }, { value: '2', label: 'Comp 2' }]} onChange={setComp} />
          <select className="input" style={{ width: 'auto' }} value={keepX} onChange={(e) => setKeepX(+e.target.value)} aria-label="Taxa kept">{[5, 10, 15, 20, 30].map((v) => <option key={v} value={v}>keep {v} taxa</option>)}</select>
          <select className="input" style={{ width: 'auto' }} value={keepY} onChange={(e) => setKeepY(+e.target.value)} aria-label="Features kept">{[3, 5, 8, 10, 15, 20].map((v) => <option key={v} value={v}>keep {v} features</option>)}</select>
        </>}
        onCsv={() => download('spls_loadings.tsv', toTsv(['block', 'variable', 'comp1', 'comp2'], [...res.loadingsX[0].map((v, i) => ['microbiome', taxon(i), v, res.loadingsX[1][i]]), ...res.loadingsY[0].map((v, i) => ['second table', features[i], v, res.loadingsY[1][i]])].filter((r) => r[2] !== 0 || r[3] !== 0)))}>
        <div className="grid2">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            {panels.map((p) => { const { S, px, py } = sc(p.v[0], p.v[1]); return (
              <svg key={p.title} viewBox={`0 0 ${S} ${S}`} style={{ maxWidth: 260 }} role="img" aria-label={p.title}>
                <text x={S / 2} y={S - 4} textAnchor="middle" fontSize={10.5}>{p.title} (1 vs 2)</text>
                <line className="gridline" x1={px(0)} x2={px(0)} y1={10} y2={S - 26} /><line className="gridline" x1={26} x2={S - 10} y1={py(0)} y2={py(0)} />
                {shared.map((s, k) => <circle key={k} cx={px(p.v[0][k])} cy={py(p.v[1][k])} r={3.2} fill={ctx.groupColor(ctx.sampleGroup(s.j))} fillOpacity={0.85}
                  onMouseMove={(e) => showTip(e, `<b>${esc(ctx.proc.samples[s.j])}</b><br>${esc(ctx.sampleGroup(s.j))}`)} onMouseLeave={hideTip} />)}
              </svg>); })}
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="sPLS loadings" style={{ maxWidth: W }}>
            {niceTicks(-mx, mx).map((t) => <line key={t} className="gridline" x1={x(t)} x2={x(t)} y1={6} y2={H - 6} />)}
            {bars.map((b, i) => (
              <g key={b.kind + b.name} onClick={() => b.kind === 'taxon' && ctx.toggle(b.name)} style={{ cursor: b.kind === 'taxon' ? 'pointer' : 'default' }}>
                <text x={ml - 6} y={14 + i * rowH} textAnchor="end" fontSize={10.5} fill={b.kind === 'taxon' ? 'var(--ink)' : '#7C3AED'}>{trunc(b.name, 32)}</text>
                <rect x={Math.min(x(0), x(b.v))} width={Math.abs(x(b.v) - x(0))} y={5 + i * rowH} height={rowH - 4} fill={b.kind === 'taxon' ? TAXON_COLORS[0] : '#7C3AED'} rx={2} />
              </g>
            ))}
          </svg>
        </div>
        <p className="small muted">Taxa in black, second-table features in violet. Variables loading with the same sign co-vary along the component. sPLS output matches mixOmics::spls (validated); choose keepX/keepY by stability, not by the best-looking plot.</p>
      </Figure>
    </div>
  );
}
