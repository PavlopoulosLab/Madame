import { Fragment, useMemo, useRef, useState } from 'react';
import { idOf, useTask } from '../../workers/useTask';
import { oneOf, useKept, within } from '../../app/kept';
import type { Ctx } from '../../app/context';
import { MEASURES, measureOf } from '../../lib/core/types';
import { ASSOC_LABEL, NO_TEST, cytoscapeJson, edgeListTsv, graphml, networkTaxa, type Assoc, type Net, type NetEdge } from '../../lib/methods/network';
import { hitDirection, hitName } from '../../lib/methods/da';
import { twoLayerEdges, type XEdge } from '../../lib/io/networkExport';
import { Stability } from '../review/Explorers';
import LabExports from './LabExports';
import { CYTOSCAPE_LOGO } from '../../lib/io/sendTo';
import LayoutPick from './LayoutPick';
import { isLayout } from './layouts';
import { download, toTsv } from '../../lib/io/export';
import NetworkView, { useLayout, type Layout, type Pos, type VEdge, type VNode } from './NetworkView';
import { Experimental, Hint, About, Empty, Field, Figure, RowButton, TaskProgress, ToolLogo, TAXON_COLORS, esc, fmtP, fmtPct, trunc, Pending, useRowCap, shade } from '../../ui';
import { groupText } from '../../ui/groupText';
import { hitSide } from '../compare/wording';

type ColorBy = 'phylum' | 'module' | 'call';
/** a taxon in no module, or without a difference */
const NONE = '#CBD5E1';
/** modules leave out the first two colours: those are the colours of the compared groups, used by the rings */
const moduleColor = (module: number) => shade(TAXON_COLORS.slice(2), module);
type Scope = 'all' | 'A' | 'B' | 'compare';

/** the browser stays quick up to about this many edges; beyond DRAW_ALL_MAX drawing them all would freeze the page */
const DRAW_MAX = 3000, DRAW_ALL_MAX = 15000;
const EMPTY_NET: Net = { nodes: [], edges: [], nSamples: 0, tested: 0, pairs: [], keep: [] };

