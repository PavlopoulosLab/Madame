import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { ASSOC_LABEL, cooccurrence, cytoscapeJson, edgeListTsv, graphml, normaAnnotation, normaNetwork, type Assoc, type Net } from '../../lib/methods/network';
import { download, toTsv } from '../../lib/io/export';
import NetworkView, { layoutNetwork, type Layout, type Pos, type VEdge, type VNode } from './NetworkView';
import { Field, Figure, Seg, TAXON_COLORS, esc, fmtP, fmtPct, trunc } from '../../ui';

type ColorBy = 'phylum' | 'module' | 'call';
type Scope = 'all' | 'A' | 'B' | 'compare';

export default function Network({ ctx }: { ctx: Ctx }) {
  const { proc, st, da, selected } = ctx;
  const [method, setMethod] = useState<Assoc>('clr-pearson');
  const [minAbs, setMinAbs] = useState(0.5);
  const [alpha, setAlpha] = useState(0.05);
  const [minPrev, setMinPrev] = useState(0.3);
  const [scope, setScope] = useState<Scope>('all');
  const [layout, setLayout] = useState<Layout>('force');
  const [colorBy, setColorBy] = useState<ColorBy>('module');
  const [sizeBy, setSizeBy] = useState<'abundance' | 'degree'>('abundance');
  const [labels, setLabels] = useState<'hubs' | 'all' | 'none'>('hubs');
  const [hideIsolated, setHideIsolated] = useState(true);
  const [positions, setPositions] = useState<Pos | undefined>();

  const all = proc.samples.map((_, j) => j);
  const opts = { method, minAbs, alpha, minPrev };
  const netAll = useMemo(() => cooccurrence(proc, scope === 'all' ? all : scope === 'A' ? ctx.idxA : ctx.idxB, opts), [proc, scope, method, minAbs, alpha, minPrev, ctx.idxA, ctx.idxB]);
  const netA = useMemo(() => (scope === 'compare' ? cooccurrence(proc, ctx.idxA, opts) : null), [proc, scope, method, minAbs, alpha, minPrev, ctx.idxA]);
  const netB = useMemo(() => (scope === 'compare' ? cooccurrence(proc, ctx.idxB, opts) : null), [proc, scope, method, minAbs, alpha, minPrev, ctx.idxB]);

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
        tip: `<b>${esc(e.source)}</b> — <b>${esc(e.target)}</b><br>${ASSOC_LABEL[method]} = ${e.weight.toFixed(2)}${method === 'rho' ? '' : ` · q ${fmtP(e.q)}`}`,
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
    const pos = layoutNetwork(union.nodes, union.edges, layout);
    const key = (e: { source: string; target: string }) => [e.source, e.target].sort().join('␟');
    const ea = new Set(netA.edges.map(key)), eb = new Set(netB.edges.map(key));
    return { a, b, pos, shared: [...ea].filter((k) => eb.has(k)).length, onlyA: [...ea].filter((k) => !eb.has(k)).length, onlyB: [...eb].filter((k) => !ea.has(k)).length };
  }, [netA, netB, colorBy, sizeBy, hideIsolated, layout, da, ctx.palette]);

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
        <p className="lede">Taxa linked by compositionally aware associations (correlations on CLR-transformed counts, or proportionality ρ), FDR-controlled. Modules are found by label propagation on positive edges. Hubs are the most connected taxa. Treat networks as hypotheses: correlation is not interaction.</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          <Field label="Association"><select value={method} onChange={(e) => setMethod(e.target.value as Assoc)}>{(Object.keys(ASSOC_LABEL) as Assoc[]).map((k) => <option key={k} value={k}>{ASSOC_LABEL[k]}</option>)}</select></Field>
          <Field label={`|association| ≥ ${minAbs.toFixed(2)}`}><input type="range" min={0.2} max={0.9} step={0.05} value={minAbs} onChange={(e) => setMinAbs(+e.target.value)} /></Field>
          <Field label="Edge FDR"><select value={alpha} disabled={method === 'rho'} onChange={(e) => setAlpha(+e.target.value)}>{[0.001, 0.01, 0.05, 0.1].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
          <Field label={`Taxa in ≥ ${Math.round(minPrev * 100)}% of samples`}><input type="range" min={0.1} max={0.9} step={0.05} value={minPrev} onChange={(e) => setMinPrev(+e.target.value)} /></Field>
          <Field label="Samples">
            <select value={scope} onChange={(e) => { const v = e.target.value as Scope; setScope(v); if (v !== 'all' && minAbs >= 0.5) { setMinAbs(0.35); setAlpha(0.1); } }}>
              <option value="all">All samples</option><option value="A">{st.groupA} only</option><option value="B">{st.groupB} only</option><option value="compare">{st.groupA} vs {st.groupB} (side by side)</option>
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
        {s.e < 5 && <div className="note">Very few edges pass. {scope !== 'all' ? 'Within-group networks have fewer samples (and lose the disease-driven correlations), so ' : ''}Try a lower |association| or a higher FDR.</div>}
        {netAll.nSamples < 10 && <div className="note">Fewer than 10 samples: correlation networks are unreliable at this size.</div>}
      </div>

      <div className="card">
        <Figure title={scope === 'compare' ? `Networks: ${st.groupA} vs ${st.groupB}` : `Network (${scopeLabel})`} name={`network_${scope}`}
          subtitle={<>Blue solid = positive association, coral dashed = negative; edge width = strength. {colorBy === 'module' ? 'Colour = module.' : colorBy === 'phylum' ? 'Colour = phylum.' : `Colour = differential call (${st.groupB} vs ${st.groupA}).`} {colorBy !== 'call' && 'A coloured ring marks a consensus differential taxon.'} Click a node to select it everywhere.</>}
          tools={<>
            <Seg value={layout} options={[{ value: 'force', label: 'Force' }, { value: 'circle', label: 'Circle' }, { value: 'grouped', label: 'Grouped' }]} onChange={setLayout} />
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
          {scope === 'compare' && cmp ? (
            <>
              <div className="row small" style={{ marginBottom: 6 }}>
                <span className="pill">{cmp.shared} shared edges</span>
                <span className="pill" style={{ color: ctx.groupColor(st.groupA) }}>{cmp.onlyA} only in {st.groupA}</span>
                <span className="pill" style={{ color: ctx.groupColor(st.groupB) }}>{cmp.onlyB} only in {st.groupB}</span>
              </div>
              <div className="grid2">
                <div><h3 style={{ marginTop: 0, color: ctx.groupColor(st.groupA) }}>{st.groupA} (n={ctx.idxA.length})</h3><NetworkView nodes={cmp.a.nodes} edges={cmp.a.edges} layout={layout} positions={cmp.pos} labels={labels} selected={selected} onNodeClick={ctx.toggle} title={`Network ${st.groupA}`} /></div>
                <div><h3 style={{ marginTop: 0, color: ctx.groupColor(st.groupB) }}>{st.groupB} (n={ctx.idxB.length})</h3><NetworkView nodes={cmp.b.nodes} edges={cmp.b.edges} layout={layout} positions={cmp.pos} labels={labels} selected={selected} onNodeClick={ctx.toggle} title={`Network ${st.groupB}`} /></div>
              </div>
            </>
          ) : main.nodes.length === 0 ? <p className="muted">No edges pass these thresholds. Lower |association|, raise the FDR, or lower the prevalence filter.</p> : (
            <NetworkView nodes={main.nodes} edges={main.edges} layout={layout} labels={labels} selected={selected} onNodeClick={ctx.toggle} onPositions={setPositions} />
          )}
        </Figure>
      </div>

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
          <p className="lede">Take it further in network tools: Cytoscape (JSON or GraphML), NORMA (network + annotation files) or Arena3D (edge list).</p>
          <div className="row">
            <button className="btn small" onClick={() => download('madame_network_edges.tsv', edgeListTsv(netAll))}>Edge list (TSV)</button>
            <button className="btn small" onClick={() => download('madame_network.cyjs', cytoscapeJson(netAll, positions), 'application/json')}>Cytoscape JSON</button>
            <button className="btn small" onClick={() => download('madame_network.graphml', graphml(netAll), 'application/xml')}>GraphML</button>
            <button className="btn small" onClick={() => download('norma_network.txt', normaNetwork(netAll))}>NORMA network</button>
            <button className="btn small" onClick={() => download('norma_annotation_modules.txt', normaAnnotation(netAll, 'module'))}>NORMA annotation (modules)</button>
            <button className="btn small" onClick={() => download('norma_annotation_phyla.txt', normaAnnotation(netAll, 'phylum'))}>NORMA annotation (phyla)</button>
          </div>
          <p className="small muted">{netAll.tested.toLocaleString()} taxon pairs tested; {ASSOC_LABEL[method]}; |association| ≥ {minAbs}{method === 'rho' ? '' : `, FDR < ${alpha}`}; taxa present in ≥ {Math.round(minPrev * 100)}% of samples (CLR recomputed within them).</p>
        </div>
      </div>
    </>
  );
}
