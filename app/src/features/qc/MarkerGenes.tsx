// Marker genes (16S / 18S / ITS amplicons): non-target reads, classification confidence, 16S copy-number correction
// and ASV identifiers. Filters set here act on every other view (they are part of the sample/feature subset).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ctx } from '../../app/context';
import {
  copyNumberRelease, copyNumbers, correctCopyNumbers, detectMarker, hashKeys, idKind, isOrganelle, kingdomShares,
  matchAsvs, nonTargetFeatures, parseFasta, toFasta, type CopyNumberTable, type MarkerSettings,
} from '../../lib/core/marker';
import { parseTaxonomyConfidence, parseTaxonomyFile } from '../../lib/core/parse';
import { parseAnyAbundance } from '../../lib/core/parseAny';
import { measureOf, RANKS, type Dataset } from '../../lib/core/types';
import { download, toTsv } from '../../lib/io/export';
import { openCopyNumbers, openedCopyNumbers, RRNDB } from '../../lib/io/referenceCopyNumbers';
import { quantile } from '../../lib/stats/stats';
import { fileMessage, readFile } from '../../lib/core/files';
import { About, Empty, Figure, Lede, TAXON_COLORS, esc, fmtPct, hideTip, lin, showTip, trunc, PHONE_W, phoneName, useNarrow, FileButton, shade } from '../../ui';
import { FormatPreview } from '../data/FormatPreview';

const MARKER_TEXT: Record<string, string> = {
  '16S': '16S rRNA gene of bacteria and archaea',
  '18S': '18S rRNA gene of microbial eukaryotes',
  ITS: 'ITS region of fungi',
  unknown: 'Marker gene not recognised',
};
/** What the shares on this page are shares of. */
const unitOf = (ds: Dataset) => (measureOf(ds) === 'counts' ? 'reads' : 'abundance');
const reads = (row: number[]) => row.reduce((a, b) => a + b, 0);
const features = (n: number) => `${n.toLocaleString('en-US')} feature${n === 1 ? '' : 's'}`;
/** Sequences of the features in the table; an attached FASTA file can hold more. */
const sequencesOf = (ds: Dataset): string[] => (ds.sequences ? ds.features.flatMap((f) => ds.sequences![f] ?? []) : []);

export default function MarkerGenes({ ctx }: { ctx: Ctx }) {
  const { dsAll, st, setSt } = ctx;
  const ms: MarkerSettings = st.marker ?? {};
  const set = (p: Partial<MarkerSettings>) => setSt({ marker: { ...ms, ...p } });
  const marker = useMemo(() => detectMarker(dsAll), [dsAll]);
  const shares = useMemo(() => kingdomShares(dsAll), [dsAll]);
  const total = shares.reduce((a, s) => a + s.reads, 0) || 1;
  if (dsAll.kind === 'functions' || dsAll.kind === 'virome' || dsAll.mags) {
    return <section className="card"><h2>Not a marker-gene table</h2><Empty text={`The loaded data are ${dsAll.kind === 'functions' ? 'functional profiles' : dsAll.kind === 'virome' ? 'a virome' : 'genomes (MAGs)'}. This page needs a 16S, 18S or ITS table from QIIME 2, DADA2 or a BIOM file.`}><button className="btn primary" onClick={() => ctx.goto('data')}>Load another table</button></Empty></section>;
  }
  const nSeq = sequencesOf(dsAll).length;
  const colour = (s: (typeof shares)[number], i: number) => (s.kingdom === 'Unassigned' ? 'var(--line-strong)' : shade(TAXON_COLORS, i));
  return (
    <>
      <section className="card">
        <h2>{MARKER_TEXT[marker]}</h2>
        <Lede more={<><p>The table holds {idKind(dsAll) === 'md5' ? `${dsAll.features.length.toLocaleString('en-US')} ASV${dsAll.features.length === 1 ? '' : 's'} (named by QIIME 2 MD5)` : features(dsAll.features.length)} {dsAll.taxConfidence ? 'with' : 'without'} classification confidence and {nSeq === dsAll.features.length ? 'with sequences' : nSeq ? `with a sequence for ${nSeq.toLocaleString('en-US')} of them` : 'without sequences'}.</p><p>What you choose on this page is also written into the methods text.</p></>}>Share of the {unitOf(dsAll)} per kingdom. The choices below act on every page.</Lede>
        <div className="kbar" role="img" aria-label={(unitOf(dsAll) === 'reads' ? 'Reads' : 'Abundance') + ' per kingdom: ' + shares.map((s) => `${s.kingdom} ${fmtPct(s.reads / total)}`).join(', ')}>{shares.map((s, i) => <i key={s.kingdom} style={{ width: `${(s.reads / total) * 100}%`, background: colour(s, i) }}
          onMouseMove={(e) => showTip(e, `<b>${esc(s.kingdom)}</b><br>${fmtPct(s.reads / total)} of the ${unitOf(dsAll)}<br>${features(s.features)}`)} onMouseLeave={hideTip} />)}</div>
        <div className="legend">{shares.slice(0, 8).map((s, i) => <span key={s.kingdom}><i style={{ background: colour(s, i) }} />{s.kingdom} {fmtPct(s.reads / total)}</span>)}</div>
      </section>
      {(marker === 'ITS' || marker === '18S') && <EukGuide ctx={ctx} marker={marker} />}
      <NonTarget ctx={ctx} marker={marker} ms={ms} set={set} />
      <CopyNumbers ctx={ctx} marker={marker} ms={ms} set={set} />
      <Confidence ctx={ctx} ms={ms} set={set} />
      <AsvIds ctx={ctx} />
    </>
  );
}

