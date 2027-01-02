import { useMemo, useRef, useState } from 'react';
import type { SharedList } from '../../lib/io/share';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { exactIntersections, type EntitySet } from '../../lib/core/sets';
import { download, toCsv, toTsv } from '../../lib/io/export';
import { isStrArr } from '../../lib/io/sessionParts';
import { hitDirection } from '../../lib/methods/da';
import { mean } from '../../lib/stats/stats';
import { Overlap } from '../overlap/Overlap';
import { MAX_LISTS } from './limits';
import LabExports from '../network/LabExports';
import LayoutPick from '../network/LayoutPick';
import { isLayout, type Layout } from '../network/layouts';
import NetworkView, { type VEdge, type VNode } from '../network/NetworkView';
import { rowsNoun, sides } from '../compare/wording';
import { groupText } from '../../ui/groupText';
import { CopyButton, Empty, Field, Figure, Lede, RowButton, Seg, TAXON_COLORS, esc, hideTip, sequential, showTip, trunc, AllNone, PHONE_W, phoneName, useNarrow } from '../../ui';

export type TaxonList = SharedList;

const uid = () => Math.random().toString(36).slice(2, 9);
/** The colour of the group in which the taxa of a list are higher. Other lists go by their place among all lists, without
 * the first two colours: those are the colours of the compared groups. */
const listColor = (ctx: Ctx, l: TaxonList, place: number) => (l.group && ctx.levels.includes(l.group) ? ctx.groupColor(l.group) : TAXON_COLORS[2 + (place % (TAXON_COLORS.length - 2))]);
/** a ticked list with its colour, which is the same everywhere */
type Ticked = TaxonList & { color: string };
type NewList = Omit<TaxonList, 'id'>;

