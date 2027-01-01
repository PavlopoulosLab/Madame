// Community metabolism from MAGs: biosynthetic gene clusters (antiSMASH / GECCO) weighted by genome abundance, and
// metabolic complementarity between genomes (Levy & Borenstein 2013 PNAS) from module completeness (DRAM).
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { bgcPotential, exampleBgcs, matchBgcs, parseBgcFile, type Bgc } from '../../lib/core/bgc';
import { corTest } from '../../lib/methods/integration';
import { download, toTsv } from '../../lib/io/export';
import { bh, mannWhitney } from '../../lib/stats/stats';
import { moveFocus } from '../integrate/AddFiles';
import { fileMessage, readFile } from '../../lib/core/files';
import { About, Empty, Figure, Seg, TAXON_COLORS, esc, fmtP, hideTip, inkOn, sequential, showTip, trunc, useRowCap, PHONE_W, phoneName, useNarrow, FileButton } from '../../ui';
import { FormatPreview } from '../data/FormatPreview';

const nameOf = (ctx: Ctx, g: string) => `${[...(ctx.dsAll.mags?.[g]?.lineage ?? ctx.dsAll.taxonomy[g] ?? [])].reverse().find(Boolean) ?? ''} ${g}`.trim();

export function Bgcs({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const [err, setErr] = useState('');
  const upload = async (files: File[]) => {
    const wrong: string[] = [], say = (...more: string[]) => setErr([...wrong, ...more].join(' '));
    const all: Bgc[] = [];
    for (const f of files) { try { all.push(...parseBgcFile(await readFile(f, 'bgc'), f.name)); } catch (e) { wrong.push(fileMessage(f, e)); } }
    say();
    if (!all.length) return;
    const m = matchBgcs(dsAll, all);
    if (!m.matched) { say(`No genome name matches a feature of the table (first names in the files: ${m.unmatched.slice(0, 3).join(', ')}). Name antiSMASH JSON files after the genome, or add a "genome" column.`); return; }
    // real results replace the made-up example BGCs entirely; earlier real uploads are kept except for re-uploaded genomes
    const upGenomes = new Set(m.bgcs.map((b) => b.genome));
    ctx.patchDataset({ ...dsAll, bgcs: [...(dsAll.bgcs ?? []).filter((b) => !b.example && !upGenomes.has(b.genome)), ...m.bgcs] });
    if (m.unmatched.length) say(`${m.unmatched.length} genome name(s) did not match the table: ${m.unmatched.slice(0, 4).join(', ')}${m.unmatched.length > 4 ? '…' : ''}`);
  };
  const add = (
    <FileButton kind="bgc" hint={<FormatPreview place="bgc" />} multiple onFiles={upload}>Add antiSMASH or GECCO results</FileButton>
  );
  return (
    <div className="card">
      {dsAll.bgcs?.length ? <>
        <BgcView ctx={ctx} bgcs={dsAll.bgcs} />
        <div className="row" style={{ marginTop: 14 }}>
          {add}
          <button className="btn" onClick={(e) => { ctx.patchDataset({ ...dsAll, bgcs: undefined }); moveFocus(e.currentTarget, 'button'); }}>Remove BGCs</button>
        </div>
      </> : <>
        <h2>Biosynthetic gene clusters</h2>
        <Empty text="Which genomes can make antibiotics, siderophores, bacteriocins and other secondary metabolites? Add the results of antiSMASH or GECCO to see it per genome and per community.">
          {add}
          <button className="btn" onClick={(e) => { ctx.patchDataset({ ...dsAll, bgcs: exampleBgcs(dsAll) }); moveFocus(e.currentTarget, '.seg button'); }} title="Made-up BGCs for the loaded genomes, to see the view">Try with example BGCs</button>
        </Empty>
      </>}
      {err && <div className="note" role="alert">{err}</div>}
      <About title="Formats and methods">
        <p>Add <b>antiSMASH</b> results (the <code>.json</code> of each genome, named after it), <b>GECCO</b> <code>clusters.tsv</code>, or any table with a genome and a product or type column.</p>
        <p>Community BGC potential per sample = Σ (genome relative abundance × BGCs of that class in the genome).</p>
      </About>
    </div>
  );
}

/** white or black, whichever is easier to read on a cell of this colour */

function BgcView({ ctx, bgcs }: { ctx: Ctx; bgcs: Bgc[] }) {
  const narrow = useNarrow();
  const { ds, proc, st } = ctx;
  const [view, setView] = useKept<'community' | 'genomes'>('view bgc', 'community', (v) => v === 'community' || v === 'genomes');
  const sIdx = useMemo(() => proc.samples.map((s) => ds.samples.indexOf(s)), [ds, proc]);
  const pot = useMemo(() => bgcPotential(ds, bgcs, sIdx), [ds, bgcs, sIdx]);
  const tests = useMemo(() => {
    const mean = (v: number[], idx: number[]) => idx.reduce((s, j) => s + v[j], 0) / Math.max(1, idx.length);
    const p = pot.values.map((v) => { const a = ctx.idxA.map((j) => v[j]), b = ctx.idxB.map((j) => v[j]); return a.length > 1 && b.length > 1 ? mannWhitney(a, b).p : NaN; });
    const q = bh(p.map((x) => (Number.isFinite(x) ? x : 1)));
    return pot.classes.map((c, k) => ({ c, n: bgcs.filter((b) => b.cls === c).length, a: mean(pot.values[k], ctx.idxA), b: mean(pot.values[k], ctx.idxB), p: p[k], q: Number.isFinite(p[k]) ? q[k] : NaN }));
  }, [pot, bgcs, ctx.idxA, ctx.idxB]);
  const abund = useMemo(() => new Map(ds.features.map((f, i) => [f, sIdx.reduce((s, j) => s + ds.counts[i][j], 0)])), [ds, sIdx]);
  const genomes = [...pot.perGenome.keys()].filter((g) => ds.features.includes(g)).sort((a, b) => (abund.get(b) ?? 0) - (abund.get(a) ?? 0)).slice(0, 30);
  const maxN = Math.max(1, ...genomes.flatMap((g) => pot.perGenome.get(g)!));
  const ml = narrow ? 118 : 280, cell = narrow ? Math.max(18, Math.min(24, (PHONE_W - ml - 62) / pot.classes.length)) : 24, mt = 110, W = ml + pot.classes.length * cell + (narrow ? 62 : 70), H = mt + genomes.length * cell + 8;
  const edge = bgcs.filter((b) => b.contigEdge).length;
  return (
    <Figure title="Biosynthetic gene clusters (BGCs)" name={view === 'community' ? 'bgc_community' : 'bgc_genomes'}
      subtitle={view === 'community' ? <>{bgcs.some((b) => b.example) ? 'Example (made-up) BGCs, replaced when you add real results. ' : ''}{bgcs.length} BGCs in {new Set(bgcs.map((b) => b.genome)).size} genomes. Mean BGCs per genome-equivalent in {st.groupA} and {st.groupB} (Wilcoxon, BH).{edge ? ` ${edge} of ${bgcs.length} BGCs sit on a contig edge and may be incomplete.` : ''}</> : <>{bgcs.some((b) => b.example) ? 'Example (made-up) BGCs. ' : ''}BGCs per class in the {genomes.length} most abundant genomes with BGCs.</>}
      tools={<Seg value={view} options={[{ value: 'community', label: 'Community' }, { value: 'genomes', label: 'Genomes' }]} onChange={setView} />}
      onCsv={() => download(view === 'community' ? 'bgc_community_potential.tsv' : 'bgcs.tsv', view === 'community' ? toTsv(['class', ...proc.samples], pot.classes.map((c, k) => [c, ...pot.values[k]])) : toTsv(['genome', 'bgc', 'product', 'class', 'contig_edge'], bgcs.map((b) => [b.genome, b.id, b.product, b.cls, b.contigEdge === undefined ? '' : String(b.contigEdge)])))}>
      {view === 'community' ? (
        <div className="scroll"><table className="data">
          <thead><tr><th>Class</th><th>BGCs</th><th>{trunc(st.groupA ?? 'A', 14)}</th><th>{trunc(st.groupB ?? 'B', 14)}</th><th>log2 ratio</th><th>q</th></tr></thead>
          <tbody>{tests.map((r, k) => { const l2 = Math.log2((r.b + 1e-9) / (r.a + 1e-9)); return (
            <tr key={r.c}><td><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, marginRight: 6, background: TAXON_COLORS[k % TAXON_COLORS.length] }} />{r.c}</td><td>{r.n}</td><td>{r.a.toFixed(3)}</td><td>{r.b.toFixed(3)}</td>
              <td style={{ color: l2 > 0 ? 'var(--coral-ink)' : 'var(--teal)' }}>{Number.isFinite(l2) ? l2.toFixed(2) : '–'}</td><td style={{ fontWeight: r.q < st.alpha ? 700 : 400 }}>{fmtP(r.q)}</td></tr>); })}</tbody>
        </table></div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="BGCs per class and genome" className={narrow && W <= PHONE_W ? 'fit-plot' : undefined} style={{ maxWidth: W }}>
          {pot.classes.map((c, k) => <text key={c} transform={`translate(${ml + k * cell + cell / 2 + 3},${mt - 6}) rotate(-55)`} fontSize={11}>{c}</text>)}
          {genomes.map((g, r) => (
            <g key={g}>
              <text x={ml - 6} y={mt + r * cell + cell * 0.72} textAnchor="end" fontSize={11}>{narrow ? phoneName(nameOf(ctx, g)) : trunc(nameOf(ctx, g), 40)}</text>
              {pot.perGenome.get(g)!.map((n, k) => <g key={k}><rect x={ml + k * cell} y={mt + r * cell} width={cell - 1} height={cell - 1} fill={n ? sequential(0.25 + 0.75 * n / maxN) : 'var(--panel-2)'}
                onMouseMove={(e) => showTip(e, `<b>${esc(nameOf(ctx, g))}</b><br>${esc(pot.classes[k])}: ${n} BGC${n === 1 ? '' : 's'}<br>${esc(bgcs.filter((b) => b.genome === g && b.cls === pot.classes[k]).map((b) => b.product).join(', '))}`)} onMouseLeave={hideTip} />
                {n > 0 && <text x={ml + k * cell + cell / 2 - 0.5} y={mt + r * cell + cell * 0.7} textAnchor="middle" fontSize={11} style={{ fill: inkOn(sequential(0.25 + 0.75 * n / maxN)) }} pointerEvents="none">{n}</text>}</g>)}
            </g>
          ))}
        </svg>
      )}
    </Figure>
  );
}

