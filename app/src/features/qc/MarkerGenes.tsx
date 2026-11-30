// Marker genes (16S / 18S / ITS amplicons): non-target reads, classification confidence, 16S copy-number correction
// and ASV identifiers. Filters set here act on every other view (they are part of the sample/feature subset).
import { useMemo, useState } from 'react';
import type { Ctx } from '../../app/context';
import {
  copyNumbers, correctCopyNumbers, detectMarker, hashKeys, idKind, isOrganelle, kingdomShares, loadCopyNumberTable,
  matchAsvs, nonTargetFeatures, parseFasta, toFasta, type MarkerSettings,
} from '../../lib/core/marker';
import { parseAnyAbundance, parseTaxonomyConfidence, parseTaxonomyFile } from '../../lib/core/parse';
import { RANKS, type Dataset } from '../../lib/core/types';
import { download, toTsv } from '../../lib/io/export';
import { Figure, TAXON_COLORS, esc, fmtPct, hideTip, lin, showTip, trunc } from '../../ui';

const MARKER_TEXT: Record<string, string> = {
  '16S': '16S rRNA gene (bacteria and archaea)',
  '18S': '18S rRNA gene (microbial eukaryotes, e.g. PR2 taxonomy)',
  ITS: 'ITS region (fungi, e.g. UNITE taxonomy)',
  unknown: 'not recognised from the taxonomy',
};

export default function MarkerGenes({ ctx }: { ctx: Ctx }) {
  const { dsAll, st, setSt } = ctx;
  const ms: MarkerSettings = st.marker ?? {};
  const set = (p: Partial<MarkerSettings>) => setSt({ marker: { ...ms, ...p } });
  const marker = useMemo(() => detectMarker(dsAll), [dsAll]);
  const shares = useMemo(() => kingdomShares(dsAll), [dsAll]);
  const total = shares.reduce((a, s) => a + s.reads, 0) || 1;
  if (dsAll.kind === 'functions' || dsAll.kind === 'virome' || dsAll.mags) {
    return <div className="card"><h2>Marker genes</h2><p className="muted">The loaded data are {dsAll.kind === 'functions' ? 'functional profiles' : dsAll.kind === 'virome' ? 'a virome' : 'genomes (MAGs)'}, not a marker-gene table. Load a 16S, 18S or ITS table (QIIME 2, DADA2, BIOM) on the Load page, or a 16S example such as GlobalPatterns.</p></div>;
  }
  return (
    <>
      <div className="card">
        <h2>Marker genes: what was sequenced</h2>
        <p className="lede">Amplicon-specific clean-up for 16S, 18S and ITS tables. Each option acts on every view and is written into the methods paragraph (R / Python code view).</p>
        <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
          <div className="stat"><b>{marker === 'unknown' ? '?' : marker}</b><span>{MARKER_TEXT[marker]}</span></div>
          <div className="stat"><b>{dsAll.features.length.toLocaleString()}</b><span>{idKind(dsAll) === 'md5' ? 'ASVs (QIIME 2 MD5 IDs)' : 'features'}</span></div>
          <div className="stat"><b>{dsAll.taxConfidence ? 'yes' : 'no'}</b><span>classification confidence</span></div>
          <div className="stat"><b>{dsAll.sequences ? Object.keys(dsAll.sequences).length.toLocaleString() : 0}</b><span>sequences attached</span></div>
        </div>
        <h3>Reads by kingdom / domain</h3>
        <div className="kbar">{shares.map((s, i) => <i key={s.kingdom} style={{ width: `${(s.reads / total) * 100}%`, background: s.kingdom === 'Unassigned' ? 'var(--line-strong)' : TAXON_COLORS[i % TAXON_COLORS.length] }}
          onMouseMove={(e) => showTip(e, `<b>${esc(s.kingdom)}</b><br>${fmtPct(s.reads / total)} of reads · ${s.features} features`)} onMouseLeave={hideTip} />)}</div>
        <div className="legend">{shares.slice(0, 8).map((s, i) => <span key={s.kingdom}><i style={{ background: s.kingdom === 'Unassigned' ? 'var(--line-strong)' : TAXON_COLORS[i % TAXON_COLORS.length] }} />{s.kingdom} {fmtPct(s.reads / total)}</span>)}</div>
      </div>
      {(marker === 'ITS' || marker === '18S') && <EukGuide ctx={ctx} marker={marker} />}
      <NonTarget ctx={ctx} marker={marker} ms={ms} set={set} />
      <Confidence ctx={ctx} ms={ms} set={set} />
      <CopyNumbers ctx={ctx} marker={marker} ms={ms} set={set} />
      <AsvIds ctx={ctx} />
    </>
  );
}