export default function Network({ ctx }: { ctx: Ctx }) {
  const { proc, st, da, selected } = ctx;
  const [chosen, setMethod] = useKept<Assoc>('network chosen', 'clr-pearson', oneOf(...Object.keys(ASSOC_LABEL)));
  const method=proc.isRelative && chosen==='sparcc' ? 'clr-pearson' : chosen;
  const [minAbs, setMinAbs] = useKept('network minAbs', 0.5, within(0.2, 0.9));
  const [alpha, setAlpha] = useKept('network alpha', 0.05, oneOf(0.001, 0.01, 0.05, 0.1));
  const [minPrev, setMinPrev] = useKept('network minPrev', 0.3, within(0.1, 0.9));
  const [requestedScope, setScope] = useKept<Scope>('network requestedScope', 'all', oneOf('all', 'A', 'B', 'compare'));
  // a group that the data do not have has no network
  const groupThere = { A: ctx.idxA.length > 0, B: ctx.idxB.length > 0 && st.groupB !== st.groupA }, both = groupThere.A && groupThere.B, enough = both && Math.min(ctx.idxA.length, ctx.idxB.length) >= 4;
  const scope = requestedScope === 'all' || (requestedScope === 'compare' ? enough : groupThere[requestedScope]) ? requestedScope : 'all';
  const [layout, setLayout] = useKept<Layout>('network layout', 'force', isLayout);
  const [colorBy, setColorBy] = useKept<ColorBy>('network colorBy', 'module', oneOf('module', 'phylum', 'call'));
  const [sizeBy, setSizeBy] = useKept<'abundance' | 'degree'>('network sizeBy', 'abundance', oneOf('abundance', 'degree'));
  const [labels, setLabels] = useKept<'hubs' | 'all' | 'none'>('network labels', 'hubs', oneOf('hubs', 'all', 'none'));
  const [hideIsolated, setHideIsolated] = useKept('network hideIsolated', true);
  const [drawAll, setDrawAll] = useState(false);
  const positions = useRef<Pos>(); // as last arranged on screen, for the Cytoscape file

  const all = proc.samples.map((_, j) => j);
  const sampleSet = scope === 'all' ? all : scope === 'A' ? ctx.idxA : ctx.idxB;
  const sets = scope === 'compare' ? [ctx.idxA, ctx.idxB] : [sampleSet];
  const baseKey = JSON.stringify([idOf(proc), minPrev, method, sets]);
  // the counts SparCC uses, for the same taxa as the network
  const countsOf = (samples: number[]) => networkTaxa(proc, samples, minPrev).map((i) => samples.map((j) => proc.counts[i][j]));
  // SparCC permutation p-values: computed on demand (worker) for the current single network
  const permTask = useTask('sparccPermutation', () => {
    const counts = countsOf(sampleSet);
    return counts.length > 2 ? { counts, perms: 100 } : null;
  }, baseKey, { auto: false, cache: true });
  const usePerm = method === 'sparcc' && scope !== 'compare' ? permTask.data : null;
  const opts = { method, minAbs, alpha, minPrev, perm: usePerm };
  // SparCC is slow and does not depend on the thresholds: it is estimated once, and the sliders only rebuild the edges
  const isSparcc = method === 'sparcc';
  const scTask = useTask('sparccMatrices', () => (isSparcc ? { counts: sets.map(countsOf) } : null), baseKey, { cache: true });
  const sc = isSparcc ? scTask.data : null;
  const netTask = useTask('networks', () => (isSparcc && !sc ? null : { proc, sets, opts, sc, draw: DRAW_MAX }), JSON.stringify([baseKey, minAbs, alpha, idOf(usePerm), idOf(sc)]));
  const step = isSparcc && !sc ? scTask : netTask; // the calculation the page is waiting for
  const nets = netTask.data?.nets ?? null;
  const netAll: Net = nets ? nets[nets.length - 1] : EMPTY_NET;
  const netA = scope === 'compare' && nets ? nets[0] : null;
  const netB = scope === 'compare' && nets ? nets[1] : null;

  const call = useMemo(() => new Map(da?.map((r) => [r.taxon, hitDirection(r, ctx.methods, st.alpha)]) ?? []), [da, ctx.methods, st.alpha]);
  const phyla = useMemo(() => [...new Set(proc.lineage.map((l) => l[1] ?? ''))], [proc]);

  const toView = (net: Net, edges: NetEdge[], keepIds?: Set<string>): { nodes: VNode[]; edges: VEdge[] } => {
    const nodes = net.nodes.filter((n) => (keepIds ? keepIds.has(n.id) : !hideIsolated || n.degree > 0));
    const maxDeg = Math.max(1, ...nodes.map((n) => n.degree));
    return {
      nodes: nodes.map((n) => {
        const c = call.get(n.id);
        const color = colorBy === 'phylum' ? shade(TAXON_COLORS, phyla.indexOf(n.phylum))
          : colorBy === 'module' ? (n.module >= 0 ? moduleColor(n.module) : NONE)
            : c === 'up' ? ctx.groupColor(st.groupB) : c === 'down' ? ctx.groupColor(st.groupA) : NONE;
        const size = sizeBy === 'abundance' ? 4 + Math.sqrt(n.abundance) * 40 : 4 + (n.degree / maxDeg) * 14;
        return {
          id: n.id, label: n.label, color, size, degree: n.degree, group: colorBy === 'module' ? String(n.module).padStart(3, '0') : n.phylum,
          ring: colorBy !== 'call' && c && c !== 'ns' ? ctx.groupColor(c === 'up' ? st.groupB : st.groupA) : undefined,
          tip: `<b>${esc(n.label)}</b><br>${esc(n.phylum)} (module ${n.module >= 0 ? n.module + 1 : '–'})<br>degree ${n.degree}, mean ${fmtPct(n.abundance)}${c && c !== 'ns' ? `<br>${esc(hitSide(c, ctx))}` : ''}`,
        };
      }),
      edges: edges.map((e) => ({
        source: e.source, target: e.target, color: e.weight > 0 ? '#0EA5E9' : '#E11D48', dash: e.weight < 0, width: 0.6 + Math.abs(e.weight) * 3,
        tip: `<b>${esc(e.source)}</b> and <b>${esc(e.target)}</b><br>${ASSOC_LABEL[method]} = ${e.weight.toFixed(2)}${NO_TEST.includes(method) && !usePerm ? '' : `, q ${fmtP(e.q)}`}`,
      })),
    };
  };

  // a dense network is drawn with its strongest edges only; everything else on this page uses all of them
  const strongest = netTask.data?.drawn ?? null;
  const canDrawAll = strongest !== null && Math.max(...strongest.map((_, k) => nets![k].edges.length)) <= DRAW_ALL_MAX;
  const capped = strongest !== null && !(drawAll && canDrawAll);
  const drawn = useMemo(() => (capped ? strongest! : (nets ?? []).map((n) => n.edges)), [capped, strongest, nets]);
  const main = useMemo(() => toView(netAll, drawn[drawn.length - 1] ?? []), [netAll, drawn, colorBy, sizeBy, hideIsolated, call, ctx.palette, method]);
  // compare mode: same nodes and one shared layout, so the two networks can be read side by side
  const cmp = useMemo(() => {
    if (!netA || !netB) return null;
    const ids = new Set([...netA.nodes, ...netB.nodes].filter((n) => !hideIsolated || n.degree > 0).map((n) => n.id));
    const a = toView(netA, drawn[0], ids), b = toView(netB, drawn[1], ids);
    const inA = new Set(a.nodes.map((n) => n.id)); // a taxon can be common enough in one group only
    const union = { nodes: [...a.nodes, ...b.nodes.filter((n) => !inA.has(n.id))], edges: [...a.edges, ...b.edges] };
    const key = (e: { source: string; target: string }) => [e.source, e.target].sort().join('␟');
    const ea = new Set(netA.edges.map(key)), eb = new Set(netB.edges.map(key));
    return { a, b, union, shared: [...ea].filter((k) => eb.has(k)).length, onlyA: [...ea].filter((k) => !eb.has(k)).length, onlyB: [...eb].filter((k) => !ea.has(k)).length };
  }, [netA, netB, drawn, colorBy, sizeBy, hideIsolated, call, ctx.palette]);
  const onScreen = cmp ? [...cmp.a.nodes, ...cmp.b.nodes] : main.nodes;
  const legend: { text: string; color: string; ring?: boolean }[] = [];
  if (colorBy === 'phylum') {
    const here = new Set([netAll, ...(netA ? [netA] : [])].flatMap((n) => n.nodes.filter((x) => onScreen.some((o) => o.id === x.id)).map((x) => x.phylum)));
    phyla.forEach((p, k) => { if (here.has(p)) legend.push({ text: p || 'Unassigned', color: shade(TAXON_COLORS, k) }); });
  }
  if (colorBy === 'module') {
    const here = new Set(onScreen.map((n) => Number(n.group)).filter((k) => k >= 0));
    [...here].sort((a, b) => a - b).forEach((k) => legend.push({ text: `module ${k + 1}`, color: moduleColor(k) }));
  }
  const higher = (c: 'up' | 'down') => legend.push({ text: hitSide(c, ctx), color: ctx.groupColor(c === 'up' ? st.groupB : st.groupA), ring: colorBy !== 'call' });
  if (colorBy === 'call' || onScreen.some((n) => n.ring)) { higher('up'); higher('down'); }
  if (colorBy !== 'phylum' && onScreen.some((n) => n.color === NONE)) legend.push({ text: colorBy === 'module' ? 'in no module' : 'no difference found', color: NONE });
  const noUnion = useMemo(() => ({ nodes: [] as VNode[], edges: [] as VEdge[] }), []);
  const cmpLayout = useLayout(cmp?.union.nodes ?? noUnion.nodes, cmp?.union.edges ?? noUnion.edges, layout);
  const diff = netTask.data?.diff ?? null;
  const diffRows = useRowCap(diff?.pairs ?? [], { first: 40 });
  const togglePair = (a: string, b: string) => {
    const next = new Set(selected), both = next.has(a) && next.has(b);
    for (const t of [a, b]) if (both) next.delete(t); else next.add(t);
    ctx.setSelected(next);
  };

  const labEdges = useMemo(() => {
    const toX = (net: Net): XEdge[] => net.edges.map((e) => ({ source: e.source, target: e.target, weight: Math.abs(e.weight) }));
    return netA && netB ? twoLayerEdges(toX(netA), toX(netB), st.groupA, st.groupB) : toX(netAll);
  }, [netAll, netA, netB, st.groupA, st.groupB]);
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
  const summary = useMemo(() => (nets ?? []).map(stats), [nets]); // one per network; two in compare mode
  const tile = (value: (s: ReturnType<typeof stats>) => string) => summary.map(value).join(' / ') || '…';
  // the same taxon in each network shown; undefined where too few samples of a group have it
  const hubs = useMemo(() => {
    const shown = netA && netB ? [netA, netB] : [netAll], nodes = shown.map((net) => new Map(net.nodes.map((n) => [n.id, n])));
    return [...new Set(shown.flatMap((net) => net.nodes.map((n) => n.id)))].map((id) => { const at = nodes.map((m) => m.get(id)); return { id, at, degree: at.reduce((s, n) => s + (n?.degree ?? 0), 0) }; })
      .filter((n) => n.degree > 0).sort((a, b) => b.degree - a.degree).slice(0, 12);
  }, [netAll, netA, netB]);
  const scopeLabel = scope === 'all' ? 'all samples' : scope === 'A' ? st.groupA : scope === 'B' ? st.groupB : `${st.groupA} vs ${st.groupB}`;

  // no threshold can help here: fewer than four samples cannot be tested, and one taxon has no partner
  const never = netAll.edges.length || scope === 'compare' ? '' : sampleSet.length < 4 ? `A network needs at least four samples, and ${sampleSet.length === 1 ? 'there is one' : `there are ${sampleSet.length}`} here.`
    : networkTaxa(proc, sampleSet, 0.1).length < 2 ? 'A network needs at least two taxa that occur in 10% of the samples or more.' : '';
  const nodeTable = () => download('network_nodes.tsv', toTsv(['taxon', 'phylum', 'mean_rel_abundance', 'degree', 'module', 'differential_call'], netAll.nodes.map((n) => [n.id, n.phylum, n.abundance, n.degree, n.module + 1, call.get(n.id) ?? ''])));

  return (
    <>
      <div className="card">
        <Figure title={scope === 'compare' ? `Networks: ${st.groupA} vs ${st.groupB}` : `Co-occurrence network (${scopeLabel})`} name={`network_${scope}`}
          subtitle={<>An association is not proof of an interaction. <Hint label="Colours and lines">Solid blue lines are positive associations, dashed red lines negative ones; thicker is stronger. {colorBy === 'module' ? `Colours are modules${scope === 'compare' ? ', numbered by size in each network' : ''}` : colorBy === 'phylum' ? 'Colours are phyla' : ctx.contrast.numeric ? 'Colours show the direction of the change (see the legend)' : `Colours show in which group a taxon is higher (${ctx.contrast.title})`}{colorBy !== 'call' && `; a ring marks a differential taxon (${hitName(ctx.methods)})`}.</Hint>
            {capped && <> <b>Showing the {drawn.map((d) => d.length.toLocaleString('en')).join(' and ')} strongest of {nets!.map((n) => n.edges.length.toLocaleString('en')).join(' and ')} edges</b>, including the strongest of every taxon. Counts, modules, hubs and downloads use all edges. Raise |association| to see fewer.</>}</>}
          tools={<>
            <LayoutPick value={layout} onChange={setLayout} />
            <select className="input" value={colorBy} onChange={(e) => setColorBy(e.target.value as ColorBy)} aria-label="Colour by">
              <option value="module">Colour: module</option><option value="phylum">Colour: phylum</option><option value="call">Colour: differential</option>
            </select>
            <select className="input" value={sizeBy} onChange={(e) => setSizeBy(e.target.value as 'abundance' | 'degree')} aria-label="Size by">
              <option value="abundance">Size: abundance</option><option value="degree">Size: degree</option>
            </select>
            <select className="input" value={labels} onChange={(e) => setLabels(e.target.value as typeof labels)} aria-label="Labels">
              <option value="hubs">Labels: hubs</option><option value="all">Labels: all</option><option value="none">Labels: none</option>
            </select>
          </>}
          onCsv={nodeTable}>
          <div className="fields">
            <Field label="Samples">
              <select value={scope} onChange={(e) => { setScope(e.target.value as Scope); }}>
                <option value="all">All samples</option>{groupThere.A && <option value="A">{st.groupA} only</option>}{groupThere.B && <option value="B">{st.groupB} only</option>}{both && <option value="compare" disabled={!enough}>{st.groupA} vs {st.groupB}</option>}
              </select>
            </Field>
            <Field label="Association"><select aria-label="Association method" value={method} onChange={(e) => setMethod(e.target.value as Assoc)}>{(Object.keys(ASSOC_LABEL) as Assoc[]).map((k) => <option key={k} value={k} disabled={proc.isRelative && k==='sparcc'}>{ASSOC_LABEL[k]}</option>)}</select></Field>
            <Field label={`|association| ≥ ${minAbs.toFixed(2)}`}><input type="range" min={0.2} max={0.9} step={0.05} value={minAbs} onChange={(e) => setMinAbs(+e.target.value)} /></Field>
            <Field label={`Taxa in ≥ ${Math.round(minPrev * 100)}% of samples`}><input type="range" min={0.1} max={0.9} step={0.05} value={minPrev} onChange={(e) => setMinPrev(+e.target.value)} /></Field>
            <Field label="Edge FDR" hint={method === 'sparcc' && !usePerm ? 'SparCC: run the permutation test below to filter by FDR' : undefined}><select value={alpha} disabled={NO_TEST.includes(method) && !usePerm} onChange={(e) => setAlpha(+e.target.value)}>{[0.001, 0.01, 0.05, 0.1].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
          </div>
          <div className="row small">
            <label><input type="checkbox" checked={hideIsolated} onChange={(e) => setHideIsolated(e.target.checked)} /> Hide unconnected taxa</label>
            {canDrawAll && <label><input type="checkbox" checked={drawAll} onChange={(e) => setDrawAll(e.target.checked)} /> Draw all edges</label>}
          </div>
          {proc.isRelative && <p className="note info">These are {MEASURES[measureOf(proc)].plural}, not read counts, so SparCC is off. <Hint>Prevalence uses observed proportions, the CLR offset is half the smallest positive proportion in each network, and SparCC needs the original counts.</Hint></p>}
          {isSparcc && scope !== 'compare' && (
            <div className="row small">
              <button className="btn small" onClick={permTask.busy ? permTask.cancel : permTask.run}>{permTask.busy ? 'Cancel' : usePerm ? 'Run again' : 'Permutation p-values (100 shuffles)'}</button>
              {permTask.busy ? <TaskProgress label="Shuffling taxa across samples (100 SparCC runs)" progress={permTask.progress} compact />
                : usePerm ? <span className="muted">Edges filtered by permutation FDR &lt; {alpha} (100 shuffles, pooled null, BH).</span>
                  : <span className="muted">{permTask.error ?? 'SparCC has no closed-form test: edges currently pass on |r| alone.'}</span>}
            </div>
          )}
          {sets.some((x) => x.length < 10) && <div className="note">Fewer than 10 samples: correlation networks are unreliable at this size.</div>}
          {!never && summary.some((s) => s.e < 5) && <div className="note">Very few edges pass. {scope !== 'all' ? 'Within-group networks have fewer samples (and lose the correlations that come from the difference between the groups), so ' : ''}{scope !== 'all' ? 'try' : 'Try'} a lower |association| or a higher FDR.</div>}
          {!nets ? <Pending task={step} label={step === scTask ? 'Estimating SparCC correlations' : 'Building the network'} /> : cmp ? (
            <>
              <p className="small">The two networks share {cmp.shared} edges; <b style={{ color: groupText(ctx.groupColor(st.groupA)) }}>{cmp.onlyA} are only in {st.groupA}</b> and <b style={{ color: groupText(ctx.groupColor(st.groupB)) }}>{cmp.onlyB} only in {st.groupB}</b>.</p>
              {cmpLayout.busy && <p className="small muted" role="status">Computing layout…</p>}
              {cmpLayout.pos && <div className="grid2">
                <div><h3 style={{ marginTop: 0, color: groupText(ctx.groupColor(st.groupA)) }}>{st.groupA} (n={ctx.idxA.length})</h3><NetworkView nodes={cmp.a.nodes} edges={cmp.a.edges} layout={layout} positions={cmpLayout.pos} labels={labels} selected={selected} onNodeClick={ctx.toggle} title={`Network ${st.groupA}`} /></div>
                <div><h3 style={{ marginTop: 0, color: groupText(ctx.groupColor(st.groupB)) }}>{st.groupB} (n={ctx.idxB.length})</h3><NetworkView nodes={cmp.b.nodes} edges={cmp.b.edges} layout={layout} positions={cmpLayout.pos} labels={labels} selected={selected} onNodeClick={ctx.toggle} title={`Network ${st.groupB}`} noHint /></div>
              </div>}
            </>
          ) : main.nodes.length === 0 ? <Empty text={never || 'No edges pass these thresholds. Lower |association|, raise the FDR, or lower the prevalence filter.'} /> : (
            <NetworkView nodes={main.nodes} edges={main.edges} layout={layout} labels={labels} selected={selected} onNodeClick={ctx.toggle} onPositions={(p) => { positions.current = p; }} />
          )}
          {nets && legend.length > 0 && <div className="legend">{legend.map((l) => <span key={l.text}><i style={l.ring ? { border: `2.5px solid ${l.color}`, borderRadius: '50%' } : { background: l.color, borderRadius: '50%' }} />{l.text}</span>)}</div>}
        </Figure>
        <div className="grid3" style={{ marginTop: 18 }}>
          <div className="stat"><b>{tile((s) => s.n.toLocaleString('en'))}</b><span>connected taxa</span></div>
          <div className="stat"><b>{tile((s) => s.e.toLocaleString('en'))}</b><span>edges{summary.length === 1 && ` (${summary[0].pos.toLocaleString('en')} positive, ${summary[0].neg.toLocaleString('en')} negative)`}</span></div>
          <div className="stat"><b>{tile((s) => s.density.toFixed(3))}</b><span>density</span></div>
          <div className="stat"><b>{tile((s) => String(s.mods))}</b><span>modules</span></div>
          <div className="stat"><b>{sets.map((x) => x.length).join(' / ')}</b><span>samples ({scopeLabel})</span></div>
        </div>
        <About>
          <p>Taxa are linked by compositionally aware associations (SparCC, correlations on CLR-transformed abundances, or proportionality ρ), FDR-controlled where a test exists. Modules are found by label propagation on positive edges. Hubs are the most connected taxa. Treat networks as hypotheses: correlation is not interaction.</p>
          <p>Here: {netAll.tested.toLocaleString('en')} taxon pairs tested; {ASSOC_LABEL[method]}; |association| ≥ {minAbs}{NO_TEST.includes(method) && !usePerm ? ', no test' : `, FDR < ${alpha}`}; taxa present in ≥ {Math.round(minPrev * 100)}% of samples (CLR recomputed within them).</p>
        </About>
      </div>

      {scope === 'compare' && diff && (
        <div className="card">
          <Figure title={`Differential associations: ${st.groupB} vs ${st.groupA}`} name="differential_associations"
            subtitle={<><Experimental>Correlations from few samples vary a lot, so a difference between two of them often does not repeat. Treat the pairs as candidates and look for them in a second study.</Experimental> Which pairs of taxa are associated differently in the two groups? Fisher z test over {diff.pairs.length.toLocaleString('en')} taxon pairs tested in both; {diff.pairs.filter((d) => d.q < st.alpha).length || 'none'} with q below {st.alpha}.{method !== 'clr-pearson' && ' Read q as a ranking: it is approximate for this association measure.'} <Hint>q is BH-adjusted. Edge overlap (Jaccard) {diff.edgeJaccard.toFixed(2)}; module agreement (adjusted Rand) {Number.isFinite(diff.moduleARI) ? diff.moduleARI.toFixed(2) : '–'}.</Hint></>}
            onCsv={() => download('differential_associations.tsv', toTsv(['taxon_1', 'taxon_2', `assoc_${st.groupA}`, `assoc_${st.groupB}`, 'delta', 'z', 'p', 'q', 'change'], diff.pairs.map((d) => [d.a, d.b, d.wA, d.wB, d.delta, d.z, d.p, d.q, d.kind])))}>
            <div className="scroll"><table className="data">
              <thead><tr><th>Taxon pair</th><th>{trunc(st.groupA, 12)}</th><th>{trunc(st.groupB, 12)}</th><th>Difference</th><th>q</th><th>Change</th></tr></thead>
              <tbody>{diffRows.shown.map((d) => (
                <tr key={d.a + d.b} className={selected.has(d.a) || selected.has(d.b) ? 'sel' : ''} style={{ cursor: 'pointer' }} onClick={() => togglePair(d.a, d.b)}>
                  <td><RowButton pressed={selected.has(d.a) && selected.has(d.b)} title={`${d.a} and ${d.b}`} onClick={() => togglePair(d.a, d.b)}><b>{trunc(d.a, 24)}</b> and <b>{trunc(d.b, 24)}</b></RowButton></td><td>{d.wA.toFixed(2)}</td><td>{d.wB.toFixed(2)}</td>
                  <td style={{ color: groupText(d.delta > 0 ? '#0EA5E9' : '#E11D48') }}>{d.delta > 0 ? '+' : ''}{d.delta.toFixed(2)}</td><td>{fmtP(d.q)}</td><td>{d.kind}</td>
                </tr>))}</tbody>
            </table></div>
            {diffRows.note}
          </Figure>
        </div>
      )}

      {!never && <div className="grid2">
        <div className="card">
          <h2>Hubs</h2>
          <p className="lede">The most connected taxa ({scopeLabel}).{scope === 'compare' && ` Each column has the value in ${st.groupA}, then in ${st.groupB}; – means that the taxon is in no module, or in too few samples of that group.`}</p>
          <div className="scroll" style={{ maxHeight: 'none' }}><table className="data">
            <thead><tr><th>Taxon</th><th>Degree</th><th>Module</th><th>Mean</th><th>Difference</th></tr></thead>
            <tbody>{hubs.map((n) => {
              const c = call.get(n.id);
              return <tr key={n.id} className={selected.has(n.id) ? 'sel' : ''} onClick={() => ctx.toggle(n.id)} style={{ cursor: 'pointer' }}>
                <td><RowButton pressed={selected.has(n.id)} title={n.id} onClick={() => ctx.toggle(n.id)}><b>{trunc(n.id, 30)}</b></RowButton></td><td>{n.at.map((x) => x?.degree ?? '–').join(' / ')}</td><td>{n.at.map((x, k) => <Fragment key={k}>{k > 0 && ' / '}{x && x.module >= 0 ? <><span style={{ color: moduleColor(x.module) }} aria-hidden>●</span> {x.module + 1}</> : '–'}</Fragment>)}</td><td>{n.at.map((x) => (x ? fmtPct(x.abundance) : '–')).join(' / ')}</td>
                <td>{c && c !== 'ns' ? <span className={'pill ' + c}>{trunc(hitSide(c, ctx), 24)}</span> : ''}</td>
              </tr>;
            })}</tbody>
          </table></div>
        </div>
        <div className="card">
          <h2>Export the network</h2>
          <p className="lede">{scope === 'compare' ? `The Arena3D file has one layer per group (${st.groupA}, ${st.groupB}); inter-layer edges join each taxon to itself. The node table, edge list, Cytoscape and GraphML files hold the ${st.groupB} network only.` : 'Open it in a network tool, or download it. The NORMA annotations group taxa by module or phylum.'}</p>
          <LabExports name={`madame_network_${scope}`} edges={labEdges} layered={scope === 'compare'} groupings={groupings}>
            <button className="btn small" onClick={() => download('madame_network.cyjs', cytoscapeJson(netAll, (scope === 'compare' ? cmpLayout.pos : positions.current) ?? undefined), 'application/json')}><ToolLogo src={CYTOSCAPE_LOGO} alt="" h={13} /> Cytoscape JSON</button>
            <button className="btn small" onClick={() => download('madame_network.graphml', graphml(netAll), 'application/xml')}>GraphML</button>
            <button className="btn small" onClick={() => download('madame_network_edges.tsv', edgeListTsv(netAll))}>Edge list (TSV)</button>
            <button className="btn small" onClick={nodeTable}>Node table (TSV)</button>
          </LabExports>
        </div>
      </div>}

      {never ? null : scope !== 'compare' && !usePerm
        ? <Stability ctx={ctx} samples={sampleSet} options={{method,minAbs,minPrev,alpha}} />
        : <p className="small muted">For bootstrap stability choose a single network without permutation filtering.</p>}
    </>
  );
}