export default function Lists({ ctx }: { ctx: Ctx }) {
  const { lists, setLists, da, proc, st, selected } = ctx;
  // the first four of when the page opened are ticked until the user ticks others; lists that are gone do not count
  const [guess] = useState(() => lists.slice(0, 4).map((l) => l.id));
  const [ticked, setActive] = useKept<string[] | null>('lists compared', null, (v) => v === null || isStrArr(v));
  const active = useMemo(() => {
    const there = ticked?.filter((id) => lists.some((l) => l.id === id));
    return there && (there.length || !ticked!.length) ? there : guess;
  }, [ticked, lists, guess]);
  const [paste, setPaste] = useState('');
  const head = useRef<HTMLHeadingElement>(null); // takes the focus when the button that had it is gone
  const [pasteName, setPasteName] = useState('');
  const [msg, setMsg] = useState('');

  const addAll = (wanted: NewList[]) => {
    const next = [...lists], added: string[] = [];
    for (const { name, taxa, source, group } of wanted) {
      if (next.length >= MAX_LISTS) { setMsg(`At most ${MAX_LISTS} lists: delete one first.`); break; }
      const clean = [...new Set(taxa.map((t) => t.trim()).filter(Boolean))];
      if (!clean.length) { setMsg(`“${name}” would be empty: nothing added.`); continue; }
      let n = name, k = 2;
      while (next.some((l) => l.name === n)) n = `${name} (${k++})`;
      const l: TaxonList = { id: uid(), name: n, taxa: clean, source, group };
      next.push(l);
      added.push(l.id);
      setMsg('');
    }
    if (!added.length) return;
    setLists(next);
    setActive([...active, ...added].slice(-6));
  };
  const add = (name: string, taxa: string[], source: string) => addAll([{ name, taxa, source }]);
  const sigOf = (m: string) => (da ? da.filter((r) => r.methods[m as keyof typeof r.methods].q < st.alpha).map((r) => r.taxon) : []);
  const topN = () => proc.rel.map((r, i) => [mean(r), i] as [number, number]).sort((a, b) => b[0] - a[0]).slice(0, st.topN).map(([, i]) => proc.taxa[i]);

  // hits per direction: the agreement of the methods, or the only method of this design
  const called = (dir: 'up' | 'down') => (da ?? []).filter((r) => hitDirection(r, ctx.methods, st.alpha) === dir).map((r) => r.taxon);
  const up = called('up'), down = called('down'), side = sides(ctx), several = ctx.methods.length > 1;

  const sel = useMemo(() => lists.map((l, k): Ticked => ({ ...l, color: listColor(ctx, l, k) })).filter((l) => active.includes(l.id)), [lists, active, ctx.levels, ctx.palette]);
  const source = several ? 'consensus' : ctx.methods[0]?.name ?? '';
  const higherIn = (g: string) => (ctx.contrast.numeric ? undefined : g);
  const answers = da ? [
    { label: side.up, name: side.up, taxa: up, source, group: higherIn(st.groupB) },
    { label: side.down, name: side.down, taxa: down, source, group: higherIn(st.groupA) },
  ] : [];
  const offers: (NewList & { label: string })[] = [
    ...answers,
    ...(da ? ctx.methods.map((m) => ({ label: `Found by ${m.name}`, name: `${m.short} hits`, taxa: sigOf(m.id), source: m.name })) : []),
    ...(da && several ? [{ label: 'Found by every method', name: 'All active methods agree', taxa: ctx.methods.reduce((acc, m) => { const s = new Set(sigOf(m.id)); return acc.filter((t) => s.has(t)); }, proc.taxa), source: 'intersection' }] : []),
    { label: 'Most abundant', name: `Top ${st.topN} abundant`, taxa: topN(), source: 'abundance' },
    { label: 'Selected now', name: 'Selection', taxa: [...selected], source: 'selection' },
  ];
  const noun = (n: number) => `${n} ${rowsNoun(ctx.ds, proc, n)}`;

  return (
    <>
      <div className="card">
        <h2 ref={head} tabIndex={-1}>Your lists <span className="muted">({lists.length} of {MAX_LISTS})</span></h2>
        <p className="lede">{lists.length > 1 && 'Tick two or more lists to compare them. '}They are kept in this browser.</p>
        <div className="beside">
          <div>
            {lists.length === 0
              ? <Empty text={`No lists yet.${answers.length ? ' Start with the taxa that go up and the taxa that go down.' : ' Add one from this analysis, or paste your own.'}`}>
                {up.length > 0 && down.length > 0 && <button className="btn primary" onClick={() => { addAll(answers); head.current?.focus({ preventScroll: true }); }}>Add both lists</button>}
              </Empty>
              : lists.length > 1 && <p className="small muted">Compare: <AllNone onAll={() => setActive(lists.map((l) => l.id))} onNone={() => setActive([])} /></p>}
            {lists.map((l) => (
              <div key={l.id} className="list-row">
                <input type="checkbox" checked={active.includes(l.id)} onChange={(e) => setActive(e.target.checked ? [...active, l.id] : active.filter((x) => x !== l.id))} aria-label={`Compare ${l.name}`} />
                <i style={{ background: listColor(ctx, l, lists.indexOf(l)) }} />
                <input className="list-name" value={l.name} onChange={(e) => setLists(lists.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)))} aria-label="List name" title="Click to rename" />
                <span className="small muted">{l.taxa.length} {l.taxa.length === 1 ? 'taxon' : 'taxa'}</span>
                <span className="list-actions">
                  <button className="btn small" title="Select these taxa in every view" onClick={() => ctx.setSelected(new Set(l.taxa.filter((t) => proc.taxa.includes(t))))}>Select</button>
                  <button className="btn small" title="Download as CSV" onClick={() => download(`${l.name}.csv`, toCsv(['taxon'], l.taxa.map((t) => [t])))}>CSV</button>
                  <button className="btn small" title="Delete" aria-label={`Delete ${l.name}`} onClick={() => { setLists(lists.filter((x) => x.id !== l.id)); setActive(active.filter((x) => x !== l.id)); head.current?.focus({ preventScroll: true }); }}>✕</button>
                </span>
                <div className="small muted list-preview" title={l.taxa.join(', ')}>From {l.source}: {trunc(l.taxa.join(', '), 90)}</div>
              </div>
            ))}
            {lists.length > 0 && lists.length < 2 && <p className="note info">Add one more list to compare the two.</p>}
          </div>
          <div>
            <h3>Add from this analysis</h3>
            <ul className="plain-list">{offers.filter((o) => o.taxa.length > 0).map((o) => (
              <li key={o.name}><span>{o.label}</span><span className="count">{noun(o.taxa.length)}</span><button className="btn small" aria-label={`Add the list: ${o.label}`} onClick={() => addAll([o])}>Add</button></li>
            ))}</ul>
            <details className="about">
              <summary>Paste a list from a paper or another tool</summary>
              <div>
                <Field label="Taxa, one per line or separated by commas"><textarea rows={4} placeholder="Faecalibacterium, Roseburia, Escherichia-Shigella" value={paste} onChange={(e) => setPaste(e.target.value)} /></Field>
                <Field label="Name of the list"><input type="text" placeholder="Pasted list" value={pasteName} onChange={(e) => setPasteName(e.target.value)} /></Field>
                <button className="btn" disabled={!paste.trim()} onClick={() => { add(pasteName || 'Pasted list', paste.split(/[\n,;\t]+/), 'pasted'); setPaste(''); setPasteName(''); }}>Add the list</button>
              </div>
            </details>
            {msg && <p className="note" role="status">{msg}</p>}
          </div>
        </div>
      </div>
      {sel.length >= 2 && <Compare ctx={ctx} sel={sel} add={add} />}
    </>
  );
}

