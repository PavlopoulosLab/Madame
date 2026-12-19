import { useEffect, useMemo, useState } from 'react';
import PublicData from './PublicData';
import type { Ctx } from '../../app/context';
import { exampleDataset, makeExample } from '../../data/example';
import { timecourseDataset } from '../../data/timecourse';
import { lowBiomassDataset } from '../../data/lowbiomass';
import { parseAnyAbundance, parseMetadata, parseTaxonomyConfidence, parseTaxonomyFile } from '../../lib/core/parse';
import { parseNewick } from '../../lib/core/newick';
import { functionsDataset } from '../../data/functions';
import { PUBLIC_EXAMPLES, loadPublicExample } from '../../lib/io/publicExamples';
import { multiOmicsExample } from '../../data/multiomics';
import { viromeExample } from '../../data/virome';
import { magsExample } from '../../data/mags';
import { detectMarker } from '../../lib/core/marker';
import { crisprExample } from '../../lib/core/crispr';
import { resistomeExample } from '../../lib/core/resistome';
import { absoluteExample } from '../../lib/core/absolute';
import { strainExample } from '../../lib/core/strains';
import { checkMetadata, checkTable, checkTaxonomy, checkTree, sniff, type Issue } from '../../lib/core/validate';
import { moduleHasData, TABS, type TabId } from '../../app/navigation';
import { applyVirome, mergeAnnotations, parseViralAnnotation, type ViromeAnnotation } from '../../lib/core/virome';
import { matchTree } from '../../lib/stats/phylo';
import { download, toTsv } from '../../lib/io/export';
import { lgamma } from '../../lib/stats/stats';
import { RANKS, type Dataset } from '../../lib/core/types';
import TaxonomyBrowser from './TaxonomyBrowser';
import { FormatPreview, type Slot } from './FormatPreview';
import { LARGE_CELLS, MAX_FEATURES, cellsOf, reduceLarge } from '../../lib/core/large';
import { Figure, ToolMarks, esc, hideTip, lin, niceTicks, showTip, trunc, AllNone, navigateTabs } from '../../ui';

const MAX_MB = 200;

function readFile(f: File): Promise<string> {
  if (f.size > MAX_MB * 1024 * 1024) return Promise.reject(new Error(`${f.name} is ${(f.size / 1048576).toFixed(1)} MB; MADAME takes processed tables up to ${MAX_MB} MB.`));
  return f.text();
}

function Drop(props: { label: string; hint: string; accept?: string; onFile: (f: File) => void; done?: string; tools?: string[]; slot: Slot }) {
  const [over, setOver] = useState(false);
  return (
    <div className="drop-wrap">
    <label className={'drop' + (over ? ' over' : '')}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) props.onFile(f); }}>
      <input type="file" accept={props.accept} onChange={(e) => { const f = e.target.files?.[0]; if (f) props.onFile(f); e.target.value = ''; }} />
      <b>{props.label}</b>
      <span className="small muted">{props.done ? `✓ ${props.done}` : props.hint}</span>
      {props.tools && !props.done && <ToolMarks ids={props.tools} h={15} />}
    </label>
    <FormatPreview slot={props.slot} />
    </div>
  );
}

