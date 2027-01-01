// Resistome: antimicrobial resistance genes per sample (or carried by MAGs), by drug class and mechanism; group
// comparisons; mobility (genes on plasmids); hosts; and hand-off to every other view as a dataset or second table.
import { openTutorial } from '../data/tutorials';
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { addResistomeFile, emptyResistome, isMobile, resistomeDataset, resistomeLayer, resistomeMatrix } from '../../lib/core/resistome';
import { download, toTsv } from '../../lib/io/export';
import { bh, mannWhitney, median } from '../../lib/stats/stats';
import { fileMessage, readFile } from '../../lib/core/files';
import { About, Empty, Figure, Seg, TAXON_COLORS, esc, fmtP, fmtPct, hideTip, lin, niceTicks, showTip, trunc, useRowCap, PHONE_W, phoneName, useNarrow } from '../../ui';
import { AddFiles, FileReport, useFocusResults } from '../integrate/AddFiles';
import NoGroups from '../compare/NoGroups';
import { levelName } from '../explore/names';
import { isMissing } from '../../lib/core/missing';
import { percentText } from '../../lib/core/subset';

export default function Resistome({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const r = dsAll.resistome;
  const [errs, setErrs] = useState<string[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const upload = async (files: File[]) => {
    const wrong: string[] = [];
    let res = dsAll.resistome ?? emptyResistome();
    const msgs: string[] = [];
    for (const f of files) {
      try {
        const x = addResistomeFile(res, await readFile(f, 'resistome'), f.name, dsAll.samples, dsAll.mags ? dsAll.features : []);
        res = x.res;
        const last = res.hits[res.hits.length - 1];
        msgs.push(`${f.name}: ${x.kind}, ${x.n} ${x.kind === 'plasmids' ? 'plasmid contigs' : 'genes'}${last && x.kind !== 'plasmids' && x.kind !== 'matrix' ? ` for ${last.ownerKind} “${last.owner}”` : ''}${x.notes.map((t) => `. ${t}`).join('')}`);
      } catch (e) { wrong.push(fileMessage(f, e)); }
    }
    setErrs(wrong);
    if (!msgs.length) return;
    ctx.patchDataset({ ...dsAll, resistome: res });
    setLog((l) => [...msgs, ...l].slice(0, 10));
  };
  const unmatched = r ? [...new Set(r.hits.filter((h) => h.ownerKind === 'file').map((h) => h.owner))] : [];

  const problems = [
    ...(unmatched.length ? [`${unmatched.length} file(s) could not be assigned to a sample or genome of the loaded data (${unmatched.slice(0, 3).join(', ')}): include the sample ID in the file name.`] : []),
    ...errs,
  ];
  const ready = !!r?.hits.length;
  useFocusResults(ready);

  return (
    <>
      <FileReport read={log} problems={problems} />
      {ready && <>
        <ByClass ctx={ctx} />
        <GroupTest ctx={ctx} />
        <Mobility ctx={ctx} />
        <Hosts ctx={ctx} />
        <GeneTable ctx={ctx} />
      </>}
      <div className="card">
        <h2>{ready ? 'Add more resistance files' : 'Add your resistance files'}</h2>
        {!ready && <p className="lede">See which drugs your microbes may resist, how the groups differ, and which genes sit on plasmids and could spread. You need one result file per sample or per genome, from RGI (CARD) or AMRFinderPlus.</p>}
        <AddFiles place="resistome" kind="resistome" title="Choose or drop resistance files" onFiles={upload}
          formats={<>RGI main output or <code>gene_mapping_data.txt</code>, AMRFinderPlus output, a genes × samples table, geNomad <code>plasmid_summary.tsv</code>. Several at once.</>}>
          <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('resistome', 'resistome'))}>Load the simulated example</button>
        </AddFiles>
        <About title="Formats and methods">
          <p>The page shows which resistance genes are present, against which drug classes and by which mechanism, how they differ between groups, which are on plasmids (mobile, transferable) and which genomes carry them.</p>
          <p>Load one resistance file per sample (from reads or assemblies) or per MAG; the sample or genome is recognised from the file name. Accepted: RGI (CARD) main output or <code>gene_mapping_data.txt</code> (bwt), AMRFinderPlus output, a genes × samples ARG table with a class column, and geNomad <code>plasmid_summary.tsv</code>. <a href="#help/format-resistome">See the formats with examples</a>.</p>
          <p>Files are read in your browser. The example is IBD vs control with a simulated resistome.</p>
        </About>
      </div>
    </>
  );
}

