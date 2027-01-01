// Genome-resolved metagenomics: MAG quality (CheckM2, MIMAG), novelty (GTDB-Tk), metabolic potential (DRAM) and
// growth rates (CoPTR / iRep). Abundances come from the loaded genome table (CoverM genome mode or similar).
import { openTutorial } from '../data/tutorials';
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { applyMags, communityPotential, parseMagFile, potentialAsFunctions, type MagFile } from '../../lib/core/mags';
import { leftOutNote } from '../../lib/core/numbers';
import { download, toTsv } from '../../lib/io/export';
import { bh, mannWhitney, quantile } from '../../lib/stats/stats';
import { Bgcs, Complementarity } from './Bgcs';
import { offered } from '../../app/postponed';
import { AddFiles, FileReport, useFocusResults } from '../integrate/AddFiles';
import { fileMessage, readFile } from '../../lib/core/files';
import { Hint, About, Empty, Figure, Seg, esc, fmtP, fmtPct, hideTip, lin, niceTicks, sequential, showTip, trunc, useRowCap, PHONE_W, phoneName, useNarrow } from '../../ui';

const QCOL = { high: '#0F766E', medium: '#F59E0B', low: '#FB7185' } as const;

export default function MAGs({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const [errs, setErrs] = useState<string[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [notes, setNotes] = useState<string[]>([]); // columns that were not used
  const upload = async (files: File[]) => {
    setLog([]); setNotes([]);
    const wrong: string[] = [];
    const parsed: MagFile[] = [], left: string[] = [];
    for (const f of files) {
      try {
        const m = parseMagFile(await readFile(f, 'grid'), f.name, dsAll.samples);
        parsed.push(m);
        if ('leftOut' in m && m.leftOut.length) left.push(`${f.name}: ${leftOutNote(m.leftOut)}`);
      } catch (e) { wrong.push(fileMessage(f, e)); }
    }
    setErrs(wrong);
    if (!parsed.length) return;
    const { ds, matched } = applyMags(dsAll, parsed);
    if (!matched) { setErrs([...wrong, 'No genome ID in these files matches a feature of the loaded table (names are compared without FASTA extensions).']); return; }
    ctx.patchDataset(ds);
    ctx.setSt({ rank: 'Species' });
    setLog(parsed.map((p) => `${p.tool} (${p.kind})`));
    setNotes(left);
  };
  const has = !!dsAll.mags && Object.keys(dsAll.mags).length > 0;
  const ready = has || !!dsAll.magFunctions || !!dsAll.growth;
  useFocusResults(ready);
  return (
    <>
      <FileReport read={log} problems={[...notes, ...errs]} />
      {has && <Quality ctx={ctx} />}
      {dsAll.magFunctions && <Potential ctx={ctx} />}
      {dsAll.growth && <Growth ctx={ctx} />}
      {offered('exchange') && dsAll.magFunctions && <Complementarity ctx={ctx} />}
      {offered('bgc') && has && <Bgcs ctx={ctx} />}
      <div className="card">
        <h2>{ready ? 'Add more genome files' : 'Add your genome files'}</h2>
        {!ready && <p className="lede">Load the abundance table of your genomes on the <button className="link-btn" onClick={() => ctx.goto('data')}>Load data page</button> first. Then add their quality, taxonomy, functions or growth rates here.</p>}
        <AddFiles place="mags" kind="grid" title="Choose or drop genome files" onFiles={upload}
          formats="CheckM2 or CheckM, GTDB-Tk, dRep, DRAM product.tsv, CoPTR or iRep. Several at once.">
          <button className="btn" onClick={() => void ctx.requestWorkspace(openTutorial('mags', 'mags'))}>Load the MAG example</button>
        </AddFiles>
        <About title="Formats and methods">
          <p>The abundance table can come from CoverM genome mode with <code>-m count covered_fraction length --min-covered-fraction 0</code>, or be any genomes × samples table. The annotations are:</p>
          <ul>
            <li><b>CheckM2</b> (or CheckM): quality</li>
            <li><b>GTDB-Tk</b>: taxonomy</li>
            <li><b>dRep</b>: clusters</li>
            <li><b>DRAM</b> <code>product.tsv</code>, or any genome × function table: metabolic potential</li>
            <li><b>CoPTR</b> or <b>iRep</b>: growth rates</li>
          </ul>
          <p>Genomes then get MIMAG quality classes and a quality filter, and abundances can be normalised by genome size (on the Read mapping page).</p>
        </About>
      </div>
    </>
  );
}

function Quality({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { dsAll, ds, st } = ctx;
  const M = dsAll.mags!;
  const rows = dsAll.features.map((f) => ({ f, ...M[f], kept: ds.features.includes(f) })).filter((r) => r.completeness !== undefined);
  const novelty = Object.values(M).some((m) => m.novelty) && <Novelty ctx={ctx} />;
  if (!rows.length) return <div className="card"><h2>Genome quality (MIMAG)</h2><Empty text="No quality for these genomes yet. Add the CheckM2 or CheckM report with the box below." />{novelty}</div>;
  const placed = rows.filter((r) => r.contamination !== undefined), unplaced = rows.length - placed.length;
  const count = (q: string) => rows.filter((r) => r.quality === q).length;
  const W = narrow ? PHONE_W : 520, H = narrow ? 300 : 320, m = { l: 50, r: 14, t: 12, b: 40 };
  const maxX = Math.max(10, ...placed.map((r) => r.contamination!)) * 1.05;
  const x = lin(0, maxX, m.l, W - m.r), y = lin(Math.min(40, ...placed.map((r) => r.completeness!)), 100, H - m.b, m.t);
  return (
    <div className="card split">
      <Figure title="Genome quality (MIMAG)" name="mag_quality"
        subtitle="Each dot is a genome; the best are at the top left. The filter applies to every view."
        tools={<Seg value={st.magQuality ?? 'all'} options={[{ value: 'all', label: 'Keep all' }, { value: 'medium', label: 'Medium or better' }, { value: 'high', label: 'High only' }]} onChange={(v) => ctx.setSt({ magQuality: v === 'all' ? undefined : (v as 'medium' | 'high') })} />}
        onCsv={() => download('mag_quality.tsv', toTsv(['genome', 'completeness', 'contamination', 'mimag', 'size', 'gc', 'n50', 'cluster', 'novelty', 'lineage'], rows.map((r) => [r.f, r.completeness ?? '', r.contamination ?? '', r.quality ?? '', r.size ?? '', r.gc ?? '', r.n50 ?? '', r.cluster ?? '', r.novelty ?? '', (r.lineage ?? []).filter(Boolean).join(';')])))}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Completeness vs contamination" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.2 }}>
          <rect x={x(0)} y={y(100)} width={x(5) - x(0)} height={y(90) - y(100)} fill={QCOL.high} fillOpacity={0.08} />
          <rect x={x(0)} y={y(90)} width={x(10) - x(0)} height={y(50) - y(90)} fill={QCOL.medium} fillOpacity={0.06} />
          {(maxX > 25 ? niceTicks(0, maxX) : [0, 5, 10, 15, 20].filter((t) => t <= maxX)).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} /><text x={x(t)} y={H - m.b + 14} textAnchor="middle">{t}%</text></g>)}
          {[50, 60, 70, 80, 90, 100].map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}%</text></g>)}
          <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={11}>contamination</text>
          <text transform={`translate(12,${(H - m.b) / 2}) rotate(-90)`} textAnchor="middle" fontSize={11}>completeness</text>
          {placed.map((r) => <circle key={r.f} cx={x(r.contamination!)} cy={y(r.completeness ?? 0)} r={4} fill={QCOL[r.quality ?? 'low']} fillOpacity={r.kept ? 0.85 : 0.25} stroke="var(--panel)"
            onMouseMove={(e) => showTip(e, `<b>${esc(r.f)}</b> ${esc([...(r.lineage ?? [])].reverse().find(Boolean) ?? '')}<br>${r.completeness}% complete, ${r.contamination}% contamination<br>${r.size ? `${(r.size / 1e6).toFixed(2)} Mb, ` : ''}${r.quality ?? ''} quality${r.kept ? '' : ', filtered out'}`)} onMouseLeave={hideTip} onClick={() => ctx.toggle(r.f)} style={{ cursor: 'pointer' }} />)}
        </svg>
        <div className="legend" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
          <span><i style={{ background: QCOL.high }} />{count('high')} high quality (&gt; 90% complete, &lt; 5% contamination)</span>
          <span><i style={{ background: QCOL.medium }} />{count('medium')} medium (≥ 50%, &lt; 10%)</span>
          <span><i style={{ background: QCOL.low }} />{count('low')} low</span>
          {unplaced > 0 && <span>{unplaced} without a contamination value, so without a class and not drawn</span>}
        </div>
      </Figure>
        <div>
          <p className="small muted">MIMAG high quality also requires rRNA and tRNA genes, which are not checked here.</p>
          {novelty}
        </div>
    </div>
  );
}