type Op = 'union' | 'intersection' | 'xor' | 'distinct';

function Compare({ ctx, sel, add }: { ctx: Ctx; sel: Ticked[]; add: (n: string, t: string[], s: string) => void }) {
  const [chosen, setView] = useKept<'upset' | 'venn' | 'jaccard' | 'network'>('view lists figure', 'upset', (v) => ['upset', 'venn', 'jaccard', 'network'].includes(v));
  const view = chosen === 'venn' && sel.length > 3 ? 'upset' : chosen;
  const [clicked, setClicked] = useState<{ key: string } | null>(null); // a bar or region of the chart
  const [chosenOp, setAsked] = useKept('view lists operation', ''); // an operation, or the id of a list
  const sets = sel.map((l) => new Set(l.taxa));
  const all = [...new Set(sel.flatMap((l) => l.taxa))];
  const entitySets = useMemo(() => sel.map((l): EntitySet => ({ id: l.id, name: l.name, members: new Set(l.taxa), color: l.color })), [sel]);
  const combos = useMemo(() => exactIntersections(entitySets).map((x): [string, string[]] => [x.key, x.entities]).sort((a, b) => b[1].length - a[1].length), [entitySets]);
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

  const shared = op('intersection').taxa.length;
  const known = ['union', 'intersection', 'xor'].includes(chosenOp) || sel.some((l) => l.id === chosenOp); // its list can be unticked or deleted
  const asked = known ? chosenOp : shared ? 'intersection' : 'union';
  const region = clicked && combos.find(([k]) => k === clicked.key && k.length === sel.length);
  const picked = region ? { label: keyLabel(region[0]), taxa: region[1] }
    : asked === 'union' || asked === 'intersection' || asked === 'xor' ? op(asked) : op('distinct', sel.findIndex((l) => l.id === asked));
  const switcher = <Seg value={view} options={[{ value: 'upset', label: 'UpSet' }, ...(sel.length <= 3 ? [{ value: 'venn' as const, label: 'Venn' }] : []), { value: 'jaccard', label: 'Similarity' }, { value: 'network', label: 'Network' }]} onChange={(v) => { setView(v); setClicked(null); }} />;
  const operations = (
    <div>
      <h3>{view === 'upset' ? 'Or combine whole lists' : 'See and save the taxa'}</h3>
      <div className="fields"><Field label="Show the taxa"><select value={region ? '' : asked} onChange={(e) => { setAsked(e.target.value); setClicked(null); }}>
        {region && <option value="">{picked.label}</option>}
        <option value="intersection">In every list (intersection)</option>
        <option value="union">In any list (union)</option>
        <option value="xor">In exactly one list</option>
        {sel.map((l) => <option key={l.id} value={l.id}>Only in {trunc(l.name, 30)}</option>)}
      </select></Field></div>
      <p><b>{picked.taxa.length} {picked.taxa.length === 1 ? 'taxon' : 'taxa'}</b>{picked.taxa.length > 0 && '. Click one to select it in every view.'}</p>
      {picked.taxa.length > 0 && <>
        <div className="taglist">{picked.taxa.slice(0, 60).map((t) => <button key={t} type="button" className={'chip' + (ctx.selected.has(t) ? ' on' : '')} aria-pressed={ctx.selected.has(t)} onClick={() => ctx.toggle(t)}>{t}</button>)}{picked.taxa.length > 60 && <span className="muted small">and {picked.taxa.length - 60} more</span>}</div>
        <div className="row">
          <button className="btn small" onClick={() => add(picked.label, picked.taxa, 'set operation')}>Save as new list</button>
          <button className="btn small" onClick={() => ctx.setSelected(new Set(picked.taxa))}>Select all</button>
          <CopyButton className="btn small" text={picked.taxa.join('\n')} />
          <button className="btn small" onClick={() => download(`${picked.label.replace(/[^\w∩ -]+/g, '_')}.csv`, toCsv(['taxon'], picked.taxa.map((t) => [t])))}>CSV</button>
        </div>
      </>}
    </div>
  );

  return (
    <>
      <div className="card">
        <h2>{shared || 'None'} of {all.length} taxa {shared === 1 ? 'is' : 'are'} in {sel.length === 2 ? 'both' : `all ${sel.length}`} lists</h2>
        {view === 'upset' ? <div className="sub"><Overlap ctx={ctx} name="lists_upset" title="Overlap" sets={entitySets} noun={(n) => (n === 1 ? 'taxon' : 'taxa')} tools={switcher} selects={false} onLists aside={operations} empty="These lists are empty."
          subtitle="Each row is one of your lists." notes={[['member', 'the name is in the list'], ['no', 'the name is not in the list, which does not say why'], ['sources', sel.map((l) => `${l.name}: ${l.source}`).join('; ')]]} /></div>
        : <div className={view === 'network' ? 'sub' : 'beside sub'}>
          <Figure title="Overlap" name={`lists_${view}`} tools={switcher}
            subtitle={view === 'venn' ? 'Each number counts the taxa in exactly that region. Click it to see them.' : view === 'network' ? 'Lists (squares) linked to their taxa (circles). Shared taxa sit between their lists; the colour shows the group where a taxon is higher.' : 'Jaccard similarity of each pair of lists: shared taxa divided by all their taxa.'}
            onCsv={() => download('list_combinations.tsv', toTsv(['combination', 'n', 'taxa'], combos.map(([k, t]) => [keyLabel(k), t.length, t.join(';')])))}>
            {view === 'venn' && <Venn sel={sel} combos={combos} onPick={(key) => setClicked({ key })} />}
            {view === 'jaccard' && <Jaccard sel={sel} />}
            {view === 'network' && <ListNetwork ctx={ctx} sel={sel} />}
          </Figure>
          {operations}
        </div>}
      </div>

      <div className="card"><Membership ctx={ctx} sel={sel} all={all} /></div>
    </>
  );
}