/** Guidance for fungal ITS and eukaryotic 18S tables, with the numbers that matter for them. */
function EukGuide({ ctx, marker }: { ctx: Ctx; marker: 'ITS' | '18S' }) {
  const { dsAll } = ctx;
  const info = useMemo(() => {
    const reads = dsAll.features.map((_, i) => dsAll.counts[i].reduce((a, b) => a + b, 0));
    const tot = reads.reduce((a, b) => a + b, 0) || 1;
    const unid = (r: number) => dsAll.features.reduce((s, f, i) => { const t = dsAll.taxonomy[f] ?? []; const v = t[r] ?? ''; return s + (!v || /unidentified|unclassified|incertae|_sp$|^s__$|^g__$/i.test(v) ? reads[i] : 0); }, 0) / tot;
    const sh = dsAll.features.filter((f) => /SH\d{6,}\.\d+FU/i.test(f + ' ' + (dsAll.taxonomy[f] ?? []).join(' '))).length;
    const lens = dsAll.sequences ? Object.values(dsAll.sequences).map((x) => x.length).sort((a, b) => a - b) : [];
    const q = (p: number) => lens[Math.min(lens.length - 1, Math.floor(p * lens.length))];
    return { phylum: unid(1), genus: unid(5), species: unid(6), sh, lens: lens.length ? { n: lens.length, min: lens[0], med: q(0.5), max: lens[lens.length - 1], p5: q(0.05), p95: q(0.95) } : null };
  }, [dsAll]);
  return (
    <div className="card">
      <h2>{marker === 'ITS' ? 'Fungal ITS: what to keep in mind' : 'Eukaryotic 18S: what to keep in mind'}</h2>
      <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginBottom: 10 }}>
        <div className="stat"><b>{fmtPct(info.phylum)}</b><span>of reads unidentified at phylum</span></div>
        <div className="stat"><b>{fmtPct(info.genus)}</b><span>unidentified at genus</span></div>
        <div className="stat"><b>{fmtPct(info.species)}</b><span>unidentified at species</span></div>
        {info.lens ? <div className="stat"><b>{info.lens.min}–{info.lens.max} bp</b><span>sequence length (median {info.lens.med}; 90% within {info.lens.p5}–{info.lens.p95})</span></div>
          : <div className="stat"><b>–</b><span>attach sequences below to see length variation</span></div>}
      </div>
      {marker === 'ITS' ? (
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
          <li><b>Unidentified fraction.</b> Fungal references are far less complete than bacterial ones; {fmtPct(info.genus)} of reads without a genus is {info.genus > 0.4 ? 'high but not unusual for soil or environmental samples' : 'typical'}. Analyse at genus or family level, and do not read "unidentified" as one taxon.</li>
          <li><b>ITS length varies</b> (roughly 150 to over 600 bp between species), so trimming to a fixed length, or merging paired reads that do not overlap, removes some taxa. ITSxpress or ITSx extraction before DADA2, and no truncation of reads, avoid this (Pauvert et al. 2019).</li>
          <li><b>UNITE species hypotheses.</b> {info.sh ? `${info.sh} features carry UNITE SH codes; ` : ''}SH codes (e.g. SH1234567.10FU) are stable across UNITE releases at a given similarity threshold (dynamic or 1–3%). Report the UNITE version and threshold in the methods (Abarenkov et al. 2024, NAR).</li>
          <li><b>No copy-number correction.</b> rDNA copies per fungal genome range from tens to hundreds, so read shares are not cell or biomass shares.</li>
          <li><b>Off-target reads.</b> ITS primers also amplify plants and other eukaryotes: remove non-fungal features below.</li>
        </ul>
      ) : (
        <ul className="small" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
          <li><b>Host and food reads.</b> Universal 18S primers amplify the host (Metazoa) and plants (Streptophyta); remove them before comparing protists, or use blocking primers next time.</li>
          <li><b>Taxonomy.</b> PR2 or SILVA eukaryotic ranks do not map one-to-one onto the seven ranks used here: check which level the Genus column really holds.</li>
          <li><b>Copy numbers</b> of the 18S gene vary by orders of magnitude (ciliates and dinoflagellates have thousands), so read shares are not cell counts.</li>
          <li><b>Fungi.</b> 18S resolves fungi poorly below class level; use ITS for fungal communities.</li>
        </ul>
      )}
    </div>
  );
}

