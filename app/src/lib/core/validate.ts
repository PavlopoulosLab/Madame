// Checks of uploaded files before they are loaded: is this the kind of file the slot expects, is it shaped the way
// MADAME reads it, and do its IDs match the other files? Each check returns plain-language issues with a fix.
import type { Dataset } from './types';
import { firstHeader, parseGrid, type ParsedTable } from './parse';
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

/** Abundance table (slot 1). `ds` is the parsed result; the parser itself rejects files of another kind and cells that are not numbers. */
export function checkTable(text: string, file: string, ds: ParsedTable): Issue[] {
  const out: Issue[] = [];
  const add = (severity: Severity, t: string, help?: string) => out.push({ severity, file, text: t, help });
  if (ds.samplesInRows) add('info', `This file has samples in rows. Samples: ${list(ds.samples)}. Features: ${list(ds.features)}.`);
  // only names that can mean nothing else: "id" often heads the feature column, and MGnify writes "#SampleID" above its
  // lineages, so rows with a taxonomy are taxa
  else if (ds.source === 'table' && !ds.features.some((f) => ds.taxonomy[f]?.some(Boolean)) && /^samples?([ _-]?(id|name))?$/i.test(firstHeader(text))) add('warning', `Samples appear to be in rows: the first column is called “${firstHeader(text)}”, but MADAME read ${list(ds.samples)} as samples and ${list(ds.features)} as features. If that is wrong, choose “Samples are in rows”.`, 'format-table');
  if (!ds.features.length) { add('error', 'No features (rows) were found in this file.', 'format-table'); return out; }
  if (!ds.samples.length) { add('error', 'No sample columns with numbers were found. MADAME expects features (taxa, ASVs, functions) as rows and samples as columns, with counts or relative abundances.', 'format-table'); return out; }
  if (ds.samples.length === 1) add('warning', ds.samplesInRows ? 'Only one sample was found.' : 'Only one sample column was found. If your samples are in rows, choose “Samples are in rows”.', 'format-table');
  const tot = ds.samples.map((_, j) => ds.counts.reduce((a, r) => a + (r[j] || 0), 0));
  const empty = ds.samples.filter((_, j) => tot[j] === 0);
  if (empty.length === ds.samples.length) add('error', 'Every sample column sums to zero.', 'format-table');
  else if (empty.length) add('warning', `${empty.length} sample(s) have no reads: ${list(empty)}. They will be removed by the depth filter.`);
  if (ds.kind !== 'functions' && ds.kind !== 'virome') {
    const noTax = ds.features.filter((f) => !(ds.taxonomy[f] ?? []).some(Boolean)).length;
    if (noTax === ds.features.length) add('warning', 'No taxonomy was found in the table. Add a taxonomy file (slot 3), or analyses will use the feature IDs only.', 'format-taxonomy');
    else if (noTax / ds.features.length > 0.3) add('info', `${noTax} of ${ds.features.length} features have no taxonomy; they are reported as “Unassigned”.`);
  }
  const cells = cellsOf(ds);
  if (cells > LARGE_CELLS || ds.features.length > MAX_FEATURES * 2) add('warning', `This is a very large table (${ds.features.length.toLocaleString('en')} features × ${ds.samples.length.toLocaleString('en')} samples, ${(cells / 1e6).toFixed(0)} million cells). Everything runs in your browser, so MADAME will remove rare features (seen in one sample, or beyond the ${MAX_FEATURES.toLocaleString('en')} most abundant) on loading, and the dataset note records the share of reads they held; untick “Reduce” below to keep them all.`, 'format-table');
  else if (cells > HEAVY_CELLS) add('info', `Large table (${(cells / 1e6).toFixed(1)} million cells): the first analyses may take some seconds, and permutation tests run in the background.`);
  if (ds.isRelative) add('info', 'Relative abundances detected. Count-based differential tests and rarefaction are disabled.');
  if (!out.some((i) => i.severity !== 'info')) add('info', `Read ${ds.features.length.toLocaleString('en')} features × ${ds.samples.length} samples.`);
  return out;
}