/** Guidance for fungal ITS and eukaryotic 18S tables, with the numbers that matter for them. */
function EukGuide({ ctx, marker }: { ctx: Ctx; marker: 'ITS' | '18S' }) {
  const { dsAll } = ctx;
  const info = useMemo(() => {
    const sums = dsAll.counts.map(reads), tot = reads(sums) || 1;
    const unid = (r: number) => dsAll.features.reduce((s, f, i) => { const v = dsAll.taxonomy[f]?.[r] ?? ''; return s + (!v || /unidentified|unclassified|incertae|(^|\s)sp\.?$/i.test(v) ? sums[i] : 0); }, 0) / tot;
    const sh = dsAll.features.filter((f) => /SH\d{6,}\.\d+FU/i.test(f + ' ' + (dsAll.taxonomy[f] ?? []).join(' '))).length;
    const lens = sequencesOf(dsAll).map((x) => x.length).sort((a, b) => a - b);
    const q = (p: number) => Math.round(quantile(lens, p));
    return { phylum: unid(1), genus: unid(5), species: unid(6), sh, lens: lens.length ? { min: lens[0], med: q(0.5), max: lens[lens.length - 1], p5: q(0.05), p95: q(0.95) } : null };
  }, [dsAll]);
  return (
    <section className="card">
      <h2>{fmtPct(info.genus)} of the reads have no genus</h2>
      <p className="lede">{marker === 'ITS' ? 'Analyse fungi at genus or family level: "unidentified" is not one taxon.' : 'Remove host and plant reads before you compare protists.'}</p>
      <div className="grid3">
        <div className="stat"><b>{fmtPct(info.phylum)}</b><span>of reads without a phylum</span></div>
        <div className="stat"><b>{fmtPct(info.genus)}</b><span>without a genus</span></div>
        <div className="stat"><b>{fmtPct(info.species)}</b><span>without a species</span></div>
        {info.lens && <div className="stat"><b>{info.lens.min} to {info.lens.max} bp</b><span>sequence length (median {info.lens.med}, 90% within {info.lens.p5} to {info.lens.p95})</span></div>}
      </div>
      <About title={marker === 'ITS' ? 'What to keep in mind with ITS' : 'What to keep in mind with 18S'}>
        {marker === 'ITS' ? <>
          <p>Fungal references are far less complete than bacterial ones. {fmtPct(info.genus)} of reads without a genus is {info.genus > 0.4 ? 'high but not unusual for soil or environmental samples' : 'typical'}.</p>
          <p>The length of ITS varies (roughly 150 to over 600 bp between species), so trimming to a fixed length, or merging paired reads that do not overlap, removes some taxa. ITSxpress or ITSx extraction before DADA2, and no truncation of reads, avoid this (Pauvert et al. 2019).</p>
          <p>{info.sh ? `${info.sh} features carry UNITE SH codes. ` : ''}The codes of UNITE species hypotheses (SH1234567.10FU) are stable across UNITE releases at a given similarity threshold (dynamic or 1–3%). Report the UNITE version and threshold in the methods (Abarenkov et al. 2024, NAR).</p>
          <p>Fungal genomes hold tens to hundreds of rDNA copies, so read shares are not cell or biomass shares.</p>
          <p>ITS primers also amplify plants and other eukaryotes. Remove non-fungal features below.</p>
        </> : <>
          <p>Universal 18S primers amplify the host (Metazoa) and plants (Streptophyta). Remove them before comparing protists, or use blocking primers next time.</p>
          <p>PR2 or SILVA eukaryotic ranks do not map one-to-one onto the seven ranks used here. Check which level the Genus column really holds.</p>
          <p>Copy numbers of the 18S gene vary by orders of magnitude (ciliates and dinoflagellates have thousands), so read shares are not cell counts.</p>
          <p>18S resolves fungi poorly below class level. Use ITS for fungal communities.</p>
        </>}
      </About>
    </section>
  );
}