/** genomes and modules that cannot be tested come after the tested ones */
const pLast = (p: number) => (Number.isFinite(p) ? p : 2);

function groupTest(ctx: Ctx, v: number[]) {
  const a = ctx.idxA.map((j) => v[j]).filter(Number.isFinite), b = ctx.idxB.map((j) => v[j]).filter(Number.isFinite);
  return a.length > 1 && b.length > 1 ? mannWhitney(a, b).p : NaN;
}

function Novelty({ ctx }: { ctx: Ctx }) {
  const { ds, proc, dsAll, st } = ctx;
  const M = dsAll.mags!;
  const share = useMemo(() => proc.samples.map((s) => {
    const j = ds.samples.indexOf(s);
    let tot = 0, novel = 0;
    ds.features.forEach((f, i) => { const c = ds.counts[i][j]; tot += c; if (M[f]?.novelty === 'novel species' || M[f]?.novelty === 'novel genus') novel += c; });
    return tot ? novel / tot : NaN;
  }), [ds, proc, M]);
  const nNovel = ds.features.filter((f) => M[f]?.novelty === 'novel species' || M[f]?.novelty === 'novel genus').length;
  const med = (idx: number[]) => quantile(idx.map((j) => share[j]).filter(Number.isFinite), 0.5);
  return (
    <>
      <h3>{nNovel} of {ds.features.length} genomes may be new</h3>
      <p>They have no GTDB species (putative new species or genera). They make up a median {ctx.idxA.length && ctx.idxB.length ? <>{fmtPct(med(ctx.idxA))} of the reads in {st.groupA} and {fmtPct(med(ctx.idxB))} in {st.groupB} (Wilcoxon p = {fmtP(groupTest(ctx, share))})</> : <>{fmtPct(med(share.map((_, j) => j)))} of the reads of a sample</>}: the part of the community a reference-based profiler would miss.</p>
    </>
  );
}

