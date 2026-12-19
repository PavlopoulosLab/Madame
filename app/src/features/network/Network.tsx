import { useMemo, useState } from 'react';
import { idOf, useTask } from '../../workers/useTask';
import type { Ctx } from '../../app/context';
import { ASSOC_LABEL, NO_TEST, cooccurrence, cytoscapeJson, differentialAssociations, edgeListTsv, graphml, type Assoc, type Net } from '../../lib/methods/network';
import { twoLayerEdges, type XEdge } from '../../lib/io/networkExport';
import { Stability } from '../review/Explorers';
import LabExports from './LabExports';
import { CYTOSCAPE_LOGO } from '../../lib/io/sendTo';
import LayoutPick from './LayoutPick';
import { download, toTsv } from '../../lib/io/export';
import NetworkView, { useLayout, type Layout, type Pos, type VEdge, type VNode } from './NetworkView';
import { Field, Figure, Seg, TaskProgress, ToolLogo, TAXON_COLORS, esc, fmtP, fmtPct, trunc } from '../../ui';

type ColorBy = 'phylum' | 'module' | 'call';
type Scope = 'all' | 'A' | 'B' | 'compare';

const EMPTY_NET: Net = { nodes: [], edges: [], nSamples: 0, tested: 0, pairs: [], keep: [] };