/** Metadata (slot 2) against the samples of the table it will be joined to (if one is loaded). `features` of that table show whether it was read the wrong way round. */
export function checkMetadata(text: string, file: string, meta: { metadata: Record<string, Record<string, string>>; fields: string[]; notes?: string[] }, samples?: string[], features?: string[]): Issue[] {
  const out: Issue[] = [];
  const add = (severity: Severity, t: string, help?: string) => out.push({ severity, file, text: t, help });
  const ids = Object.keys(meta.metadata);
  if (!ids.length) { add('error', 'No sample rows were found.', 'format-metadata'); return out; }
  if (!meta.fields.length) add('error', 'The file has an ID column but no variables. Add at least one column (for example group or treatment).', 'format-metadata');
  for (const n of meta.notes ?? []) add('warning', n, 'format-metadata');
  try {
    const g = parseGrid(text);
    const allNumeric = g.header.slice(1).filter((_, c) => numericShare(g.rows, c + 1) > 0.95).length;
    if (g.header.length > 20 && allNumeric > (g.header.length - 1) * 0.9 && g.rows.length > 50) add('warning', 'This looks like an abundance table (many numeric columns) rather than sample metadata. Load abundance tables in slot 1.', 'format-table');
    const raw = g.rows.map((r) => r[Math.max(0, g.header.findIndex((h) => META_ID.test(h)))]);
    const seen = new Set<string>();
    const dups = raw.filter((x) => { const again = seen.has(x); seen.add(x); return again; });
    if (dups.length) add('warning', `Duplicate sample IDs: ${list([...new Set(dups)])}; the last row is used.`, 'format-metadata');
  } catch { /* parse errors are reported by the parser */ }
  if (samples?.length) {
    const hit = samples.filter((s) => meta.metadata[s]);
    const asRows = hit.length ? 0 : (features ?? []).filter((f) => meta.metadata[f]).length;
    if (asRows) add('error', `The metadata IDs match the rows of the abundance table (${asRows} of them), not its columns, so the samples are in rows. Choose “Samples are in rows” for the table.`, 'format-table');
    else if (!hit.length) add('error', `None of the ${ids.length} metadata IDs matches a sample of the table (table: ${list(samples)}; metadata: ${list(ids)}). The first column (or a column named sample-id) must hold the table's sample names.`, 'format-metadata');
    else if (hit.length < samples.length) {
      const known = new Set(samples), unused = ids.filter((id) => !known.has(id));
      add('warning', `${samples.length - hit.length} of ${samples.length} table samples have no metadata row (e.g. ${list(samples.filter((s) => !meta.metadata[s]))}).${unused.length ? ` Metadata rows without a sample in the table: ${list(unused)}.` : ''} Samples without metadata are left out of comparisons.`, 'format-metadata');
    }
    else add('info', `All ${samples.length} samples matched; ${meta.fields.length} ${meta.fields.length === 1 ? 'variable' : 'variables'}.`);
  } else add('info', `${ids.length} samples, ${meta.fields.length} ${meta.fields.length === 1 ? 'variable' : 'variables'}; they are matched when the table is loaded.`);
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
  if (/^[\u0089\uFFFD]HDF/.test(t)) return e('This is BIOM 2 (HDF5). Convert it with `biom convert -i table.biom -o table.json --to-json`, or export TSV.', 'format-table');
  if (/\.gz$/i.test(file) || t.startsWith('\u001f\u008b')) return e('Compressed files are not read. Decompress it first (gunzip).');
  if (t.startsWith('<') && /<html|<!doctype/i.test(t)) return e('This is a web page (HTML), not a data file. Download the raw file instead.');
  if (t.startsWith('>') && slot !== 'fasta') return e('This is a FASTA sequence file. Attach sequences on Data › Marker genes.', 'format-marker');
  if (slot === 'tree' && !t.startsWith('(')) return e('A Newick tree starts with “(”.', 'format-tree');
  return null;
}