const TOPS = [10, 15, 20, 30];
/** Metabolic complementarity: for genomes A and B, the share of modules A lacks (< 50% complete) that B has (≥ 75%). */
export function Complementarity({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, proc, dsAll } = ctx;
  const F = dsAll.magFunctions!;
  const [nTop, setNTop] = useKept('bgc genomes', 15, (v) => TOPS.includes(v));
  const sIdx = useMemo(() => proc.samples.map((s) => ds.samples.indexOf(s)), [ds, proc]);
  const res = useMemo(() => {
    const tot = sIdx.map((j) => ds.counts.reduce((s, r) => s + r[j], 0) || 1);
    const rel = new Map(ds.features.map((f, i) => [f, sIdx.map((j, k) => ds.counts[i][j] / tot[k])]));
    const gs = ds.features.filter((f) => F.values[f]).sort((a, b) => rel.get(b)!.reduce((s, v) => s + v, 0) - rel.get(a)!.reduce((s, v) => s + v, 0)).slice(0, nTop);
    const C = gs.map((a) => gs.map((b) => {
      if (a === b) return NaN;
      const lack = F.values[a].map((v, m) => (v < 0.5 ? m : -1)).filter((m) => m >= 0);
      return lack.length ? lack.filter((m) => F.values[b][m] >= 0.75).length / lack.length : 0;
    }));
    const pairs: { a: string; b: string; ab: number; ba: number; rho: number; p: number; mods: string[] }[] = [];
    gs.forEach((a, i) => gs.forEach((b, k) => {
      if (k <= i) return;
      const ct = corTest(rel.get(a)!, rel.get(b)!, 'spearman');
      const mods = F.names.filter((_, m) => (F.values[a][m] < 0.5 && F.values[b][m] >= 0.75) || (F.values[b][m] < 0.5 && F.values[a][m] >= 0.75));
      pairs.push({ a, b, ab: C[i][k], ba: C[k][i], rho: ct.r, p: ct.p, mods });
    }));
    // rho is NaN when it cannot be estimated (n < 4, constant abundance): counts as no co-abundance, keeping the sort consistent
    const pos = (r: number) => (r > 0 ? r : 0);
    pairs.sort((x, y) => Math.max(y.ab, y.ba) * pos(y.rho) - Math.max(x.ab, x.ba) * pos(x.rho));
    return { gs, C, pairs };
  }, [ds, sIdx, F, nTop]);
  const { shown, note: more } = useRowCap(res.pairs, { first: 15 });
  const cell = 20, ml = narrow ? 118 : 260, mt = 160, W = ml + res.gs.length * cell + 100, H = mt + res.gs.length * cell + 8;
  return (
    <div className="card">
      <Figure title="Which genomes could feed each other" name="mag_complementarity"
        subtitle={<>Share of the modules that the row genome lacks and the column genome has; darker is more. It suggests cross-feeding to test, not proven exchange.</>}
        tools={<select className="input" aria-label="Genomes" value={nTop} onChange={(e) => setNTop(+e.target.value)}>{TOPS.map((n) => <option key={n} value={n}>Top {n} genomes</option>)}</select>}
        onCsv={() => download('mag_complementarity.tsv', toTsv(['genome_A', 'genome_B', 'A_lacks_B_has', 'B_lacks_A_has', 'spearman_rho', 'p', 'modules'], res.pairs.map((r) => [r.a, r.b, r.ab, r.ba, r.rho, r.p, r.mods.join('; ')])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Metabolic complementarity between genomes" style={{ maxWidth: W }}>
          {res.gs.map((g, k) => <text key={g} transform={`translate(${ml + k * cell + cell / 2 + 3},${mt - 6}) rotate(-60)`} fontSize={11}>{trunc(nameOf(ctx, g), 30)}</text>)}
          {res.gs.map((a, i) => (
            <g key={a}>
              <text x={ml - 6} y={mt + i * cell + cell * 0.72} textAnchor="end" fontSize={11}>{narrow ? phoneName(nameOf(ctx, a)) : trunc(nameOf(ctx, a), 38)}</text>
              {res.gs.map((b, k) => { const v = res.C[i][k]; return <rect key={b} x={ml + k * cell} y={mt + i * cell} width={cell - 1} height={cell - 1} fill={Number.isFinite(v) ? sequential(v) : 'var(--panel-2)'}
                onMouseMove={(e) => showTip(e, Number.isFinite(v) ? `<b>${esc(nameOf(ctx, a))}</b> lacks, <b>${esc(nameOf(ctx, b))}</b> has:<br>${Math.round(v * 100)}% of the missing modules` : esc(nameOf(ctx, a)))} onMouseLeave={hideTip} />; })}
            </g>
          ))}
        </svg>
      </Figure>
      <h3>Candidate partners</h3>
      <p className="small muted">Pairs ranked by complementarity × positive co-abundance (Spearman across samples).</p>
      <div className="scroll" style={{ maxHeight: 300 }}><table className="data">
        <thead><tr><th>Genome A</th><th>Genome B</th><th>A lacks, B has</th><th>B lacks, A has</th><th>ρ</th><th>p</th><th>Modules</th></tr></thead>
        <tbody>{shown.map((r) => (
          <tr key={r.a + r.b}><td>{trunc(nameOf(ctx, r.a), 30)}</td><td>{trunc(nameOf(ctx, r.b), 30)}</td><td>{Math.round(r.ab * 100)}%</td><td>{Math.round(r.ba * 100)}%</td><td>{r.rho.toFixed(2)}</td><td>{fmtP(r.p)}</td><td className="small" title={r.mods.join('; ')}>{trunc(r.mods.join('; '), 60)}</td></tr>
        ))}</tbody>
      </table></div>
      {more}
      <About><p>For each pair of genomes: the share of the modules genome A lacks (&lt; 50% complete) that genome B has (≥ 75%), after Levy &amp; Borenstein (2013). High complementarity between genomes whose abundances rise together suggests cross-feeding to test, not proven exchange.</p></About>
    </div>
  );
}