type PanelProps = { ctx: Ctx; ms: MarkerSettings; set: (p: Partial<MarkerSettings>) => void };

function NonTarget({ ctx, marker, ms, set }: PanelProps & { marker: ReturnType<typeof detectMarker> }) {
  const { dsAll } = ctx;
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
    return { kinds, tot: tot || 1, perSample };
  }, [dsAll, marker]);
  const row = (key: 'organelles' | 'unassigned' | 'offTarget', k: 'organelle' | 'unassigned' | 'off-target', label: string, hint: string, disabled = false) => (
    <label className="check-row" key={key}>
      <input type="checkbox" checked={!!ms[key]} disabled={disabled} onChange={(e) => set({ [key]: e.target.checked })} />
      <span><b>{label}</b> <span className="muted">· {sums.kinds[k].f} features, {fmtPct(sums.kinds[k].r / sums.tot)} of reads</span><br /><span className="small muted">{hint}</span></span>
    </label>
  );
  const top = sums.perSample.filter((p) => p.frac > 0).slice(0, 8);
  return (
    <div className="card">
      <h2>Non-target reads</h2>
      <p className="lede">Primers for the 16S gene also amplify chloroplast and mitochondrial 16S, and every classifier leaves some features unassigned. Removing them is standard before diversity and differential abundance.</p>
      {row('organelles', 'organelle', 'Remove chloroplasts and mitochondria', 'Any feature with Chloroplast or Mitochondria at any rank (SILVA, Greengenes and GTDB naming).')}
      {row('unassigned', 'unassigned', 'Remove unassigned features', 'No kingdom / domain assignment.')}
      {row('offTarget', 'off-target', marker === 'ITS' ? 'Remove non-fungal features' : 'Remove non-bacterial, non-archaeal features', marker === '16S' ? 'Eukaryotic hits in a 16S table (host or plant 18S/12S amplified by mistake).' : marker === 'ITS' ? 'Plant, protist or host ITS in a fungal ITS table.' : 'Only defined for 16S and ITS tables.', marker !== '16S' && marker !== 'ITS')}
      {top.length > 0 && (
        <>
          <h3>Samples with the most organelle reads</h3>
          <table className="data"><thead><tr><th>sample</th><th>organelle reads</th></tr></thead>
            <tbody>{top.map((p) => <tr key={p.s}><td>{p.s}</td><td><span className="minibar"><i style={{ width: `${p.frac * 100}%` }} /></span> {fmtPct(p.frac)}</td></tr>)}</tbody></table>
        </>
      )}
    </div>
  );
}