/** counts as whole numbers; small values, such as copies per cell, with two digits */
const amount = (v: number) => (v === 0 || v >= 10 ? Math.round(v) : Number(v.toPrecision(2))).toLocaleString('en', { maximumFractionDigits: 20 });
/** as in ctx.groups, also for a sample that has resistance genes but no reads left after filtering */
const groupKey = (ctx: Ctx, s: string) => { const v = ctx.ds.metadata[s]?.[ctx.st.groupField]; return isMissing(v) ? 'NA' : v; };

function useMatrix(ctx: Ctx) {
  const { dsAll, ds } = ctx;
  return useMemo(() => {
    const all = resistomeMatrix(dsAll.resistome!, dsAll);
    // only the samples that are analysed
    const at = new Map(dsAll.samples.map((s, j) => [s, j])), keep = ds.samples.map((s) => at.get(s)!);
    const rows = all.genes.map((g, i) => ({ g, v: keep.map((j) => all.values[i][j]) })).filter((r) => keep.length === dsAll.samples.length || r.v.some((v) => v > 0));
    const m = { ...all, genes: rows.map((r) => r.g), values: rows.map((r) => r.v) };
    const classes = [...new Set(m.genes.map((g) => m.meta[g].drugClass))];
    const byClass = classes.map((c) => ds.samples.map((_, j) => m.genes.reduce((s, g, i) => s + (m.meta[g].drugClass === c ? m.values[i][j] : 0), 0)));
    const order = classes.map((c, k) => ({ c, k, t: byClass[k].reduce((a, b) => a + b, 0) })).sort((a, b) => b.t - a.t);
    return { ...m, classes: order.map((o) => o.c), byClass: order.map((o) => byClass[o.k]), load: ds.samples.map((_, j) => m.values.reduce((s, row) => s + row[j], 0)) };
  }, [dsAll, ds]);
}

/** the resistome without the hits of samples that are left out of the analysis */
function useAnalysed({ dsAll, ds }: Ctx) {
  return useMemo(() => {
    const kept = new Set(ds.samples), out = new Set(dsAll.samples.filter((s) => !kept.has(s)));
    return { ...dsAll.resistome!, hits: dsAll.resistome!.hits.filter((h) => h.ownerKind !== 'sample' || !out.has(h.owner)) };
  }, [dsAll, ds]);
}

function Summary({ ctx }: { ctx: Ctx }) {
  const r = useAnalysed(ctx);
  const m = useMatrix(ctx);
  const pl = new Set(r.plasmids);
  const withContig = r.hits.filter((h) => h.contig);
  const mobile = withContig.filter((h) => isMobile(h, pl)).length;
  const withArgs = m.load.filter((v) => v > 0).length;
  return (
    <>
      <div className="grid3" style={{ marginTop: 18 }}>
        <div className="stat"><b>{m.genes.length}</b><span>resistance genes</span></div>
        <div className="stat"><b>{m.classes.length}</b><span>drug classes</span></div>
        <div className="stat"><b>{withArgs} of {ctx.ds.samples.length}</b><span>samples with resistance genes</span></div>
        <div className="stat"><b>{withContig.length ? fmtPct(mobile / withContig.length) : '–'}</b><span>of hits on plasmids</span></div>
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn" onClick={() => void ctx.requestWorkspace({ name: 'The resistance genes', derived: true, tab: 'composition', get: () => ({ dataset: resistomeDataset(ctx.dsAll.resistome!, ctx.dsAll) }) })} title="Genes become the features (drug class → mechanism → gene family → gene): composition, diversity, differential abundance, networks and prediction all work on the resistome">Analyse the resistome in every view</button>
        <button className="btn" onClick={() => { ctx.patchDataset({ ...ctx.dsAll, omics: [...(ctx.dsAll.omics ?? []).filter((l) => !l.name.startsWith('Resistome')), resistomeLayer(ctx.dsAll.resistome!, ctx.dsAll)] }); ctx.goto('integration'); }} title="Correlate resistance genes with taxa (which taxa carry or co-vary with which genes)">Link to taxa (Multi-omics)</button>
      </div>
    </>
  );
}

