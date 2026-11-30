// Resistome: antimicrobial resistance genes per sample (or carried by MAGs), by drug class and mechanism; group
// comparisons; mobility (genes on plasmids); hosts; and hand-off to every other view as a dataset or second table.
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { exampleDataset } from '../../data/example';
import { addResistomeFile, emptyResistome, isMobile, resistomeDataset, resistomeExample, resistomeLayer, resistomeMatrix } from '../../lib/core/resistome';
import { download, toTsv } from '../../lib/io/export';
import { bh, mannWhitney } from '../../lib/stats/stats';
import { Figure, TAXON_COLORS, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc } from '../../ui';

export default function Resistome({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const r = dsAll.resistome;
  const [err, setErr] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const upload = async (files: FileList) => {
    setErr('');
    let res = dsAll.resistome ?? emptyResistome();
    const msgs: string[] = [];
    for (const f of Array.from(files)) {
      try {
        const x = addResistomeFile(res, await f.text(), f.name, dsAll.samples, dsAll.mags ? dsAll.features : []);
        res = x.res;
        const last = res.hits[res.hits.length - 1];
        msgs.push(`${f.name}: ${x.kind}, ${x.n} ${x.kind === 'plasmids' ? 'plasmid contigs' : 'genes'}${last && x.kind !== 'plasmids' && x.kind !== 'matrix' ? ` → ${last.ownerKind} “${last.owner}”` : ''}`);
      } catch (e) { setErr((e as Error).message); }
    }
    ctx.patchDataset({ ...dsAll, resistome: res });
    setLog((l) => [...msgs, ...l].slice(0, 10));
  };
  const unmatched = r ? [...new Set(r.hits.filter((h) => h.ownerKind === 'file').map((h) => h.owner))] : [];

  return (
    <>
      <div className="card">
        <h2>Resistome: antimicrobial resistance genes</h2>
        <p className="lede">Which resistance genes are present, against which drug classes and by which mechanism, how they differ between groups, which are on plasmids (mobile, transferable) and which genomes carry them. Load one resistance file per sample (from reads or assemblies) or per MAG; the sample or genome is recognised from the file name. Files are read in your browser.</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          <label className="drop">
            <input type="file" multiple onChange={(e) => { if (e.target.files?.length) upload(e.target.files); e.target.value = ''; }} />
            <b>Add resistance files</b>
            <span className="small muted">Several at once: RGI (CARD) main output or <code>gene_mapping_data.txt</code> (bwt), AMRFinderPlus output, a genes × samples ARG table with a class column, geNomad <code>plasmid_summary.tsv</code></span>
          </label>
          <div className="small muted" style={{ alignSelf: 'center' }}>
            <button className="btn small" onClick={() => { ctx.loadDataset(resistomeExample(exampleDataset())); ctx.goto('resistome'); }}>Load the simulated example</button>
            <div style={{ marginTop: 6 }}>IBD vs control with a simulated resistome. <a href="#help/format-resistome">Formats</a></div>
          </div>
        </div>
        {log.length > 0 && <ul className="issues">{log.map((m, i) => <li key={i} className="issue info"><span className="issue-tag">OK</span><span>{m}</span></li>)}</ul>}
        {unmatched.length > 0 && <div className="note">{unmatched.length} file(s) could not be assigned to a sample or genome of the loaded data ({unmatched.slice(0, 3).join(', ')}): include the sample ID in the file name.</div>}
        {err && <div className="note">{err}</div>}
        {r && r.hits.length > 0 && <Summary ctx={ctx} />}
      </div>
      {r && r.hits.length > 0 && <>
        <ByClass ctx={ctx} />
        <GroupTest ctx={ctx} />
        <Mobility ctx={ctx} />
        <Hosts ctx={ctx} />
        <GeneTable ctx={ctx} />
      </>}
    </>
  );
}

function useMatrix(ctx: Ctx) {
  const { dsAll } = ctx;
  return useMemo(() => {
    const m = resistomeMatrix(dsAll.resistome!, dsAll);
    const classes = [...new Set(m.genes.map((g) => m.meta[g].drugClass))];
    const byClass = classes.map((c) => dsAll.samples.map((_, j) => m.genes.reduce((s, g, i) => s + (m.meta[g].drugClass === c ? m.values[i][j] : 0), 0)));
    const order = classes.map((c, k) => ({ c, k, t: byClass[k].reduce((a, b) => a + b, 0) })).sort((a, b) => b.t - a.t);
    return { ...m, classes: order.map((o) => o.c), byClass: order.map((o) => byClass[o.k]), load: dsAll.samples.map((_, j) => m.values.reduce((s, row) => s + row[j], 0)) };
  }, [dsAll]);
}

function Summary({ ctx }: { ctx: Ctx }) {
  const r = ctx.dsAll.resistome!;
  const m = useMatrix(ctx);
  const pl = new Set(r.plasmids);
  const withContig = r.hits.filter((h) => h.contig);
  const mobile = withContig.filter((h) => isMobile(h, pl)).length;
  const withArgs = m.load.filter((v) => v > 0).length;
  return (
    <>
      <div className="grid3" style={{ marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
        <div className="stat"><b>{m.genes.length}</b><span>resistance genes</span></div>
        <div className="stat"><b>{m.classes.length}</b><span>drug classes</span></div>
        <div className="stat"><b>{withArgs} / {ctx.dsAll.samples.length}</b><span>samples with genes</span></div>
        <div className="stat"><b>{withContig.length ? fmtPct(mobile / withContig.length) : '—'}</b><span>of hits on plasmids</span></div>
        <div className="stat"><b style={{ fontSize: 15 }}>{m.unit}</b><span>abundance unit</span></div>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn small primary" onClick={() => { ctx.loadDataset(resistomeDataset(r, ctx.dsAll)); ctx.goto('composition'); }} title="Genes become the features (drug class → mechanism → gene family → gene): composition, diversity, differential abundance, networks and prediction all work on the resistome">Analyse the resistome in every view</button>
        <button className="btn small" onClick={() => { ctx.patchDataset({ ...ctx.dsAll, omics: [...(ctx.dsAll.omics ?? []).filter((l) => !l.name.startsWith('Resistome')), resistomeLayer(r, ctx.dsAll)] }); ctx.goto('integration'); }} title="Correlate resistance genes with taxa (which taxa carry or co-vary with which genes)">Link to taxa (Multi-omics)</button>
      </div>
    </>
  );
}

function ByClass({ ctx }: { ctx: Ctx }) {
  const m = useMatrix(ctx);
  const [share, setShare] = useState(false);
  const order = ctx.dsAll.samples.map((s, j) => ({ s, j, g: ctx.dsAll.metadata[s]?.[ctx.st.groupField] ?? '' })).sort((a, b) => a.g.localeCompare(b.g) || m.load[b.j] - m.load[a.j]);
  const top = m.classes.slice(0, 10);
  const W = 760, H = 300, mm = { l: 54, r: 10, t: 10, b: 36 };
  const bw = (W - mm.l - mm.r) / Math.max(1, order.length);
  const ymax = share ? 1 : Math.max(1, ...m.load) * 1.05;
  const y = lin(0, ymax, H - mm.b, mm.t);
  const col = (k: number) => (k < top.length ? TAXON_COLORS[k % TAXON_COLORS.length] : '#94A3B8');
  return (
    <div className="card">
      <Figure title="Resistance genes by drug class" name="resistome_classes" subtitle={`${share ? 'Share of each sample\'s resistance genes' : `Resistance gene abundance (${m.unit})`} per sample, by drug class, ordered by ${ctx.st.groupField || 'sample'}.`}
        tools={<div className="seg"><button className={!share ? 'on' : ''} onClick={() => setShare(false)}>Load</button><button className={share ? 'on' : ''} onClick={() => setShare(true)}>Share</button></div>}
        onCsv={() => download('resistome_by_class.tsv', toTsv(['sample', ...m.classes], ctx.dsAll.samples.map((s, j) => [s, ...m.byClass.map((r) => r[j])])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Resistance genes by drug class">
          {niceTicks(0, ymax).map((t) => <g key={t} className="axis"><line className="gridline" x1={mm.l} x2={W - mm.r} y1={y(t)} y2={y(t)} /><text x={mm.l - 6} y={y(t) + 4} textAnchor="end">{share ? `${Math.round(t * 100)}%` : t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
          {order.map((o, k) => {
            let acc = 0;
            const tot = m.load[o.j] || 1;
            return <g key={o.s}>{m.byClass.map((row, c) => { const v = share ? row[o.j] / tot : row[o.j]; const y0 = acc; acc += v; return v > 0 ? <rect key={c} x={mm.l + k * bw + 0.5} width={Math.max(0.5, bw - 1)} y={y(acc)} height={y(y0) - y(acc)} fill={col(c)}
              onMouseMove={(e) => showTip(e, `<b>${esc(o.s)}</b> · ${esc(o.g)}<br>${esc(m.classes[c])}: ${share ? fmtPct(v) : Math.round(row[o.j]).toLocaleString()}`)} onMouseLeave={hideTip} /> : null; })}</g>;
          })}
          {[...new Set(order.map((o) => o.g))].map((g) => { const ks = order.map((o, k) => (o.g === g ? k : -1)).filter((k) => k >= 0); const x0 = mm.l + ks[0] * bw, x1 = mm.l + (ks[ks.length - 1] + 1) * bw; return <g key={g}><line x1={x0 + 2} x2={x1 - 2} y1={H - mm.b + 8} y2={H - mm.b + 8} stroke={ctx.groupColor(g)} strokeWidth={4} /><text x={(x0 + x1) / 2} y={H - 8} textAnchor="middle" fontSize={11}>{trunc(g, 18)}</text></g>; })}
        </svg>
        <div className="legend">{top.map((c, k) => <span key={c}><i style={{ background: col(k) }} />{c}</span>)}{m.classes.length > top.length && <span><i style={{ background: '#94A3B8' }} />{m.classes.length - top.length} more</span>}</div>
      </Figure>
    </div>
  );
}

function GroupTest({ ctx }: { ctx: Ctx }) {
  const m = useMatrix(ctx);
  const { st, dsAll } = ctx;
  const ia = dsAll.samples.map((s, j) => (dsAll.metadata[s]?.[st.groupField] === st.groupA ? j : -1)).filter((j) => j >= 0);
  const ib = dsAll.samples.map((s, j) => (dsAll.metadata[s]?.[st.groupField] === st.groupB ? j : -1)).filter((j) => j >= 0);
  const rows = useMemo(() => {
    if (ia.length < 2 || ib.length < 2) return null;
    const items = [{ name: 'All resistance genes', v: m.load }, ...m.classes.map((c, k) => ({ name: c, v: m.byClass[k] }))];
    const res = items.map((it) => { const a = ia.map((j) => it.v[j]), b = ib.map((j) => it.v[j]); const ma = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length; return { name: it.name, ma, mb, fc: Math.log2((mb + 1) / (ma + 1)), p: mannWhitney(a, b).p }; });
    const q = bh(res.map((x) => x.p));
    return res.map((x, i) => ({ ...x, q: q[i] }));
  }, [m, ia.join(), ib.join()]);
  if (!rows) return <div className="card"><h2>Group comparison</h2><p className="muted">Choose two groups with at least two samples each under Compare ▾.</p></div>;
  const tot = rows[0];
  const W = 420, H = 240, mm = { l: 54, r: 10, t: 10, b: 34 };
  const vals = [...ia, ...ib].map((j) => m.load[j]);
  const ymax = Math.max(1, ...vals) * 1.08, y = lin(0, ymax, H - mm.b, mm.t);
  const xs = [st.groupA, st.groupB];
  return (
    <div className="card">
      <Figure title={`Resistance load: ${st.groupB} vs ${st.groupA}`} name="resistome_groups" subtitle={`Total resistance gene abundance per sample (${m.unit}); Wilcoxon p = ${fmtP(tot.p)}. The table tests each drug class (Wilcoxon, Benjamini–Hochberg FDR).`}
        onCsv={() => download('resistome_group_tests.tsv', toTsv(['drug_class', `mean_${st.groupA}`, `mean_${st.groupB}`, 'log2FC', 'p', 'q'], rows.map((r) => [r.name, r.ma, r.mb, r.fc, r.p, r.q])))}>
        <div className="split">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Resistance load by group" style={{ maxWidth: W }}>
            {niceTicks(0, ymax).map((t) => <g key={t} className="axis"><line className="gridline" x1={mm.l} x2={W - mm.r} y1={y(t)} y2={y(t)} /><text x={mm.l - 6} y={y(t) + 4} textAnchor="end">{t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
            {[ia, ib].map((idx, g) => {
              const cx = mm.l + (g + 0.5) * (W - mm.l - mm.r) / 2, col = ctx.groupColor(xs[g]);
              const sorted = idx.map((j) => m.load[j]).sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
              return <g key={g}>
                <line x1={cx - 50} x2={cx + 50} y1={y(med)} y2={y(med)} stroke={col} strokeWidth={3} />
                {idx.map((j, i) => <circle key={j} cx={cx + (((i * 37) % 100) / 100 - 0.5) * 80} cy={y(m.load[j])} r={3.6} fill={col} fillOpacity={0.7} onMouseMove={(e) => showTip(e, `<b>${esc(dsAll.samples[j])}</b><br>${Math.round(m.load[j]).toLocaleString()}`)} onMouseLeave={hideTip} />)}
                <text x={cx} y={H - 10} textAnchor="middle" fontSize={12}>{trunc(xs[g], 18)}</text>
              </g>;
            })}
          </svg>
          <div className="scroll" style={{ maxHeight: 260 }}>
            <table className="data"><thead><tr><th>drug class</th><th>{trunc(st.groupA, 10)}</th><th>{trunc(st.groupB, 10)}</th><th>log2FC</th><th>q</th></tr></thead>
              <tbody>{rows.map((r, i) => <tr key={r.name} data-pin={i === 0 ? '' : undefined} style={{ fontWeight: i === 0 ? 700 : 400 }}><td>{r.name}</td><td>{Math.round(r.ma).toLocaleString()}</td><td>{Math.round(r.mb).toLocaleString()}</td><td style={{ color: r.q < st.alpha ? (r.fc > 0 ? 'var(--coral)' : 'var(--teal)') : undefined }}>{r.fc.toFixed(2)}</td><td>{fmtP(r.q)}</td></tr>)}</tbody></table>
          </div>
        </div>
      </Figure>
    </div>
  );
}

function Mobility({ ctx }: { ctx: Ctx }) {
  const r = ctx.dsAll.resistome!;
  const pl = useMemo(() => new Set(r.plasmids), [r]);
  const rows = useMemo(() => {
    const by = new Map<string, { n: number; mob: number }>();
    for (const h of r.hits) { if (!h.contig) continue; const e = by.get(h.drugClass) ?? { n: 0, mob: 0 }; e.n++; if (isMobile(h, pl)) e.mob++; by.set(h.drugClass, e); }
    return [...by.entries()].map(([c, e]) => ({ c, ...e, f: e.mob / e.n })).sort((a, b) => b.f - a.f);
  }, [r, pl]);
  if (!rows.length) return null;
  if (!r.plasmids.length && !r.hits.some((h) => /plasmid/i.test(h.contig))) return <div className="card"><h2>Mobility</h2><p className="muted">Add geNomad's <code>plasmid_summary.tsv</code> for the same assemblies to see which resistance genes sit on plasmids and could spread between bacteria.</p></div>;
  const W = 640, rowH = 22, mm = { l: 200, r: 60, t: 6, b: 24 }, H = mm.t + mm.b + rows.length * rowH;
  const x = lin(0, 1, mm.l, W - mm.r);
  return (
    <div className="card">
      <Figure title="Mobile resistance: genes on plasmids" name="resistome_mobility" subtitle="Share of resistance-gene hits on plasmid contigs, per drug class (from geNomad plasmid calls). Plasmid-borne genes can move between bacteria by conjugation."
        onCsv={() => download('resistome_mobility.tsv', toTsv(['drug_class', 'hits', 'on_plasmids', 'share'], rows.map((d) => [d.c, d.n, d.mob, d.f])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Share of resistance genes on plasmids">
          {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={mm.t} y2={H - mm.b} /><text x={x(t)} y={H - 6} textAnchor="middle">{Math.round(t * 100)}%</text></g>)}
          {rows.map((d, i) => <g key={d.c} transform={`translate(0 ${mm.t + i * rowH})`}>
            <text x={mm.l - 8} y={rowH * 0.65} textAnchor="end" fontSize={11.5}>{trunc(d.c, 30)}</text>
            <rect x={mm.l} y={4} width={x(d.f) - mm.l} height={rowH - 8} rx={3} fill="var(--violet)" fillOpacity={0.8} />
            <text x={x(d.f) + 6} y={rowH * 0.65} fontSize={10.5} style={{ fill: 'var(--muted)' }}>{d.mob}/{d.n}</text>
          </g>)}
        </svg>
      </Figure>
    </div>
  );
}

function Hosts({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const r = dsAll.resistome!;
  const hits = r.hits.filter((h) => h.ownerKind === 'genome');
  if (!hits.length) return null;
  const genomes = [...new Set(hits.map((h) => h.owner))];
  const classes = [...new Set(hits.map((h) => h.drugClass))];
  const name = (g: string) => { const l = dsAll.mags?.[g]?.lineage ?? dsAll.taxonomy[g]; const n = [...(l ?? [])].reverse().find((x) => x); return n ? `${n} (${g})` : g; };
  const cell = 18, W = 260 + classes.length * cell, H = 120 + genomes.length * cell;
  return (
    <div className="card">
      <Figure title="Which genomes carry resistance" name="resistome_hosts" subtitle="Resistance genes per genome (MAG) and drug class. Genome abundance across samples weights each genome's genes in the other views.">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Genomes by drug class" style={{ maxWidth: W }}>
          {classes.map((c, k) => <text key={c} transform={`translate(${250 + k * cell + cell / 2},${110}) rotate(-50)`} fontSize={10.5}>{trunc(c, 22)}</text>)}
          {genomes.map((g, i) => <g key={g}>
            <text x={244} y={118 + i * cell + cell * 0.65} textAnchor="end" fontSize={10.5}>{trunc(name(g), 38)}</text>
            {classes.map((c, k) => { const n = hits.filter((h) => h.owner === g && h.drugClass === c).length; return <rect key={c} x={250 + k * cell} y={116 + i * cell} width={cell - 2} height={cell - 2} rx={3} fill={n ? 'var(--coral)' : 'var(--panel-2)'} fillOpacity={n ? Math.min(1, 0.35 + n * 0.2) : 1} onMouseMove={(e) => showTip(e, `<b>${esc(name(g))}</b><br>${esc(c)}: ${n} gene(s)`)} onMouseLeave={hideTip} />; })}
          </g>)}
        </svg>
      </Figure>
    </div>
  );
}

function GeneTable({ ctx }: { ctx: Ctx }) {
  const r = ctx.dsAll.resistome!;
  const m = useMatrix(ctx);
  const pl = new Set(r.plasmids);
  const rows = m.genes.map((g, i) => ({ g, h: m.meta[g], prev: m.values[i].filter((v) => v > 0).length / Math.max(1, ctx.dsAll.samples.length), tot: m.values[i].reduce((a, b) => a + b, 0), mob: r.hits.filter((x) => x.gene === g && isMobile(x, pl)).length })).sort((a, b) => b.tot - a.tot);
  return (
    <div className="card">
      <h2>Resistance genes</h2>
      <div className="scroll" style={{ maxHeight: 360 }}>
        <table className="data"><thead><tr><th>gene</th><th>drug class</th><th>mechanism</th><th>gene family</th><th>prevalence</th><th>total ({m.unit})</th><th>on plasmids</th></tr></thead>
          <tbody>{rows.slice(0, 400).map((x) => <tr key={x.g}><td><b>{x.g}</b></td><td>{x.h.drugClass}</td><td>{x.h.mechanism}</td><td>{trunc(x.h.family, 40)}</td><td>{fmtPct(x.prev)}</td><td>{Math.round(x.tot).toLocaleString()}</td><td>{x.mob || ''}</td></tr>)}</tbody></table>
      </div>
      <button className="btn small" style={{ marginTop: 8 }} onClick={() => download('resistome_genes_by_sample.tsv', toTsv(['gene', 'drug_class', 'mechanism', 'family', ...ctx.dsAll.samples], m.genes.map((g, i) => [g, m.meta[g].drugClass, m.meta[g].mechanism, m.meta[g].family, ...m.values[i]])))}>Genes × samples (TSV)</button>
    </div>
  );
}
