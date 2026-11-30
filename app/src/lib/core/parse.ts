// Client-side parsers. Nothing here sends data anywhere.
import type { Dataset } from './types';
import { looksLikeLineage, parseLineage } from './taxonomy';
import { isFunctionalGrid, parseFunctional } from './functional';

export interface Grid {
  header: string[];
  rows: string[][];
}

function detectDelimiter(lines: string[]): string {
  const sample = lines.slice(0, 5).join('\n');
  const counts = { '\t': (sample.match(/\t/g) || []).length, ',': (sample.match(/,/g) || []).length, ';': 0 };
  if (counts['\t'] >= 1) return '\t';
  if (counts[','] >= 1) return ',';
  return ';';
}

function splitLine(line: string, d: string): string[] {
  if (d !== ',' || !line.includes('"')) return line.split(d).map((c) => c.trim());
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q;
    } else if (ch === d && !q) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** Parse a delimited text table. Handles BIOM-TSV comment headers ("# Constructed from biom file", "#OTU ID") and QIIME 2 "#q2:types" rows. */
export function parseGrid(text: string): Grid {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim().length);
  let start = 0;
  while (start < lines.length && lines[start].startsWith('#') && !/^#\s*(OTU|SampleID|Sample ID|Feature|clade|ASV|taxon|id|Pathway|Gene ?Family)/i.test(lines[start])) start++;
  const body = lines.slice(start).filter((l, i) => i === 0 || !l.startsWith('#'));
  if (!body.length) throw new Error('The file looks empty.');
  const d = detectDelimiter(body);
  const header = splitLine(body[0], d).map((h) => h.replace(/^#\s*/, ''));
  const rows = body.slice(1).map((l) => splitLine(l, d));
  return { header, rows };
}

const TAX_COL = /^(taxonomy|taxon|lineage|consensus[ _]lineage|tax)$/i;
const META_ID = /^(sample[ _-]?id|sampleid|#sampleid|id|sample|sample-id|sample_name)$/i;

function isNum(s: string) {
  return s !== '' && !isNaN(Number(s));
}

function emptyDataset(name: string, source: string): Dataset {
  return { name, source, samples: [], features: [], counts: [], taxonomy: {}, metadata: {}, metaFields: [], isRelative: false, notes: [] };
}

/**
 * CoverM contig output ("Contig, <sample> Mean, <sample> Read Count, …"): keep one metric per sample, preferring
 * read counts, then trimmed mean / mean coverage, RPKM, TPM, and strip the metric from the sample names.
 */
function coverMToSimple(g: Grid) {
  if (!/^(contig|genome)$/i.test(g.header[0] ?? '')) return;
  const METRICS = ['Read Count', 'Trimmed Mean', 'Mean', 'RPKM', 'TPM', 'Covered Fraction', 'Covered Bases', 'Variance', 'Relative Abundance (%)', 'Reads per base', 'Length'];
  const parsed = g.header.slice(1).map((h) => { const m = METRICS.find((x) => h.endsWith(` ${x}`)); return m ? { sample: h.slice(0, -m.length - 1).replace(/\.(sorted|bam)$/i, ''), metric: m } : null; });
  if (parsed.some((p) => !p)) return;
  const pref = ['Read Count', 'Trimmed Mean', 'Mean', 'RPKM', 'TPM', 'Relative Abundance (%)'].find((m) => parsed.some((p) => p!.metric === m));
  if (!pref) return;
  const cols = parsed.map((p, i) => (p!.metric === pref ? i + 1 : -1)).filter((i) => i > 0);
  g.header = [g.header[0], ...cols.map((i) => parsed[i - 1]!.sample)];
  g.rows = g.rows.map((r) => [r[0], ...cols.map((i) => r[i])]);
}

/** Generic abundance table (TSV/CSV, BIOM-TSV, QIIME 2 exported, DADA2 seqtab, Kraken/Bracken combined, MGnify). */
export function parseAbundanceTable(text: string, name = 'Uploaded table'): Dataset {
  const g = parseGrid(text);
  if (isFunctionalGrid(g)) return parseFunctional(g, name);
  coverMToSimple(g);
  if (g.header.some((h) => /^clade_name$/i.test(h)) || (g.rows[0] && /^k__|\|/.test(g.rows[0][0]) && g.rows.some((r) => r[0].includes('|')))) {
    return parseMetaPhlAn(g, name);
  }
  const ds = emptyDataset(name, 'table');
  let taxCol = g.header.findIndex((h) => TAX_COL.test(h));
  // numeric sample columns
  let sampleCols = g.header.map((_, i) => i).filter((i) => i > 0 && i !== taxCol && g.rows.slice(0, 20).every((r) => r[i] === undefined || isNum(r[i])));
  // DADA2 seqtab / samples-as-rows orientation: header are sequences/taxa and first col are samples
  const firstColLineage = g.rows.slice(0, 10).filter((r) => looksLikeLineage(r[0])).length >= 3;
  const headerLineage = g.header.slice(1).filter((h) => looksLikeLineage(h) || /^[ACGT]{50,}$/.test(h)).length > g.header.length / 2;
  if (!firstColLineage && headerLineage && taxCol < 0) {
    ds.notes.push('Detected samples as rows (DADA2-style); transposed.');
    return transposeInto(g, ds);
  }
  ds.samples = sampleCols.map((i) => g.header[i]);
  const seen = new Map<string, number>();
  let fracLike = false;
  for (const r of g.rows) {
    if (!r[0]) continue;
    let id = r[0];
    const vals = sampleCols.map((i) => Number(r[i]) || 0);
    if (vals.some((v) => v % 1 !== 0)) fracLike = true;
    const lineageStr = taxCol >= 0 ? r[taxCol] : looksLikeLineage(id) ? id : '';
    if (seen.has(id)) {
      const k = seen.get(id)!;
      vals.forEach((v, j) => (ds.counts[k][j] += v));
      continue;
    }
    seen.set(id, ds.features.length);
    ds.features.push(id);
    ds.counts.push(vals);
    ds.taxonomy[id] = lineageStr ? parseLineage(lineageStr) : ['', '', '', '', '', '', ''];
  }
  ds.isRelative = fracLike && ds.counts.length > 0;
  if (ds.isRelative) ds.notes.push('Values are fractional: treated as relative abundances (count-based methods use scaled pseudo-counts).');
  if (taxCol < 0 && !ds.features.some((f) => looksLikeLineage(f))) ds.notes.push('No taxonomy column found: upload a taxonomy file, or analyses will use feature IDs only.');
  return ds;
}

function transposeInto(g: Grid, ds: Dataset): Dataset {
  ds.features = g.header.slice(1);
  ds.samples = g.rows.map((r) => r[0]);
  ds.counts = ds.features.map((_, fi) => g.rows.map((r) => Number(r[fi + 1]) || 0));
  for (const f of ds.features) ds.taxonomy[f] = looksLikeLineage(f) ? parseLineage(f) : ['', '', '', '', '', '', ''];
  return ds;
}

/** MetaPhlAn merged table (clade_name, optional NCBI_tax_id, samples). Keeps the deepest complete level (species, else genus). */
export function parseMetaPhlAn(g: Grid, name: string): Dataset {
  const ds = emptyDataset(name, 'MetaPhlAn');
  ds.isRelative = true;
  const sampleCols = g.header.map((_, i) => i).filter((i) => i > 0 && !/tax_id|NCBI/i.test(g.header[i]) && g.rows.slice(0, 20).every((r) => isNum(r[i] ?? '0')));
  ds.samples = sampleCols.map((i) => g.header[i].replace(/_(metaphlan|profile|taxonomic_profile)$/i, ''));
  const leaf = (p: string) => p.split('|').pop() || '';
  const hasSpecies = g.rows.some((r) => /^s__/.test(leaf(r[0])));
  const want = hasSpecies ? 's__' : 'g__';
  for (const r of g.rows) {
    const path = r[0];
    if (!path || !leaf(path).startsWith(want) || path.includes('t__')) continue;
    ds.features.push(path);
    ds.counts.push(sampleCols.map((i) => Number(r[i]) || 0));
    ds.taxonomy[path] = parseLineage(path);
  }
  ds.notes.push(`MetaPhlAn profile: kept ${hasSpecies ? 'species' : 'genus'}-level rows (${ds.features.length}); values are relative abundances.`);
  return ds;
}

/** BIOM 1.0 (JSON). BIOM 2 is HDF5 and needs a server-side reader. */
export function parseBiomJson(text: string, name = 'BIOM table'): Dataset {
  const b = JSON.parse(text);
  if (!b.rows || !b.columns || !b.data) throw new Error('Not a BIOM 1.0 JSON file (BIOM 2.x is HDF5: convert with `biom convert --to-json` or export TSV).');
  const ds = emptyDataset(name, 'BIOM');
  ds.features = b.rows.map((r: any) => String(r.id));
  ds.samples = b.columns.map((c: any) => String(c.id));
  ds.counts = ds.features.map(() => new Array(ds.samples.length).fill(0));
  if (b.matrix_type === 'sparse') for (const [i, j, v] of b.data) ds.counts[i][j] = Number(v);
  else b.data.forEach((row: number[], i: number) => row.forEach((v, j) => (ds.counts[i][j] = Number(v))));
  b.rows.forEach((r: any) => {
    const t = r.metadata?.taxonomy;
    const str = Array.isArray(t) ? t.join(';') : typeof t === 'string' ? t : looksLikeLineage(String(r.id)) ? String(r.id) : '';
    ds.taxonomy[String(r.id)] = parseLineage(str);
  });
  const fields = new Set<string>();
  b.columns.forEach((c: any) => {
    const md: Record<string, string> = {};
    if (c.metadata) for (const [k, v] of Object.entries(c.metadata)) { md[k] = String(v); fields.add(k); }
    ds.metadata[String(c.id)] = md;
  });
  ds.metaFields = [...fields];
  ds.isRelative = ds.counts.some((r) => r.some((v) => v % 1 !== 0));
  return ds;
}

/** Taxonomy file: QIIME 2 (Feature ID, Taxon, Confidence), or one column per rank. */
export function parseTaxonomyFile(text: string): Record<string, string[]> {
  const g = parseGrid(text);
  const out: Record<string, string[]> = {};
  const taxCol = g.header.findIndex((h) => TAX_COL.test(h));
  const rankCols = ['kingdom|domain', 'phylum', 'class', 'order', 'family', 'genus', 'species'].map((r) => g.header.findIndex((h) => new RegExp(`^(${r})$`, 'i').test(h)));
  for (const r of g.rows) {
    if (!r[0]) continue;
    if (taxCol >= 0) out[r[0]] = parseLineage(r[taxCol]);
    else if (rankCols.some((c) => c >= 0)) out[r[0]] = rankCols.map((c) => (c >= 0 ? (r[c] || '').replace(/^[a-z]__/i, '').replace(/_/g, ' ') : ''));
    else out[r[0]] = parseLineage(r[1] || '');
  }
  return out;
}

export function parseMetadata(text: string): { metadata: Record<string, Record<string, string>>; fields: string[] } {
  const g = parseGrid(text);
  const rows = g.rows.filter((r) => !/^#q2:/.test(r[0]));
  const idCol = Math.max(0, g.header.findIndex((h) => META_ID.test(h)));
  const fields = g.header.filter((_, i) => i !== idCol);
  const metadata: Record<string, Record<string, string>> = {};
  for (const r of rows) {
    const md: Record<string, string> = {};
    g.header.forEach((h, i) => { if (i !== idCol) md[h] = r[i] ?? ''; });
    metadata[r[idCol]] = md;
  }
  return { metadata, fields };
}

/** Detect file kind by name and content, and parse as an abundance table. */
export function parseAnyAbundance(text: string, filename: string): Dataset {
  const t = text.trimStart();
  if (/\.qza$/i.test(filename)) throw new Error('QIIME 2 .qza archives are not read in the browser yet: export with `qiime tools export` and upload the TSV/BIOM-JSON.');
  if (t.startsWith('{')) return parseBiomJson(text, filename);
  if (t.startsWith('\u0089HDF')) throw new Error('This is BIOM 2 (HDF5). Convert with `biom convert -i table.biom -o table.json --to-json` or export TSV.');
  return parseAbundanceTable(text, filename);
}