export default function Network({ ctx }: { ctx: Ctx }) {
  const { proc, st, da, selected } = ctx;
  const [chosen, setMethod] = useState<Assoc>('clr-pearson');
  const method=proc.isRelative && chosen==='sparcc' ? 'clr-pearson' : chosen;
  const [minAbs, setMinAbs] = useState(0.5);
  const [alpha, setAlpha] = useState(0.05);
  const [minPrev, setMinPrev] = useState(0.3);
  const [requestedScope, setScope] = useState<Scope>('all');
  const scope=requestedScope==='compare' && Math.min(ctx.idxA.length,ctx.idxB.length)<4 ? 'all' : requestedScope;
  const [layout, setLayout] = useState<Layout>('force');
  const [colorBy, setColorBy] = useState<ColorBy>('module');
  const [sizeBy, setSizeBy] = useState<'abundance' | 'degree'>('abundance');
  const [labels, setLabels] = useState<'hubs' | 'all' | 'none'>('hubs');
  const [hideIsolated, setHideIsolated] = useState(true);
  const [positions, setPositions] = useState<Pos | undefined>();

  const all = proc.samples.map((_, j) => j);
  const sampleSet = scope === 'all' ? all : scope === 'A' ? ctx.idxA : ctx.idxB;
  const sets = scope === 'compare' ? [ctx.idxA, ctx.idxB] : [sampleSet];
  const baseKey = JSON.stringify([idOf(proc), scope, minPrev, method, sets.map((x) => x.length), ctx.idxA, ctx.idxB]);
  // SparCC permutation p-values: computed on demand (worker) for the current single network
  const permTask = useTask('sparccPermutation', () => {
    // the taxa SparCC uses: present in ≥ minPrev of these samples (as in cooccurrence)
    const keep = proc.taxa.map((_, i) => i).filter((i) => sampleSet.filter((j) => proc.counts[i][j] > 0).length / Math.max(1, sampleSet.length) >= minPrev);
    return keep.length > 2 ? { counts: keep.map((i) => sampleSet.map((j) => proc.counts[i][j])), perms: 100 } : null;
  }, baseKey, { auto: false });
  const usePerm = method === 'sparcc' && scope !== 'compare' ? permTask.data : null;
  const opts = { method, minAbs, alpha, minPrev, perm: usePerm };
  const netTask = useTask('networks', () => ({ proc, sets, opts, cacheKey: baseKey }), JSON.stringify([baseKey, minAbs, alpha, idOf(usePerm)]));
  const nets = netTask.data;
  const netAll: Net = nets ? nets[nets.length - 1] : EMPTY_NET;
  const netA = scope === 'compare' && nets ? nets[0] : null;
  const netB = scope === 'compare' && nets ? nets[1] : null;
  const permProgress = permTask.busy ? permTask.progress : null;
  const runPerm = permTask.run;

  const call = useMemo(() => new Map(da?.map((r) => [r.taxon, r.call]) ?? []), [da]);
  const phyla = useMemo(() => [...new Set(proc.lineage.map((l) => l[1] ?? ''))], [proc]);

  const toView = (net: Net, keepIds?: Set<string>): { nodes: VNode[]; edges: VEdge[] } => {
    const nodes = net.nodes.filter((n) => (keepIds ? keepIds.has(n.id) : !hideIsolated || n.degree > 0));
    const maxDeg = Math.max(1, ...nodes.map((n) => n.degree));
    return {
      nodes: nodes.map((n) => {
        const c = call.get(n.id);
        const color = colorBy === 'phylum' ? TAXON_COLORS[phyla.indexOf(n.phylum) % TAXON_COLORS.length]
          : colorBy === 'module' ? (n.module >= 0 ? TAXON_COLORS[n.module % TAXON_COLORS.length] : '#CBD5E1')
            : c === 'up' ? ctx.groupColor(st.groupB) : c === 'down' ? ctx.groupColor(st.groupA) : '#CBD5E1';
        const size = sizeBy === 'abundance' ? 4 + Math.sqrt(n.abundance) * 40 : 4 + (n.degree / maxDeg) * 14;
        return {
          id: n.id, label: n.label, color, size, group: colorBy === 'module' ? String(n.module).padStart(3, '0') : n.phylum,
          ring: colorBy !== 'call' && c && c !== 'ns' ? ctx.groupColor(c === 'up' ? st.groupB : st.groupA) : undefined,
          tip: `<b>${esc(n.label)}</b><br>${esc(n.phylum)} · module ${n.module >= 0 ? n.module + 1 : '–'}<br>degree ${n.degree} · mean ${fmtPct(n.abundance)}${c && c !== 'ns' ? `<br>${c === 'up' ? '↑' : '↓'} in ${esc(st.groupB)}` : ''}`,
        };
      }),
      edges: net.edges.filter((e) => nodes.some((n) => n.id === e.source) && nodes.some((n) => n.id === e.target)).map((e) => ({
        source: e.source, target: e.target, color: e.weight > 0 ? '#0EA5E9' : '#E11D48', dash: e.weight < 0, width: 0.6 + Math.abs(e.weight) * 3,
        tip: `<b>${esc(e.source)}</b> — <b>${esc(e.target)}</b><br>${ASSOC_LABEL[method]} = ${e.weight.toFixed(2)}${NO_TEST.includes(method) && !usePerm ? '' : ` · q ${fmtP(e.q)}`}`,
      })),
    };
  };

  const main = useMemo(() => toView(netAll), [netAll, colorBy, sizeBy, hideIsolated, da, ctx.palette, method]);
  // compare mode: same nodes and one shared layout, so the two networks can be read side by side
  const cmp = useMemo(() => {
    if (!netA || !netB) return null;
    const ids = new Set([...netA.nodes, ...netB.nodes].filter((n) => !hideIsolated || n.degree > 0).map((n) => n.id));
    const a = toView(netA, ids), b = toView(netB, ids);
    const union = { nodes: a.nodes, edges: [...a.edges, ...b.edges] };
    const key = (e: { source: string; target: string }) => [e.source, e.target].sort().join('␟');
    const ea = new Set(netA.edges.map(key)), eb = new Set(netB.edges.map(key));
    return { a, b, union, shared: [...ea].filter((k) => eb.has(k)).length, onlyA: [...ea].filter((k) => !eb.has(k)).length, onlyB: [...eb].filter((k) => !ea.has(k)).length };
  }, [netA, netB, colorBy, sizeBy, hideIsolated, da, ctx.palette]);
  const noUnion = useMemo(() => ({ nodes: [] as VNode[], edges: [] as VEdge[] }), []);
  const cmpLayout = useLayout(cmp?.union.nodes ?? noUnion.nodes, cmp?.union.edges ?? noUnion.edges, layout);
  const diff = useMemo(() => (netA && netB ? differentialAssociations(netA, netB, minAbs) : null), [netA, netB, minAbs]);

  const toX = (net: Net): XEdge[] => net.edges.map((e) => ({ source: e.source, target: e.target, weight: Math.abs(e.weight) }));
  const labEdges = scope === 'compare' && netA && netB ? twoLayerEdges(toX(netA), toX(netB), st.groupA, st.groupB) : toX(netAll);
  const groupings = useMemo(() => {
    const by = (f: (n: Net['nodes'][number]) => string | null) => { const g: Record<string, string[]> = {}; netAll.nodes.forEach((n) => { if (!n.degree) return; const k = f(n); if (k) (g[k] ??= []).push(n.id); }); return g; };
    return { modules: by((n) => (n.module >= 0 ? `Module ${n.module + 1}` : null)), phyla: by((n) => n.phylum || 'Unassigned') };
  }, [netAll]);

  const stats = (net: Net) => {
    const n = net.nodes.filter((x) => x.degree > 0).length;
    const pos = net.edges.filter((e) => e.weight > 0).length;
    const mods = new Set(net.nodes.filter((x) => x.module >= 0).map((x) => x.module)).size;
    return { n, e: net.edges.length, pos, neg: net.edges.length - pos, density: n > 1 ? (2 * net.edges.length) / (n * (n - 1)) : 0, mods };
  };
  const s = stats(netAll);
  const hubSource = scope === 'compare' && netA && netB
    ? { ...netA, nodes: netA.nodes.map((n) => { const b = netB.nodes.find((x) => x.id === n.id); return { ...n, degree: n.degree + (b?.degree ?? 0) }; }) }
    : netAll;
  const hubs = [...hubSource.nodes].sort((a, b) => b.degree - a.degree).filter((n) => n.degree > 0).slice(0, 12);
  const scopeLabel = scope === 'all' ? 'all samples' : scope === 'A' ? st.groupA : scope === 'B' ? st.groupB : `${st.groupA} vs ${st.groupB}`;

  return (
    <>
      <div className="card">
        <h2>Co-occurrence network</h2>
        {proc.isRelative && <p className="note">Relative input. Prevalence uses observed proportions. The CLR offset is half the smallest positive proportion in each network. SparCC needs original counts.</p>}
        <p className="lede">Taxa linked by compositionally aware associations (SparCC, correlations on CLR-transformed abundances, or proportionality ρ), FDR-controlled where a test exists. Modules are found by label propagation on positive edges. Hubs are the most connected taxa. Treat networks as hypotheses: correlation is not interaction.</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Field label="Association"><select aria-label="Association method" value={method} onChange={(e) => setMethod(e.target.value as Assoc)}>{(Object.keys(ASSOC_LABEL) as Assoc[]).map((k) => <option key={k} value={k} disabled={proc.isRelative && k==='sparcc'}>{ASSOC_LABEL[k]}</option>)}</select></Field>
          <Field label={`|association| ≥ ${minAbs.toFixed(2)}`}><input type="range" min={0.2} max={0.9} step={0.05} value={minAbs} onChange={(e) => setMinAbs(+e.target.value)} /></Field>
          <Field label="Edge FDR" hint={method === 'sparcc' && !usePerm ? 'SparCC: run the permutation test below to filter by FDR' : undefined}><select value={alpha} disabled={NO_TEST.includes(method) && !usePerm} onChange={(e) => setAlpha(+e.target.value)}>{[0.001, 0.01, 0.05, 0.1].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
          <Field label={`Taxa in ≥ ${Math.round(minPrev * 100)}% of samples`}><input type="range" min={0.1} max={0.9} step={0.05} value={minPrev} onChange={(e) => setMinPrev(+e.target.value)} /></Field>
          <Field label="Samples">
            <select value={scope} onChange={(e) => { setScope(e.target.value as Scope); }}>
              <option value="all">All samples</option><option value="A">{st.groupA} only</option><option value="B">{st.groupB} only</option><option value="compare" disabled={Math.min(ctx.idxA.length,ctx.idxB.length)<4}>{st.groupA} vs {st.groupB} (side by side)</option>
            </select>
          </Field>
        </div>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', marginTop: 4 }}>
          <div className="stat"><b>{s.n}</b><span>connected taxa</span></div>
          <div className="stat"><b>{s.e}</b><span>edges ({s.pos}+ / {s.neg}−)</span></div>
          <div className="stat"><b>{s.density.toFixed(3)}</b><span>density</span></div>
          <div className="stat"><b>{s.mods}</b><span>modules</span></div>
          <div className="stat"><b>{netAll.nSamples}</b><span>samples ({scopeLabel})</span></div>
        </div>
        {method === 'sparcc' && scope !== 'compare' && (
          <div className="row small" style={{ marginTop: 8, alignItems: 'center' }}>
            {permProgress !== null
              ? <TaskProgress label="Shuffling taxa across samples (100 SparCC runs)" progress={permProgress} onCancel={permTask.cancel} compact />
              : usePerm
                ? <span className="pill">Edges filtered by permutation FDR &lt; {alpha} (100 shuffles, pooled null, BH)</span>
                : <><button className="btn small" onClick={runPerm}>Permutation p-values (100 shuffles)</button><span className="muted">SparCC has no closed-form test: edges currently pass on |r| alone.</span></>}
          </div>
        )}
        {!netTask.busy && nets && s.e < 5 && <div className="note">Very few edges pass. {scope !== 'all' ? 'Within-group networks have fewer samples (and lose the disease-driven correlations), so ' : ''}Try a lower |association| or a higher FDR.</div>}
        {netAll.nSamples < 10 && <div className="note">Fewer than 10 samples: correlation networks are unreliable at this size.</div>}
      </div>

      {scope !== 'compare' && !usePerm
        ? <Stability ctx={ctx} samples={sampleSet} options={{method,minAbs,minPrev,alpha}} />
        : <p className="note">For bootstrap stability choose a single network without permutation filtering.</p>}
      <div className="card">
        <Figure title={scope === 'compare' ? `Networks: ${st.groupA} vs ${st.groupB}` : `Network (${scopeLabel})`} name={`network_${scope}`}
          subtitle={<>Blue solid = positive association, coral dashed = negative; edge width = strength. {colorBy === 'module' ? 'Colour = module.' : colorBy === 'phylum' ? 'Colour = phylum.' : `Colour = differential call (${st.groupB} vs ${st.groupA}).`} {colorBy !== 'call' && 'A coloured ring marks a consensus differential taxon.'} Click a node to select it everywhere.</>}
          tools={<>
            <LayoutPick value={layout} onChange={setLayout} />
            <select className="input" style={{ width: 'auto' }} value={colorBy} onChange={(e) => setColorBy(e.target.value as ColorBy)} aria-label="Colour by">
              <option value="module">Colour: module</option><option value="phylum">Colour: phylum</option><option value="call">Colour: differential</option>
            </select>
            <select className="input" style={{ width: 'auto' }} value={sizeBy} onChange={(e) => setSizeBy(e.target.value as 'abundance' | 'degree')} aria-label="Size by">
              <option value="abundance">Size: abundance</option><option value="degree">Size: degree</option>
            </select>
            <Seg value={labels} options={[{ value: 'hubs', label: 'Hub labels' }, { value: 'all', label: 'All' }, { value: 'none', label: 'None' }]} onChange={setLabels} />
            <label className="small"><input type="checkbox" checked={hideIsolated} onChange={(e) => setHideIsolated(e.target.checked)} /> hide unconnected</label>
          </>}
          onCsv={() => download('network_nodes.tsv', toTsv(['taxon', 'phylum', 'mean_rel_abundance', 'degree', 'module', 'differential_call'], netAll.nodes.map((n) => [n.id, n.phylum, n.abundance, n.degree, n.module + 1, call.get(n.id) ?? ''])))}>
          {netTask.busy ? <TaskProgress label={method === 'sparcc' ? 'Estimating SparCC correlations' : 'Building the network'} progress={netTask.progress} onCancel={netTask.cancel} /> : netTask.error ? <div className="note">{netTask.error}</div> : scope === 'compare' && cmp ? (
            <>
              <div className="row small" style={{ marginBottom: 6 }}>
                <span className="pill">{cmp.shared} shared edges</span>
                <span className="pill" style={{ color: ctx.groupColor(st.groupA) }}>{cmp.onlyA} only in {st.groupA}</span>
                <span className="pill" style={{ color: ctx.groupColor(st.groupB) }}>{cmp.onlyB} only in {st.groupB}</span>
              </div>
              <div className="grid2">
                <div><h3 style={{ marginTop: 0, color: ctx.groupColor(st.groupA) }}>{st.groupA} (n={ctx.idxA.length})</h3><NetworkView nodes={cmp.a.nodes} edges={cmp.a.edges} layout={layout} positions={cmpLayout.pos ?? undefined} labels={labels} selected={selected} onNodeClick={ctx.toggle} title={`Network ${st.groupA}`} /></div>
                <div><h3 style={{ marginTop: 0, color: ctx.groupColor(st.groupB) }}>{st.groupB} (n={ctx.idxB.length})</h3><NetworkView nodes={cmp.b.nodes} edges={cmp.b.edges} layout={layout} positions={cmpLayout.pos ?? undefined} labels={labels} selected={selected} onNodeClick={ctx.toggle} title={`Network ${st.groupB}`} /></div>
              </div>
            </>
          ) : main.nodes.length === 0 ? <p className="muted">No edges pass these thresholds. Lower |association|, raise the FDR, or lower the prevalence filter.</p> : (
            <NetworkView nodes={main.nodes} edges={main.edges} layout={layout} labels={labels} selected={selected} onNodeClick={ctx.toggle} onPositions={setPositions} />
          )}
        </Figure>
      </div>

      {scope === 'compare' && diff && (
        <div className="card">
          <Figure title={`Differential associations: ${st.groupB} vs ${st.groupA}`} name="differential_associations"
            subtitle={<>Fisher z test of equal association in the two groups over {diff.pairs.length.toLocaleString()} taxon pairs tested in both, BH-adjusted ({method === 'clr-pearson' ? 'exact for Pearson' : 'approximate for this association measure: read it as a ranking'}). Edge overlap (Jaccard) {diff.edgeJaccard.toFixed(2)}; module agreement (adjusted Rand) {Number.isFinite(diff.moduleARI) ? diff.moduleARI.toFixed(2) : '–'}.</>}
            onCsv={() => download('differential_associations.tsv', toTsv(['taxon_1', 'taxon_2', `assoc_${st.groupA}`, `assoc_${st.groupB}`, 'delta', 'z', 'p', 'q', 'change'], diff.pairs.map((d) => [d.a, d.b, d.wA, d.wB, d.delta, d.z, d.p, d.q, d.kind])))}>
            <div className="scroll" style={{ maxHeight: 420 }}><table className="data">
              <thead><tr><th>Taxon pair</th><th>{trunc(st.groupA, 12)}</th><th>{trunc(st.groupB, 12)}</th><th>Δ</th><th>q</th><th>change</th></tr></thead>
              <tbody>{diff.pairs.slice(0, 40).map((d) => (
                <tr key={d.a + d.b} className={selected.has(d.a) || selected.has(d.b) ? 'sel' : ''} style={{ cursor: 'pointer' }} onClick={() => { ctx.toggle(d.a); ctx.toggle(d.b); }}>
                  <td><b>{trunc(d.a, 24)}</b> — <b>{trunc(d.b, 24)}</b></td><td>{d.wA.toFixed(2)}</td><td>{d.wB.toFixed(2)}</td>
                  <td style={{ color: d.delta > 0 ? '#0EA5E9' : '#E11D48' }}>{d.delta > 0 ? '+' : ''}{d.delta.toFixed(2)}</td><td>{fmtP(d.q)}</td><td>{d.kind}</td>
                </tr>))}</tbody>
            </table></div>
          </Figure>
        </div>
      )}

      <div className="grid2">
        <div className="card">
          <h2>Hubs</h2>
          <p className="lede">Most connected taxa ({scopeLabel}).</p>
          <div className="scroll"><table className="data">
            <thead><tr><th>Taxon</th><th>degree</th><th>module</th><th>mean</th><th>call</th></tr></thead>
            <tbody>{hubs.map((n) => {
              const c = call.get(n.id);
              return <tr key={n.id} className={selected.has(n.id) ? 'sel' : ''} onClick={() => ctx.toggle(n.id)} style={{ cursor: 'pointer' }}>
                <td><b>{trunc(n.id, 30)}</b></td><td>{n.degree}</td><td>{n.module >= 0 ? <span style={{ color: TAXON_COLORS[n.module % TAXON_COLORS.length] }}>● {n.module + 1}</span> : '–'}</td><td>{fmtPct(n.abundance)}</td>
                <td>{c && c !== 'ns' ? <span className={'pill ' + c}>{c === 'up' ? '↑' : '↓'}</span> : ''}</td>
              </tr>;
            })}</tbody>
          </table></div>
        </div>
        <div className="card">
          <h2>Export the network</h2>
          <p className="lede">Take it further in network tools. {scope === 'compare' ? `The Arena3D file has one layer per group (${st.groupA}, ${st.groupB}); inter-layer edges join each taxon to itself.` : 'The NORMA annotations group taxa by module or phylum.'}</p>
          <LabExports name={`madame_network_${scope}`} edges={labEdges} layered={scope === 'compare'} groupings={groupings}>
            <button className="btn small" onClick={() => download('madame_network_edges.tsv', edgeListTsv(netAll))}>Edge list (TSV)</button>
            <button className="btn small" onClick={() => download('madame_network.cyjs', cytoscapeJson(netAll, positions), 'application/json')}><ToolLogo src={CYTOSCAPE_LOGO} alt="Cytoscape" h={13} /> Cytoscape JSON</button>
            <button className="btn small" onClick={() => download('madame_network.graphml', graphml(netAll), 'application/xml')}>GraphML</button>
          </LabExports>
          <p className="small muted">{netAll.tested.toLocaleString()} taxon pairs tested; {ASSOC_LABEL[method]}; |association| ≥ {minAbs}{method === 'rho' ? '' : `, FDR < ${alpha}`}; taxa present in ≥ {Math.round(minPrev * 100)}% of samples (CLR recomputed within them).</p>
        </div>
      </div>
    </>
  );
}