type PanelProps = { ctx: Ctx; ms: MarkerSettings; set: (p: Partial<MarkerSettings>) => void };

function NonTarget({ ctx, marker, ms, set }: PanelProps & { marker: ReturnType<typeof detectMarker> }) {
  const { dsAll } = ctx, unit = unitOf(dsAll);
  const sums = useMemo(() => {
    const kinds = { organelle: { f: 0, r: 0 }, unassigned: { f: 0, r: 0 }, 'off-target': { f: 0, r: 0 } };
    const all = nonTargetFeatures(dsAll, { organelles: true, unassigned: true, offTarget: true }, marker);
    let tot = 0;
    dsAll.features.forEach((f, i) => { const r = dsAll.counts[i].reduce((a, b) => a + b, 0); tot += r; const k = all.get(f); if (k) { kinds[k].f++; kinds[k].r += r; } });
    // per-sample share of organelle reads (chloroplasts dominate plant, leaf and some food samples)
    const perSample = dsAll.samples.map((s, j) => {
      let o = 0, t = 0;
      dsAll.features.forEach((f, i) => { const v = dsAll.counts[i][j]; t += v; if (isOrganelle(dsAll.taxonomy[f])) o += v; });
      return { s, frac: t ? o / t : 0 };
    }).sort((a, b) => b.frac - a.frac);
    return { kinds, tot: tot || 1, perSample, named: dsAll.features.filter((f) => all.get(f) === 'unassigned' && dsAll.taxonomy[f]?.slice(1).some(Boolean)).length };
  }, [dsAll, marker]);
  const rows = [
    { key: 'organelles', kind: 'organelle', name: 'chloroplasts and mitochondria', hint: 'Chloroplast or Mitochondria at any rank, in SILVA, Greengenes and GTDB naming.' },
    { key: 'unassigned', kind: 'unassigned', name: 'unassigned features', hint: `No kingdom or domain.${sums.named ? ` ${features(sums.named)} of these ${sums.named === 1 ? 'has' : 'have'} a name at a lower rank, so they may well belong to the sample.` : ''}` },
    ...(marker === 'ITS' ? [{ key: 'offTarget', kind: 'off-target', name: 'non-fungal features', hint: 'ITS of plants, protists or the host.' } as const]
      : marker === '16S' ? [{ key: 'offTarget', kind: 'off-target', name: 'features that are not bacteria or archaea', hint: '18S or 12S of the host or plants, amplified by mistake.' } as const] : []),
  ] as const;
  const listed = rows.filter((r) => sums.kinds[r.kind].f || ms[r.key]), absent = rows.filter((r) => !listed.includes(r)).map((r) => r.name);
  const removable = listed.reduce((a, r) => a + sums.kinds[r.kind].r, 0) / sums.tot;
  const top = sums.perSample.filter((p) => p.frac > 0).slice(0, 8);
  return (
    <section className="card">
      <h2>{listed.length ? `${fmtPct(removable)} of the ${unit} ${unit === 'reads' ? 'are' : 'is'} off target${sums.kinds.unassigned.f ? ` or ${unit === 'reads' ? 'have' : 'has'} no kingdom` : ''}` : unit === 'reads' ? 'No off-target reads found' : 'Nothing off target found'}</h2>
      <Lede more={<p>Primers also amplify chloroplasts and mitochondria, and some features stay unassigned. It is standard to remove them before diversity and differential abundance.</p>}>{listed.length ? 'Remove them before you compare samples.' : `Looked for: ${absent.join(', ')}.`}</Lede>
      {listed.map((r) => <label className="check-row" key={r.key}>
        <input type="checkbox" checked={!!ms[r.key]} onChange={(e) => set({ [r.key]: e.target.checked })} />
        <span>Remove {r.name} ({features(sums.kinds[r.kind].f)}, {fmtPct(sums.kinds[r.kind].r / sums.tot)} of the {unit})<br /><span className="small muted">{r.hint}</span></span>
      </label>)}
      {listed.length > 0 && absent.length > 0 && <p className="small muted">Not found: {absent.join(', ')}.</p>}
      {top.length > 0 && <>
        <h3>Samples with the most {unit === 'reads' ? 'chloroplast and mitochondrial reads' : 'chloroplasts and mitochondria'}</h3>
        <div className="scroll"><table className="data"><thead><tr><th>Sample</th><th>Share of the {unit}</th></tr></thead>
          <tbody>{top.map((p) => <tr key={p.s}><td>{p.s}</td><td><span className="minibar" aria-hidden><i style={{ width: `${p.frac * 100}%` }} /></span> {fmtPct(p.frac)}</td></tr>)}</tbody></table></div>
      </>}
    </section>
  );
}

