// CRISPR & proviruses: the immune side of virus–host interactions and the viruses living inside their hosts.
//   - CRISPR arrays and Cas systems of the hosts (MinCED, CRISPRCasTyper; any spacer table or FASTA)
//   - spacer–virus matching against the vOTU sequences (in a Web Worker), as an immunity network and as host evidence
//   - spacer sharing between samples (arrays assembled per sample): who keeps, who gains spacers
//   - proviruses: integrated (CheckV/geNomad) and induced (PropagAtE) share of the virome per sample and group
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { addCrisprFile, crisprExample, crisprHostEvidence, emptyCrispr, hostSubtypes, parseProphageActivity, spacerSharing, subtypeClass, type SpacerMatch } from '../../lib/core/crispr';
import { parseFasta } from '../../lib/core/marker';
import { parseGrid } from '../../lib/core/parse';
import { viromeExample } from '../../data/virome';
import { download, toTsv } from '../../lib/io/export';
import { median } from '../../lib/stats/stats';
import { idOf, useTask } from '../../workers/useTask';
import { About, Empty, Field, Figure, TAXON_COLORS, TaskProgress, esc, fmtPct, hideTip, lin, niceTicks, sequential, showTip, trunc, useRowCap, PHONE_W, useNarrow } from '../../ui';
import LabExports from '../network/LabExports';
import { AddFiles, FileReport, useFocusResults } from '../integrate/AddFiles';
import NetworkView, { type VEdge, type VNode } from '../network/NetworkView';

