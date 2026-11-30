import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { METHODS } from '../../lib/methods/da';
import { download, toCsv, toTsv } from '../../lib/io/export';
import { mean } from '../../lib/stats/stats';
import LabExports from '../network/LabExports';
import LayoutPick from '../network/LayoutPick';
import type { Layout } from '../network/layouts';
import NetworkView, { type VEdge, type VNode } from '../network/NetworkView';
import { Figure, Seg, TAXON_COLORS, esc, hideTip, lin, niceTicks, sequential, showTip, trunc, AllNone } from '../../ui';

export interface TaxonList { id: string; name: string; taxa: string[]; source: string }
export const MAX_LISTS = 10;

const uid = () => Math.random().toString(36).slice(2, 9);
const listColor = (k: number) => TAXON_COLORS[k % TAXON_COLORS.length];

export default function Lists({ ctx }: { ctx: Ctx }) {
  const { lists, setLists, da, proc, st, selected } = ctx;
  const [active, setActive] = useState<string[]>(() => lists.slice(0, 4).map((l) => l.id));
  const [paste, setPaste] = useState('');
  const [pasteName, setPasteName] = useState('');
  const [msg, setMsg] = useState('');

  const add = (name: string, taxa: string[], source: string) => {
    if (lists.length >= MAX_LISTS) { setMsg(`At most ${MAX_LISTS} lists: delete one first.`); return; }
    const clean = [...new Set(taxa.map((t) => t.trim()).filter(Boolean))];
    if (!clean.length) { setMsg(`“${name}” would be empty: nothing added.`); return; }
    let n = name, k = 2;
    while (lists.some((l) => l.name === n)) n = `${name} (${k++})`;
    const l: TaxonList = { id: uid(), name: n, taxa: clean, source };
    setLists([...lists, l]);
    setActive((a) => [...a, l.id].slice(-6));
    setMsg('');
  };
  const sigOf = (m: string) => (da ? da.filter((r) => r.methods[m as keyof typeof r.methods].q < st.alpha).map((r) => r.taxon) : []);
  const topN = () => proc.rel.map((r, i) => [mean(r), i] as [number, number]).sort((a, b) => b[0] - a[0]).slice(0, st.topN).map(([, i]) => proc.taxa[i]);

  const sel = lists.filter((l) => active.includes(l.id));

  return (
    <>
      <div className="card">
        <h2>Lists</h2>
        <p className="lede">Collect taxon lists from this analysis or paste your own (from a paper, BugSigDB or another tool), then compare them: overlaps, set operations, similarity. Up to {MAX_LISTS} lists; they are kept in this browser.</p>
        <div className="lists-grid">
          <div>
            <h3 style={{ marginTop: 0 }}>Add from this analysis</h3>
            <div className="taglist">
              <button className="chip" disabled={!selected.size} onClick={() => add('Selection', [...selected], 'selection')}>Current selection ({selected.size})</button>
              {da && <button className="chip" onClick={() => add(`Up in ${st.groupB}`, da.filter((r) => r.call === 'up').map((r) => r.taxon), 'consensus')}>Consensus ↑ ({da.filter((r) => r.call === 'up').length})</button>}
              {da && <button className="chip" onClick={() => add(`Down in ${st.groupB}`, da.filter((r) => r.call === 'down').map((r) => r.taxon), 'consensus')}>Consensus ↓ ({da.filter((r) => r.call === 'down').length})</button>}
              {da && METHODS.map((m) => <button key={m.id} className="chip" onClick={() => add(`${m.short} hits`, sigOf(m.id), m.name)}>{m.short} hits ({sigOf(m.id).length})</button>)}
              <button className="chip" onClick={() => add(`Top ${st.topN} abundant`, topN(), 'abundance')}>Top {st.topN} abundant</button>
              {da && <button className="chip" onClick={() => add('All 4 methods agree', METHODS.reduce((acc, m) => acc.filter((t) => sigOf(m.id).includes(t)), proc.taxa), 'intersection')}>All methods agree</button>}
            </div>
            <h3>Paste a list</h3>
            <textarea className="input" rows={4} placeholder={'One taxon per line, or separated by commas\ne.g. Faecalibacterium, Roseburia, Escherichia-Shigella'} value={paste} onChange={(e) => setPaste(e.target.value)} />
            <div className="row" style={{ marginTop: 6 }}>
              <input className="input" style={{ flex: 1 }} placeholder="List name" value={pasteName} onChange={(e) => setPasteName(e.target.value)} />
              <button className="btn" disabled={!paste.trim()} onClick={() => { add(pasteName || 'Pasted list', paste.split(/[\n,;\t]+/), 'pasted'); setPaste(''); setPasteName(''); }}>Add</button>
            </div>
            {msg && <div className="note">{msg}</div>}
          </div>
          <div>
            <h3 style={{ marginTop: 0 }}>Your lists <span className="muted">({lists.length}/{MAX_LISTS}) · tick 2 or more to compare</span>{lists.length > 1 && <> <AllNone onAll={() => setActive(lists.map((l) => l.id))} onNone={() => setActive([])} /></>}</h3>
            {lists.length === 0 && <p className="small muted">No lists yet. Start with “Consensus ↑” and “Consensus ↓”, or one list per method.</p>}
            {lists.map((l, k) => (
              <div key={l.id} className="list-row">
                <input type="checkbox" checked={active.includes(l.id)} onChange={(e) => setActive(e.target.checked ? [...active, l.id] : active.filter((x) => x !== l.id))} aria-label={`Compare ${l.name}`} />
                <i style={{ background: listColor(lists.indexOf(l)) }} />
                <input className="list-name" value={l.name} onChange={(e) => setLists(lists.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)))} aria-label="List name" />
                <span className="pill">{l.taxa.length}</span>
                <span className="list-actions">
                  <button className="btn small" title="Select these taxa in every view" onClick={() => ctx.setSelected(new Set(l.taxa.filter((t) => proc.taxa.includes(t))))}>Select</button>
                  <button className="btn small" title="Download as CSV" onClick={() => download(`${l.name}.csv`, toCsv(['taxon'], l.taxa.map((t) => [t])))}>CSV</button>
                  <button className="btn small" title="Delete" onClick={() => { setLists(lists.filter((x) => x.id !== l.id)); setActive(active.filter((x) => x !== l.id)); }}>✕</button>
                </span>
                <div className="small muted list-preview" title={l.taxa.join(', ')}>{l.source} · {trunc(l.taxa.join(', '), 90)}{k < 0 ? '' : ''}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {sel.length >= 2 ? <Compare ctx={ctx} sel={sel} add={add} /> : (
        <div className="card"><p className="muted" style={{ margin: 0 }}>Tick at least two lists to compare them.</p></div>
      )}
    </>
  );
}

type Op = 'union' | 'intersection' | 'xor' | 'distinct';

function Compare({ ctx, sel, add }: { ctx: Ctx; sel: TaxonList[]; add: (n: string, t: string[], s: string) => void }) {
  const [chosen, setView] = useState<'upset' | 'venn' | 'jaccard' | 'network'>('upset');
  const view = chosen === 'venn' && sel.length > 3 ? 'upset' : chosen;
  const [picked, setPicked] = useState<{ label: string; taxa: string[] } | null>(null);
  const sets = sel.map((l) => new Set(l.taxa));
  const all = [...new Set(sel.flatMap((l) => l.taxa))];
  const combos = useMemo(() => {
    const m = new Map<string, string[]>();
    all.forEach((t) => { const key = sets.map((s) => (s.has(t) ? '1' : '0')).join(''); if (!m.has(key)) m.set(key, []); m.get(key)!.push(t); });
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [sel]);
  const keyLabel = (key: string) => {
    const ins = sel.filter((_, i) => key[i] === '1').map((l) => l.name);
    return ins.length === sel.length ? `in all ${sel.length} lists` : `only in ${ins.join(' ∩ ')}`;
  };
  const op = (o: Op, k = 0): { label: string; taxa: string[] } => {
    if (o === 'union') return { label: `Union of ${sel.length} lists`, taxa: all };
    if (o === 'intersection') return { label: `Intersection of ${sel.length} lists`, taxa: all.filter((t) => sets.every((s) => s.has(t))) };
    if (o === 'xor') return { label: 'In exactly one list', taxa: all.filter((t) => sets.filter((s) => s.has(t)).length === 1) };
    return { label: `Only in ${sel[k].name}`, taxa: sel[k].taxa.filter((t) => sets.every((s, i) => i === k || !s.has(t))) };
  };

  return (
    <>
      <div className="card">
        <Figure title="Compare lists" name={`lists_${view}`}
          subtitle={view === 'upset' ? 'Every combination of lists and how many taxa fall exactly into it. Click a bar to inspect it.' : view === 'venn' ? 'Exclusive regions of 2–3 lists. Click a region to inspect it.' : view === 'network' ? 'Lists (squares) linked to their taxa (circles). Taxa shared by several lists sit between them; colour = differential call.' : 'Jaccard similarity (shared / union) between each pair of lists.'}
          tools={<Seg value={view} options={[{ value: 'upset', label: 'UpSet' }, ...(sel.length <= 3 ? [{ value: 'venn' as const, label: 'Venn' }] : []), { value: 'jaccard', label: 'Similarity' }, { value: 'network', label: 'Network' }]} onChange={setView} />}
          onCsv={() => download('list_combinations.tsv', toTsv(['combination', 'n', 'taxa'], combos.map(([k, t]) => [keyLabel(k), t.length, t.join(';')])))}>
          {view === 'upset' && <UpSetChart sel={sel} combos={combos} onPick={(k, t) => setPicked({ label: keyLabel(k), taxa: t })} />}
          {view === 'venn' && <Venn sel={sel} combos={combos} onPick={(k, t) => setPicked({ label: keyLabel(k), taxa: t })} />}
          {view === 'jaccard' && <Jaccard sel={sel} />}
          {view === 'network' && <ListNetwork ctx={ctx} sel={sel} />}
        </Figure>
      </div>

      <div className="card">
        <h2>Set operations</h2>
        <div className="taglist" style={{ marginBottom: 10 }}>
          <button className="chip" onClick={() => setPicked(op('union'))}>Union</button>
          <button className="chip" onClick={() => setPicked(op('intersection'))}>Intersection</button>
          <button className="chip" onClick={() => setPicked(op('xor'))}>In exactly one</button>
          {sel.map((l, k) => <button key={l.id} className="chip" onClick={() => setPicked(op('distinct', k))}>Only {trunc(l.name, 22)}</button>)}
        </div>
        {picked ? (
          <div className="result">
            <h4>{picked.label} <span className="pill">{picked.taxa.length}</span></h4>
            <div className="taglist" style={{ margin: '6px 0 8px' }}>{picked.taxa.slice(0, 60).map((t) => <span key={t} className={'chip' + (ctx.selected.has(t) ? ' on' : '')} onClick={() => ctx.toggle(t)}>{t}</span>)}{picked.taxa.length > 60 && <span className="muted small">+{picked.taxa.length - 60} more</span>}</div>
            <div className="row">
              <button className="btn small" onClick={() => navigator.clipboard?.writeText(picked.taxa.join('\n'))}>Copy</button>
              <button className="btn small" onClick={() => download(`${picked.label.replace(/[^\w∩ -]+/g, '_')}.csv`, toCsv(['taxon'], picked.taxa.map((t) => [t])))}>CSV</button>
              <button className="btn small" onClick={() => ctx.setSelected(new Set(picked.taxa))}>Select in all views</button>
              <button className="btn small" onClick={() => add(picked.label, picked.taxa, 'set operation')}>Save as new list</button>
            </div>
          </div>
        ) : <p className="small muted" style={{ margin: 0 }}>Pick an operation, or click a bar or region in the comparison above.</p>}
      </div>

      <div className="card"><Membership ctx={ctx} sel={sel} all={all} /></div>
    </>
  );
}

function UpSetChart({ sel, combos, onPick }: { sel: TaxonList[]; combos: [string, string[]][]; onPick: (k: string, t: string[]) => void }) {
  const shown = combos.slice(0, 30);
  const rowH = 24, barH = 160, m = { l: 190, t: 18 };
  const colW = Math.max(18, Math.min(38, 560 / Math.max(1, shown.length)));
  const W = m.l + shown.length * colW + 20;
  const H = m.t + barH + 14 + sel.length * rowH + 10;
  const maxC = Math.max(1, ...shown.map((c) => c[1].length));
  const maxS = Math.max(1, ...sel.map((l) => l.taxa.length));
  const y = lin(0, maxC, m.t + barH, m.t);
  const dotY = (k: number) => m.t + barH + 14 + k * rowH + rowH / 2;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="UpSet plot of lists" style={{ maxWidth: Math.max(W, 420) }}>
      {niceTicks(0, maxC, 4).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - 10} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
      {sel.map((_, k) => k % 2 === 0 && <rect key={k} x={m.l} y={dotY(k) - rowH / 2} width={W - m.l - 10} height={rowH} fill="var(--panel-2)" />)}
      {shown.map(([key, taxa], c) => {
        const cx = m.l + c * colW + colW / 2;
        const on = sel.map((_, k) => key[k] === '1');
        const ks = on.map((o, k) => (o ? k : -1)).filter((k) => k >= 0);
        return (
          <g key={key} style={{ cursor: 'pointer' }} onClick={() => onPick(key, taxa)}
            onMouseMove={(e) => showTip(e, `<b>${taxa.length}</b> taxa in ${sel.filter((_, k) => on[k]).map((l) => esc(l.name)).join(' ∩ ')} only<br>${taxa.slice(0, 10).map(esc).join(', ')}${taxa.length > 10 ? '…' : ''}`)} onMouseLeave={hideTip}>
            <rect x={cx - colW * 0.36} width={colW * 0.72} y={y(taxa.length)} height={y(0) - y(taxa.length)} rx={2} fill={ks.length === sel.length ? 'var(--teal)' : ks.length === 1 ? listColor(ks[0]) : 'var(--violet)'} />
            <text x={cx} y={y(taxa.length) - 3} textAnchor="middle" fontSize={10}>{taxa.length}</text>
            {sel.map((_, k) => <circle key={k} cx={cx} cy={dotY(k)} r={5.5} fill={on[k] ? 'var(--ink)' : 'var(--line-strong)'} />)}
            {ks.length > 1 && <line x1={cx} x2={cx} y1={dotY(ks[0])} y2={dotY(ks[ks.length - 1])} stroke="var(--ink)" strokeWidth={2} />}
          </g>
        );
      })}
      {sel.map((l, k) => {
        const w = (l.taxa.length / maxS) * 50;
        return (
          <g key={l.id}>
            <rect x={m.l - 8 - w} y={dotY(k) - 6} width={w} height={12} fill={listColor(k)} opacity={0.8} />
            <text x={m.l - 64} y={dotY(k) + 4} textAnchor="end" fontSize={11}>{trunc(l.name, 18)} ({l.taxa.length})</text>
          </g>
        );
      })}
    </svg>
  );
}

function Venn({ sel, combos, onPick }: { sel: TaxonList[]; combos: [string, string[]][]; onPick: (k: string, t: string[]) => void }) {
  const W = 520, H = 400, r = 120;
  const n = sel.length;
  const centers = n === 2 ? [[200, 200], [320, 200]] : [[200, 160], [320, 160], [260, 262]];
  const get = (key: string) => combos.find((c) => c[0] === key)?.[1] ?? [];
  // label positions for each exclusive region
  const regions: { key: string; x: number; y: number }[] = n === 2
    ? [{ key: '10', x: 150, y: 200 }, { key: '01', x: 370, y: 200 }, { key: '11', x: 260, y: 200 }]
    : [
      { key: '100', x: 150, y: 125 }, { key: '010', x: 370, y: 125 }, { key: '001', x: 260, y: 330 },
      { key: '110', x: 260, y: 120 }, { key: '101', x: 195, y: 235 }, { key: '011', x: 325, y: 235 }, { key: '111', x: 260, y: 195 },
    ];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Venn diagram" style={{ maxWidth: 560 }}>
      {centers.map(([x, y], k) => <circle key={k} cx={x} cy={y} r={r} fill={listColor(k)} fillOpacity={0.18} stroke={listColor(k)} strokeWidth={2} />)}
      {sel.map((l, k) => {
        const [x, y] = centers[k];
        const ly = n === 3 && k === 2 ? y + r + 20 : y - r - 10;
        return <text key={l.id} x={x + (n === 2 ? (k ? 30 : -30) : 0)} y={ly} textAnchor="middle" fontSize={13} fontWeight={700} style={{ fill: listColor(k) }}>{trunc(l.name, 26)} ({l.taxa.length})</text>;
      })}
      {regions.map((rg) => {
        const taxa = get(rg.key);
        return (
          <g key={rg.key} style={{ cursor: 'pointer' }} onClick={() => onPick(rg.key, taxa)}
            onMouseMove={(e) => showTip(e, `<b>${taxa.length}</b> taxa<br>${taxa.slice(0, 10).map(esc).join(', ')}${taxa.length > 10 ? '…' : ''}`)} onMouseLeave={hideTip}>
            <circle cx={rg.x} cy={rg.y} r={20} fill="var(--panel)" fillOpacity={0.85} stroke="var(--line-strong)" />
            <text x={rg.x} y={rg.y + 5} textAnchor="middle" fontSize={14} fontWeight={700}>{taxa.length}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Jaccard({ sel }: { sel: TaxonList[] }) {
  const n = sel.length, c = 64, m = 170;
  const W = m + n * c + 20, H = m + n * c + 20;
  const J = sel.map((a) => sel.map((b) => { const A = new Set(a.taxa); const inter = b.taxa.filter((t) => A.has(t)).length; const uni = new Set([...a.taxa, ...b.taxa]).size; return uni ? inter / uni : 0; }));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Jaccard similarity heatmap" style={{ maxWidth: Math.max(W, 380) }}>
      {sel.map((l, i) => (
        <g key={l.id}>
          <text x={m - 8} y={m + i * c + c / 2 + 4} textAnchor="end" fontSize={11}>{trunc(l.name, 22)}</text>
          <text transform={`translate(${m + i * c + c / 2},${m - 8}) rotate(-45)`} fontSize={11}>{trunc(l.name, 22)}</text>
          {sel.map((_, j) => (
            <g key={j}>
              <rect x={m + j * c} y={m + i * c} width={c - 2} height={c - 2} rx={4} fill={sequential(J[i][j])} />
              <text x={m + j * c + c / 2 - 1} y={m + i * c + c / 2 + 4} textAnchor="middle" fontSize={12} fontWeight={600} style={{ fill: J[i][j] > 0.55 ? '#fff' : '#0F172A' }}>{J[i][j].toFixed(2)}</text>
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}

function Membership({ ctx, sel, all }: { ctx: Ctx; sel: TaxonList[]; all: string[] }) {
  const { proc, da } = ctx;
  const sets = sel.map((l) => new Set(l.taxa));
  const idx = new Map(proc.taxa.map((t, i) => [t, i]));
  const callOf = new Map(da?.map((r) => [r.taxon, r]) ?? []);
  const rows = all.map((t) => ({ t, n: sets.filter((s) => s.has(t)).length, abund: idx.has(t) ? mean(proc.rel[idx.get(t)!]) : NaN, call: callOf.get(t) }))
    .sort((a, b) => b.n - a.n || (b.abund || 0) - (a.abund || 0));
  return (
    <>
      <div className="figure-head">
        <div><h2>Membership matrix</h2><p className="lede" style={{ margin: 0 }}>Which list each taxon is in, with its abundance and differential call in the loaded dataset (— = not in this dataset at the current rank).</p></div>
        <button className="btn small" onClick={() => download('list_membership.csv', toCsv(['taxon', ...sel.map((l) => l.name), 'n_lists', 'mean_rel_abundance', 'call'], rows.map((r) => [r.t, ...sets.map((s) => (s.has(r.t) ? 1 : 0)), r.n, isNaN(r.abund) ? '' : r.abund, r.call?.call ?? ''])))}>CSV</button>
      </div>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Taxon</th>{sel.map((l, k) => <th key={l.id} title={l.name}><i className="dot" style={{ background: listColor(k) }} />{trunc(l.name, 14)}</th>)}<th>lists</th><th>mean abund.</th><th>call</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.t} className={ctx.selected.has(r.t) ? 'sel' : ''} onClick={() => ctx.toggle(r.t)} style={{ cursor: 'pointer' }}>
                <td><b>{trunc(r.t, 34)}</b></td>
                {sets.map((s, k) => <td key={k} style={{ textAlign: 'center', color: listColor(k) }}>{s.has(r.t) ? '●' : ''}</td>)}
                <td>{r.n}/{sel.length}</td>
                <td>{isNaN(r.abund) ? '—' : (r.abund * 100).toFixed(2) + '%'}</td>
                <td>{r.call && r.call.call !== 'ns' ? <span className={'pill ' + r.call.call}>{r.call.call === 'up' ? '↑' : '↓'}</span> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Bipartite list–taxon network. */
function ListNetwork({ ctx, sel }: { ctx: Ctx; sel: TaxonList[] }) {
  const { da, st } = ctx;
  const { nodes, edges } = useMemo(() => {
    const call = new Map(da?.map((r) => [r.taxon, r.call]) ?? []);
    const taxa = [...new Set(sel.flatMap((l) => l.taxa))];
    const nodes: VNode[] = [
      ...sel.map((l, k) => ({ id: `list:${l.id}`, label: l.name, color: listColor(k), size: 11, shape: 'square' as const, group: '0', tip: `<b>${esc(l.name)}</b><br>${l.taxa.length} taxa` })),
      ...taxa.map((t) => {
        const c = call.get(t);
        const n = sel.filter((l) => l.taxa.includes(t)).length;
        return { id: t, label: t, size: 3.5 + n * 1.5, group: String(n), color: c === 'up' ? ctx.groupColor(st.groupB) : c === 'down' ? ctx.groupColor(st.groupA) : '#94A3B8', tip: `<b>${esc(t)}</b><br>in ${n} list(s)${c && c !== 'ns' ? `<br>${c === 'up' ? '↑' : '↓'} in ${esc(st.groupB)}` : ''}` };
      }),
    ];
    const edges: VEdge[] = sel.flatMap((l, k) => l.taxa.map((t) => ({ source: `list:${l.id}`, target: t, color: listColor(k), width: 1 })));
    return { nodes, edges };
  }, [sel, da, ctx.palette]);
  const [layout, setLayout] = useState<Layout>('force');
  // Arena3D: lists in one layer, taxa in another; NORMA: one annotation group per list
  const lab = useMemo(() => ({
    edges: sel.flatMap((l) => l.taxa.map((t) => ({ source: l.name, target: t, weight: 1, sourceLayer: 'Lists', targetLayer: 'Taxa' }))),
    groups: Object.fromEntries(sel.map((l) => [l.name, l.taxa])),
  }), [sel]);
  return (
    <>
      <div className="row" style={{ marginBottom: 6 }}><LayoutPick value={layout} onChange={setLayout} /><span className="small muted">Tip: “Layered (dagre)” or “Concentric” separate lists from shared taxa.</span></div>
      <NetworkView nodes={nodes} edges={edges} layout={layout} labels="hubs" selected={ctx.selected} onNodeClick={(id) => !id.startsWith('list:') && ctx.toggle(id)} title="List–taxon network" />
      <div style={{ marginTop: 10 }}><LabExports name="madame_lists" edges={lab.edges} layered groupings={{ lists: lab.groups }} note="Arena3D: lists and taxa in two layers. NORMA: one annotation group per list." /></div>
    </>
  );
}
