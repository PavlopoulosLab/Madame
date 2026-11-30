// Checks of uploaded files before they are loaded: is this the kind of file the slot expects, is it shaped the way
// MADAME reads it, and do its IDs match the other files? Each check returns plain-language issues with a fix.
import type { Dataset } from './types';
import { parseGrid } from './parse';
import { parseNewick } from './newick';
import { HEAVY_CELLS, LARGE_CELLS, MAX_FEATURES, cellsOf } from './large';

export type Severity = 'error' | 'warning' | 'info';
export interface Issue { severity: Severity; file: string; text: string; help?: string }

const META_ID = /^(sample[ _-]?id|sampleid|#sampleid|sample|sample-id|sample_name|id)$/i;
const isNum = (s: string | undefined) => s !== undefined && s.trim() !== '' && Number.isFinite(Number(s));
const list = (xs: string[], n = 3) => xs.slice(0, n).map((x) => `“${x.length > 30 ? x.slice(0, 28) + '…' : x}”`).join(', ') + (xs.length > n ? ` and ${xs.length - n} more` : '');

/** Share of non-empty cells in the first rows of a column that are numbers. */
function numericShare(rows: string[][], c: number): number {
  const cells = rows.slice(0, 200).map((r) => r[c]).filter((v) => v !== undefined && v.trim() !== '');
  return cells.length ? cells.filter(isNum).length / cells.length : 0;
}

/** Abundance table (slot 1). `ds` is the parsed result. */
export function checkTable(text: string, file: string, ds: Dataset): Issue[] {
  const out: Issue[] = [];
  const add = (severity: Severity, t: string, help?: string) => out.push({ severity, file, text: t, help });
  const json = text.trimStart().startsWith('{');
  if (!json) {
    let g: ReturnType<typeof parseGrid> | null = null;
    try { g = parseGrid(text); } catch { /* reported below */ }
    if (g) {
      const h = g.header.map((x) => x.trim().toLowerCase());
      if (h.includes('taxon') && (h.includes('confidence') || h.includes('consensus')) || (['kingdom', 'phylum', 'genus'].every((r) => h.includes(r)) && g.header.slice(1).every((_, c) => numericShare(g!.rows, c + 1) < 0.5))) {
        add('error', 'This looks like a taxonomy file, not an abundance table.', 'format-taxonomy');
        return out;
      }
      const numericCols = g.header.map((_, c) => c).filter((c) => c > 0 && numericShare(g!.rows, c) > 0.9);
      if (META_ID.test(g.header[0]?.trim() ?? '') && numericCols.length < (g.header.length - 1) / 2 && g.rows.length < 5000) {
        add('error', 'This looks like a sample metadata table (one row per sample, mostly text columns). Load it in slot 2, Sample metadata.', 'format-metadata');
        return out;
      }
      // text in sample columns is read as 0
      const sampleIdx = ds.samples.map((s) => g!.header.indexOf(s)).filter((c) => c >= 0);
      let bad = 0; const badEx: string[] = [];
      for (const r of g.rows.slice(0, 2000)) for (const c of sampleIdx) { const v = r[c]; if (v !== undefined && v.trim() !== '' && !isNum(v)) { bad++; if (badEx.length < 3) badEx.push(v); } }
      // columns that look like samples but were skipped because some values are not numbers
      const taxCol = g.header.findIndex((x) => /^(taxonomy|taxon|lineage|consensus[ _]lineage|tax)$/i.test(x.trim()));
      const skipped = g.header.filter((name, c) => c > 0 && c !== taxCol && !ds.samples.includes(name) && numericShare(g!.rows, c) >= 0.5);
      if (skipped.length) add('warning', `Column(s) ${list(skipped)} were left out because some of their values are not numbers (for example a decimal comma such as “5,2”, or text). Use a dot as the decimal separator.`, 'format-table');
      if (bad) add('warning', `${bad} cell(s) in sample columns are not numbers (e.g. ${list(badEx)}); they are read as 0. Check the delimiter and decimal separator (use a dot, not a comma).`, 'format-table');
    }
  }
  if (!ds.features.length) { add('error', 'No features (rows) were found in this file.', 'format-table'); return out; }
  if (!ds.samples.length) { add('error', 'No sample columns with numbers were found. MADAME expects features (taxa, ASVs, functions) as rows and samples as columns, with counts or relative abundances.', 'format-table'); return out; }
  if (ds.samples.length === 1) add('warning', 'Only one sample column was found. If your samples are in rows, MADAME transposes DADA2-style tables automatically only when the column names are sequences or lineages.', 'format-table');
  const neg = ds.counts.some((r) => r.some((v) => v < 0));
  if (neg) add('error', 'The table has negative values. MADAME needs counts or relative abundances (≥ 0); CLR or log-transformed tables cannot be analysed compositionally again.', 'format-table');
  const tot = ds.samples.map((_, j) => ds.counts.reduce((a, r) => a + (r[j] || 0), 0));
  const empty = ds.samples.filter((_, j) => tot[j] === 0);
  if (empty.length === ds.samples.length) add('error', 'Every sample column sums to zero.', 'format-table');
  else if (empty.length) add('warning', `${empty.length} sample(s) have no reads: ${list(empty)}. They will be removed by the depth filter.`);
  const dupSamples = ds.samples.filter((s, i) => ds.samples.indexOf(s) !== i);
  if (dupSamples.length) add('warning', `Duplicate sample names: ${list([...new Set(dupSamples)])}.`);
  if (ds.kind !== 'functions' && ds.kind !== 'virome') {
    const noTax = ds.features.filter((f) => !(ds.taxonomy[f] ?? []).some(Boolean)).length;
    if (noTax === ds.features.length) add('warning', 'No taxonomy was found in the table. Add a taxonomy file (slot 3), or analyses will use the feature IDs only.', 'format-taxonomy');
    else if (noTax / ds.features.length > 0.3) add('info', `${noTax} of ${ds.features.length} features have no taxonomy; they are reported as “Unassigned”.`);
  }
  const cells = cellsOf(ds);
  if (cells > LARGE_CELLS || ds.features.length > MAX_FEATURES * 2) add('warning', `This is a very large table (${ds.features.length.toLocaleString()} features × ${ds.samples.length.toLocaleString()} samples, ${(cells / 1e6).toFixed(0)} million cells). Everything runs in your browser, so MADAME will remove rare features (seen in one sample, or beyond the ${MAX_FEATURES.toLocaleString()} most abundant) on loading, and the dataset note records the share of reads they held; untick “Reduce” below to keep them all.`, 'format-table');
  else if (cells > HEAVY_CELLS) add('info', `Large table (${(cells / 1e6).toFixed(1)} million cells): the first analyses may take some seconds, and permutation tests run in the background.`);
  if (ds.isRelative) add('info', 'Values are fractional, so they are treated as relative abundances; count-based methods use scaled pseudo-counts and rarefaction is off.');
  if (!out.some((i) => i.severity !== 'info')) add('info', `Read ${ds.features.length.toLocaleString()} features × ${ds.samples.length} samples.`);
  return out;
}

/** Metadata (slot 2) against the samples of the table it will be joined to (if one is loaded). */
export function checkMetadata(text: string, file: string, meta: { metadata: Record<string, Record<string, string>>; fields: string[] }, samples?: string[]): Issue[] {
  const out: Issue[] = [];
  const add = (severity: Severity, t: string, help?: string) => out.push({ severity, file, text: t, help });
  const ids = Object.keys(meta.metadata);
  if (!ids.length) { add('error', 'No sample rows were found.', 'format-metadata'); return out; }
  if (!meta.fields.length) add('error', 'The file has an ID column but no variables. Add at least one column (for example group or treatment).', 'format-metadata');
  try {
    const g = parseGrid(text);
    const allNumeric = g.header.slice(1).filter((_, c) => numericShare(g.rows, c + 1) > 0.95).length;
    if (g.header.length > 20 && allNumeric > (g.header.length - 1) * 0.9 && g.rows.length > 50) add('warning', 'This looks like an abundance table (many numeric columns) rather than sample metadata. Load abundance tables in slot 1.', 'format-table');
    const raw = g.rows.map((r) => r[Math.max(0, g.header.findIndex((h) => META_ID.test(h)))]);
    const dups = raw.filter((x, i) => raw.indexOf(x) !== i);
    if (dups.length) add('warning', `Duplicate sample IDs: ${list([...new Set(dups)])}; the last row is used.`, 'format-metadata');
  } catch { /* parse errors are reported by the parser */ }
  if (samples?.length) {
    const hit = samples.filter((s) => meta.metadata[s]);
    if (!hit.length) add('error', `None of the ${ids.length} metadata IDs matches a sample of the table (table: ${list(samples)}; metadata: ${list(ids)}). The first column (or a column named sample-id) must hold the table's sample names.`, 'format-metadata');
    else if (hit.length < samples.length) add('warning', `${samples.length - hit.length} of ${samples.length} table samples have no metadata row (e.g. ${list(samples.filter((s) => !meta.metadata[s]))}).`, 'format-metadata');
    else add('info', `All ${samples.length} samples matched; ${meta.fields.length} variables.`);
  } else add('info', `${ids.length} samples, ${meta.fields.length} variables; they are matched when the table is loaded.`);
  return out;
}

export function checkTaxonomy(file: string, tax: Record<string, string[]>, features?: string[]): Issue[] {
  const out: Issue[] = [];
  const add = (severity: Severity, t: string, help?: string) => out.push({ severity, file, text: t, help });
  const ids = Object.keys(tax);
  if (!ids.length) { add('error', 'No rows were found.', 'format-taxonomy'); return out; }
  const named = ids.filter((k) => tax[k].some(Boolean)).length;
  if (!named) add('error', 'No lineage could be read. Expected a QIIME 2 taxonomy.tsv (Feature ID, Taxon, Confidence), one column per rank (Kingdom … Species), or lineage strings such as “d__Bacteria; p__Bacillota; …”.', 'format-taxonomy');
  if (features?.length) {
    const hit = features.filter((f) => tax[f]).length;
    if (!hit) add('error', `No feature ID matches the table (table: ${list(features)}; taxonomy: ${list(ids)}).`, 'format-taxonomy');
    else if (hit < features.length * 0.5) add('warning', `Only ${hit} of ${features.length} features have a taxonomy row.`, 'format-taxonomy');
    else add('info', `${hit} of ${features.length} features matched.`);
  }
  return out;
}

export function checkTree(file: string, text: string, features?: string[]): Issue[] {
  const out: Issue[] = [];
  try {
    const t = parseNewick(text);
    const tipNames = t.tips.map((k) => t.label[k]);
    if (features?.length) {
      const tips = new Set(tipNames);
      const hit = features.filter((f) => tips.has(f)).length;
      if (!hit) out.push({ severity: 'error', file, text: `No tip label matches a feature ID of the table (tips: ${list(tipNames)}; features: ${list(features)}).`, help: 'format-tree' });
      else if (hit < features.length * 0.8) out.push({ severity: 'warning', file, text: `${hit} of ${features.length} features are tips of the tree; the others are left out of UniFrac and Faith's PD.`, help: 'format-tree' });
    }
    if (!t.hasLengths) out.push({ severity: 'warning', file, text: 'The tree has no branch lengths; UniFrac and Faith\'s PD then count every branch as 1.', help: 'format-tree' });
  } catch (e) {
    out.push({ severity: 'error', file, text: `This is not a valid Newick tree: ${(e as Error).message}`, help: 'format-tree' });
  }
  return out;
}

/** Quick sniff for files dropped in the wrong slot (binary, FASTQ, FASTA, HTML, spreadsheets). */
export function sniff(text: string, file: string, slot: string): Issue | null {
  const t = text.slice(0, 4000).trimStart();
  const e = (s: string, help?: string): Issue => ({ severity: 'error', file, text: s, help });
  if (/\.(xlsx?|ods)$/i.test(file) || t.startsWith('PK\u0003\u0004')) return e('Spreadsheets cannot be read directly. Save the sheet as tab-separated text (TSV) or CSV.', 'format-table');
  if (/\.(fastq|fq)(\.gz)?$/i.test(file) || /^@\S+\n[ACGTN]+\n\+/i.test(t)) return e('This is a FASTQ file of raw reads. MADAME starts from processed tables: run QIIME 2, DADA2, MetaPhlAn or Kraken first.', 'faq-size');
  if (/\.gz$/i.test(file) || t.startsWith('\u001f\u008b')) return e('Compressed files are not read. Decompress it first (gunzip).');
  if (t.startsWith('<') && /<html|<!doctype/i.test(t)) return e('This is a web page (HTML), not a data file. Download the raw file instead.');
  if (t.startsWith('>') && slot !== 'fasta') return e('This is a FASTA sequence file. Attach sequences on Data › Marker genes.', 'format-marker');
  if (slot === 'tree' && !t.startsWith('(')) return e('A Newick tree starts with “(”.', 'format-tree');
  return null;
}