export default function DataTab({ ctx, publicView }: { ctx: Ctx; publicView?: boolean }) {
  const { ds, proc } = ctx;
  const [err, setErr] = useState('');
  const [pending, setPending] = useState<{ table?: Dataset; taxonomy?: Record<string, string[]>; confidence?: Record<string, number> | null; meta?: ReturnType<typeof parseMetadata>; tree?: string; viral?: ViromeAnnotation; names: Record<string, string> }>({ names: {} });

  // file checks: per-file issues found when a file is dropped, and cross-file checks (IDs that must match)
  const [fileIssues, setFileIssues] = useState<Partial<Record<string, Issue[]>>>({});
  const [texts, setTexts] = useState<Partial<Record<string, string>>>({});
  const [asRelative,setAsRelative]=useState(false);
  const handle = (kind: 'table' | 'taxonomy' | 'meta' | 'tree' | 'viral') => async (f: File) => {
    setErr('');
    let text = '';
    try { text = await readFile(f); } catch (e) { setFileIssues((m) => ({ ...m, [kind]: [{ severity: 'error', file: f.name, text: (e as Error).message }] })); return; }
    const bad = sniff(text, f.name, kind);
    if (bad) { setFileIssues((m) => ({ ...m, [kind]: [bad] })); setPending((p) => { const n = { ...p, names: { ...p.names } }; delete n.names[kind]; delete (n as Record<string, unknown>)[kind === 'meta' ? 'meta' : kind]; return n; }); return; }
    try {
      const next = { ...pending, names: { ...pending.names, [kind]: f.name } };
      let issues: Issue[] = [];
      if (kind === 'table') { setAsRelative(false); next.table = parseAnyAbundance(text, f.name); issues = checkTable(text, f.name, next.table); }
      if (kind === 'taxonomy') { next.taxonomy = parseTaxonomyFile(text); next.confidence = parseTaxonomyConfidence(text); }
      if (kind === 'meta') next.meta = parseMetadata(text);
      if (kind === 'viral') { const a = parseViralAnnotation(text, f.name); next.viral = mergeAnnotations(pending.viral ?? {}, a.records); next.names.viral = [pending.names.viral, `${a.tool} (${Object.keys(a.records).length})`].filter(Boolean).join(' + '); }
      if (kind === 'tree') { const t = parseNewick(text); next.tree = text; next.names.tree = `${f.name} (${t.tips.length} tips${t.hasLengths ? '' : ', no branch lengths'})`; }
      setTexts((m) => ({ ...m, [kind]: text }));
      setFileIssues((m) => { const n = { ...m }; if (issues.length) n[kind] = issues; else delete n[kind]; return n; });
      setPending(next);
    } catch (e) {
      setFileIssues((m) => ({ ...m, [kind]: [{ severity: 'error', file: f.name, text: `Could not read this file: ${(e as Error).message}`, help: 'format-table' }] }));
    }
  };
  const issues = useMemo(() => {
    const out: Issue[] = [...(fileIssues.table ?? [])];
    const t = pending.table;
    // without a new table, extra files are matched against the data already loaded
    const target = t ?? (pending.tree || pending.viral ? ctx.dsAll : undefined);
    if (fileIssues.meta) out.push(...fileIssues.meta);
    else if (pending.meta && texts.meta) out.push(...checkMetadata(texts.meta, pending.names.meta ?? 'metadata', pending.meta, t?.samples));
    if (fileIssues.taxonomy) out.push(...fileIssues.taxonomy);
    else if (pending.taxonomy) out.push(...checkTaxonomy(pending.names.taxonomy ?? 'taxonomy', pending.taxonomy, t?.features));
    if (fileIssues.tree) out.push(...fileIssues.tree);
    else if (pending.tree) out.push(...checkTree(pending.names.tree ?? 'tree', pending.tree, target?.features));
    if (fileIssues.viral) out.push(...fileIssues.viral);
    if ((pending.meta || pending.taxonomy) && !t) out.push({ severity: 'warning', file: pending.names.meta ?? pending.names.taxonomy ?? '', text: 'Metadata and taxonomy files are loaded together with an abundance table (slot 1).' });
    return out;
  }, [fileIssues, pending, texts, ctx.dsAll]);
  const blocking = issues.some((i) => i.severity === 'error');

  const treeNoteFor = (d: Dataset, text: string) => {
    const m = matchTree(parseNewick(text), d);
    return `Tree: ${m.matched} of ${d.features.length} features matched a tip${m.unmatchedTips ? ` (${m.unmatchedTips} tips without a feature are pruned)` : ''}.`;
  };
  /** add the uploaded tree to the data already loaded, keeping the settings */
  const applyTreeOnly = () => {
    if (!pending.tree) return;
    const d: Dataset = { ...ctx.dsAll, newick: pending.tree, notes: [...ctx.dsAll.notes.filter((n) => !n.startsWith('Tree:')), treeNoteFor(ctx.dsAll, pending.tree)] };
    ctx.patchDataset(d);
    ctx.setSt({ tree: 'phylogeny' });
    setPending({ names: {} });
  };
  /** add viral annotations (and/or a tree) to the data already loaded, keeping the settings */
  const applyViralOnly = () => {
    if (!pending.viral) return;
    const { ds: d, matched } = applyVirome(ctx.dsAll, pending.viral);
    ctx.patchDataset(d);
    if (!matched) setErr('No annotation ID matched a feature of the loaded table (vOTU / contig names must be the same).');
    setPending({ names: {} });
  };
  const isLarge = !!pending.table && (cellsOf(pending.table) > LARGE_CELLS || pending.table.features.length > MAX_FEATURES * 2);
  const [reduce, setReduce] = useState(true);
  const apply = () => {
    if (!pending.table && pending.viral) { applyViralOnly(); if (pending.tree) applyTreeOnly(); return; }
    if (!pending.table) return applyTreeOnly();
    let d: Dataset = { ...pending.table, notes: [...pending.table.notes] };
    if (asRelative && !d.isRelative) {
      d.isRelative=true;
      d.notes.push('Integer abundances marked as relative by the user.');
    }
    if (isLarge && reduce) d = reduceLarge(d).ds;
    if (pending.tree) { d.newick = pending.tree; d.notes.push(treeNoteFor(d, pending.tree)); }
    if (pending.taxonomy) {
      let hit = 0;
      d.features.forEach((f) => { if (pending.taxonomy![f]) { d.taxonomy[f] = pending.taxonomy![f]; hit++; } });
      d.notes.push(`Taxonomy file matched ${hit} of ${d.features.length} features.`);
      if (pending.confidence) d.taxConfidence = pending.confidence;
    }
    if (pending.meta) {
      d.metadata = { ...d.metadata, ...pending.meta.metadata };
      d.metaFields = [...new Set([...d.metaFields, ...pending.meta.fields])];
      const miss = d.samples.filter((s) => !pending.meta!.metadata[s]);
      if (miss.length) d.notes.push(`${miss.length} sample(s) have no metadata row (e.g. ${miss.slice(0, 3).join(', ')}).`);
    }
    if (!d.metaFields.length) d.notes.push('No metadata: group comparisons are disabled until you add a metadata file.');
    if (pending.viral) {
      const { ds: v, matched } = applyVirome(d, pending.viral);
      if (!matched) setErr('No viral annotation ID matched a feature of the table (vOTU / contig names must be the same); loaded without it.');
      else { ctx.loadDataset(v); setPending({ names: {} }); ctx.goto('virome'); return; }
    }
    ctx.loadDataset(d);
    setPending({ names: {} });
  };

  const excludedIds = useMemo(() => new Set(ctx.st.excluded), [ctx.st.excluded]);
  const includedIds = useMemo(() => new Set(ds.samples), [ds.samples]);
  const retainedIds = useMemo(() => new Set(proc.samples), [proc.samples]);
  const readTotals = useMemo(() => {
    const totals = new Float64Array(ctx.dsAll.samples.length);
    if (!ctx.dsAll.isRelative) for (const row of ctx.dsAll.counts)
      for (let j = 0; j < totals.length; j++) totals[j] += row[j];
    return totals;
  }, [ctx.dsAll]);
  const rankCoverage = useMemo(() => RANKS.map((r, i) => ds.features.filter((f) => ds.taxonomy[f]?.[i]).length / Math.max(1, ds.features.length)), [ds]);
  const ex = useMemo(() => makeExample(), []);

  type Source = 'files' | 'real' | 'tutorial' | 'public';
  const [source, setSourceRaw] = useState<Source>(() => publicView ? 'public' : location.hash === '#data/tutorial' ? 'tutorial' : location.hash === '#data/real' ? 'real' : 'files');
  useEffect(() => {
    const sync = () => setSourceRaw(location.hash === '#public' ? 'public' : location.hash === '#data/tutorial' ? 'tutorial' : location.hash === '#data/real' ? 'real' : 'files');
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  // public studies keep their own address (#public), so links to them still work
  const setSource = (s: Source) => { setSourceRaw(s); ctx.goto(s === 'public' ? 'public' : 'data', s === 'tutorial' || s === 'real' ? s : undefined); };

  return (
    <>
      <div className="card">
        <h2>Load data</h2>
        <p className="lede">Choose where the data come from. Your files are processed locally. Public studies are retrieved from MGnify.</p>
        <div className="src-seg" role="tablist" aria-label="Data source" onKeyDown={navigateTabs}>
          {([['files', 'Your files', 'Upload processed tables'], ['real', 'Real datasets', 'Published studies, one click'], ['tutorial', 'Tutorials', 'Simulated data that show off one module'], ['public', 'Public studies', 'Search and load MGnify studies']] as const).map(([id, label, sub]) => (
            <button key={id} role="tab" tabIndex={source === id ? 0 : -1} aria-selected={source === id} className={'src-btn' + (source === id ? ' on' : '')} onClick={() => setSource(id)}>
              <b>{label}</b><span>{sub}</span>
            </button>
          ))}
        </div>

        {source === 'files' && (
          <div className="seg-panel">
            <p className="small muted" style={{ marginTop: 0 }}>Processed tables only (no FASTQ), up to {MAX_MB} MB per file. Only the abundance table is required; add the others to unlock more views. <a href="#help/format-table">Accepted formats and examples</a> · <a href="#help/format-qiime2">QIIME 2</a> · <a href="#help/format-dada2">DADA2</a> · <a href="#help/format-metaphlan">MetaPhlAn</a> · <a href="#help/format-functions">HUMAnN / PICRUSt2</a> · <a href="#help/format-metadata">metadata</a></p>
            <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
              <Drop label="1 · Abundance table" hint="TSV/CSV, BIOM-JSON, QIIME 2 export, MetaPhlAn, Kraken/Bracken, MGnify; functional: HUMAnN, PICRUSt2" onFile={handle('table')} slot="table" done={pending.names.table} tools={['qiime2', 'dada2', 'biobakery', 'kraken2', 'mgnify']} />
              <Drop label="2 · Sample metadata" hint="First column = sample ID (QIIME 2 format OK). Needed for any group comparison" onFile={handle('meta')} slot="meta" done={pending.names.meta} />
              <Drop label="3 · Taxonomy (optional)" hint="QIIME 2 taxonomy.tsv (with Confidence), DADA2, SILVA, GTDB, UNITE (ITS) or PR2 (18S)" onFile={handle('taxonomy')} slot="taxonomy" done={pending.names.taxonomy} tools={['silva', 'gtdb', 'unite', 'pr2']} />
              <Drop label="4 · Phylogeny (optional)" hint="Newick tree with feature IDs as tips: enables UniFrac and Faith's PD" accept=".nwk,.newick,.tre,.tree,.txt" onFile={handle('tree')} slot="tree" done={pending.names.tree} tools={['qiime2']} />
              <Drop label="5 · Viral annotation (optional)" hint="geNomad, CheckV, iPHoP, BACPHLIP / PhaTYP, vConTACT2 tables for vOTUs. Add several, one at a time" accept=".tsv,.csv,.txt,.bacphlip" onFile={handle('viral')} slot="viral" done={pending.names.viral} tools={['genomad', 'checkv', 'iphop']} />
            </div>
            {err && <div className="note" role="alert">{err} Try loading the study again.</div>}
            {issues.length > 0 && (
              <ul className="issues" aria-live="polite">
                {issues.map((i, k) => (
                  <li key={k} className={'issue ' + i.severity}>
                    <span className="issue-tag">{i.severity === 'error' ? 'Error' : i.severity === 'warning' ? 'Check' : 'OK'}</span>
                    <span><b>{i.file}</b>: {i.text}{i.help && <> <a href={`#help/${i.help}`}>Format help</a></>}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="row" style={{ marginTop: 12, alignItems: 'center' }}>
              {pending.table && !pending.table.isRelative && <label className="check-row" style={{flexBasis:'100%'}}><input type="checkbox" checked={asRelative} onChange={e=>setAsRelative(e.target.checked)}/>This table contains percentages or scaled abundances. Disable count-based differential tests.</label>}
              {isLarge && <label className="check-row" style={{ flexBasis: '100%' }}><input type="checkbox" checked={reduce} onChange={(e) => setReduce(e.target.checked)} /><span><b>Reduce</b> <span className="small muted">· remove features seen in one sample, and those beyond the {MAX_FEATURES.toLocaleString()} most abundant (their reads are left out; recommended for tables this size in a browser)</span></span></label>}
              <button className="btn primary" disabled={blocking || (!pending.table && !pending.tree && !pending.viral)} title={blocking ? 'Fix the errors above first' : undefined} onClick={() => { apply(); setFileIssues({}); setTexts({}); }}>{!pending.table && (pending.tree || pending.viral) ? `Add the ${[pending.tree && 'tree', pending.viral && 'viral annotation'].filter(Boolean).join(' and ')} to the current data` : 'Load these files'}</button>
              <span className="small muted">Want to see the expected format? Download the example&nbsp;
                <a href="#" onClick={(e) => { e.preventDefault(); download('example_feature-table.tsv', ex.table); }}>table</a>,{' '}
                <a href="#" onClick={(e) => { e.preventDefault(); download('example_metadata.tsv', ex.metadata); }}>metadata</a> and{' '}
                <a href="#" onClick={(e) => { e.preventDefault(); download('example_taxonomy.tsv', ex.taxonomy); }}>taxonomy</a>.
                {' '}MAG, coverage and multi-omics files are added on the <a href="#mags">Assembled genomes</a>, <a href="#mapping">Read mapping</a> and <a href="#integration">Multi-omics</a> pages.
              </span>
            </div>
          </div>
        )}
        {source === 'real' && <RealExamples ctx={ctx} />}
        {source === 'tutorial' && <Tutorials ctx={ctx} />}
      </div>

      {source === 'public' ? <PublicData ctx={ctx} /> : <>
      <NextSteps ctx={ctx} />

      <div className="card">
        <h2>{ds.name}</h2>
        {ds.notes.map((n, i) => <div key={i} className="note info">{n}</div>)}
        <div className="grid3" style={{ marginTop: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
          <div className="stat"><b>{ds.samples.length}</b><span>samples imported</span></div>
          <div className="stat"><b>{ds.features.length}</b><span>features</span></div>
          <div className="stat"><b>{proc.taxa.length}</b><span>{proc.rank.toLowerCase()}-level taxa kept</span></div>
          <div className="stat"><b>{ds.isRelative || !proc.depth.length ? '—' : Math.round(proc.depth.reduce((a,b) => Math.min(a,b), Infinity)).toLocaleString()}</b><span>min. reads/sample</span></div>
          <div className="stat"><b>{ds.isRelative || !proc.depth.length ? '—' : Math.round(proc.depth.reduce((a, b) => a + b, 0) / proc.depth.length).toLocaleString()}</b><span>mean reads/sample</span></div>
          <div className="stat"><b>{ds.metaFields.length}</b><span>metadata fields</span></div>
        </div>
        <h3>Taxonomy resolved per rank</h3>
        <div className="row">
          {RANKS.map((r, i) => (
            <span key={r} className="pill" title={`${Math.round(rankCoverage[i] * 100)}% of features have a ${r} name`}>
              {r} <b>{Math.round(rankCoverage[i] * 100)}%</b>
            </span>
          ))}
        </div>
      </div>

      <div className="card"><TaxonomyBrowser ctx={ctx} /></div>

      {!ds.isRelative && proc.samples.length > 0 && (
        <div className="card">
          <Rarefaction ctx={ctx} />
        </div>
      )}

      <div className="card">
        <h2>Sample metadata</h2>
        <p className="lede">Untick a sample to leave it out of every analysis (for example a failed library or a duplicate); metadata rules are set under <b>Data ▾</b> in Settings. {proc.samples.length} of {ctx.dsAll.samples.length} samples analysed{proc.dropped.samples.length ? ` (${proc.dropped.samples.length} below the depth cut-off or empty after filtering)` : ''}.</p>
        <div className="scroll">
          <table className="data">
            <thead><tr><th title="Include in the analysis" data-nosort>use <AllNone onAll={() => ctx.setSt({ excluded: [] })} extra={[{ label: 'invert', title: 'Swap used and excluded samples (at least one stays in)', on: () => { const ex = new Set(ctx.st.excluded ?? []); const next = ctx.dsAll.samples.filter((s) => !ex.has(s)); if (next.length < ctx.dsAll.samples.length) ctx.setSt({ excluded: next }); } }]} /></th><th>sample</th><th>reads</th>{ctx.dsAll.metaFields.map((f) => <th key={f}>{f}</th>)}</tr></thead>
            <tbody>
              {ctx.dsAll.samples.map((s, k) => {
                const excluded = excludedIds.has(s);
                const byRule = !excluded && !includedIds.has(s);
                const retained = retainedIds.has(s);
                const reads = readTotals[k];
                return (
                  <tr key={s} style={{ opacity: excluded || byRule || !retained ? 0.45 : 1 }} title={byRule ? 'Removed by a sample filter rule (Data ▾)' : !retained && !excluded ? 'Below the depth threshold or empty after filtering' : undefined}>
                    <td><input type="checkbox" checked={!excluded} disabled={byRule} aria-label={`Use ${s}`}
                      onChange={(e) => ctx.setSt({ excluded: e.target.checked ? (ctx.st.excluded ?? []).filter((x) => x !== s) : [...(ctx.st.excluded ?? []), s] })} /></td>
                    <td><b>{s}</b></td><td>{ds.isRelative ? '—' : Math.round(reads).toLocaleString()}</td>
                    {ctx.dsAll.metaFields.map((f) => <td key={f}>{ctx.dsAll.metadata[s]?.[f]}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      </>}
    </>
  );
}

/** Expected richness under subsampling (Hurlbert/Heck rarefaction), no randomness needed. */
function Rarefaction({ ctx }: { ctx: Ctx }) {
  const { proc } = ctx;
  const curves = useMemo(() => {
    const maxD = Math.max(...proc.depth);
    const steps = Array.from({ length: 24 }, (_, i) => Math.round((maxD * (i + 1)) / 24));
    return proc.samples.map((_, j) => {
      const c = proc.counts.map((r) => r[j]).filter((v) => v > 0);
      const N = c.reduce((a, b) => a + b, 0);
      const lnCN = (n: number) => lgamma(N + 1) - lgamma(n + 1) - lgamma(N - n + 1);
      const pts: [number, number][] = [[0, 0]];
      for (const n of steps) {
        if (n > N) break;
        const base = lnCN(n);
        const s = c.reduce((acc, Ni) => acc + (N - Ni >= n ? 1 - Math.exp(lgamma(N - Ni + 1) - lgamma(n + 1) - lgamma(N - Ni - n + 1) - base) : 1), 0);
        pts.push([n, s]);
      }
      pts.push([N, c.length]);
      return pts;
    });
  }, [proc]);
  const W = 760, H = 300, m = { l: 48, r: 16, t: 10, b: 38 };
  const maxX = Math.max(...proc.depth), maxY = Math.max(...curves.map((c) => c[c.length - 1][1]));
  const x = lin(0, maxX, m.l, W - m.r), y = lin(0, maxY * 1.05, H - m.b, m.t);
  const minDepth = ctx.st.minDepth;
  return (
    <Figure title="Rarefaction curves" name="rarefaction" subtitle={`Expected ${proc.rank.toLowerCase()} richness vs sequencing depth, per sample. Flat curves mean depth is sufficient.`}
      onCsv={() => download('rarefaction.tsv', toTsv(['sample', 'depth', 'richness'], curves.flatMap((c, j) => c.map(([n, s]) => [proc.samples[j], n, s]))))}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Rarefaction curves">
        {niceTicks(0, maxY).map((t) => <g key={t} className="axis"><line className="gridline" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} /><text x={m.l - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
        {niceTicks(0, maxX, 6).map((t) => <g key={t} className="axis"><text x={x(t)} y={H - m.b + 16} textAnchor="middle">{t >= 1000 ? `${t / 1000}k` : t}</text></g>)}
        <text x={(m.l + W) / 2} y={H - 4} textAnchor="middle" fontSize={12} className="muted" style={{ fill: 'var(--muted)' }}>reads sampled</text>
        {minDepth > 0 && <line x1={x(minDepth)} x2={x(minDepth)} y1={m.t} y2={H - m.b} stroke="var(--amber)" strokeDasharray="4 3" />}
        {curves.map((c, j) => (
          <path key={j} d={'M' + c.map(([a, b]) => `${x(a).toFixed(1)},${y(b).toFixed(1)}`).join('L')} fill="none" stroke={ctx.groupColor(ctx.sampleGroup(j))} strokeWidth={1.4} opacity={0.75}
            onMouseMove={(e) => showTip(e, `<b>${esc(proc.samples[j])}</b><br>${esc(ctx.sampleGroup(j))} · ${Math.round(proc.depth[j]).toLocaleString()} reads · ${c[c.length - 1][1]} taxa`)} onMouseLeave={hideTip} />
        ))}
        <line x1={m.l} x2={W - m.r} y1={H - m.b} y2={H - m.b} stroke="var(--line-strong)" />
      </svg>
      <div className="legend">{ctx.levels.map((l) => <span key={l}><i style={{ background: ctx.groupColor(l) }} />{trunc(l, 30)}</span>)}</div>
    </Figure>
  );
}

/** Real public datasets: one click to load, with the view each one is best for. */
function RealExamples({ ctx }: { ctx: Ctx }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const load = async (id: string, open: string) => {
    setBusy(id); setErr('');
    try { ctx.loadDataset(await loadPublicExample(id)); ctx.goto(open as TabId); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  };
  return (
    <div className="seg-panel">
      <p className="small muted" style={{ marginTop: 0 }}>Published studies, ready to explore. Data come from R packages that redistribute them (phyloseq, microbiome, SpiecEasi, SIAMCAT, MMUPHin, DirichletMultinomial); please cite the original studies.</p>
      <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))' }}>
        {PUBLIC_EXAMPLES.map((e) => (
          <div key={e.id} className="result">
            <h4>{e.title}</h4>
            <div className="small muted">{e.study}</div>
            <div className="small">{e.type} · {e.size}</div>
            <div className="small" style={{ margin: '4px 0 8px' }}>Good for: {e.goodFor}</div>
            <button className="btn small primary" disabled={busy !== null} onClick={() => load(e.id, e.open)}>{busy === e.id ? 'Loading…' : `Load and open ${tabLabel(e.open)}`}</button>
          </div>
        ))}
      </div>
      {err && <div className="note" role="alert">{err} Try loading the study again.</div>}
    </div>
  );
}

const tabLabel = (id: string) => TABS.find((t) => t.id === id)?.label ?? id;

/** Simulated datasets, each built to demonstrate one module. */
type TutorialId = NonNullable<Extract<import('../../lib/core/types').DatasetRef, {kind:'example'}>['example']>;
const TUTORIALS: { id: TutorialId; title: string; what: string; open: TabId; make: () => Dataset }[] = [
  { id: 'ibd', title: 'IBD vs healthy (16S genera)', what: 'The general tour: composition, diversity, differential abundance, enrichment, prediction, networks.', open: 'differential', make: exampleDataset },
  { id: 'timecourse', title: 'Antibiotic time course', what: '16 subjects × 6 time points: trajectories, volatility, recovery; design formulas with subject as block.', open: 'longitudinal', make: timecourseDataset },
  { id: 'lowbiomass', title: 'Low-biomass study with blanks', what: 'Extraction blanks, mock communities and DNA concentrations for contaminant detection.', open: 'qc', make: lowBiomassDataset },
  { id: 'functions', title: 'Pathway profiles (HUMAnN-like)', what: 'MetaCyc pathways with the genera that contribute to each one.', open: 'functions', make: functionsDataset },
  { id: 'multiomics', title: 'Taxa + stool metabolome', what: 'A second table on the same samples: correlations, Mantel/Procrustes, sparse PLS.', open: 'integration', make: multiOmicsExample },
  { id: 'virome', title: 'IBD virome (vOTUs)', what: 'geNomad/CheckV/iPHoP/BACPHLIP-style annotations, host range and virus–host coupling.', open: 'virome', make: viromeExample },
  { id: 'strains', title: 'Mother–infant strain sharing', what: 'StrainPhlAn-like distances for 18 families: persistence within infants, transmission from mothers, species that are passed on.', open: 'strains', make: strainExample },
  { id: 'absolute', title: 'IBD with microbial loads', what: 'Flow-cytometry loads and a spike-in: absolute abundances, load by group, and taxa that change in proportion but not in amount.', open: 'absolute', make: () => absoluteExample(exampleDataset()) },
  { id: 'resistome', title: 'IBD with a resistome', what: 'Resistance genes by drug class, IBD vs control, genes on plasmids; the resistome as a dataset for every view.', open: 'resistome', make: () => resistomeExample(exampleDataset()) },
  { id: 'crispr', title: 'Virome + host CRISPR arrays', what: 'Cas subtypes, spacer–virus matches as an immunity network, spacer sharing between samples, proviruses.', open: 'crispr', make: () => { const v = viromeExample(); const c = crisprExample(v); return { ...v, name: 'Example: IBD virome with host CRISPR arrays (simulated)', sequences: c.sequences, crispr: c.crispr }; } },
  { id: 'mags', title: 'Genome-resolved (MAGs)', what: 'CheckM2 quality, GTDB lineages, DRAM modules, growth rates, breadth of coverage and assembly QC.', open: 'mags', make: magsExample },
];

export function tutorialDataset(id: TutorialId): Dataset {
  const tutorial = TUTORIALS.find(t => t.id === id);
  if (!tutorial) throw Error('Unknown tutorial dataset.');
  return { ...tutorial.make(), ref: { kind: 'example', example: id } };
}

function Tutorials({ ctx }: { ctx: Ctx }) {
  return (
    <div className="seg-panel">
      <p className="small muted" style={{ marginTop: 0 }}>Simulated data, <b>not measurements</b>: each set is built so that one module has a clear signal to show. Names are real; use the real datasets for anything you report.</p>
      <div className="grid3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))' }}>
        {TUTORIALS.map((t) => (
          <div key={t.id} className="result">
            <h4>{t.title} <span className="pill" style={{ marginLeft: 4 }}>simulated</span></h4>
            <div className="small" style={{ margin: '4px 0 8px' }}>{t.what}</div>
            <button className="btn small" onClick={() => { ctx.loadDataset(tutorialDataset(t.id)); ctx.goto(t.open); }}>Load and open {tabLabel(t.open)}</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/** After loading: what this dataset supports, in the order an analysis usually runs. */
function NextSteps({ ctx }: { ctx: Ctx }) {
  const d = ctx.dsAll;
  const steps: { tab: TabId; why: string }[] = [];
  if (d.coverage || d.mapping) steps.push({ tab: 'mapping', why: 'check mapping and breadth of coverage' });
  if (detectMarker(d) !== 'unknown') steps.push({ tab: 'marker', why: `${detectMarker(d)} table: remove organelles, check confidence` });
  if (d.samples.some((s) => /blank|negative|control_neg|ntc/i.test(Object.values(d.metadata[s] ?? {}).join(' ')))) steps.push({ tab: 'qc', why: 'blanks found: check for contaminants' });
  steps.push({ tab: 'composition', why: 'who is there' }, { tab: 'diversity', why: 'how diverse, how samples differ' });
  if (ctx.st.groupField && ctx.st.groupA && ctx.st.groupB) steps.push({ tab: 'differential', why: `${ctx.st.groupB} vs ${ctx.st.groupA}` });
  for (const m of ['functions', 'mags', 'virome', 'integration'] as const) if (moduleHasData(m, d)) steps.push({ tab: m, why: 'available in these data' });
  return (
    <div className="card next-steps">
      <span className="small muted"><b>Next steps for {d.name}:</b></span>
      {steps.map((s, i) => (
        <button key={s.tab} className="btn small" onClick={() => ctx.goto(s.tab)} title={TABS.find((t) => t.id === s.tab)?.blurb}>
          {i + 1}. {tabLabel(s.tab)} <span className="muted">· {s.why}</span>
        </button>
      ))}
    </div>
  );
}