export default function Crispr({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const cr = dsAll.crispr;
  const [err, setErr] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const upload = async (files: File[]) => {
    setErr('');
    let d = dsAll.crispr ?? emptyCrispr();
    let seqs = dsAll.sequences;
    let activity = dsAll.prophageActivity;
    const msgs: string[] = [];
    for (const f of files) {
      try {
        const text = await f.text();
        if (text.trimStart().startsWith('>') && /virus|votu|phage|contig|genomad|viral/i.test(f.name + text.slice(0, 200)) && !/spacer/i.test(f.name)) {
          const s = parseFasta(text); seqs = { ...(seqs ?? {}), ...s };
          msgs.push(`${f.name}: ${Object.keys(s).length} viral sequences (${dsAll.features.filter((x) => s[x]).length} match the table's vOTUs)`);
          continue;
        }
        const g = (() => { try { return parseGrid(text); } catch { return null; } })();
        const act = g && parseProphageActivity(g);
        if (act) {
          activity = { ...activity, ...act.records };
          msgs.push(`${f.name}: PropagAtE activity for ${act.n} prophages`);
          continue;
        }
        const r = addCrisprFile(d, text, f.name, dsAll.samples);
        d = r.data; msgs.push(`${f.name}: ${r.kind} (${r.n})`);
      } catch (e) { setErr((e as Error).message); }
    }
    ctx.patchDataset({ ...dsAll, crispr: d, sequences: seqs, prophageActivity: activity });
    setLog((l) => [...msgs, ...l].slice(0, 8));
  };
  const loadExample = () => {
    const v = dsAll.kind === 'virome' && dsAll.virome ? dsAll : viromeExample();
    const { sequences, crispr } = crisprExample(v);
    const name = v === dsAll ? v.name : 'Example: IBD virome with host CRISPR arrays (simulated)';
    ctx.loadDataset({ ...v, name, sequences: { ...(v.sequences ?? {}), ...sequences }, crispr, notes: [...v.notes, 'CRISPR arrays, spacers and vOTU sequences are simulated: about half of the spacers come from the phages of the host, with 0–2 mismatches.'] });
  };

  const proviruses = !!dsAll.virome && Object.values(dsAll.virome).some((v) => v.provirus);
  useFocusResults(!!cr);
  return (
    <>
      <FileReport read={log} problems={err ? [err] : []} />
      {cr && <Matching ctx={ctx} />}
      {(cr || proviruses) && <div className={cr && proviruses ? 'grid2' : undefined}>
        {cr && <CasSystems ctx={ctx} />}
        {proviruses && <Proviruses ctx={ctx} />}
      </div>}
      {cr && cr.arrays.some((a) => a.sample) && <Sharing ctx={ctx} />}
      {cr && <ArrayTable ctx={ctx} />}
      <div className="card">
        <h2>{cr ? 'Add more CRISPR or provirus files' : 'Add your CRISPR files'}</h2>
        {!cr && <p className="lede">Bacteria keep a piece of the viruses they survived. Match these spacers to viral genomes to see which host is immune to which virus.</p>}
        <AddFiles title="Choose or drop CRISPR and provirus files" onFiles={upload}
          formats={<>MinCED or CRISPRCasTyper output, spacer FASTA or table, vOTU FASTA (for matching), PropagAtE output. Several at once.</>}>
          <button className="btn" onClick={loadExample}>Load the simulated example</button>
        </AddFiles>
        <About title="Formats and methods">
          <p>Bacteria record past viral infections as spacers in their CRISPR arrays. Matching spacers to viral genomes shows which host is immune to which virus, complementing host predictions; spacers shared or gained between samples show how immunity changes. Proviruses show the viruses integrated in their hosts and, with PropagAtE, which are being induced.</p>
          <p>Accepted: MinCED output, CRISPRCasTyper <code>crisprs_all.tab</code> and <code>cas_operons.tab</code>, spacer FASTA or table, a contig-to-genome table, GTDB-Tk summary, vOTU FASTA (for matching) and PropagAtE output. <a href="#help/crispr">See the formats with examples</a>.</p>
          <p>Files are read in your browser. The example adds simulated CRISPR arrays to the virome {dsAll.kind === 'virome' ? 'already loaded' : 'example'}.</p>
        </About>
      </div>
    </>
  );
}

function Summary({ ctx }: { ctx: Ctx }) {
  const cr = ctx.dsAll.crispr!;
  const spacers = cr.arrays.reduce((s, a) => s + a.spacers.length, 0);
  const unique = new Set(cr.arrays.flatMap((a) => a.spacers)).size;
  const hosts = new Set([...cr.arrays.map((a) => a.host), ...cr.cas.map((c) => c.host)]).size;
  const subtypes = new Set([...cr.arrays.map((a) => a.subtype), ...cr.cas.map((c) => c.subtype)].filter(Boolean)).size;
  return (
    <div className="grid3">
      <div className="stat"><b>{cr.arrays.length.toLocaleString('en')}</b><span>CRISPR arrays</span></div>
      <div className="stat"><b>{spacers.toLocaleString('en')}</b><span>spacers ({unique.toLocaleString('en')} distinct)</span></div>
      <div className="stat"><b>{hosts.toLocaleString('en')}</b><span>host genomes / contigs</span></div>
      <div className="stat"><b>{subtypes}</b><span>Cas subtypes</span></div>
      <div className="stat"><b>{ctx.dsAll.sequences ? ctx.dsAll.features.filter((f) => ctx.dsAll.sequences![f]).length.toLocaleString('en') : 0}</b><span>vOTUs with a sequence</span></div>
    </div>
  );
}

function CasSystems({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const cr = ctx.dsAll.crispr!;
  const data = useMemo(() => {
    const hs = hostSubtypes(cr);
    const count = new Map<string, number>();
    let none = 0;
    hs.forEach((s) => { if (!s.size) none++; s.forEach((t) => count.set(t, (count.get(t) ?? 0) + 1)); });
    return { rows: [...count.entries()].sort((a, b) => b[1] - a[1]), none, hosts: hs.size };
  }, [cr]);
  if (!data.rows.length) return <div className="card"><h2>Cas systems of the hosts</h2><Empty text={<>No Cas subtype in the loaded files. Add CRISPRCasTyper <code>cas_operons.tab</code> or <code>crisprs_all.tab</code> (with a Prediction or Subtype column).</>} /></div>;
  const W = narrow ? PHONE_W : 500, rowH = 26, m = { l: 60, r: 40, t: 10, b: 30 }, H = m.t + m.b + data.rows.length * rowH;
  const x = lin(0, Math.max(...data.rows.map((r) => r[1])), m.l, W - m.r);
  return (
    <div className="card">
      <Figure title="Cas systems of the hosts" name="cas_subtypes" subtitle={`Host genomes or contigs with each Cas subtype (${data.hosts} hosts${data.none ? `, ${data.none} with arrays but no subtype` : ''}). Teal: class 1 (multi-protein: types I, III, IV); red: class 2 (single effector: II, V, VI).`}
        onCsv={() => download('cas_subtypes.tsv', toTsv(['subtype', 'class', 'hosts'], data.rows.map(([t, n]) => [t, subtypeClass(t), n])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Cas subtypes" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
          {niceTicks(0, Math.max(...data.rows.map((r) => r[1]))).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t}</text></g>)}
          {data.rows.map(([t, n], i) => (
            <g key={t} transform={`translate(0 ${m.t + i * rowH})`} onMouseMove={(e) => showTip(e, `<b>${esc(t)}</b> (${subtypeClass(t)})<br>${n} hosts`)} onMouseLeave={hideTip}>
              <text x={m.l - 8} y={rowH * 0.65} textAnchor="end" fontSize={12} fontWeight={600}>{t}</text>
              <rect x={m.l} y={4} width={x(n) - m.l} height={rowH - 8} rx={3} fill={subtypeClass(t) === 'Class 2' ? 'var(--coral)' : subtypeClass(t) === 'Class 1' ? 'var(--teal)' : 'var(--line-strong)'} />
              <text x={x(n) + 6} y={rowH * 0.65} fontSize={11} style={{ fill: 'var(--muted)' }}>{n}</text>
            </g>
          ))}
        </svg>
      </Figure>
    </div>
  );
}

function Matching({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const cr = dsAll.crispr!;
  const [mm, setMm] = useState(1);
  const [added, setAdded] = useState('');
  const { sequences, kind, features } = dsAll; // not dsAll itself: adding the host evidence must not drop the matches
  const viruses = useMemo(() => {
    const s = sequences ?? {};
    const ids = kind === 'virome' ? features.filter((f) => s[f]) : Object.keys(s);
    return Object.fromEntries(ids.map((f) => [f, s[f]]));
  }, [sequences, kind, features]);
  const nV = Object.keys(viruses).length;
  const task = useTask('crisprMatch', () => (nV ? { arrays: cr.arrays.map((a) => ({ id: a.id, host: a.host, spacers: a.spacers })), viruses, maxMm: mm } : null), JSON.stringify([idOf(cr), idOf(viruses), mm]), { auto: false, cache: true });
  const res = task.data as SpacerMatch[] | null;
  const pairs = useMemo(() => {
    if (!res) return null;
    const m = new Map<string, { host: string; virus: string; spacers: number; best: number }>();
    for (const r of res) { const k = `${r.host}\t${r.virus}`; const e = m.get(k) ?? { host: r.host, virus: r.virus, spacers: 0, best: 9 }; e.spacers++; e.best = Math.min(e.best, r.mismatches); m.set(k, e); }
    return [...m.values()].sort((a, b) => b.spacers - a.spacers);
  }, [res]);
  const { shown, note: more } = useRowCap(pairs ?? [], { first: 300 });
  const nSp = cr.arrays.reduce((s, a) => s + a.spacers.length, 0);
  const addEvidence = () => {
    if (!res || !dsAll.virome) return;
    const ev = crisprHostEvidence(res, cr.hostLineage);
    const virome = { ...dsAll.virome };
    let n = 0;
    for (const [v, lins] of Object.entries(ev)) {
      const rec = { ...(virome[v] ?? {}) };
      const hosts = [...(rec.hosts ?? [])];
      for (const l of lins) if (!hosts.some((h) => h.lineage[5] === l[5])) { hosts.push({ lineage: l }); n++; }
      rec.hosts = hosts;
      if (!rec.host) { rec.host = lins[0]; rec.hostMethod = 'CRISPR spacer match'; }
      virome[v] = rec;
    }
    ctx.patchDataset({ ...dsAll, virome });
    const nv = Object.keys(ev).length;
    setAdded(n ? `${n} new CRISPR host link(s) added for ${nv} matched vOTUs; they now count in the host summaries and the virus–host network on the Viruses page.` : `All ${nv} matched vOTUs already had these hosts (for example from iPHoP): CRISPR confirms them.`);
  };
  return (
    <div className="card">
      <h2>Who is immune to whom</h2>
      <p className="lede">A spacer that matches a virus means the host, or an ancestor, survived an infection by that virus or a close relative.</p>
      {!nV ? <Empty text={<>No viral sequences are loaded. Add a vOTU FASTA (e.g. geNomad <code>*_virus.fna</code> or your dereplicated vOTUs) with the box below; IDs should match the vOTU table.</>} /> : (
        <div className="fields">
          <Field label="Mismatches allowed"><select value={mm} onChange={(e) => setMm(+e.target.value)}>{[0, 1, 2].map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
          <button className="btn primary" onClick={task.busy ? task.cancel : task.run}>{task.busy ? 'Cancel' : `Match ${nSp.toLocaleString('en')} spacers to ${nV.toLocaleString('en')} vOTUs`}</button>
          {task.busy && <TaskProgress label="Searching spacers" progress={task.progress} compact />}
        </div>
      )}
      {task.error && <div className="note">{task.error}</div>}
      {res && pairs && (
        <>
          <p><b>{new Set(res.map((r) => r.host)).size} hosts</b> have spacers against <b>{new Set(res.map((r) => r.virus)).size.toLocaleString('en')} vOTUs</b> ({fmtPct(new Set(res.map((r) => r.virus)).size / nV)} of all). {new Set(res.map((r) => `${r.array}\t${r.spacer}`)).size.toLocaleString('en')} spacers ({fmtPct(new Set(res.map((r) => `${r.array}\t${r.spacer}`)).size / Math.max(1, nSp))}) have a match.</p>
          {pairs.length > 0 && <ImmunityNetwork ctx={ctx} pairs={pairs} />}
          <h3>{pairs.length.toLocaleString('en')} host–virus pairs</h3>
          <div className="row">
            {dsAll.virome && <button className="btn small" onClick={addEvidence}>Add as CRISPR host evidence to the virome</button>}
            <button className="btn small" onClick={() => download('crispr_spacer_matches.tsv', toTsv(['array', 'host', 'spacer', 'virus', 'mismatches', 'strand', 'position'], res.map((r) => [r.array, r.host, r.spacer + 1, r.virus, r.mismatches, r.strand, r.pos + 1])))}>All matches (TSV)</button>
          </div>
          {added && <p className="note info" role="status">{added}</p>}
          <div className="scroll" style={{ maxHeight: 300, marginTop: 10 }}>
            <table className="data"><thead><tr><th>Host</th><th>Virus</th><th>Matching spacers</th><th>Fewest mismatches</th><th>Virus taxonomy</th></tr></thead>
              <tbody>{shown.map((p) => <tr key={p.host + p.virus}><td>{trunc(p.host, 36)}</td><td>{p.virus}</td><td>{p.spacers}</td><td>{p.best}</td><td>{dsAll.virome?.[p.virus]?.taxonomy?.filter(Boolean).slice(-1)[0] ?? ''}</td></tr>)}</tbody></table>
          </div>
          {more}
        </>
      )}
      <h3>What was loaded</h3>
      <Summary ctx={ctx} />
      <About>
        <p>Each spacer is searched in every vOTU sequence on both strands, allowing a few mismatches (protospacers mutate to escape immunity).</p>
      </About>
    </div>
  );
}

function ImmunityNetwork({ ctx, pairs }: { ctx: Ctx; pairs: { host: string; virus: string; spacers: number; best: number }[] }) {
  const top = pairs.slice(0, 400);
  const hosts = [...new Set(top.map((p) => p.host))], viruses = [...new Set(top.map((p) => p.virus))];
  const fam = (v: string) => ctx.dsAll.virome?.[v]?.taxonomy?.filter(Boolean).slice(-1)[0] ?? 'unclassified';
  const fams = [...new Set(viruses.map(fam))];
  const nodes: VNode[] = [
    ...hosts.map((h) => ({ id: `host:${h}`, label: trunc(h.replace(/_MAG_\d+$/, ''), 22), color: 'var(--muted)', size: 7 + Math.min(10, top.filter((p) => p.host === h).length), shape: 'square' as const, group: 'host', named: true, tip: `<b>${esc(h)}</b><br>immune to ${top.filter((p) => p.host === h).length} vOTUs` })),
    ...viruses.map((v) => ({ id: `virus:${v}`, label: v, color: TAXON_COLORS[fams.indexOf(fam(v)) % TAXON_COLORS.length], size: 5, group: fam(v), tip: `<b>${esc(v)}</b><br>${esc(fam(v))}` })),
  ];
  const edges: VEdge[] = top.map((p) => ({ source: `host:${p.host}`, target: `virus:${p.virus}`, color: p.best === 0 ? 'var(--coral)' : 'var(--line-strong)', width: 0.8 + Math.min(3, p.spacers), tip: `${esc(p.host)} and ${esc(p.virus)}: ${p.spacers} spacer(s), ${p.best} mismatch(es)` }));
  return (
    <>
      <Figure title="Immunity network" name="crispr_immunity_network" subtitle={`Hosts (squares) linked to the vOTUs their spacers match (circles, coloured by viral family). Red edges: a perfect match; edge width: number of spacers. ${pairs.length > 400 ? 'The 400 strongest pairs are shown.' : ''}`}>
        <NetworkView nodes={nodes} edges={edges} layout="fcose" labels="hubs" title="CRISPR immunity network" />
        <div className="legend">{fams.slice(0, 12).map((f, k) => <span key={f}><i style={{ background: TAXON_COLORS[k % TAXON_COLORS.length], borderRadius: '50%' }} />{f}</span>)}{fams.length > 12 && <span>{fams.length - 12} more</span>}</div>
      </Figure>
      <LabExports name="madame_crispr_immunity" edges={top.map((p) => ({ source: p.host, target: p.virus, weight: p.spacers, sourceLayer: 'Hosts', targetLayer: 'Viruses' }))} layered
        groupings={{ 'viral family': Object.fromEntries(fams.map((f) => [f, viruses.filter((v) => fam(v) === f)])) }} note="Arena3D: hosts and viruses as two layers. NORMA: viruses grouped by family." />
    </>
  );
}

function Sharing({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { dsAll } = ctx;
  const cr = dsAll.crispr!;
  const order = useMemo(() => dsAll.samples.map((s, j) => ({ s, j, g: dsAll.metadata[s]?.[ctx.st.groupField] ?? '' })).filter((x) => cr.arrays.some((a) => a.sample === x.s)).sort((a, b) => a.g.localeCompare(b.g)), [dsAll, cr, ctx.st.groupField]);
  const sh = useMemo(() => spacerSharing(cr, order.map((o) => o.s)), [cr, order]);
  const n = order.length;
  if (n < 2) return null;
  const cell = Math.max(4, Math.min(16, (narrow ? 236 : 480) / n)), m = { l: 2, t: 4 }, W = m.l + n * cell + (narrow ? 102 : 110), H = m.t + n * cell + 6;
  const groups = [...new Set(order.map((o) => o.g))];
  const within: number[] = [], between: number[] = [];
  for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) { const v = sh.J[i][k]; if (Number.isFinite(v)) (order[i].g === order[k].g ? within : between).push(v); }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  return (
    <div className="card split">
      <Figure title="Spacer sharing between samples" name="crispr_spacer_sharing" subtitle={`Jaccard similarity of the spacer sets of ${n} samples (arrays assembled per sample), ordered by ${ctx.st.groupField || 'sample'}. Darker = more spacers in common.`}
        onCsv={() => download('crispr_spacer_sharing.tsv', toTsv(['sample', ...order.map((o) => o.s)], order.map((o, i) => [o.s, ...sh.J[i]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Spacer sharing heatmap" className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
          {order.map((o, i) => order.map((p, k) => (
            <rect key={i + '-' + k} x={m.l + k * cell} y={m.t + i * cell} width={cell} height={cell} fill={Number.isFinite(sh.J[i][k]) ? sequential(Math.sqrt(sh.J[i][k])) : 'var(--panel-2)'}
              onMouseMove={(e) => showTip(e, `<b>${esc(o.s)}</b> × <b>${esc(p.s)}</b><br>Jaccard ${Number.isFinite(sh.J[i][k]) ? sh.J[i][k].toFixed(3) : 'n/a'}`)} onMouseLeave={hideTip} />
          )))}
          {groups.map((g) => { const idx = order.map((o, i) => (o.g === g ? i : -1)).filter((i) => i >= 0); const y0 = m.t + idx[0] * cell, y1 = m.t + (idx[idx.length - 1] + 1) * cell; return <g key={g}><rect x={m.l + n * cell + 6} y={y0} width={6} height={y1 - y0} fill={ctx.groupColor(g)} /><text x={m.l + n * cell + 16} y={(y0 + y1) / 2 + 4} fontSize={12}>{trunc(g, 14)}</text></g>; })}
        </svg>
      </Figure>
        <div>
          <div className="grid3">
            <div className="stat"><b>{mean(within).toFixed(3)}</b><span>mean similarity within groups</span></div>
            <div className="stat"><b>{mean(between).toFixed(3)}</b><span>between groups</span></div>
            <div className="stat"><b>{Math.min(...sh.sizes)}–{Math.max(...sh.sizes)}</b><span>spacers per sample</span></div>
          </div>
          <p>Shared spacers mean shared host strains and infection history; private spacers are recent acquisitions.</p>
        </div>
    </div>
  );
}

function Proviruses({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, dsAll } = ctx;
  const v = dsAll.virome!;
  const act = dsAll.prophageActivity;
  const rows = useMemo(() => ds.samples.map((s, j) => {
    let tot = 0, pro = 0, active = 0;
    ds.features.forEach((f, i) => { const c = ds.counts[i][j]; tot += c; if (v[f]?.provirus) { pro += c; if (act?.[f]?.active) active += c; } });
    return { s, g: ds.metadata[s]?.[ctx.st.groupField] ?? '', frac: tot ? pro / tot : 0, act: tot ? active / tot : 0 };
  }), [ds, v, act, ctx.st.groupField]);
  const nPro = ds.features.filter((f) => v[f]?.provirus).length;
  const levels = ctx.levels.filter((l) => rows.some((r) => r.g === l));
  const W = narrow ? PHONE_W : 500, H = narrow ? 280 : 300, m = { l: 44, r: 10, t: 10, b: 36 };
  const ymax = Math.max(0.05, ...rows.map((r) => r.frac)) * 1.1;
  const y = lin(0, ymax, H - m.b, m.t), bw = (W - m.l - m.r) / Math.max(1, levels.length);
  return (
    <div className="card">
      <Figure title="Proviruses: integrated and induced" name="proviruses" subtitle={`Share of viral reads from vOTUs integrated in a host genome (${nPro} proviral vOTUs, from CheckV/geNomad), per sample.${act ? ' Darker dots: reads from prophages PropagAtE calls active (induced).' : ' Add PropagAtE output to see which prophages are being induced.'}`}
        onCsv={() => download('provirus_fraction.tsv', toTsv(['sample', 'group', 'proviral_fraction', 'active_fraction'], rows.map((r) => [r.s, r.g, r.frac, r.act])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Proviral fraction by group" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
          {niceTicks(0, ymax).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{Math.round(t * 100)}%</text></g>)}
          {levels.map((l, k) => {
            const vals = rows.filter((r) => r.g === l);
            const cx = m.l + (k + 0.5) * bw, col = ctx.groupColor(l);
            const med = vals.length ? median(vals.map((r) => r.frac)) : 0;
            return (
              <g key={l}>
                <line x1={cx - bw * 0.25} x2={cx + bw * 0.25} y1={y(med)} y2={y(med)} stroke={col} strokeWidth={3} />
                {vals.map((r, i) => <circle key={r.s} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.4} cy={y(r.frac)} r={3.5} fill={col} fillOpacity={0.6} onMouseMove={(e) => showTip(e, `<b>${esc(r.s)}</b><br>proviral ${fmtPct(r.frac)}${act ? `, active ${fmtPct(r.act)}` : ''}`)} onMouseLeave={hideTip} />)}
                {act && vals.map((r, i) => r.act > 0 ? <circle key={'a' + r.s} cx={cx + (((i * 37) % 100) / 100 - 0.5) * bw * 0.4} cy={y(r.act)} r={2.6} fill="var(--ink)" /> : null)}
                <text x={cx} y={H - 16} textAnchor="middle" fontSize={12}>{trunc(l, 16)}</text>
              </g>
            );
          })}
        </svg>
      </Figure>
    </div>
  );
}

function ArrayTable({ ctx }: { ctx: Ctx }) {
  const cr = ctx.dsAll.crispr!;
  const { shown, note: more } = useRowCap(cr.arrays, { first: 500 });
  return (
    <div className="card">
      <h2>Every CRISPR array</h2>
      <p className="lede">With its host, subtype, consensus repeat and number of spacers.</p>
      <div className="scroll">
        <table className="data"><thead><tr><th>Array</th><th>Host</th><th>Sample</th><th>Subtype</th><th>Repeat</th><th>Spacers</th><th>Source</th></tr></thead>
          <tbody>{shown.map((a) => <tr key={a.id}><td>{trunc(a.id, 40)}</td><td>{trunc(a.host, 28)}</td><td>{a.sample ?? ''}</td><td>{a.subtype ?? ''}</td><td><code>{trunc(a.repeat ?? '', 20)}</code></td><td>{a.spacers.length}</td><td>{a.tool}</td></tr>)}</tbody></table>
      </div>
      {more}
      <button className="btn small" style={{ marginTop: 12 }} onClick={() => download('crispr_spacers.tsv', toTsv(['array', 'host', 'sample', 'subtype', 'spacer_index', 'spacer'], cr.arrays.flatMap((a) => a.spacers.map((s, k) => [a.id, a.host, a.sample ?? '', a.subtype ?? '', k + 1, s])))) }>All spacers (TSV)</button>
    </div>
  );
}