function ByClass({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const m = useMatrix(ctx);
  const [share, setShare] = useKept('resistome share', false);
  const order = ctx.ds.samples.map((s, j) => ({ s, j, g: groupKey(ctx, s) })).sort((a, b) => ctx.levels.indexOf(a.g) - ctx.levels.indexOf(b.g) || m.load[b.j] - m.load[a.j]);
  const top = m.classes.slice(0, 10);
  const W = 1000, H = 330, mm = { l: 48, r: 10, t: 10, b: 36 };
  const bw = (W - mm.l - mm.r) / Math.max(1, order.length);
  const ymax = share ? 1 : (Math.max(0, ...m.load) || 1) * 1.05;
  const y = lin(0, ymax, H - mm.b, mm.t);
  const col = (k: number) => (k < top.length ? TAXON_COLORS[k % TAXON_COLORS.length] : '#94A3B8');
  return (
    <div className="card">
      <Figure title="Resistance genes by drug class" name="resistome_classes" subtitle={`${share ? 'Share of each sample\'s resistance genes' : `Resistance gene abundance (${m.unit})`} per sample, by drug class, ordered by ${ctx.st.groupField || 'sample'}.`}
        tools={<Seg value={share ? 'share' : 'load'} options={[{ value: 'load', label: 'Load' }, { value: 'share', label: 'Share' }]} onChange={(v) => setShare(v === 'share')} />}
        onCsv={() => download('resistome_by_class.tsv', toTsv(['sample', ...m.classes], ctx.ds.samples.map((s, j) => [s, ...m.byClass.map((r) => r[j])])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Resistance genes by drug class" style={{ minWidth: narrow ? W : 900 }}>
          {niceTicks(0, ymax).map((t) => <g key={t} className="axis"><line className="gridline" x1={mm.l} x2={W - mm.r} y1={y(t)} y2={y(t)} /><text x={mm.l - 6} y={y(t) + 4} textAnchor="end">{share ? `${percentText(t)}%` : t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
          {order.map((o, k) => {
            let acc = 0;
            const tot = m.load[o.j] || 1;
            return <g key={o.s}>{m.byClass.map((row, c) => { const v = share ? row[o.j] / tot : row[o.j]; const y0 = acc; acc += v; return v > 0 ? <rect key={c} x={mm.l + k * bw + 0.5} width={Math.max(0.5, bw - 1)} y={y(acc)} height={y(y0) - y(acc)} fill={col(c)}
              onMouseMove={(e) => showTip(e, `<b>${esc(o.s)}</b> (${esc(levelName(o.g))})<br>${esc(m.classes[c])}: ${share ? fmtPct(v) : amount(row[o.j])}`)} onMouseLeave={hideTip} /> : null; })}</g>;
          })}
          {[...new Set(order.map((o) => o.g))].map((g) => { const ks = order.map((o, k) => (o.g === g ? k : -1)).filter((k) => k >= 0); const x0 = mm.l + ks[0] * bw, x1 = mm.l + (ks[ks.length - 1] + 1) * bw; return <g key={g}><line x1={x0 + 2} x2={x1 - 2} y1={H - mm.b + 8} y2={H - mm.b + 8} stroke={ctx.groupColor(g)} strokeWidth={4} /><text x={(x0 + x1) / 2} y={H - 8} textAnchor="middle" fontSize={12}>{trunc(levelName(g), 18)}</text></g>; })}
        </svg>
        <div className="legend">{top.map((c, k) => <span key={c}><i style={{ background: col(k) }} />{c}</span>)}{m.classes.length > top.length && <span><i style={{ background: '#94A3B8' }} />{m.classes.length - top.length} more</span>}</div>
      </Figure>
      <Summary ctx={ctx} />
    </div>
  );
}

function GroupTest({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const m = useMatrix(ctx);
  const { st, ds } = ctx;
  const ia = ds.samples.map((s, j) => (ds.metadata[s]?.[st.groupField] === st.groupA ? j : -1)).filter((j) => j >= 0);
  const ib = ds.samples.map((s, j) => (ds.metadata[s]?.[st.groupField] === st.groupB ? j : -1)).filter((j) => j >= 0);
  const rows = useMemo(() => {
    if (ia.length < 2 || ib.length < 2) return null;
    const items = [{ name: 'All resistance genes', v: m.load }, ...m.classes.map((c, k) => ({ name: c, v: m.byClass[k] }))];
    // 1 is added to both means, or less where the smallest value is below 1 (copies per cell, for example)
    const add = [...m.byClass.flat()].reduce((s, v) => (v > 0 && v < s ? v : s), 1);
    const res = items.map((it) => { const a = ia.map((j) => it.v[j]), b = ib.map((j) => it.v[j]); const ma = a.reduce((x, y) => x + y, 0) / a.length, mb = b.reduce((x, y) => x + y, 0) / b.length; return { name: it.name, ma, mb, fc: Math.log2((mb + add) / (ma + add)), p: mannWhitney(a, b).p }; });
    const q = bh(res.map((x) => x.p));
    return res.map((x, i) => ({ ...x, q: q[i] }));
  }, [m, ia.join(), ib.join()]);
  if (!rows || !st.groupA || !st.groupB) return <div className="card"><h2>Group comparison</h2><NoGroups ctx={ctx} /></div>;
  const tot = rows[0];
  const W = narrow ? PHONE_W : 480, H = narrow ? 280 : 320, mm = { l: 46, r: 10, t: 10, b: 34 };
  const vals = [...ia, ...ib].map((j) => m.load[j]);
  const ymax = (Math.max(0, ...vals) || 1) * 1.08, y = lin(0, ymax, H - mm.b, mm.t);
  const xs = [st.groupA, st.groupB];
  return (
    <div className="card">
      <Figure title={`Resistance load: ${st.groupB} vs ${st.groupA}`} name="resistome_groups" subtitle={`Total resistance gene abundance per sample (${m.unit}); Wilcoxon p = ${fmtP(tot.p)}. The table tests each drug class (Wilcoxon, Benjamini–Hochberg FDR).`}
        onCsv={() => download('resistome_group_tests.tsv', toTsv(['drug_class', `mean_${st.groupA}`, `mean_${st.groupB}`, 'log2FC', 'p', 'q'], rows.map((r) => [r.name, r.ma, r.mb, r.fc, r.p, r.q])))}>
        <div className="grid2">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Resistance load by group" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
            {niceTicks(0, ymax).map((t) => <g key={t} className="axis"><line className="gridline" x1={mm.l} x2={W - mm.r} y1={y(t)} y2={y(t)} /><text x={mm.l - 6} y={y(t) + 4} textAnchor="end">{t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
            {[ia, ib].map((idx, g) => {
              const cx = mm.l + (g + 0.5) * (W - mm.l - mm.r) / 2, col = ctx.groupColor(xs[g]);
              const med = median(idx.map((j) => m.load[j]));
              return <g key={g}>
                <line x1={cx - 50} x2={cx + 50} y1={y(med)} y2={y(med)} stroke={col} strokeWidth={3} />
                {idx.map((j, i) => <circle key={j} cx={cx + (((i * 37) % 100) / 100 - 0.5) * 80} cy={y(m.load[j])} r={3.6} fill={col} fillOpacity={0.7} onMouseMove={(e) => showTip(e, `<b>${esc(ds.samples[j])}</b><br>${amount(m.load[j])}`)} onMouseLeave={hideTip} />)}
                <text x={cx} y={H - 10} textAnchor="middle" fontSize={12}>{trunc(xs[g], 18)}</text>
              </g>;
            })}
          </svg>
          <div className="scroll" style={{ maxHeight: 370 }}>
            <table className="data"><thead><tr><th>Drug class</th><th>{trunc(st.groupA, 10)}</th><th>{trunc(st.groupB, 10)}</th><th>log2FC</th><th>q</th></tr></thead>
              <tbody>{rows.map((r, i) => <tr key={r.name} data-pin={i === 0 ? '' : undefined} style={{ fontWeight: i === 0 ? 700 : 400 }}><td>{r.name}</td><td>{amount(r.ma)}</td><td>{amount(r.mb)}</td><td style={{ color: r.q < st.alpha ? (r.fc > 0 ? 'var(--coral-ink)' : 'var(--teal)') : undefined }}>{r.fc.toFixed(2)}</td><td>{fmtP(r.q)}</td></tr>)}</tbody></table>
          </div>
        </div>
      </Figure>
    </div>
  );
}

function Mobility({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const r = useAnalysed(ctx);
  const pl = useMemo(() => new Set(r.plasmids), [r]);
  const rows = useMemo(() => {
    const by = new Map<string, { n: number; mob: number }>();
    for (const h of r.hits) { if (!h.contig) continue; const e = by.get(h.drugClass) ?? { n: 0, mob: 0 }; e.n++; if (isMobile(h, pl)) e.mob++; by.set(h.drugClass, e); }
    return [...by.entries()].map(([c, e]) => ({ c, ...e, f: e.mob / e.n })).sort((a, b) => b.f - a.f);
  }, [r, pl]);
  if (!rows.length) return null;
  if (!r.plasmids.length && !r.hits.some((h) => /plasmid/i.test(h.contig))) return <div className="card"><h2>Genes on plasmids</h2><Empty text={<>Add geNomad's <code>plasmid_summary.tsv</code> for the same assemblies to see which resistance genes sit on plasmids and could spread between bacteria.</>} /></div>;
  const W = narrow ? PHONE_W : 760, rowH = 22, mm = { l: narrow ? 118 : 200, r: 60, t: 6, b: 24 }, H = mm.t + mm.b + rows.length * rowH;
  const x = lin(0, 1, mm.l, W - mm.r);
  return (
    <div className="card">
      <Figure title="Mobile resistance: genes on plasmids" name="resistome_mobility" subtitle="Share of resistance-gene hits on plasmid contigs, per drug class (from geNomad plasmid calls). Plasmid-borne genes can move between bacteria by conjugation."
        onCsv={() => download('resistome_mobility.tsv', toTsv(['drug_class', 'hits', 'on_plasmids', 'share'], rows.map((d) => [d.c, d.n, d.mob, d.f])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Share of resistance genes on plasmids" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
          {[0, 0.25, 0.5, 0.75, 1].map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={mm.t} y2={H - mm.b} /><text x={x(t)} y={H - 6} textAnchor="middle">{Math.round(t * 100)}%</text></g>)}
          {rows.map((d, i) => <g key={d.c} transform={`translate(0 ${mm.t + i * rowH})`}>
            <text x={mm.l - 8} y={rowH * 0.65} textAnchor="end" fontSize={11.5} {...(narrow && { onMouseMove: (e: React.MouseEvent) => showTip(e, `<b>${esc(d.c)}</b>`), onMouseLeave: hideTip })}>{narrow ? phoneName(d.c) : trunc(d.c, 30)}</text>
            <rect x={mm.l} y={4} width={x(d.f) - mm.l} height={rowH - 8} rx={3} fill="var(--violet)" fillOpacity={0.8} />
            <text x={x(d.f) + 6} y={rowH * 0.65} fontSize={narrow ? 11 : 10.5} style={{ fill: 'var(--muted)' }}>{d.mob} of {d.n}</text>
          </g>)}
        </svg>
      </Figure>
    </div>
  );
}

function Hosts({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { dsAll } = ctx;
  const r = dsAll.resistome!;
  const hits = r.hits.filter((h) => h.ownerKind === 'genome');
  if (!hits.length) return null;
  const genomes = [...new Set(hits.map((h) => h.owner))];
  const classes = [...new Set(hits.map((h) => h.drugClass))];
  const name = (g: string) => { const l = dsAll.mags?.[g]?.lineage ?? dsAll.taxonomy[g]; const n = [...(l ?? [])].reverse().find((x) => x); return n ? `${n} (${g})` : g; };
  const lw = narrow ? 118 : 250, cell = narrow ? Math.max(14, Math.min(20, (PHONE_W - lw - 74) / classes.length)) : 20, W = lw + (narrow ? 74 : 80) + classes.length * cell, H = 120 + genomes.length * cell;
  return (
    <div className="card">
      <Figure title="Which genomes carry resistance" name="resistome_hosts" subtitle="Resistance genes per genome (MAG) and drug class. Genome abundance across samples weights each genome's genes in the other views.">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Genomes by drug class" className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.1 }}>
          {classes.map((c, k) => <text key={c} transform={`translate(${lw + k * cell + cell / 2},${110}) rotate(-50)`} fontSize={11}>{trunc(c, 22)}</text>)}
          {genomes.map((g, i) => <g key={g}>
            <text x={lw - 6} y={118 + i * cell + cell * 0.65} textAnchor="end" fontSize={11}>{narrow ? phoneName(name(g)) : trunc(name(g), 38)}</text>
            {classes.map((c, k) => { const n = hits.filter((h) => h.owner === g && h.drugClass === c).length; return <rect key={c} x={lw + k * cell} y={116 + i * cell} width={cell - 2} height={cell - 2} rx={3} fill={n ? 'var(--coral)' : 'var(--panel-2)'} fillOpacity={n ? Math.min(1, 0.35 + n * 0.2) : 1} onMouseMove={(e) => showTip(e, `<b>${esc(name(g))}</b><br>${esc(c)}: ${n} gene(s)`)} onMouseLeave={hideTip} />; })}
          </g>)}
        </svg>
      </Figure>
    </div>
  );
}

function GeneTable({ ctx }: { ctx: Ctx }) {
  const r = useAnalysed(ctx);
  const m = useMatrix(ctx);
  const pl = new Set(r.plasmids);
  const rows = m.genes.map((g, i) => ({ g, h: m.meta[g], prev: m.values[i].filter((v) => v > 0).length / Math.max(1, ctx.ds.samples.length), tot: m.values[i].reduce((a, b) => a + b, 0), mob: r.hits.filter((x) => x.gene === g && isMobile(x, pl)).length })).sort((a, b) => b.tot - a.tot);
  const { shown, note: more } = useRowCap(rows, { first: 400 });
  return (
    <div className="card">
      <h2>Every resistance gene</h2>
      <p className="lede">Most abundant first, with its mechanism and how many samples have it.</p>
      <div className="scroll">
        <table className="data"><thead><tr><th>Gene</th><th>Drug class</th><th>Mechanism</th><th>Gene family</th><th>Prevalence</th><th>Total ({m.unit})</th><th>On plasmids</th></tr></thead>
          <tbody>{shown.map((x) => <tr key={x.g}><td><b>{x.g}</b></td><td>{x.h.drugClass}</td><td>{x.h.mechanism}</td><td>{trunc(x.h.family, 40)}</td><td>{fmtPct(x.prev)}</td><td>{amount(x.tot)}</td><td>{x.mob || ''}</td></tr>)}</tbody></table>
      </div>
      {more}
      <button className="btn small" style={{ marginTop: 12 }} onClick={() => download('resistome_genes_by_sample.tsv', toTsv(['gene', 'drug_class', 'mechanism', 'family', ...ctx.ds.samples], m.genes.map((g, i) => [g, m.meta[g].drugClass, m.meta[g].mechanism, m.meta[g].family, ...m.values[i]])))}>Genes × samples (TSV)</button>
    </div>
  );
}
