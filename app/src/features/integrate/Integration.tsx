// Multi-omics integration: the microbiome (CLR of the processed table) with a second table on the same samples.
import { openTutorial } from '../data/tutorials';
import { useMemo, useState, type ReactNode } from 'react';
import { oneOf, useKept, within } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { leftOutNote } from '../../lib/core/numbers';
import { parseGrid } from '../../lib/core/parse';
import type { OmicsLayer } from '../../lib/core/types';
import { download, toTsv } from '../../lib/io/export';
import { layerFromGrid, transformLayer, type crossCorrelation, type Transform } from '../../lib/methods/integration';
import { levelWord } from '../../lib/core/process';
import { hitDirection } from '../../lib/methods/da';
import { median } from '../../lib/stats/stats';
import { idOf, useTask } from '../../workers/useTask';
import { correlationDistance, hclust, leaves } from '../../lib/stats/cluster';
import type { Distance } from '../../lib/stats/diversity';
import { fileMessage, readFile } from '../../lib/core/files';
import { Hint, About, Empty, Field, Figure, Seg, TAXON_COLORS, diverging, esc, fmtP, hideTip, lin, niceTicks, showTip, trunc, Pending, PHONE_W, phoneName, useNarrow } from '../../ui';
import { useMatrix } from '../../app/useMatrix';
import { MatrixStatus, DistancePick } from '../explore/diversityControls';
import { levelName } from '../explore/names';
import { AddFiles, FileReport, useFocusResults, moveFocus } from './AddFiles';
import LabExports from '../network/LabExports';
import LayoutPick from '../network/LayoutPick';
import NetworkView, { type VEdge, type VNode } from '../network/NetworkView';
import { LAYOUTS, type Layout } from '../network/layouts';
import FigureFields from '../network/FigureFields';

export default function Integration({ ctx }: { ctx: Ctx }) {
  const layers = ctx.dsAll.omics ?? [];
  const [wanted, setK] = useKept('integration table', 0), k = layers[wanted] ? wanted : 0;
  const [err, setErr] = useState('');
  const [note, setNote] = useState(''); // features of the last file that are not used
  const layer: OmicsLayer | undefined = layers[k];

  const upload = async (f: File) => {
    setErr(''); setNote('');
    try {
      const { layer: l, leftOut } = layerFromGrid(parseGrid(await readFile(f, 'grid')), f.name.replace(/\.(tsv|csv|txt|tab)$/i, ''), ctx.dsAll.samples);
      ctx.patchDataset({ ...ctx.dsAll, omics: [...layers, l] });
      setK(layers.length);
      if (leftOut.length) setNote(`${f.name}: ${leftOutNote(leftOut, 'they hold words or too few numbers')}`);
    } catch (e) { setErr(fileMessage(f, e)); }
  };
  const remove = (i: number) => { setErr(''); setNote(''); ctx.patchDataset({ ...ctx.dsAll, omics: layers.filter((_, j) => j !== i) }); setK(0); };

  useFocusResults(!!layer);

  return (
    <>
      <FileReport read={[]} problems={[note, err].filter(Boolean)} />
      {layer && <LayerAnalysis key={layer.name + k} ctx={ctx} layer={layer} pick={layers.length > 1 && (
        <Field label="Second table"><select value={layers.indexOf(layer)} onChange={(e) => setK(+e.target.value)}>{layers.map((l, i) => <option key={i} value={i}>{trunc(l.name, 40)}</option>)}</select></Field>
      )} />}
      <div className="card">
        <h2>{layer ? 'Tables on these samples' : 'Add a second table'}</h2>
        {layer ? (
          <div className="scroll"><table className="data">
            <thead><tr><th>Table</th><th>Features</th><th>Samples</th><th>Remove</th></tr></thead>
            <tbody>{layers.map((l, i) => <tr key={i}><td title={l.name}><b>{trunc(l.name, 60)}</b></td><td>{l.features.length}</td><td>{l.samples.length}</td><td><button type="button" className="link-btn" aria-label={`Remove ${l.name}`} onClick={(e) => { remove(i); moveFocus(e.currentTarget, layers.length > 1 ? 'td .link-btn' : 'input'); }}>Remove</button></td></tr>)}</tbody>
          </table></div>
        ) : <p className="lede">Link the microbes to metabolites, host genes, proteins, cytokines or clinical values measured on the same samples. You see which pairs go together, and whether the two tables agree overall.</p>}
        <AddFiles place="omics" title={layer ? 'Choose or drop another table' : 'Choose or drop a table'} single kind="grid" onFiles={([f]) => upload(f)}
          formats="TSV or CSV, with samples as rows or columns. Sample IDs must match the loaded data.">
          <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('multiomics', 'integration'))}>Load the 16S + metabolome example</button>
        </AddFiles>
        <About title="Formats and methods">
          <p>The second table can hold metabolites, host transcripts, proteins, cytokines or clinical chemistry, with samples as rows or columns; IDs are matched to the loaded samples. The page links it to the microbiome by global agreement (Mantel, Procrustes), every taxon–feature correlation, a bipartite network and a sparse PLS. Everything runs in your browser.</p>
        </About>
      </div>
    </>
  );
}