function Confidence({ ctx, ms, set }: PanelProps) {
  const narrow = useNarrow();
  const { dsAll } = ctx;
  const conf = dsAll.taxConfidence;
  const [err, setErr] = useState('');
  const upload = async (f: File) => {
    setErr('');
    try {
      const text = await readFile(f, 'taxonomy');
      const c = parseTaxonomyConfidence(text);
      if (!c) { setErr('No Confidence column in this file (QIIME 2 taxonomy.tsv from classify-sklearn has one).'); return; }
      const hit = dsAll.features.filter((x) => c[x] !== undefined).length;
      if (!hit) { setErr('No feature ID of this file matches the loaded table.'); return; }
      const tax = parseTaxonomyFile(text);
      ctx.patchDataset({ ...dsAll, taxConfidence: c, taxonomy: { ...dsAll.taxonomy, ...Object.fromEntries(dsAll.features.filter((x) => tax[x]).map((x) => [x, tax[x]])) } });
    } catch (e) { setErr(fileMessage(f, e)); }
  };
  const hist = useMemo(() => {
    if (!conf) return null;
    const b = new Array(10).fill(0);
    dsAll.features.forEach((f) => { const v = conf[f]; if (v !== undefined) b[Math.min(9, Math.floor(v * 10))]++; });
    return b;
  }, [conf, dsAll]);
  const thr = ms.minConfidence ?? 0;
  const below = conf ? dsAll.features.filter((f) => conf[f] !== undefined && conf[f] < thr).length : 0;
  const W = narrow ? PHONE_W : 560, H = 210, m = { l: 10, r: 10, t: 18, b: 40 };
  const file = <FileButton kind="taxonomy" hint={<FormatPreview place="confidence" />} className={'btn' + (conf ? '' : ' primary')} onFiles={([f]) => upload(f)}>{conf ? 'Replace taxonomy.tsv' : 'Add taxonomy.tsv'}</FileButton>;
  return (
    <section className="card" data-closed={!conf || undefined}>
      {!conf || !hist ? <>
        <h2>How sure is the classification?</h2>
        <Empty text="These data have no confidence values. The QIIME 2 file taxonomy.tsv has them.">{file}</Empty>
      </> : <Figure title={thr ? `${features(below)} ${below === 1 ? 'is' : 'are'} reported one rank higher` : 'How sure is the classification?'} name="classification_confidence" subtitle="Confidence of the deepest rank of each feature. Below the minimum, that rank is dropped."
        tools={<select aria-label="Minimum confidence" value={thr} onChange={(e) => set({ minConfidence: +e.target.value })}>{[0, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95].map((v) => <option key={v} value={v}>{v === 0 ? 'Any confidence' : `Confidence of at least ${v}`}</option>)}</select>}
        onCsv={() => download('classification_confidence.tsv', toTsv(['feature', 'confidence'], dsAll.features.filter((f) => conf[f] !== undefined).map((f) => [f, conf[f]])))}>
        <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Histogram of classification confidence">
          {hist.map((v, i) => {
            const y = lin(0, Math.max(...hist), H - m.b, m.t), bw = (W - m.l - m.r) / 10;
            return <g key={i}>
              <rect x={m.l + i * bw + 1} width={bw - 2} y={y(v)} height={H - m.b - y(v)} fill={(i + 1) / 10 <= thr ? 'var(--coral)' : 'var(--teal)'} />
              <text x={m.l + i * bw} y={H - 24} textAnchor={i ? 'middle' : 'start'} fontSize={12}>{(i / 10).toFixed(1)}</text>
              {v > 0 && <text x={m.l + i * bw + bw / 2} y={y(v) - 4} textAnchor="middle" fontSize={12}>{v}</text>}
            </g>;
          })}
          <text x={W - m.r} y={H - 24} textAnchor="end" fontSize={12}>1.0</text>
          <text x={W / 2} y={H - 6} textAnchor="middle" fontSize={12}>Confidence (number of features above each bar)</text>
        </svg>
      </Figure>}
      {conf && file}
      {err && <p className="note" role="alert">{err}</p>}
      <About><p>The confidence says how sure the classifier was about the deepest rank of a feature. A feature below the minimum is reported one level up, for example as <i>unclassified Lachnospiraceae</i> instead of a doubtful genus. QIIME 2 itself uses 0.7. Files from <code>classify-sklearn</code> and <code>classify-consensus-*</code> work; the columns are Feature ID, Taxon and Confidence.</p></About>
    </section>
  );
}