function Confidence({ ctx, ms, set }: PanelProps) {
  const { dsAll } = ctx;
  const conf = dsAll.taxConfidence;
  const [err, setErr] = useState('');
  const upload = async (f: File) => {
    setErr('');
    try {
      const text = await f.text();
      const c = parseTaxonomyConfidence(text);
      if (!c) { setErr('No Confidence column in this file (QIIME 2 taxonomy.tsv from classify-sklearn has one).'); return; }
      const hit = dsAll.features.filter((x) => c[x] !== undefined).length;
      if (!hit) { setErr('No feature ID of this file matches the loaded table.'); return; }
      const tax = parseTaxonomyFile(text);
      ctx.patchDataset({ ...dsAll, taxConfidence: c, taxonomy: { ...dsAll.taxonomy, ...Object.fromEntries(dsAll.features.filter((x) => tax[x]).map((x) => [x, tax[x]])) } });
    } catch (e) { setErr((e as Error).message); }
  };
  const hist = useMemo(() => {
    if (!conf) return null;
    const b = new Array(10).fill(0);
    dsAll.features.forEach((f) => { const v = conf[f]; if (v !== undefined) b[Math.min(9, Math.floor(v * 10))]++; });
    return b;
  }, [conf, dsAll]);
  const thr = ms.minConfidence ?? 0;
  const below = conf ? dsAll.features.filter((f) => conf[f] !== undefined && conf[f] < thr).length : 0;
  const W = 520, H = 170, m = { l: 36, r: 10, t: 10, b: 28 };
  return (
    <div className="card">
      <h2>Classification confidence</h2>
      <p className="lede">How sure the classifier was about each feature's deepest rank. Below the threshold that rank is dropped, so the feature is reported one level up (for example <i>unclassified Lachnospiraceae</i> instead of a doubtful genus). QIIME 2's own default is 0.7.</p>
      {!conf ? (
        <div className="row" style={{ alignItems: 'center' }}>
          <label className="btn small">Add taxonomy.tsv with confidence<input type="file" hidden accept=".tsv,.txt,.csv" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} /></label>
          <span className="small muted">The QIIME 2 <code>taxonomy.tsv</code> (Feature ID, Taxon, Confidence) from <code>classify-sklearn</code> or <code>classify-consensus-*</code>.</span>
        </div>
      ) : hist && (
        <>
          <Figure title="Confidence of the deepest assigned rank" name="classification_confidence" subtitle="Features per confidence bin; bins below the threshold are coral."
            onCsv={() => download('classification_confidence.tsv', toTsv(['feature', 'confidence'], dsAll.features.filter((f) => conf[f] !== undefined).map((f) => [f, conf[f]])))}>
          <svg viewBox={`0 0 ${W} ${H}`} style={{ maxWidth: W, width: '100%' }} role="img" aria-label="Histogram of classification confidence">
            {(() => {
              const y = lin(0, Math.max(...hist), H - m.b, m.t), bw = (W - m.l - m.r) / 10;
              return hist.map((v, i) => (
                <g key={i}>
                  <rect x={m.l + i * bw + 1} width={bw - 2} y={y(v)} height={H - m.b - y(v)} fill={(i + 1) / 10 <= thr ? 'var(--coral)' : 'var(--teal)'} rx={3} />
                  <text x={m.l + i * bw + bw / 2} y={H - 10} textAnchor="middle" fontSize={10} style={{ fill: 'var(--muted)' }}>{(i / 10).toFixed(1)}</text>
                  {v > 0 && <text x={m.l + i * bw + bw / 2} y={y(v) - 3} textAnchor="middle" fontSize={10}>{v}</text>}
                </g>
              ));
            })()}
          </svg>
          </Figure>
          <div className="row" style={{ alignItems: 'center' }}>
            <label className="small">Minimum confidence&nbsp;
              <select value={thr} onChange={(e) => set({ minConfidence: +e.target.value })}>
                {[0, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95].map((v) => <option key={v} value={v}>{v === 0 ? 'off' : v}</option>)}
              </select>
            </label>
            {thr > 0 && <span className="small">{below} feature(s) moved one rank up.</span>}
          </div>
        </>
      )}
      {err && <div className="note">{err}</div>}
    </div>
  );
}