function Potential({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, proc, dsAll, st } = ctx;
  const F = dsAll.magFunctions!;
  const [view, setView] = useKept<'community' | 'genomes'>('view mags functions', 'community', (v) => v === 'community' || v === 'genomes');
  const sIdx = useMemo(() => proc.samples.map((s) => ds.samples.indexOf(s)), [ds, proc]);
  const pot = useMemo(() => communityPotential(ds, sIdx)!, [ds, sIdx]);
  const compared = ctx.idxA.length > 0 && ctx.idxB.length > 0;
  const tests = useMemo(() => {
    const p = pot.values.map((v) => groupTest(ctx, v));
    const q = bh(p); // a module that cannot be tested counts in the family and has no q
    const mean = (v: number[], idx: number[]) => idx.reduce((s, j) => s + v[j], 0) / Math.max(1, idx.length);
    return pot.names.map((n, t) => ({ n, a: mean(pot.values[t], ctx.idxA), b: mean(pot.values[t], ctx.idxB), all: mean(pot.values[t], pot.values[t].map((_, j) => j)), p: p[t], q: q[t] })).sort((x, y) => (compared ? pLast(x.p) - pLast(y.p) : 0) || y.all - x.all);
  }, [pot, compared, ctx.idxA, ctx.idxB]);
  const { shown, note: more } = useRowCap(tests, { first: 200 });
  const abund = useMemo(() => new Map(ds.features.map((f, i) => [f, sIdx.reduce((s, j) => s + ds.counts[i][j], 0)])), [ds, sIdx]);
  const drawn = ds.features.filter((f) => F.values[f]).sort((a, b) => (abund.get(b) ?? 0) - (abund.get(a) ?? 0)), genomes = drawn.slice(0, 40);
  const cell = 17, ml = narrow ? 118 : 290, mt = 160;
  const W = ml + genomes.length * cell + 90, H = mt + F.names.length * cell + 10;
  return (
    <div className="card">
      <Figure title="What the community can do" name={view === 'community' ? 'community_potential' : 'mag_modules'}
        subtitle={view === 'community'
          ? <>Metabolic modules ranked by {compared ? <>the difference between {st.groupA} and {st.groupB} (Wilcoxon, BH)</> : 'their mean over all samples; choose two groups to compare them'}. Source: {F.source}.</>
          : <>Module completeness in the {genomes.length} most abundant genomes (columns) for each module (rows); darker is more complete.</>}
        tools={<>
          <Seg value={view} options={[{ value: 'community', label: 'Community' }, { value: 'genomes', label: 'Genomes' }]} onChange={setView} />
          <button className="btn small" onClick={() => { const fd = potentialAsFunctions(ctx.dsAll); if (fd) void ctx.requestWorkspace({ name: fd.name, derived: true, tab: 'functions', get: () => ({ dataset: fd }) }); }} title="Open the potential as a functional profile: differential abundance, ML and per-genome contributions">Analyse as a functional profile</button>
        </>}
        onCsv={() => view === 'genomes' ? download('mag_modules.tsv', toTsv(['module', ...drawn], F.names.map((n, r) => [n, ...drawn.map((g) => F.values[g][r])])))
          : download('community_potential.tsv', toTsv(['module', ...proc.samples], pot.names.map((n, t) => [n, ...pot.values[t]])))}>
        {view === 'community' ? (
          <><div className="scroll"><table className="data">
            <thead><tr><th>Module</th>{compared ? <><th>Mean {trunc(st.groupA, 12)}</th><th>Mean {trunc(st.groupB, 12)}</th><th>log2 ratio</th><th>q</th></> : <th>Mean</th>}</tr></thead>
            <tbody>{shown.map((r) => { const l2 = Math.log2((r.b + 1e-9) / (r.a + 1e-9)); return (
              <tr key={r.n}><td>{trunc(r.n, 52)}</td>{compared ? <><td>{fmtPct(r.a)}</td><td>{fmtPct(r.b)}</td><td style={{ color: l2 > 0 ? 'var(--coral-ink)' : 'var(--teal)' }}>{l2.toFixed(2)}</td><td style={{ fontWeight: r.q < st.alpha ? 700 : 400 }}>{fmtP(r.q)}</td></> : <td>{fmtPct(r.all)}</td>}</tr>); })}</tbody>
          </table></div>{more}</>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Module completeness per genome" style={{ maxWidth: W }}>
            {genomes.map((g, c) => <text key={g} transform={`translate(${ml + c * cell + cell / 2 + 3},${mt - 6}) rotate(-60)`} fontSize={11}>{trunc(`${[...(dsAll.mags?.[g]?.lineage ?? [])].reverse().find(Boolean) ?? ''} ${g}`, 30)}</text>)}
            {F.names.map((n, r) => (
              <g key={n}>
                <text x={ml - 6} y={mt + r * cell + cell * 0.75} textAnchor="end" fontSize={11}>{narrow ? phoneName(n) : trunc(n, 44)}</text>
                {genomes.map((g, c) => { const v = F.values[g][r]; return <rect key={g} x={ml + c * cell} y={mt + r * cell} width={cell - 1} height={cell - 1} fill={v ? sequential(v) : 'var(--panel-2)'}
                  onMouseMove={(e) => showTip(e, `<b>${esc(n)}</b><br>${esc(g)}: ${Math.round(v * 100)}% complete`)} onMouseLeave={hideTip} />; })}
              </g>
            ))}
          </svg>
        )}
      </Figure>
      <About><p>Community potential per sample = Σ (genome relative abundance × module completeness).</p></About>
    </div>
  );
}