function CopyNumbers({ ctx, marker, ms, set }: PanelProps & { marker: ReturnType<typeof detectMarker> }) {
  const narrow = useNarrow();
  const { dsAll } = ctx;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const box = useRef<HTMLInputElement>(null), asked = useRef(false);
  const ready = !!dsAll.copyNumbers;
  // the button makes way for the chart: the keyboard focus moves to the checkbox that takes its place
  useEffect(() => { if (ready && asked.current) { asked.current = false; box.current?.focus(); } }, [ready]);
  const opened = openedCopyNumbers();
  const correct = ({ release, sha256, table }: CopyNumberTable) => {
    asked.current = true;
    ctx.patchDataset({ ...dsAll, copyNumbers: copyNumbers(dsAll, { release, table }), copyNumberTable: { release, sha256 } });
    set({ copyNumber: true });
  };
  const open = async (f: File) => {
    setBusy(true); setErr('');
    try { correct(await openCopyNumbers(f)); } catch (e) { setErr(fileMessage(f, e)); } finally { setBusy(false); }
  };
  const cn = dsAll.copyNumbers;
  const rankIdx = Math.min(5, RANKS.indexOf(ctx.st.rank));
  const effect = useMemo(() => {
    if (!cn) return null;
    // show the effect on the features that survive the non-target filters above
    const drop = nonTargetFeatures(dsAll, ms);
    const keep = dsAll.features.map((f, i) => [f, i] as const).filter(([f]) => !drop.has(f));
    const d: Dataset = drop.size ? { ...dsAll, features: keep.map(([f]) => f), counts: keep.map(([, i]) => dsAll.counts[i]) } : dsAll;
    const after = correctCopyNumbers(d, cn);
    const by = new Map<string, { before: number; after: number; cn: number[]; ranks: Set<string> }>();
    const tb = d.counts.reduce((a, r) => a + r.reduce((x, y) => x + y, 0), 0) || 1;
    const ta = after.reduce((a, r) => a + r.reduce((x, y) => x + y, 0), 0) || 1;
    d.features.forEach((f, i) => {
      const name = d.taxonomy[f]?.[rankIdx] || d.taxonomy[f]?.slice(0, rankIdx).filter(Boolean).slice(-1)[0] || 'Unassigned';
      const e = by.get(name) ?? { before: 0, after: 0, cn: [], ranks: new Set() };
      e.before += d.counts[i].reduce((a, b) => a + b, 0) / tb; e.after += after[i].reduce((a, b) => a + b, 0) / ta;
      e.cn.push(cn[f].cn); e.ranks.add(cn[f].rank);
      by.set(name, e);
    });
    const rows = [...by.entries()].map(([name, e]) => ({ name, ...e, mean: e.cn.reduce((a, b) => a + b, 0) / e.cn.length })).sort((a, b) => b.before - a.before);
    const matched = Object.values(cn).filter((c) => c.rank !== 'default' && c.rank !== 'Domain').length;
    const genus = Object.values(cn).filter((c) => c.rank === 'Genus').length;
    return { rows, matched, genus };
  }, [cn, dsAll, rankIdx, ms]);
  if (marker === 'ITS' || marker === '18S') {
    return <section className="card"><h2>Copy numbers cannot be corrected</h2><Lede more={<p>Copy numbers of the {marker} region vary by orders of magnitude and are not catalogued for most taxa.</p>}>Read the shares as amounts of the marker, not of cells.</Lede></section>;
  }
  const top = effect?.rows.slice(0, 14) ?? [];
  const W = narrow ? PHONE_W : 760, rowH = 26, H = top.length * rowH + 10, x0 = narrow ? 122 : 210;
  const mx = Math.max(0.0001, ...top.flatMap((r) => [r.before, r.after]));
  const x = lin(0, mx, x0, W - (narrow ? 34 : 60));
  const known = marker !== 'unknown' || dsAll.features.some((f) => /bacteria|archaea/i.test(dsAll.taxonomy[f]?.[0] ?? ''));
  const caveat = <p className="small muted">The correction is approximate: report results with and without it.</p>;
  const file = (label: string, className: string) => <FileButton kind="copynumbers" hint={<FormatPreview place="copynumbers" />} className={className} disabled={busy} onFiles={([f]) => open(f)}>{busy ? 'Reading the table' : label}</FileButton>;
  return (
    <section className="card">
      {!cn || !effect ? <>
        <h2>Correct for 16S copy number</h2>
        <p className="lede">Taxa with many copies of the 16S gene look more abundant than they are.</p>
        {!known ? <p className="small muted">The taxonomy names no bacteria or archaea, so there is nothing to look up.</p> : <>
          <p>The table of rrnDB has no licence that lets MADAME pass it on, so you download it yourself.</p>
          <ol>
            <li>From <a href={RRNDB.page} target="_blank" rel="noreferrer">the downloads of rrnDB</a>, save <b style={{ overflowWrap: 'anywhere' }}>{RRNDB.file}</b> ({RRNDB.size}).</li>
            <li>Open it here. It is read in your browser and not sent anywhere.</li>
          </ol>
          <div className="row">
            {opened && <button className="btn primary" onClick={() => correct(opened)}>Correct with rrnDB {opened.release}</button>}
            {file(opened ? 'Open another table' : 'Open the table and correct', opened ? 'btn' : 'btn primary')}
          </div>
        </>}
        {caveat}
      </> : (
        <Figure title={ms.copyNumber ? 'Abundances are corrected for 16S copy number' : 'What a copy-number correction would change'} name="copy_number_effect" subtitle={`Share of all reads at ${RANKS[rankIdx].toLowerCase()} level, before and after the correction. The number is the mean copy number.`}
          tools={<label className="check-row"><input ref={box} type="checkbox" checked={!!ms.copyNumber} onChange={(e) => set({ copyNumber: e.target.checked })} /><span>Correct abundances for 16S copy number</span></label>}
          onCsv={() => download('copy_numbers.tsv', toTsv(['feature', 'copy_number', 'matched_rank', 'matched_name'], dsAll.features.map((f) => [f, cn[f].cn, cn[f].rank, cn[f].name])))}>
          <svg viewBox={`0 0 ${W} ${H}`} className={narrow ? 'fit-plot' : undefined} width={W} role="img" aria-label="Relative abundance before and after copy-number correction">
            {top.map((r, i) => (
              <g key={r.name} transform={`translate(0 ${i * rowH + 4})`}
                onMouseMove={(e) => showTip(e, `<b>${esc(r.name)}</b><br>${fmtPct(r.before)} before, ${fmtPct(r.after)} after<br>mean copy number ${r.mean.toFixed(1)} (${[...r.ranks].join(', ')})`)} onMouseLeave={hideTip}>
                <text x={x0 - 8} y={14} textAnchor="end" fontSize={12.5}>{narrow ? phoneName(r.name) : trunc(r.name, 28)}</text>
                <rect x={x0} y={1} width={x(r.before) - x0} height={8} fill="var(--line-strong)" />
                <rect x={x0} y={10} width={x(r.after) - x0} height={8} fill="var(--teal)" />
                <text x={Math.max(x(r.before), x(r.after)) + 6} y={14} fontSize={12}>{r.mean.toFixed(1)}</text>
              </g>
            ))}
          </svg>
          <div className="legend"><span><i style={{ background: 'var(--line-strong)' }} />before</span><span><i style={{ background: 'var(--teal)' }} />after</span></div>
          {caveat}
          <div className="row"><span className="small muted">Copy numbers of rrnDB {copyNumberRelease(dsAll)}.</span>{file('Use another release', 'btn small')}</div>
        </Figure>
      )}
      {err && <p className="note" role="alert">{err}</p>}
      <About>
        <p>Genomes carry 1 to 15 copies of the 16S gene. Enterobacteriaceae and Clostridia, for example, have many.</p>
        <p>Reads are divided by the copy number of the lowest matching rank, which estimates the proportion of cells.{effect && ` Here ${effect.genus} of ${dsAll.features.length} features match at genus level and ${effect.matched} at genus to phylum level. The rest use the bacterial or archaeal mean.`}</p>
        <p>Copy numbers: pan-taxa means of rrnDB{cn && ` ${copyNumberRelease(dsAll)}`} (Stoddard et al. 2015, NAR), NCBI taxonomy. Old phylum names (Firmicutes, Bacteroidetes and others) are mapped to the new ones. The correction is least certain for poorly characterised clades (Louca et al. 2018).</p>
        <p>rrnDB is kept by the University of Michigan. The same table of a later release works too, as .zip or unpacked as .tsv.</p>
      </About>
    </section>
  );
}