function Venn({ sel, combos, onPick }: { sel: Ticked[]; combos: [string, string[]][]; onPick: (k: string) => void }) {
  const narrow = useNarrow();
  const W = 520, H = 412, r = 120;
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
    <svg viewBox={narrow ? `75 0 370 ${H}` : `0 0 ${W} ${H}`} role="img" aria-label="Venn diagram" className="small-plot" style={{ maxWidth: 560 }}>
      {sel.map(({ id, color }, k) => <circle key={id} cx={centers[k][0]} cy={centers[k][1]} r={r} fill={color} fillOpacity={0.18} stroke={color} strokeWidth={2} />)}
      {sel.map((l, k) => {
        const [x, y] = centers[k];
        const ly = n === 3 && k === 2 ? y + r + 20 : y - r - 10;
        return <text key={l.id} x={x + (n === 2 || (narrow && k < 2) ? (k ? 30 : -30) : 0)} y={ly} textAnchor="middle" fontSize={13} fontWeight={700}>{trunc(l.name, narrow ? 14 : 26)} ({l.taxa.length})</text>;
      })}
      {regions.map((rg) => {
        const taxa = get(rg.key);
        return (
          <g key={rg.key} style={{ cursor: 'pointer' }} onClick={() => taxa.length && onPick(rg.key)}
            onMouseMove={(e) => showTip(e, `<b>${taxa.length}</b> taxa<br>${taxa.slice(0, 10).map(esc).join(', ')}${taxa.length > 10 ? '…' : ''}`)} onMouseLeave={hideTip}>
            <circle cx={rg.x} cy={rg.y} r={20} fill="var(--panel)" fillOpacity={0.85} stroke="var(--line-strong)" />
            <text x={rg.x} y={rg.y + 5} textAnchor="middle" fontSize={14} fontWeight={700}>{taxa.length}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Jaccard({ sel }: { sel: Ticked[] }) {
  const narrow = useNarrow();
  const n = sel.length, m = narrow ? 118 : 140, c = narrow ? Math.max(34, Math.min(64, (PHONE_W - m - 70) / n)) : 64, top = 100;
  const W = m + n * c + (narrow ? 70 : 80), H = top + n * c + 6;
  const J = sel.map((a) => sel.map((b) => { const A = new Set(a.taxa); const inter = b.taxa.filter((t) => A.has(t)).length; const uni = new Set([...a.taxa, ...b.taxa]).size; return uni ? inter / uni : 0; }));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Jaccard similarity heatmap" className="small-plot" style={{ maxWidth: W * 1.1 }}>
      {sel.map((l, i) => (
        <g key={l.id}>
          <text x={m - 8} y={top + i * c + c / 2 + 4} textAnchor="end" fontSize={12}>{narrow ? phoneName(l.name) : trunc(l.name, 20)}</text>
          <text transform={`translate(${m + i * c + c / 2},${top - 8}) rotate(-45)`} fontSize={12}>{trunc(l.name, 20)}</text>
          {sel.map((_, j) => (
            <g key={j}>
              <rect x={m + j * c} y={top + i * c} width={c - 2} height={c - 2} rx={4} fill={sequential(J[i][j])} />
              <text x={m + j * c + c / 2 - 1} y={top + i * c + c / 2 + 4} textAnchor="middle" fontSize={12} fontWeight={600} style={{ fill: J[i][j] > 0.55 ? '#fff' : '#0F172A' }}>{J[i][j].toFixed(2)}</text>
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}

function Membership({ ctx, sel, all }: { ctx: Ctx; sel: Ticked[]; all: string[] }) {
  const { proc, da } = ctx;
  const sets = sel.map((l) => new Set(l.taxa));
  const idx = new Map(proc.taxa.map((t, i) => [t, i]));
  const callOf = new Map(da?.map((r) => [r.taxon, r]) ?? []);
  const rows = all.map((t) => ({ t, n: sets.filter((s) => s.has(t)).length, abund: idx.has(t) ? mean(proc.rel[idx.get(t)!]) : NaN, call: callOf.get(t) }))
    .sort((a, b) => b.n - a.n || (b.abund || 0) - (a.abund || 0));
  return (
    <>
      <div className="figure-head">
        <div><h2>Which list is each taxon in?</h2><Lede more="Each taxon has its mean abundance and its result in the open data. A dash means that the taxon is not there at the current level.">With its abundance and result in the open data.</Lede></div>
        <button className="btn small" onClick={() => download('list_membership.csv', toCsv(['taxon', ...sel.map((l) => l.name), 'n_lists', 'mean_rel_abundance', 'call'], rows.map((r) => [r.t, ...sets.map((s) => (s.has(r.t) ? 1 : 0)), r.n, isNaN(r.abund) ? '' : r.abund, r.call ? hitDirection(r.call, ctx.methods, ctx.st.alpha) : ''])))}>Download CSV</button>
      </div>
      <div className="scroll">
        <table className="data">
          <thead><tr><th>Taxon</th>{sel.map((l) => <th key={l.id} title={l.name}><i className="dot" style={{ background: l.color }} />{trunc(l.name, 14)}</th>)}<th>Lists</th><th>Mean abundance</th><th>Result</th></tr></thead>
          <tbody>
            {rows.map((r) => { const dir = r.call ? hitDirection(r.call, ctx.methods, ctx.st.alpha) : 'ns'; return (
              <tr key={r.t} className={ctx.selected.has(r.t) ? 'sel' : ''} onClick={() => ctx.toggle(r.t)} style={{ cursor: 'pointer' }}>
                <td><RowButton pressed={ctx.selected.has(r.t)} onClick={() => ctx.toggle(r.t)}><b>{trunc(r.t, 34)}</b></RowButton></td>
                {sets.map((s, k) => <td key={k} style={{ textAlign: 'center', color: groupText(sel[k].color) }}>{s.has(r.t) ? '●' : ''}</td>)}
                <td>{r.n}/{sel.length}</td>
                <td>{isNaN(r.abund) ? '–' : (r.abund * 100).toFixed(2) + '%'}</td>
                <td>{dir !== 'ns' && <span className={'pill ' + dir}>{dir === 'up' ? '↑' : '↓'}</span>}</td>
              </tr>
            ); })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Bipartite list–taxon network. */
function ListNetwork({ ctx, sel }: { ctx: Ctx; sel: Ticked[] }) {
  const { da, st } = ctx;
  const { nodes, edges } = useMemo(() => {
    const side = sides(ctx);
    const call = new Map(da?.map((r) => [r.taxon, hitDirection(r, ctx.methods, st.alpha)]) ?? []);
    const taxa = [...new Set(sel.flatMap((l) => l.taxa))];
    const nodes: VNode[] = [
      ...sel.map((l) => ({ id: `list:${l.id}`, label: l.name, color: l.color, size: 11, shape: 'square' as const, group: '0', tip: `<b>${esc(l.name)}</b><br>${l.taxa.length} taxa` })),
      ...taxa.map((t) => {
        const c = call.get(t);
        const n = sel.filter((l) => l.taxa.includes(t)).length;
        return { id: t, label: t, size: 3.5 + n * 1.5, group: String(n), color: c === 'up' ? ctx.groupColor(st.groupB) : c === 'down' ? ctx.groupColor(st.groupA) : '#94A3B8', tip: `<b>${esc(t)}</b><br>in ${n} ${n === 1 ? 'list' : 'lists'}${c && c !== 'ns' ? `<br>${esc(c === 'up' ? side.up : side.down)}` : ''}` };
      }),
    ];
    const edges: VEdge[] = sel.flatMap((l) => l.taxa.map((t) => ({ source: `list:${l.id}`, target: t, color: l.color, width: 1 })));
    return { nodes, edges };
  }, [sel, da, ctx.palette, ctx.methods.length, ctx.contrast.title, st.alpha]);
  const [layout, setLayout] = useKept<Layout>('lists layout', 'force', isLayout);
  // Arena3D: lists in one layer, taxa in another; NORMA: one annotation group per list
  const lab = useMemo(() => ({
    edges: sel.flatMap((l) => l.taxa.map((t) => ({ source: l.name, target: t, weight: 1, sourceLayer: 'Lists', targetLayer: 'Taxa' }))),
    groups: Object.fromEntries(sel.map((l) => [l.name, l.taxa])),
  }), [sel]);
  return (
    <>
      <div className="row"><LayoutPick value={layout} onChange={setLayout} /><span className="small muted">Tip: “Layered (dagre)” or “Concentric” separate lists from shared taxa.</span></div>
      <NetworkView nodes={nodes} edges={edges} layout={layout} labels="hubs" selected={ctx.selected} onNodeClick={(id) => !id.startsWith('list:') && ctx.toggle(id)} title="List–taxon network" />
      <div className="row"><LabExports name="madame_lists" edges={lab.edges} layered groupings={{ lists: lab.groups }} note="Arena3D: lists and taxa in two layers. NORMA: one annotation group per list." /></div>
    </>
  );
}