function CopyNumbers({ ctx, marker, ms, set }: PanelProps & { marker: ReturnType<typeof detectMarker> }) {
  const { dsAll } = ctx;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const lookup = async () => {
    setBusy(true); setErr('');
    try { const t = await loadCopyNumberTable(); ctx.patchDataset({ ...dsAll, copyNumbers: copyNumbers(dsAll, t) }); set({ copyNumber: true }); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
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
    return <div className="card"><h2>Copy-number correction</h2><p className="muted">Copy numbers of the {marker} region vary by orders of magnitude and are not catalogued for most taxa, so no correction is offered. Interpret relative abundances as relative amounts of the marker, not of cells.</p></div>;
  }
  const top = effect?.rows.slice(0, 14) ?? [];
  const W = 640, rowH = 22, H = top.length * rowH + 34, x0 = 190;
  const mx = Math.max(0.0001, ...top.flatMap((r) => [r.before, r.after]));
  const x = lin(0, mx, x0, W - 60);
  return (
    <div className="card">
      <h2>16S copy-number correction</h2>
      <p className="lede">Genomes carry 1 to 15 copies of the 16S gene, so taxa with many copies (for example Enterobacteriaceae, Clostridia) look more abundant than they are. Dividing reads by the copy number of the lowest matching rank in rrnDB estimates cell proportions. The correction is approximate, especially for poorly characterised clades (Louca et al. 2018), so report results with and without it.</p>
      {!cn ? (
        <button className="btn primary small" disabled={busy || marker === 'unknown' && !dsAll.features.some((f) => /bacteria|archaea/i.test(dsAll.taxonomy[f]?.[0] ?? ''))} onClick={lookup}>{busy ? 'Looking up…' : 'Look up copy numbers (rrnDB 5.10) and correct'}</button>
      ) : (
        <>
          <label className="check-row"><input type="checkbox" checked={!!ms.copyNumber} onChange={(e) => set({ copyNumber: e.target.checked })} />
            <span><b>Correct abundances for 16S copy number</b> <span className="muted">· {effect!.genus} of {dsAll.features.length} features matched at genus level, {effect!.matched} at genus to phylum level; the rest use the bacterial or archaeal mean</span></span></label>
          {effect && (
            <Figure title={`Effect at ${ctx.st.rank.toLowerCase()} level`} name="copy_number_effect" subtitle="Share of all reads before (grey) and after (teal) correction, with the mean copy number used."
              onCsv={() => download('copy_numbers.tsv', toTsv(['feature', 'copy_number', 'matched_rank', 'matched_name'], dsAll.features.map((f) => [f, cn[f].cn, cn[f].rank, cn[f].name])))}>
              <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Relative abundance before and after copy-number correction">
                {top.map((r, i) => (
                  <g key={r.name} transform={`translate(0 ${i * rowH + 6})`}
                    onMouseMove={(e) => showTip(e, `<b>${esc(r.name)}</b><br>${fmtPct(r.before)} → ${fmtPct(r.after)}<br>mean copy number ${r.mean.toFixed(1)} (${[...r.ranks].join(', ')})`)} onMouseLeave={hideTip}>
                    <text x={x0 - 8} y={13} textAnchor="end" fontSize={11.5}>{trunc(r.name, 26)}</text>
                    <rect x={x0} y={2} width={x(r.before) - x0} height={7} fill="var(--line-strong)" rx={2} />
                    <rect x={x0} y={10} width={x(r.after) - x0} height={7} fill="var(--teal)" rx={2} />
                    <text x={Math.max(x(r.before), x(r.after)) + 6} y={14} fontSize={10.5} style={{ fill: 'var(--muted)' }}>×{r.mean.toFixed(1)}</text>
                  </g>
                ))}
              </svg>
            </Figure>
          )}
        </>
      )}
      {err && <div className="note">{err}</div>}
      <p className="small muted" style={{ marginBottom: 0 }}>Copy numbers: rrnDB 5.10 pan-taxa means (Stoddard et al. 2015, NAR), NCBI taxonomy; old phylum names (Firmicutes, Bacteroidetes…) are mapped to the new ones.</p>
    </div>
  );
}

function AsvIds({ ctx }: { ctx: Ctx }) {
  const { dsAll } = ctx;
  const [err, setErr] = useState('');
  const [match, setMatch] = useState<(ReturnType<typeof matchAsvs> & { name: string }) | null>(null);
  const kind = idKind(dsAll);
  const attach = async (f: File) => {
    setErr('');
    const seqs = hashKeys(parseFasta(await f.text()));
    const hit = dsAll.features.filter((x) => seqs[x]).length;
    if (!hit) { setErr('No sequence ID matches a feature of the loaded table.'); return; }
    ctx.patchDataset({ ...dsAll, sequences: { ...(dsAll.sequences ?? {}), ...seqs } });
  };
  const compare = async (f: File) => {
    setErr('');
    try { const other: Dataset = parseAnyAbundance(await f.text(), f.name); setMatch({ ...matchAsvs(dsAll, other), name: f.name }); }
    catch (e) { setErr((e as Error).message); }
  };
  const nSeq = dsAll.sequences ? dsAll.features.filter((x) => dsAll.sequences![x]).length : 0;
  return (
    <div className="card">
      <h2>ASV identifiers and matching across studies</h2>
      <p className="lede">ASVs are exact sequences, so the same ASV has the same identity in every study that used the same primers. DADA2 names ASVs by their sequence and QIIME 2 by its MD5; MADAME converts sequences to MD5 on import, so both match. Different primer pairs (e.g. V4 vs V3–V4) give different sequences and cannot be matched ASV by ASV: compare those at genus level.</p>
      <div className="row" style={{ alignItems: 'center' }}>
        <span className="pill">IDs: {kind === 'md5' ? 'MD5 (QIIME 2 style)' : kind === 'sequence' ? 'sequences' : 'other (OTU or custom names)'}</span>
        <span className="pill">{nSeq.toLocaleString()} of {dsAll.features.length.toLocaleString()} with a sequence</span>
        <label className="btn small">Attach sequences (FASTA)<input type="file" hidden accept=".fasta,.fa,.fna,.txt" onChange={(e) => { const f = e.target.files?.[0]; if (f) attach(f); e.target.value = ''; }} /></label>
        <button className="btn small" disabled={!nSeq} onClick={() => download('dna-sequences.fasta', toFasta(dsAll.sequences ?? {}, ctx.ds.features))}>Download sequences of kept features</button>
        <label className="btn small primary">Match with another study's table…<input type="file" hidden accept=".tsv,.csv,.txt,.biom,.json" onChange={(e) => { const f = e.target.files?.[0]; if (f) compare(f); e.target.value = ''; }} /></label>
      </div>
      {err && <div className="note">{err}</div>}
      {match && (
        <>
          <div className="grid3" style={{ marginTop: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <div className="stat"><b>{match.shared.toLocaleString()}</b><span>shared ASVs (of {match.nA.toLocaleString()} here, {match.nB.toLocaleString()} there)</span></div>
            <div className="stat"><b>{match.jaccard.toFixed(3)}</b><span>Jaccard similarity</span></div>
            <div className="stat"><b>{fmtPct(match.fracA)}</b><span>of reads here are in shared ASVs</span></div>
            <div className="stat"><b>{fmtPct(match.fracB)}</b><span>of reads in {trunc(match.name, 24)}</span></div>
          </div>
          {match.shared === 0 && <div className="note">No ASV in common: the studies probably used different primers or one table uses OTU / custom IDs. Compare them at genus level instead.</div>}
          {match.shared > 0 && (
            <div className="scroll" style={{ maxHeight: 320, marginTop: 8 }}>
              <table className="data"><thead><tr><th>ASV</th><th>taxonomy</th><th>share here</th><th>share there</th></tr></thead>
                <tbody>{match.rows.slice(0, 200).map((r) => <tr key={r.id}><td><code>{r.id.slice(0, 12)}…</code></td><td>{r.taxonomy}</td><td>{fmtPct(r.a)}</td><td>{fmtPct(r.b)}</td></tr>)}</tbody></table>
            </div>
          )}
          {match.shared > 0 && <button className="btn small" style={{ marginTop: 8 }} onClick={() => download('shared_asvs.tsv', toTsv(['asv', 'taxonomy', 'share_here', 'share_there'], match.rows.map((r) => [r.id, r.taxonomy, r.a, r.b])))}>Download shared ASVs (TSV)</button>}
        </>
      )}
    </div>
  );
}