function AsvIds({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const [err, setErr] = useState('');
  const [match, setMatch] = useState<(ReturnType<typeof matchAsvs> & { name: string }) | null>(null);
  const kind = idKind(dsAll);
  const attach = async (f: File) => {
    setErr('');
    try {
      const seqs = hashKeys(parseFasta(await readFile(f, 'fasta')));
      const hit = dsAll.features.filter((x) => seqs[x]).length;
      if (!hit) { setErr('No sequence ID matches a feature of the loaded table.'); return; }
      ctx.patchDataset({ ...dsAll, sequences: { ...(dsAll.sequences ?? {}), ...seqs } });
    } catch (e) { setErr(fileMessage(f, e)); }
  };
  const compare = async (f: File) => {
    setErr('');
    try { const other: Dataset = parseAnyAbundance(await readFile(f, 'table'), f.name); setMatch({ ...matchAsvs(dsAll, other), name: f.name }); }
    catch (e) { setErr(fileMessage(f, e)); }
  };
  const nSeq = sequencesOf(dsAll).length;
  return (
    <section className="card" data-closed={!match || undefined}>
      <h2>{match ? `${match.shared.toLocaleString('en-US')} ASVs shared with ${trunc(match.name, 30)}` : 'Compare ASVs with another study'}</h2>
      <p className="lede">This works for studies that used the same primers.</p>
      {match && (match.shared === 0 ? <p className="note">The studies probably used different primers, or one table uses OTU or custom names. Compare them at genus level instead.</p> : <>
        <div className="grid3">
          <div className="stat"><b>{match.jaccard.toFixed(3)}</b><span>Jaccard similarity ({match.nA.toLocaleString('en-US')} ASVs here, {match.nB.toLocaleString('en-US')} there)</span></div>
          <div className="stat"><b>{fmtPct(match.fracA)}</b><span>of the reads here are in shared ASVs</span></div>
          <div className="stat"><b>{fmtPct(match.fracB)}</b><span>of the reads there</span></div>
        </div>
        <div className="scroll">
          <table className="data" {...(match.rows.length > 200 ? { 'data-nosort': true } : {})}><thead><tr><th>ASV</th><th>Taxonomy</th><th>Share here</th><th>Share there</th></tr></thead>
            <tbody>{match.rows.slice(0, 200).map((r) => <tr key={r.id}><td><code>{trunc(r.id, 13)}</code></td><td>{r.taxonomy}</td><td>{fmtPct(r.a)}</td><td>{fmtPct(r.b)}</td></tr>)}</tbody></table>
        </div>
        {match.rows.length > 200 && <p className="small muted">The first 200 of {match.rows.length.toLocaleString('en-US')} shared ASVs are listed.</p>}
      </>)}
      <div className="row">
        <FileButton kind="table" hint={<FormatPreview place="asvs" />} className={'btn' + (match ? '' : ' primary')} onFiles={([f]) => compare(f)}>{match ? 'Choose another table' : 'Choose the other table'}</FileButton>
        {match && match.shared > 0 && <button className="btn" onClick={() => download('shared_asvs.tsv', toTsv(['asv', 'taxonomy', 'share_here', 'share_there'], match.rows.map((r) => [r.id, r.taxonomy, r.a, r.b])))}>Download shared ASVs (TSV)</button>}
        <FileButton kind="fasta" hint={<FormatPreview place="fasta" />} onFiles={([f]) => attach(f)}>Attach sequences (FASTA)</FileButton>
        {nSeq > 0 && <button className="btn" onClick={() => download('dna-sequences.fasta', toFasta(dsAll.sequences ?? {}, ctx.ds.features))}>Download sequences of kept features</button>}
      </div>
      {err && <p className="note" role="alert">{err}</p>}
      <About><p>An ASV is an exact sequence, so it can be matched between studies. Compare studies with other primers at genus level.</p><p>Your features are named {kind === 'md5' ? 'by MD5, as in QIIME 2' : kind === 'sequence' ? 'by their sequence' : 'in another way, for example as OTUs or taxa'}. {nSeq ? `${nSeq.toLocaleString('en-US')} of ${dsAll.features.length.toLocaleString('en-US')} have a sequence.` : 'None has a sequence.'}</p><p>DADA2 names ASVs by their sequence and QIIME 2 by its MD5. MADAME converts sequences to MD5 on import, so both match. Different primer pairs (for example V4 and V3–V4) give different sequences and cannot be matched ASV by ASV.</p></About>
    </section>
  );
}