/** `pick`: the choice of the second table, when there is more than one */
/** Two features can have one name (two peaks of a metabolite): the second is called "name (2)", so that a network does not join them. */
function distinctNames(names: string[]): string[] {
  const taken = new Set(names), seen = new Set<string>();
  return names.map((n) => {
    let name = n;
    for (let k = 2; seen.has(name) || (name !== n && taken.has(name)); k++) name = `${n} (${k})`;
    seen.add(name);
    return name;
  });
}

function LayerAnalysis({ ctx, layer, pick }: { ctx: Ctx; layer: OmicsLayer; pick: ReactNode }) {
  const { proc } = ctx;
  // a logarithm of a negative value does not exist: such a table (z-scores, log ratios) is used as it is
  const negative = useMemo(() => layer.values.some((r) => r.some((v) => v < 0)), [layer]);
  const [wantedTransform, setTransform] = useKept<Transform>('integration transform', 'log', oneOf('log', 'clr', 'none'));
  const transform = negative ? 'none' : wantedTransform;
  const [method, setMethod] = useKept<'spearman' | 'pearson'>('integration method', 'spearman', oneOf('spearman', 'pearson'));
  const [topTaxa, setTopTaxa] = useKept('integration taxa', 30, within(10, 150));
  const [fdr, setFdr] = useKept('integration fdr', 0.05, oneOf(0.01, 0.05, 0.1, 0.2));
  const [minR, setMinR] = useKept('integration r', 0.3, within(0, 0.8));
  // shared samples, in processed order
  const shared = useMemo(() => {
    const pos = new Map(layer.samples.map((s, j) => [s, j]));
    return proc.samples.map((s, j) => ({ j, l: pos.get(s) })).filter((x): x is { j: number; l: number } => x.l !== undefined);
  }, [proc, layer]);
  const features = useMemo(() => distinctNames(layer.features), [layer]);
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

  if (shared.length < 5) return <div className="card"><h2>Too few shared samples</h2>{pick && <div className="fields">{pick}</div>}<Empty text={`Only ${shared.length} samples are in both tables (after the sample filters): at least 5 are needed. Check that the sample IDs are the same.`}><button className="btn" onClick={() => ctx.openSettings('data')}>Change the sample filters</button></Empty></div>;

  const controls = (
    <FigureFields>
      {pick}
      <Field label="Transform the second table"><select value={transform} onChange={(e) => setTransform(e.target.value as Transform)}><option value="log" disabled={negative}>log10</option><option value="clr" disabled={negative}>CLR (compositional)</option><option value="none">None, already scaled</option></select></Field>
      <Field label="Correlation"><select value={method} onChange={(e) => setMethod(e.target.value as 'spearman' | 'pearson')}><option value="spearman">Spearman</option><option value="pearson">Pearson</option></select></Field>
      <Field label={`Most abundant taxa: ${taxaIdx.length}`}><input type="range" min={10} max={Math.max(10, Math.min(150, Math.ceil(proc.taxa.length / 5) * 5))} step={5} value={topTaxa} onChange={(e) => setTopTaxa(+e.target.value)} /></Field>
      <Field label="FDR"><select value={fdr} onChange={(e) => setFdr(+e.target.value)}>{[0.01, 0.05, 0.1, 0.2].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
      <Field label={`|r| ≥ ${minR.toFixed(2)}`}><input type="range" min={0} max={0.8} step={0.05} value={minR} onChange={(e) => setMinR(+e.target.value)} /></Field>
    </FigureFields>
  );

  return (
    <>
      <div className="card">
        {negative && <p className="note info">This table has negative values, such as z-scores or log ratios, so it is used as it is: log10 and CLR need values of zero or more.</p>}
        {corrTask.data ? <CorrHeatmap ctx={ctx} pairs={pairs} hits={hits} taxon={taxon} features={features} fdr={fdr} method={method} controls={controls} />
          : <><h2>Taxon–feature correlations</h2>{controls}<Pending task={corrTask} label={`Correlating ${Xt.length} taxa with ${Yt.length} features`} /></>}
        <div className="grid3" style={{ marginTop: 18 }}>
          <div className="stat"><b>{hits.length}</b><span>associations (FDR &lt; {fdr}{minR > 0 && `, |r| ≥ ${minR.toFixed(2)}`})</span></div>
          <div className="stat"><b>{pairs.length.toLocaleString('en')}</b><span>pairs tested</span></div>
          <div className="stat"><b>{taxaIdx.length} × {layer.features.length}</b><span>taxa × features</span></div>
          <div className="stat"><b>{shared.length}</b><span>shared samples</span></div>
        </div>
        <About>
          <p>Microbiome: CLR of the processed table ({levelWord(ctx.ds, proc)} level, current filters). Second table: {transform === 'log' ? 'log10 (half-min pseudocount)' : transform === 'clr' ? 'CLR' : 'untransformed'}; missing values are skipped pair by pair. P-values as R <code>cor.test</code>{method === 'spearman' ? ' (exact = FALSE)' : ''}, Benjamini–Hochberg over all pairs.</p>
        </About>
      </div>
      <Bipartite ctx={ctx} hits={hits} taxon={taxon} features={features} layerName={layer.name} />
      <GlobalAgreement ctx={ctx} shared={shared} Yt={Yt} />
      <Spls ctx={ctx} Xt={Xt} Yt={Yt} taxon={taxon} features={features} shared={shared} />
    </>
  );
}

function GlobalAgreement({ ctx, shared, Yt }: { ctx: Ctx; shared: { j: number; l: number }[]; Yt: number[][] }) {
  const narrow = useNarrow();
  const [wanted, setDist] = useKept<Distance>('integration distance', 'Aitchison'), dist = ctx.div.distances.includes(wanted) ? wanted : 'Aitchison';
  const matrix = useMatrix(ctx.div, dist);
  const task = useTask('omicsAgreement', () => {
    const Dm = matrix.data;
    if (!Dm) return null;
    return { D1: shared.map((a) => shared.map((b) => Dm[a.j][b.j])), Yt };
  }, JSON.stringify([idOf(matrix.data), dist, idOf(shared), idOf(Yt)]));
  if (!matrix.data) return <MatrixStatus ctx={ctx} dist={dist} setDist={setDist} error={matrix.error} />;
  const res = task.data;
  if (!res) return <div className="card"><h2>Do the two tables tell the same story?</h2><Pending task={task} label="Mantel test and Procrustes (999 permutations each)" /></div>;
  const W = narrow ? PHONE_W : 520, H = narrow ? 320 : 420, mg = narrow ? 10 : 30;
  const all = [...res.pr.Xs, ...res.pr.rotated];
  const ext = Math.max(...all.flatMap((p) => [Math.abs(p[0]), Math.abs(p[1])])) * 1.1 || 1;
  const x = lin(-ext, ext, mg, W - mg), y = lin(-ext, ext, H - mg, mg);
  return (
    <div className="card">
      <div className="split">
      <Figure title="Do the two tables tell the same story?" name="procrustes"
        subtitle="Each line joins a sample's place in the microbiome (dot) to its place in the second table (ring). Short lines mean the tables agree."
        tools={<DistancePick ctx={ctx} value={dist} onChange={setDist} />}
        onCsv={() => download('procrustes.tsv', toTsv(['sample', 'group', 'micro_1', 'micro_2', 'omics_1', 'omics_2'], shared.map((s, k) => [ctx.proc.samples[s.j], ctx.sampleGroup(s.j), res.pr.Xs[k][0], res.pr.Xs[k][1], res.pr.rotated[k][0], res.pr.rotated[k][1]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Procrustes superimposition" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: 600 }}>
          <line className="gridline" x1={x(0)} x2={x(0)} y1={mg} y2={H - mg} /><line className="gridline" x1={mg} x2={W - mg} y1={y(0)} y2={y(0)} />
          {shared.map((s, k) => {
            const col = ctx.groupColor(ctx.sampleGroup(s.j));
            const [a, b] = [res.pr.Xs[k], res.pr.rotated[k]];
            return <g key={k} onMouseMove={(e) => showTip(e, `<b>${esc(ctx.proc.samples[s.j])}</b><br>${esc(levelName(ctx.sampleGroup(s.j)))}`)} onMouseLeave={hideTip}>
              <line x1={x(a[0])} y1={y(a[1])} x2={x(b[0])} y2={y(b[1])} stroke={col} strokeOpacity={0.6} />
              <circle cx={x(a[0])} cy={y(a[1])} r={4} fill={col} /><circle cx={x(b[0])} cy={y(b[1])} r={2} fill="var(--panel)" stroke={col} />
            </g>;
          })}
        </svg>
        <div className="legend">{ctx.levels.map((l) => <span key={l}><i style={{ background: ctx.groupColor(l) }} />{levelName(l)}</span>)}</div>
      </Figure>
        <div>
          <div className="stat"><b>r = {res.m.r.toFixed(3)}</b><span>Mantel (Spearman), p = {fmtP(res.m.p)}</span></div>
          <div className="stat" style={{ marginTop: 14 }}><b>r = {res.pr.r.toFixed(3)}</b><span>Procrustes (PROTEST, 3 axes), p = {fmtP(res.pr.p)}</span></div>
        </div>
      </div>
      <About><p>Mantel (Spearman) compares the microbiome {dist} distances with the Euclidean distances of the scaled second table. Procrustes rotates the second table onto the microbiome; 999 permutations each.</p></About>
    </div>
  );
}

function CorrHeatmap({ ctx, pairs, hits, taxon, features, fdr, method, controls }: { ctx: Ctx; pairs: ReturnType<typeof crossCorrelation>; hits: ReturnType<typeof crossCorrelation>; taxon: (i: number) => string; features: string[]; fdr: number; method: string; controls: ReactNode }) {
  const narrow = useNarrow();
  const allT = [...new Set(hits.map((h) => h.taxon))], allF = [...new Set(hits.map((h) => h.feature))], rowsT = allT.slice(0, 30), colsF = allF.slice(0, 30);
  const R = useMemo(() => { const m = new Map(pairs.map((p) => [`${p.taxon},${p.feature}`, p])); return m; }, [pairs]);
  const order = useMemo(() => {
    if (rowsT.length < 2 || colsF.length < 2) return { r: rowsT, c: colsF };
    const M = rowsT.map((t) => colsF.map((f) => R.get(`${t},${f}`)?.r ?? 0));
    const rt = leaves(hclust(correlationDistance(M), rowsT.map(String), 'average')).map((l) => rowsT[l.index!]);
    const Mt = colsF.map((_, c) => M.map((r) => r[c]));
    const ct = leaves(hclust(correlationDistance(Mt), colsF.map(String), 'average')).map((l) => colsF[l.index!]);
    return { r: rt, c: ct };
  }, [rowsT.join(), colsF.join(), R]);
  if (!rowsT.length) return <><h2>Taxon–feature correlations</h2>{controls}<Empty text={`No pair passes FDR < ${fdr} and the |r| threshold. Relax them, or include more taxa.`} /></>;
  const cell = 22, ml = narrow ? 118 : 220, mt = 150;
  const W = ml + order.c.length * cell + 90, H = mt + order.r.length * cell + 10;
  return (
      <Figure title="Taxon–feature correlations" name="omics_correlation_heatmap"
        subtitle={<>{method === 'spearman' ? 'Spearman' : 'Pearson'} r for taxa and features with at least one association; a dot marks FDR &lt; {fdr}.{(allT.length > 30 || allF.length > 30) && ` Drawn are the ${rowsT.length} of ${allT.length} taxa and ${colsF.length} of ${allF.length} features with the lowest p; the table has every pair.`} <Hint>Similar rows and columns stand together; click a row to select the taxon.</Hint></>}
        tools={controls}
        onCsv={() => download('omics_correlations.tsv', toTsv(['taxon', 'feature', 'r', 'p', 'q', 'n'], [...pairs].sort((a, b) => a.p - b.p).map((p) => [taxon(p.taxon), features[p.feature], p.r, p.p, p.q, p.n])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Correlation heatmap" className={W > 1100 ? 'fixed' : ''} width={W > 1100 ? W : undefined} style={{ maxWidth: W * 1.1 }}>
          {order.c.map((f, c) => <text key={f} transform={`translate(${ml + c * cell + cell / 2},${mt - 6}) rotate(-55)`} fontSize={11}>{trunc(features[f], 26)}</text>)}
          {order.r.map((t, r) => (
            <g key={t} onClick={() => ctx.toggle(taxon(t))} style={{ cursor: 'pointer' }}>
              <text x={ml - 6} y={mt + r * cell + cell * 0.7} textAnchor="end" fontSize={11.5} fontWeight={ctx.selected.has(taxon(t)) ? 700 : 400}>{narrow ? phoneName(taxon(t)) : trunc(taxon(t), 30)}</text>
              {order.c.map((f, c) => { const p = R.get(`${t},${f}`); const v = p?.r ?? 0; return <g key={f}>
                <rect x={ml + c * cell} y={mt + r * cell} width={cell - 1} height={cell - 1} fill={Number.isFinite(v) ? diverging(v) : 'var(--panel-2)'}
                  onMouseMove={(e) => showTip(e, `<b>${esc(taxon(t))}</b> × <b>${esc(features[f])}</b><br>r = ${Number.isFinite(v) ? v.toFixed(2) : '–'}, q ${fmtP(p?.q ?? NaN)}, n ${p?.n}`)} onMouseLeave={hideTip} />
                {p && p.q < fdr && <circle cx={ml + c * cell + cell / 2 - 0.5} cy={mt + r * cell + cell / 2 - 0.5} r={2} fill="#14211F" pointerEvents="none" />}
              </g>; })}
            </g>
          ))}
        </svg>
        <div className="legend"><span><i style={{ background: diverging(-1) }} />r = −1</span><span><i style={{ background: diverging(0) }} />0</span><span><i style={{ background: diverging(1) }} />+1</span></div>
      </Figure>
  );
}

function Bipartite({ ctx, hits, taxon, features, layerName }: { ctx: Ctx; hits: ReturnType<typeof crossCorrelation>; taxon: (i: number) => string; features: string[]; layerName: string }) {
  const [layout, setLayout] = useKept<Layout>('integration layout', 'fcose', (v) => LAYOUTS.some((l) => l.value === v));
  const top = useMemo(() => hits.slice(0, 300), [hits]);
  const view = useMemo(() => {
    const call = new Map(ctx.da?.map((r) => [r.taxon, hitDirection(r, ctx.methods, ctx.st.alpha)]) ?? []);
    const tset = [...new Set(top.map((h) => h.taxon))], fset = [...new Set(top.map((h) => h.feature))];
    const deg = new Map<string, number>();
    top.forEach((h) => { deg.set('t' + h.taxon, (deg.get('t' + h.taxon) ?? 0) + 1); deg.set('f' + h.feature, (deg.get('f' + h.feature) ?? 0) + 1); });
    const nodes: VNode[] = [
      ...tset.map((t) => { const c = call.get(taxon(t)); return { id: taxon(t), label: taxon(t), size: 4 + Math.sqrt(deg.get('t' + t)!) * 2.2, group: 'taxa', color: c === 'up' ? ctx.groupColor(ctx.st.groupB) : c === 'down' ? ctx.groupColor(ctx.st.groupA) : 'var(--muted)', tip: `<b>${esc(taxon(t))}</b><br>${deg.get('t' + t)} associations` }; }),
      ...fset.map((f) => ({ id: 'omic:' + features[f], label: features[f], size: 4 + Math.sqrt(deg.get('f' + f)!) * 2.2, group: 'omics', shape: 'square' as const, color: '#7C3AED', tip: `<b>${esc(features[f])}</b><br>${deg.get('f' + f)} associations` })),
    ];
    const edges: VEdge[] = top.map((h) => ({ source: taxon(h.taxon), target: 'omic:' + features[h.feature], color: h.r > 0 ? '#0EA5E9' : '#E11D48', dash: h.r < 0, width: 0.6 + Math.abs(h.r) * 3, tip: `${esc(taxon(h.taxon))} and ${esc(features[h.feature])}<br>r = ${h.r.toFixed(2)}, q ${fmtP(h.q)}` }));
    return { nodes, edges };
  }, [top, ctx.da, ctx.methods, ctx.st.alpha, ctx.palette]);
  const lab = useMemo(() => ({
    edges: top.map((h) => ({ source: taxon(h.taxon), target: features[h.feature], weight: Math.abs(h.r), sourceLayer: 'Microbiome', targetLayer: layerName })),
    groups: Object.fromEntries([...new Set(top.map((h) => h.feature))].map((f) => [features[f], top.filter((h) => h.feature === f).map((h) => taxon(h.taxon))])),
  }), [top, layerName]);
  if (!top.length) return null;
  return (
    <div className="card">
      <Figure title="Taxon–feature network" name="omics_network"
        subtitle={<>Circles = taxa (coloured by the group they are higher in), violet squares = {layerName} features; blue = positive, dashed red = negative correlation. {hits.length > 300 ? `Strongest 300 of ${hits.length} associations shown.` : ''}</>}
        tools={<LayoutPick value={layout} onChange={setLayout} />}>
        <NetworkView nodes={view.nodes} edges={view.edges} layout={layout} labels="hubs" selected={ctx.selected} onNodeClick={(id) => !id.startsWith('omic:') && ctx.toggle(id)} title="Taxon–feature network" />
        <div className="legend">
          {[ctx.st.groupB, ctx.st.groupA].filter(Boolean).map((g) => <span key={g}><i style={{ background: ctx.groupColor(g), borderRadius: '50%' }} />higher in {g}</span>)}
          <span><i style={{ background: 'var(--muted)', borderRadius: '50%' }} />no difference found</span>
          <span><i style={{ background: '#7C3AED' }} />{layerName}</span>
        </div>
      </Figure>
      <LabExports name="madame_multiomics" edges={lab.edges} layered groupings={{ features: lab.groups }} note={`Arena3D: microbiome and ${layerName} as two layers joined by the associations (weight = |r|). NORMA: one group per feature (its correlated taxa).`} />
    </div>
  );
}

const KEEP_X = [5, 10, 15, 20, 30], KEEP_Y = [3, 5, 8, 10, 15, 20];
function Spls({ ctx, Xt, Yt, taxon, features, shared }: { ctx: Ctx; Xt: number[][]; Yt: number[][]; taxon: (i: number) => string; features: string[]; shared: { j: number; l: number }[] }) {
  const narrow = useNarrow();
  const [keepX, setKeepX] = useKept('integration spls taxa', 10, (v) => KEEP_X.includes(v));
  const [keepY, setKeepY] = useKept('integration spls features', 8, (v) => KEEP_Y.includes(v));
  const [comp, setComp] = useKept<'1' | '2'>('view integration component', '1', (v) => ['1', '2'].includes(v));
  const task = useTask('spls', () => {
    const X = Xt[0].map((_, s) => Xt.map((r) => r[s]));
    // missing values in the second table → feature median
    const Yfill = Yt.map((r) => { const v = r.filter(Number.isFinite); const med = v.length ? median(v) : 0; return r.map((x) => (Number.isFinite(x) ? x : med)); });
    const Y = Yfill[0].map((_, s) => Yfill.map((r) => r[s]));
    return { X, Y, ncomp: 2, keepX: [Math.min(keepX, Xt.length), Math.min(keepX, Xt.length)], keepY: [Math.min(keepY, Yt.length), Math.min(keepY, Yt.length)] };
  }, JSON.stringify([idOf(Xt), idOf(Yt), keepX, keepY]));
  const res = task.data;
  if (!res) return <div className="card"><h2>Taxa and features that vary together</h2><Pending task={task} label="Fitting sparse PLS" /></div>;
  const h = +comp - 1;
  const corr = (a: number[], b: number[]) => { const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n; let sab = 0, saa = 0, sbb = 0; a.forEach((v, i) => { sab += (v - ma) * (b[i] - mb); saa += (v - ma) ** 2; sbb += (b[i] - mb) ** 2; }); return sab / Math.sqrt(saa * sbb); };
  const rText = (r: number) => (Number.isFinite(r) ? r.toFixed(2) : '–');
  const lx = res.loadingsX[h].map((v, i) => ({ name: taxon(i), v, kind: 'taxon' })).filter((x) => x.v !== 0);
  const ly = res.loadingsY[h].map((v, i) => ({ name: features[i], v, kind: 'feature' })).filter((x) => x.v !== 0);
  const bars = [...lx, ...ly].sort((a, b) => b.v - a.v);
  const W = narrow ? PHONE_W : 560, rowH = 18, ml = narrow ? 118 : 230, H = 36 + bars.length * rowH;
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
      <Figure title="Taxa and features that vary together" name="spls"
        subtitle={<>Sparse PLS picks the {Math.min(keepX, Xt.length)} taxa and {Math.min(keepY, Yt.length)} features that best follow each other (bars, component {comp}). The two tables correlate with r = {rText(corr(res.variatesX[0], res.variatesY[0]))} on component 1 and {rText(corr(res.variatesX[1], res.variatesY[1]))} on component 2.</>}
        tools={<>
          <Seg value={comp} options={[{ value: '1', label: 'Component 1' }, { value: '2', label: 'Component 2' }]} onChange={setComp} />
          <select className="input" value={keepX} onChange={(e) => setKeepX(+e.target.value)} aria-label="Taxa kept">{KEEP_X.map((v) => <option key={v} value={v}>Keep {v} taxa</option>)}</select>
          <select className="input" value={keepY} onChange={(e) => setKeepY(+e.target.value)} aria-label="Features kept">{KEEP_Y.map((v) => <option key={v} value={v}>Keep {v} features</option>)}</select>
        </>}
        onCsv={() => download('spls_loadings.tsv', toTsv(['block', 'variable', 'comp1', 'comp2'], [...res.loadingsX[0].map((v, i) => ['microbiome', taxon(i), v, res.loadingsX[1][i]]), ...res.loadingsY[0].map((v, i) => ['second table', features[i], v, res.loadingsY[1][i]])].filter((r) => r[2] !== 0 || r[3] !== 0)))}>
        <div className="grid2">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="sPLS loadings" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
            {niceTicks(-mx, mx, 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={6} y2={H - 26} /><text x={x(t)} y={H - 10} textAnchor="middle">{t}</text></g>)}
            {bars.map((b, i) => (
              <g key={b.kind + b.name} onClick={() => b.kind === 'taxon' && ctx.toggle(b.name)} style={{ cursor: b.kind === 'taxon' ? 'pointer' : 'default' }}>
                <text x={ml - 6} y={14 + i * rowH} textAnchor="end" fontSize={11.5} fill="var(--ink)" {...(narrow && { onMouseMove: (e: React.MouseEvent) => showTip(e, `<b>${esc(b.name)}</b>`), onMouseLeave: hideTip })}>{narrow ? phoneName(b.name) : trunc(b.name, 32)}</text>
                <rect x={Math.min(x(0), x(b.v))} width={Math.abs(x(b.v) - x(0))} y={5 + i * rowH} height={rowH - 4} fill={b.kind === 'taxon' ? TAXON_COLORS[0] : '#7C3AED'} rx={2} />
              </g>
            ))}
          </svg>
          <div>
            {panels.map((p) => { const { S, px, py } = sc(p.v[0], p.v[1]); return (
              <svg key={p.title} viewBox={`0 0 ${S} ${S}`} style={{ maxWidth: 320, minWidth: 0 }} role="img" aria-label={p.title}>
                <text x={S / 2} y={S - 4} textAnchor="middle" fontSize={11.5}>{p.title} (1 vs 2)</text>
                <line className="gridline" x1={px(0)} x2={px(0)} y1={10} y2={S - 26} /><line className="gridline" x1={26} x2={S - 10} y1={py(0)} y2={py(0)} />
                {shared.map((s, k) => <circle key={k} cx={px(p.v[0][k])} cy={py(p.v[1][k])} r={3.2} fill={ctx.groupColor(ctx.sampleGroup(s.j))} fillOpacity={0.85}
                  onMouseMove={(e) => showTip(e, `<b>${esc(ctx.proc.samples[s.j])}</b><br>${esc(levelName(ctx.sampleGroup(s.j)))}`)} onMouseLeave={hideTip} />)}
              </svg>); })}
            <div className="legend">{[...new Set(shared.map((s) => ctx.sampleGroup(s.j)))].map((g) => <span key={g}><i style={{ background: ctx.groupColor(g) }} />{levelName(g)}</span>)}</div>
          </div>
        </div>
      </Figure>
      <p className="small muted">Teal bars are taxa, violet bars features of the second table. <Hint>Bars on the same side vary together. Choose how many to keep by stability, not by the best-looking plot.</Hint></p>
      <About><p>mixOmics-style sPLS in canonical mode (both tables centred and scaled; canonical deflation). Bars are loadings: variables loading with the same sign co-vary along the component. sPLS output matches mixOmics::spls (validated); choose keepX/keepY by stability, not by the best-looking plot.</p></About>
    </div>
  );
}