function Growth({ ctx }: { ctx: Ctx }) {
  const narrow = useNarrow();
  const { ds, proc, dsAll, st } = ctx;
  const G = dsAll.growth!, compared = ctx.idxA.length > 0 && ctx.idxB.length > 0;
  const rows = useMemo(() => {
    const sPos = new Map(G.samples.map((s, j) => [s, j]));
    const idx = proc.samples.map((s) => sPos.get(s) ?? -1);
    const out = ds.features.filter((f) => G.values[f]).map((f) => {
      const v = idx.map((j) => (j >= 0 ? G.values[f][j] : NaN));
      // without a comparison, all samples are one group
      const a = (compared ? ctx.idxA.map((j) => v[j]) : v).filter(Number.isFinite), b = (compared ? ctx.idxB.map((j) => v[j]) : []).filter(Number.isFinite);
      return { f, v, a: quantile(a, 0.5), b: quantile(b, 0.5), n: a.length + b.length, p: a.length > 2 && b.length > 2 ? mannWhitney(a, b).p : NaN };
    }).filter((r) => r.n >= 4);
    const q = bh(out.map((r) => r.p));
    return out.map((r, k) => ({ ...r, q: q[k] })).sort((x, y) => (compared ? pLast(x.p) - pLast(y.p) : y.a - x.a));
  }, [ds, proc, G, compared, ctx.idxA, ctx.idxB]);
  const top = rows.slice(0, 20);
  const all = top.flatMap((r) => [r.a, r.b]).filter(Number.isFinite);
  const lo = Math.min(...all, 0), hi = Math.max(...all, 1);
  const W = narrow ? PHONE_W : 760, rh = 21, ml = narrow ? 118 : 260, mr = narrow ? 62 : 80, H = 54 + top.length * rh;
  const x = lin(lo, hi * 1.05, ml, W - mr);
  return (
    <div className="card">
      <Figure title="Which genomes replicate fastest" name="mag_growth"
        subtitle={<>Median replication rate ({G.source}) per genome, for genomes with estimates in ≥ 4 samples.{rows.length > top.length && ` The ${top.length} with the ${compared ? 'lowest p' : 'highest rate'} of ${rows.length} are drawn.`} <Hint>{compared && 'Wilcoxon with BH. '}A higher rate means faster replication at sampling time, independent of abundance.</Hint></>}
        onCsv={() => download('mag_growth.tsv', toTsv(['genome', ...(compared ? [`median_${st.groupA}`, `median_${st.groupB}`, 'p', 'q'] : ['median'])], rows.map((r) => [r.f, r.a, ...(compared ? [r.b, r.p, r.q] : [])])))}>
        {top.length === 0 ? <Empty text="Too few growth estimates in these samples." /> : (
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Growth rates per genome" className={narrow ? 'fit-plot' : undefined} style={{ maxWidth: W * 1.15 }}>
            {niceTicks(lo, hi * 1.05, 5).map((t) => <g key={t} className="axis"><line className="gridline" x1={x(t)} x2={x(t)} y1={6} y2={H - 40} /><text x={x(t)} y={H - 24} textAnchor="middle">{t}</text></g>)}
            <text x={(ml + W - mr) / 2} y={H - 6} textAnchor="middle" fontSize={11}>median replication rate</text>
            {top.map((r, k) => {
              const yy = 16 + k * rh;
              const name = `${[...(dsAll.mags?.[r.f]?.lineage ?? [])].reverse().find(Boolean) ?? ''} ${r.f}`;
              return <g key={r.f} onClick={() => ctx.toggle(r.f)} style={{ cursor: 'pointer' }}>
                <text x={ml - 8} y={yy + 4} textAnchor="end" fontSize={11.5} fontWeight={r.q < st.alpha ? 700 : 400}
                  {...(narrow && { onMouseMove: (e: React.MouseEvent) => showTip(e, `<b>${esc(name)}</b>`), onMouseLeave: hideTip })}>{narrow ? phoneName(name) : trunc(name, 34)}</text>
                {Number.isFinite(r.a) && Number.isFinite(r.b) && <line x1={x(r.a)} x2={x(r.b)} y1={yy} y2={yy} stroke="var(--line-strong)" />}
                {Number.isFinite(r.a) && <circle cx={x(r.a)} cy={yy} r={4.5} fill="var(--panel)" stroke={compared ? ctx.groupColor(st.groupA) : 'var(--teal)'} strokeWidth={2} />}
                {Number.isFinite(r.b) && <circle cx={x(r.b)} cy={yy} r={4.5} fill={ctx.groupColor(st.groupB)} />}
                <text x={W - mr + 10} y={yy + 4} fontSize={11} fill="var(--muted)">{compared ? `q ${fmtP(r.q)}` : r.a.toFixed(2)}</text>
              </g>;
            })}
          </svg>
        )}
        {compared && <div className="legend"><span><i style={{ background: 'var(--panel)', border: `2px solid ${ctx.groupColor(st.groupA)}`, borderRadius: '50%' }} />{st.groupA}</span><span><i style={{ background: ctx.groupColor(st.groupB), borderRadius: '50%' }} />{st.groupB}</span></div>}
      </Figure>
    </div>
  );
}
