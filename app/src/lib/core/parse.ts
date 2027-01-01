// Client-side parsers. Nothing here sends data anywhere.
import type { Dataset } from './types';
import { SINTAX, lineageFromRanks, looksLikeLineage, parseLineage, rankColumns } from './taxonomy';
import { assertCells } from './large';
import { hashKeys, parseConfidence } from './marker';
import { isFunctionalGrid, parseFunctional } from './functional';
import { coverMDataset, parseCoverM } from './coverage';
import { isMissing } from './missing';
import { fromSheetText } from '../io/export';
import { DECIMAL_COMMA, THOUSANDS, THOUSANDS_POINT, commaColumns, commaHint, commasToPoints, looksLikeNumber, twoWays } from './numbers';

export interface Grid {
  header: string[];
  rows: string[][];
  delimiter: string;
  /** the file writes 10,5 for 10.5; set once its numbers have been read (./numbers) */
  decimalCommas?: boolean;
  /** rows and columns were swapped after reading, so messages about a column mean a row of the file */
  turned?: boolean;
  /** first cells of the rows that begin with # and are as wide as the table: remarks by the rule of QIIME 2, but perhaps data */
  remarks?: string[];
}

export interface ParseOptions {
  /** where the samples are: 'columns' (the usual layout) or 'rows'; 'auto' transposes only when the column names are sequences or lineages */
  orientation?: 'auto' | 'rows' | 'columns';
  /** largest table to accept, in features × samples (default MAX_CELLS) */
  maxCells?: number;
}
export interface ParsedTable extends Dataset {
  /** the file has samples in rows and was transposed (detected, or asked for) */
  samplesInRows?: boolean;
}

/** Names above the first column. In a line that starts with # they tell a header from a remark. */
const FIRST_NAME = /^"?#?\s*(OTU|ASV|samples?|features?|clade|taxon|taxonomy|genus|species|name|classification|id|pathways?|gene ?famil(y|ies)|run|accession|barcode|library|subject|patient|contig|genome|gene)([ _-]?(ids?|names?))?"?$/i;
const isComment = (line: string) => /^"?#/.test(line);
const separators = (line: string, d: string) => line.replace(/"[^"]*"/g, '').split(d).length - 1;

// Tab, else comma, else semicolon, from the header line: semicolons are common inside lineages, and commas inside the
// numbers of semicolon files. A header of one name has no separator (R leaves out the first cell), so the next line decides.
function detectDelimiter(lines: string[]): string {
  const [n, next = n] = lines.slice(0, 2).map((line) => ['\t', ',', ';'].map((d) => separators(line, d)));
  // a header with both, such as “id;age, years;group”: the separator is the one that the next line has as often
  if (!n[0] && n[1] && n[2] && next[2] === n[2] && (n[2] > n[1] || next[1] !== n[1])) return ';';
  const at = [n, next].map((c) => c.findIndex(Boolean)).find((k) => k >= 0);
  return ['\t', ',', ';'][at ?? 2];
}

/** The line with the column names. It may start with # and stand among remarks (BIOM, MetaPhlAn, KrakenTools); QIIME 2
 *  writes the types of the columns below it. */
function headerLine(lines: string[]): number {
  let first = 0;
  while (first < lines.length && isComment(lines[first])) first++;
  const named: number[] = [];
  const next = lines[first] ?? '';
  // when the names stand below, every # line is a remark, also “# Samples, filtered twice”
  if (FIRST_NAME.test(next.split(detectDelimiter([next, lines[first + 1] ?? next]))[0].trim())) return first;
  for (let k = 0; k < first; k++) {
    if (/^"?#q2:/i.test(lines[k])) continue;
    const d = detectDelimiter([lines[k], next]), fits = separators(lines[k], d) === separators(next, d);
    const isName = FIRST_NAME.test(lines[k].split(d)[0].trim());
    if (isName && fits) return k;
    if (isName && separators(lines[k], d)) named.push(k);
    // another name, above a row with numbers or above three or more cells that tabs separate
    else if (fits && separators(next, d) && (next.split(d).slice(1).some((v) => isNumber(v.trim())) || (d === '\t' && separators(next, d) > 1))) return k;
  }
  return named.pop() ?? first;
}

/** Text of a cell, without the apostrophe that MADAME's own exports put before names that look like a formula. They
 *  leave numbers alone, so an apostrophe before a number belongs to the name. */
function cellText(raw: string): string {
  const s = raw.trim();
  return s[0] === "'" && !isNumber(s.slice(1)) ? fromSheetText(s).trim() : s;
}

/** A quoted cell can hold line breaks; more lines than this means a stray quote. */
const MAX_CELL_LINES = 100;

/**
 * Cells of the record that starts at line `at`, and the line after it. A quote opens a cell only at its start and closes
 * it only at its end; a quote without a partner is ordinary text, so it cannot swallow the rest of the file.
 */
function readRecord(lines: string[], at: number, d: string, quoted: RegExp): { cells: string[]; next: number } {
  let text = lines[at], next = at + 1;
  if (!text.includes('"')) return { cells: text.split(d).map(cellText), next };
  const cells: string[] = [];
  const match = (s: string, i: number) => { quoted.lastIndex = i; return quoted.exec(s); };
  for (let i = 0; i <= text.length;) {
    let m = match(text, i);
    // still open at the end of the line: the cell may go on up to the next line that has a quote
    for (let joined = text, upto = next; !m && /^ *"[^"]*(?:""[^"]*)*$/.test(joined.slice(i));) {
      let k = upto;
      while (k < lines.length && k < at + MAX_CELL_LINES && !lines[k].includes('"')) k++;
      if (k >= lines.length || k >= at + MAX_CELL_LINES) break;
      joined += '\n' + lines.slice(upto, k + 1).join('\n');
      upto = k + 1;
      m = match(joined, i);
      if (m) { text = joined; next = upto; }
    }
    if (m) {
      cells.push(cellText(m[1].replace(/""/g, '"').split('\n').map((x) => x.trim()).filter(Boolean).join(' ')));
      i += m[0].length + 1;
    } else {
      const end = text.indexOf(d, i);
      cells.push(cellText(text.slice(i, end < 0 ? undefined : end)));
      i = end < 0 ? text.length + 1 : end + 1;
    }
  }
  return { cells, next };
}

/** Number of cells up to the last one that is not empty. */
const width = (cells: string[]) => { let n = cells.length; while (n && !cells[n - 1]) n--; return n; };

/** Parse a delimited text table. Handles BIOM-TSV comment headers ("# Constructed from biom file", "#OTU ID"), QIIME 2
 *  "#q2:types" rows, quoted cells, and R tables without a name above the row names. */
export function parseGrid(text: string): Grid {
  // Excel writes the separator in a line of its own: sep=;
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^"?sep=[,;\t]"?[,;\t]*\n/i, '').split('\n').filter((l) => l.trim().length);
  const start = headerLine(lines);
  if (start >= lines.length) throw new Error('The file looks empty.');
  const d = detectDelimiter(lines.slice(start, start + 2));
  const quoted = new RegExp(` *"([^"]*(?:""[^"]*)*)" *(?=${d}|$)`, 'y');
  const first = readRecord(lines, start, d, quoted);
  const quast = /^assembly$/i.test(first.cells[0]); // its rows and columns have names such as “# contigs”
  let header = quast ? first.cells : first.cells.map((h) => h.replace(/^#\s*/, ''));
  const rows: string[][] = [], remarks: string[] = [], wide = separators(lines[start], d);
  let used = width(header);
  for (let at = first.next; at < lines.length;) {
    if (!quast && isComment(lines[at])) {
      if (wide && separators(lines[at], d) >= wide && !/^"?#q2:/i.test(lines[at])) remarks.push(lines[at].split(d)[0].replace(/"/g, '').trim());
      at++;
      continue;
    }
    const { cells, next } = readRecord(lines, at, d, quoted);
    at = next;
    const w = width(cells);
    if (!w) continue; // spreadsheets export empty rows as separators only
    used = Math.max(used, w);
    rows.push(cells);
  }
  // columns that are empty throughout come from separators at the line ends
  if (header.length > used) header = header.slice(0, used);
  for (const r of rows) if (r.length > used) r.length = used;
  // R's write.table leaves out the header cell above the row names
  if (rows.length && rows.every((r) => r.length === header.length + 1)) header.unshift('');
  return { header, rows, delimiter: d, ...(remarks.length ? { remarks } : {}) };
}

const remarkNote = ({ remarks: r }: Grid) => (r ? [`${r.length} ${r.length === 1 ? 'row begins' : 'rows begin'} with # and ${r.length === 1 ? 'was' : 'were'} left out as a remark (${r.slice(0, 3).join(', ').slice(0, 80)}${r.length > 3 ? ', …' : ''}). If ${r.length === 1 ? 'it holds' : 'they hold'} data, take the # away from the ${r.length === 1 ? 'name' : 'names'}.`] : []);

/** The name above the first column. */
export const firstHeader = (text: string): string => parseGrid(text.split('\n', 100).join('\n')).header[0];

/** Rows with more cells than the header mean a shifted or badly quoted file; reading on would drop or move values. */
function checkWidths(g: Grid) {
  g.rows.forEach((r, k) => {
    if (r.length > g.header.length && width(r) > g.header.length)
      throw Error(`Data row ${k + 1} (${r[0]}) has ${width(r)} cells, but the header has ${g.header.length}. Check for a separator inside a cell, or a missing column name.`);
  });
}

const TAX_COL = /^(taxonomy|taxon|lineage|consensus[ _]lineage|tax)$/i;
const META_ID = /^(sample[ _-]?id|sampleid|#sampleid|id|sample|sample-id|sample_name)$/i;
/** Columns of classifier output that hold numbers but are not samples. */
const TAX_ID_COL = /^((ncbi[ _]?)?tax(onomy)?[ _]?id|taxonomy[ _]lvl)$/i;
const TOTAL = /^((grand|row|column|col)[ _]?)?(total|sum)s?$/i;
const isNumber = (v: string | undefined) => !!v && Number.isFinite(Number(v));

/** What to do about a cell that is not a count or proportion. */
function cellHint(v: string): string {
  if (isMissing(v)) return 'Write 0 if the taxon was not detected.';
  if (v.endsWith('%')) return 'Remove the percent signs.';
  if (commaHint(v)) return commaHint(v);
  if (THOUSANDS_POINT.test(v)) return 'Remove the points that separate thousands.';
  if (/^-\d*\.?\d/.test(v)) return 'Log or CLR transformed tables cannot be used; load the counts or relative abundances.';
  return 'Keep only sample columns with numbers, and name the lineage column taxonomy. Sample metadata go in their own file.';
}

function validateCells(g: Grid, columns: number[]) {
  checkWidths(g);
  for (const [k, row] of g.rows.entries()) {
    if (!row[0]) throw Error(`Data row ${k + 1} has no name in its first column.`);
    for (const i of columns) {
      const cell = row[i];
      if (isNumber(cell) && Number(cell) >= 0) continue;
      const shown = !cell ? 'is empty' : `holds “${cell.length > 30 ? cell.slice(0, 28) + '…' : cell}”`;
      throw Error(`Column ${g.header[i] || i + 1} ${shown} on data row ${k + 1} (${row[0].slice(0, 60)}). Abundances must be nonnegative numbers. ${cellHint(cell ?? '')}`);
    }
  }
}

/** Semicolon files come from spreadsheets that write 10,5 for 10.5, and 1.234 for 1234. Changes the numbers in place. */
function convertDecimalCommas(g: Grid, notes: string[]) {
  if (g.delimiter !== ';') return;
  let commas = false, clear = false, dots = false, decimals = false;
  for (const r of g.rows) for (let i = 1; i < r.length; i++) {
    if (DECIMAL_COMMA.test(r[i])) { commas = true; if (!THOUSANDS.test(r[i])) clear = true; }
    else if (/^-?\d*\.\d+(e[+-]?\d+)?$/i.test(r[i])) { dots = true; if (!THOUSANDS_POINT.test(r[i])) decimals = true; }
  }
  if (!commas && dots && !decimals) throw Error('The numbers contain points that can be read in two ways (1.234 is either 1.234 or 1234). If they separate thousands, remove them. If they are decimal points, save the file with tabs between the columns.');
  if (!commas) return;
  if (!clear || dots) throw twoWays();
  for (const r of g.rows) for (let i = 1; i < r.length; i++) if (DECIMAL_COMMA.test(r[i])) r[i] = r[i].replace(',', '.');
  notes.push('Decimal commas were read as decimal points.');
}

export function transposeGrid(g: Grid): Grid {
  checkWidths(g);
  return { ...g, turned: !g.turned, header: ['feature', ...g.rows.map((r) => r[0])], rows: g.header.slice(1).map((h, i) => [h, ...g.rows.map((r) => r[i + 1])]) };
}

/** DADA2 sequence tables and other tables whose column names, not row names, are sequences or lineages. */
function samplesAreRows(g: Grid): boolean {
  if (g.rows.slice(0, 10).filter((r) => looksLikeLineage(r[0])).length >= 3 || g.header.some((h, i) => i > 0 && TAX_COL.test(h))) return false;
  if (/^index$/i.test(g.header[0]) && g.header.some(looksLikeLineage)) return true; // the table of a taxa bar plot of QIIME 2
  return g.header.slice(1).filter((h) => looksLikeLineage(h) || /^[ACGT]{50,}$/.test(h)).length > g.header.length / 2;
}

const isTaxon = (h: string) => looksLikeLineage(h) || /[;|]/.test(h) || /^[ACGTN]{20,}$/i.test(h) || TOTAL.test(h) || /^(un(assigned|classified|known|identified)|root|others?)$/i.test(h);
/** QIIME 2 writes the sample metadata behind the taxa of a bar plot; a column such as age would count as a taxon. */
function onlyTaxa(g: Grid, notes: string[]): Grid {
  const other = g.header.filter((h, i) => i > 0 && !isTaxon(h)), keep = (_: string, i: number) => i === 0 || i >= g.header.length || isTaxon(g.header[i]);
  if (!other.length) return g;
  notes.push(`Columns that are not taxa were left out: ${other.slice(0, 10).join(', ')}${other.length > 10 ? ` and ${other.length - 10} more` : ''}. If they describe the samples, load them as sample metadata.`);
  return { ...g, header: g.header.filter(keep), rows: g.rows.map((r) => r.filter(keep)) };
}

/** A .shared file of mothur: the level, the sample and the number of OTUs, then the OTUs. Null for other tables. */
function sharedOfMothur(g: Grid): Grid | null {
  if (g.header.slice(0, 3).join(' ').toLowerCase() !== 'label group numotus') return null;
  const levels = [...new Set(g.rows.map((r) => r[0]))];
  if (levels.length > 1) throw Error(`This mothur file holds ${levels.length} levels (${levels.slice(0, 5).join(', ')}), so each sample is in it more than once. Keep the rows of one level, or make the file again with one label.`);
  return { ...g, header: ['Group', ...g.header.slice(3)], rows: g.rows.map((r) => [r[1], ...r.slice(3)]) };
}

/** Programs that describe the sequences of one sample (or one assembly) in columns of numbers: two names tell each of them. */
const MEASUREMENTS: [string, string, string][] = [['samtools coverage', 'startpos', 'meandepth'], ['jgi_summarize_bam_contig_depths', 'contiglen', 'totalavgdepth'], ['salmon', 'effectivelength', 'numreads'],
  ['kallisto', 'eff_length', 'est_counts'], ['RSEM', 'effective_length', 'expected_count'], ['BBMap', 'avg_fold', 'covered_percent']];

/** Refuses tables whose first line does not name samples. Their numbers would be read as names, or lengths as samples. */
function checkHeader(g: Grid) {
  const names = g.header.map((h) => h.toLowerCase()), [tool] = MEASUREMENTS.find(([, a, b]) => names.includes(a) && names.includes(b)) ?? [];
  if (tool) throw Error(`This is the output of ${tool}. Its columns are measurements, such as the length of a sequence, and not samples. Make a table with one row per feature and one column per sample, which holds only the counts or the depths, and load that.`);
  const [first, ...rest] = g.header, shape = (s = '') => s.replace(/\d+/g, '0');
  if (rest.length && rest.every(isNumber) && (looksLikeLineage(first) || (/\d/.test(first) && shape(first) === shape(g.rows[0]?.[0]))))
    throw Error(`The first line already holds data (${first.slice(0, 60)}), so the names of the columns are missing. Add a line above it with a name for the first column and the name of each sample.`);
}

export function emptyDataset(name: string, source: string): Dataset {
  return { name, source, samples: [], features: [], counts: [], taxonomy: Object.create(null), metadata: Object.create(null), metaFields: [], isRelative: false, notes: [] };
}

/** Generic abundance table (TSV/CSV, BIOM-TSV, QIIME 2 exported, DADA2 seqtab, Kraken/Bracken combined, MGnify). */
export function parseAbundanceTable(text: string, name = 'Uploaded table', opts: ParseOptions = {}): ParsedTable {
  const read = parseGrid(text), mothur = sharedOfMothur(read);
  let g = mothur ?? read;
  assertCells(g.rows.length, g.header.length - 1, opts.maxCells);
  checkHeader(g);
  const notes = remarkNote(g);
  const asked = opts.orientation === 'rows', turned = samplesAreRows(g);
  const samplesInRows = !!mothur || asked || (opts.orientation !== 'columns' && turned);
  if (samplesInRows && turned) g = onlyTaxa(g, notes);
  convertDecimalCommas(g, notes);
  if (samplesInRows) notes.push(mothur ? 'mothur table: the groups in its rows are the samples.' : asked ? 'Samples were read from the rows of the file, as you chose.' : 'Detected samples as rows (DADA2-style); transposed.');
  const ds: ParsedTable = readTable(samplesInRows ? transposeGrid(g) : g, name, opts);
  ds.notes.unshift(...notes);
  if (samplesInRows) ds.samplesInRows = true;
  return ds;
}

function readTable(g: Grid, name: string, opts: ParseOptions): Dataset {
  checkWidths(g);
  if (isFunctionalGrid(g)) return parseFunctional(g, name, opts.maxCells);
  const cm = parseCoverM(g);
  if (cm) return coverMDataset(cm, name);
  // Kraken 2 starts with d__, and MetaPhlAn may start with the share it could not classify
  const top = g.rows.find((r) => !/^un(classified|known|assigned)$/i.test(r[0]));
  if (g.header.some((h) => /^clade_name$/i.test(h)) || (top && /(^|\|)(k|d|sk|p|c|o|f|g|s)__/.test(top[0]) && g.rows.some((r) => r[0].includes('|')))) {
    return parseMetaPhlAn(g, name);
  }
  const ds = emptyDataset(name, 'table');
  const { samples, taxCol, rankCols } = tableColumns(g, ds.notes);
  const sampleCols = samples.map((s) => s.col);
  validateCells(g, sampleCols);
  ds.samples = samples.map((s) => s.name);
  const seen = new Map<string, number>(), repeated: string[] = [];
  let fracLike = false;
  for (const r of g.rows) {
    const ranks = rankCols && lineageFromRanks(rankCols.map((c) => r[c]));
    // without an ID column the first column is a rank, and many rows share its name
    const id = ranks && rankCols.includes(0) ? ranks.filter(Boolean).join('; ') || r[0] : r[0];
    const vals = sampleCols.map((i) => Number(r[i]));
    if (vals.some((v) => v % 1 !== 0)) fracLike = true;
    const lineageStr = taxCol >= 0 ? r[taxCol] : looksLikeLineage(id) ? id : '';
    if (seen.has(id)) {
      const k = seen.get(id)!;
      vals.forEach((v, j) => (ds.counts[k][j] += v));
      repeated.push(id);
      continue;
    }
    seen.set(id, ds.features.length);
    ds.features.push(id);
    ds.counts.push(vals);
    ds.taxonomy[id] = ranks ?? (lineageStr ? parseLineage(lineageStr) : ['', '', '', '', '', '', '']);
  }
  if (repeated.length) ds.notes.push(repeatedNote(repeated));
  dropTotals(ds);
  ds.isRelative = fracLike && ds.counts.length > 0;
  if (ds.isRelative) ds.notes.push('Values are fractional: treated as relative abundances (count models excluded from differential abundance).');
  if (taxCol < 0 && !rankCols && !ds.features.some((f) => looksLikeLineage(f))) ds.notes.push('No taxonomy column found: upload a taxonomy file, or analyses will use feature IDs only.');
  return ds;
}

const repeatedNote = (names: string[]) => `${names.length} ${names.length === 1 ? 'row has' : 'rows have'} the same name as an earlier row (e.g. ${names[0].slice(0, 60)}); their values were added up.`;

/** Adds up the rows that have the same name, because results are looked up by name. */
export function addRepeated(ds: Dataset) {
  const at = new Map<string, number>(), counts: number[][] = [], repeated: string[] = [], all = ds.coverage?.breadth, breadth: number[][] = [];
  ds.features.forEach((f, i) => {
    const k = at.get(f);
    if (k === undefined) { at.set(f, counts.length); counts.push(ds.counts[i]); if (all) breadth.push(all[i]); return; }
    ds.counts[i].forEach((v, j) => (counts[k][j] += v));
    all?.[i].forEach((v, j) => { if (!(breadth[k][j] >= v)) breadth[k][j] = v; }); // at least as much is covered as in the better of the two rows
    repeated.push(f);
  });
  if (!repeated.length) return;
  ds.features = [...at.keys()];
  ds.counts = counts;
  if (all) ds.coverage = { ...ds.coverage!, breadth };
  ds.notes.push(repeatedNote(repeated));
}

/** Which columns are samples. Taxonomy, classifier output and paired fractions are set aside, with a note. */
function tableColumns(g: Grid, notes: string[]): { samples: { col: number; name: string }[]; taxCol: number; rankCols: number[] | null } {
  const header = g.header;
  const column = (c: number) => g.rows.map((r) => r[c]).filter((v) => !isMissing(v));
  const noNumbers = (c: number) => !g.rows.some((r) => isNumber(r[c]));
  const isText = (c: number) => noNumbers(c) && column(c).length > 0;
  const isWords = (c: number) => isText(c) && !column(c).some(looksLikeNumber); // 50% and 0,5 are numbers that were written in another way
  if (header.some((h) => /^kraken_assigned_reads$/i.test(h)) && header.some((h) => /^new_est_reads$/i.test(h)))
    throw Error('This is the Bracken output of one sample. Combine the files of all samples with combine_bracken_outputs.py and load the result.');
  const taxCol = header.findIndex((h, i) => i > 0 && TAX_COL.test(h));
  const ranks = rankColumns(header);
  // one rank name alone could be anything; with two or more, a rank that is NA throughout belongs to them too
  const named = ranks.filter((c) => c >= 0 && isText(c)).length >= 2 ? ranks.map((c) => (c >= 0 && noNumbers(c) ? c : -1)) : [];
  const rankCols = taxCol < 0 && named.length ? named : null;
  const notSample = (h: string, c: number) => TAX_ID_COL.test(h) || /^boot\./i.test(h)
    || (/^(rank|sequence|confidence)$/i.test(h) && isText(c))
    || (/^confidence$/i.test(h) && column(c).every((v) => Number(v) >= 0 && Number(v) <= 1));
  const skipped: string[] = [];
  let samples: { col: number; name: string }[] = [];
  header.forEach((name, col) => {
    if (!col || col === taxCol || named.includes(col)) return;
    if (notSample(name, col)) skipped.push(name); else samples.push({ col, name });
  });
  if (!samples.length && (taxCol >= 0 || named.length)) throw Error('This looks like a taxonomy file, not an abundance table. Load it as the taxonomy file.');
  if ((!header[0] || META_ID.test(header[0])) && samples.length && samples.filter((s) => isWords(s.col)).length > samples.length / 2)
    throw Error('This looks like a sample metadata table (one row per sample, mostly text columns), not an abundance table. Load it as the sample metadata file.');
  // Bracken's combined table has reads (_num) and fractions (_frac) for each sample
  const names = new Set(samples.map((s) => s.name));
  const reads = samples.filter((s) => /._num$/i.test(s.name));
  const fraction = (n: string) => n.replace(/_num$/i, '_frac');
  if (reads.length && reads.every((s) => names.has(fraction(s.name)))) {
    const fractions = new Set(reads.map((s) => fraction(s.name)));
    samples = samples.filter((s) => !fractions.has(s.name));
    const short = samples.map((s) => ({ ...s, name: s.name.replace(/(\.bracken)?_num$/i, '') }));
    if (new Set(short.map((s) => s.name)).size === short.length) samples = short;
    notes.push('Bracken table: the read counts (_num) are used and the fractions (_frac) left out.');
  }
  if (skipped.length) notes.push(`Columns that are not samples were left out: ${skipped.join(', ')}.`);
  return { samples, taxCol, rankCols };
}

/** Drop a row or column named total or sum when it does hold the sum of the others: it would count as a sample or taxon. */
function dropTotals(ds: Dataset) {
  const isSum = (total: number[], sum: number[]) => {
    const size = sum.reduce((a, b) => a + b, 0);
    return size > 0 && total.reduce((a, v, i) => a + Math.abs(v - sum[i]), 0) <= size * 1e-3; // rounded tables do not add up exactly
  };
  const cols = ds.samples.map((s, j) => (TOTAL.test(s) ? j : -1)).filter((j) => j >= 0);
  if (cols.length && cols.length < ds.samples.length) {
    const sums = ds.counts.map((r) => r.reduce((a, v, j) => (cols.includes(j) ? a : a + v), 0));
    const drop = cols.filter((j) => isSum(ds.counts.map((r) => r[j]), sums));
    if (drop.length) {
      ds.notes.push(`${drop.map((j) => ds.samples[j]).join(', ')} holds the sum of all samples and was left out.`);
      ds.samples = ds.samples.filter((_, j) => !drop.includes(j));
      ds.counts = ds.counts.map((r) => r.filter((_, j) => !drop.includes(j)));
    }
  }
  const rows = ds.features.map((f, i) => (TOTAL.test(f) ? i : -1)).filter((i) => i >= 0);
  if (rows.length && rows.length < ds.features.length) {
    const sums = new Array<number>(ds.samples.length).fill(0);
    ds.counts.forEach((r, i) => { if (!rows.includes(i)) r.forEach((v, j) => (sums[j] += v)); });
    const drop = rows.filter((i) => isSum(ds.counts[i], sums));
    if (drop.length) {
      ds.notes.push(`${drop.map((i) => ds.features[i]).join(', ')} holds the sum of all features and was left out.`);
      drop.forEach((i) => delete ds.taxonomy[ds.features[i]]);
      ds.features = ds.features.filter((_, i) => !drop.includes(i));
      ds.counts = ds.counts.filter((_, i) => !drop.includes(i));
    }
  }
}

const CLADES: [RegExp, string][] = [[/^s__/, 'species'], [/^g__/, 'genus'], [/^f__/, 'family'], [/^o__/, 'order'], [/^c__/, 'class'], [/^p__/, 'phylum'], [/^(k|d|sk)__/, 'kingdom'], [/^t__/, 'strain']];
/** MetaPhlAn merged table (clade_name, optional NCBI_tax_id, samples), or the read counts of Kraken 2 in the same form.
 *  Keeps the deepest level that it has: species, else genus, and so on. */
export function parseMetaPhlAn(g: Grid, name: string): Dataset {
  const ds = emptyDataset(name, 'MetaPhlAn');
  // one run with -t rel_ab_w_read_stats writes more numbers beside the abundance
  const oneRun = g.header.some((h) => /^relative_abundance$/i.test(h));
  const sampleCols = g.header.map((_, i) => i).filter((i) => i > 0 && !TAX_ID_COL.test(g.header[i]) && !/^(clade_taxid|additional_species)$/i.test(g.header[i])
    && !(oneRun && /^(coverage|average_genome_length_in_the_clade|estimated_number_of_reads_from_the_clade)$/i.test(g.header[i])));
  validateCells(g,sampleCols);
  // a percentage is never above 100
  ds.isRelative = !(g.rows.every((r) => sampleCols.every((i) => Number(r[i]) % 1 === 0)) && g.rows.some((r) => sampleCols.some((i) => Number(r[i]) > 100)));
  ds.samples = sampleCols.map((i) => g.header[i].replace(/_(metaphlan|profile|taxonomic_profile)$/i, ''));
  const leaf = (p: string) => p.split(/[|;]/).pop() || ''; // ; in profiles that were converted to GTDB
  const [prefix, level] = CLADES.find(([p]) => g.rows.some((r) => p.test(leaf(r[0])))) ?? CLADES[0];
  for (const r of g.rows) {
    const path = r[0];
    if (!prefix.test(leaf(path))) continue;
    ds.features.push(path);
    ds.counts.push(sampleCols.map((i) => Number(r[i])));
    ds.taxonomy[path] = parseLineage(path);
  }
  addRepeated(ds);
  ds.notes.push(ds.isRelative ? `MetaPhlAn profile: kept ${level}-level rows (${ds.features.length}); values are relative abundances.`
    : `Table with one row per clade: kept ${level}-level rows (${ds.features.length}); the whole numbers above 100 are read as counts.`);
  return ds;
}

/** The RDP classifier writes no column names; behind the ID come a name, its rank and the confidence, for every rank. */
const isRdp = (g: Grid) => rankColumns(g.header).some((c) => c > 1 && isNumber(g.header[c + 1]));
/** The first line of a taxonomy file without column names is a taxon too. */
const isLineage = (s: string) => looksLikeLineage(s) || /[;|]/.test(s) || /^(bacteria|archaea|eukaryota|fungi|viruses|unassigned)$/i.test(s);

/** Taxonomy file: QIIME 2 (Feature ID, Taxon, Confidence), SINTAX, the RDP classifier, or one column per rank. */
export function parseTaxonomyFile(text: string): Record<string, string[]> {
  const g = parseGrid(text);
  const out: Record<string, string[]> = Object.create(null); // a taxon may be called "constructor"
  if (isRdp(g)) {
    for (const r of [g.header, ...g.rows]) if (r[0]) out[r[0]] = lineageFromRanks(rankColumns(r).map((c) => r[c - 1]));
    return hashKeys(out);
  }
  checkWidths(g);
  const rankCols = rankColumns(g.header);
  // “Taxon, Lineage”: the first of two such names heads the IDs
  let taxCol = g.header.findIndex((h, i) => i > 0 && TAX_COL.test(h));
  if (taxCol < 0) taxCol = g.header.findIndex((h) => TAX_COL.test(h));
  const named = taxCol >= 0 || rankCols.some((c) => c >= 0), sintax = !named && g.rows.some((r) => SINTAX.test(r[1]));
  // Greengenes, mothur and SINTAX write no column names
  if (!named && g.header.length > 1 && (sintax || isLineage(g.header[1]))) g.rows.unshift(g.header);
  // SINTAX repeats in its fourth column the ranks above the cut-off. Without a lineage in one cell, each column is a rank.
  const oneCell = g.rows.some((r) => isLineage(r[1] ?? '') && !/^\w+$/.test(r[1]));
  const lineageOf = (r: string[]) => (sintax && g.header.length > 3 ? r[3] : oneCell ? r[1] : r.slice(1).map((c) => (isNumber(c) ? '' : c)).join(';'));
  // MADAME's own taxonomy file: "taxon" heads the IDs, and the ranks follow in their own columns
  if (taxCol === 0 && rankCols.some((c) => c > 0)) taxCol = -1;
  for (const r of g.rows) {
    if (!r[0]) continue;
    if (taxCol >= 0) out[r[0]] = parseLineage(r[taxCol]);
    else if (rankCols.some((c) => c >= 0)) out[r[0]] = lineageFromRanks(rankCols.map((c) => r[c]));
    else out[r[0]] = parseLineage(lineageOf(r) || '');
  }
  return hashKeys(out);
}

/** `notes` lists what was changed or left as text, for the file checks. */
export function parseMetadata(text: string): { metadata: Record<string, Record<string, string>>; fields: string[]; notes: string[] } {
  const g = parseGrid(text);
  checkWidths(g);
  const notes = remarkNote(g);
  const idCol = Math.max(0, g.header.findIndex((h) => META_ID.test(h)));
  const cols = g.header.map((_, i) => i).filter((i) => i !== idCol && g.header[i]);
  const unnamed = g.header.map((_, i) => i).filter((i) => i !== idCol && !g.header[i] && g.rows.some((r) => !isMissing(r[i])));
  if (unnamed.length) notes.push(`${unnamed.length === 1 ? `Column ${unnamed[0] + 1} has` : `Columns ${unnamed.map((i) => i + 1).join(', ')} have`} no name and ${unnamed.length === 1 ? 'was' : 'were'} left out. Write a name above every column.`);
  // in other files a comma inside a number is unusual, and the values may be codes, so nothing is changed there
  const twice = [...new Set(cols.map((i) => g.header[i]).filter((h, k, all) => all.indexOf(h) < k))];
  if (twice.length) notes.push(`More than one column is called ${twice.join(', ')}; only the last one is used. Give every column a name of its own.`);
  const { decimal, unclear } = commaColumns(g), names = (cs: number[]) => cs.filter((c) => cols.includes(c)).map((c) => g.header[c]).join(', ');
  if (names(decimal)) {
    if (g.delimiter === ';') {
      commasToPoints(g, decimal.filter((c) => c !== idCol));
      notes.push(`Decimal commas were read as decimal points in ${names(decimal)}.`);
      const points = names(cols.filter((c) => !decimal.includes(c) && g.rows.some((r) => THOUSANDS_POINT.test(r[c]))));
      if (points) notes.push(`${points}: values such as 12.345 were read with a decimal point. If the point separates thousands, remove it from the file.`);
    } else notes.push(`${names(decimal)}: values with a comma, such as 1,5, were kept as text. If they are numbers, write them with a dot.`);
  }
  if (names(unclear)) notes.push(`${names(unclear)}: values such as 1,234 can mean 1.234 or 1234, so they were kept as text. Use a dot as the decimal separator and no thousands separator.`);
  const metadata: Record<string, Record<string, string>> = Object.create(null);
  for (const r of g.rows) {
    if (!r[idCol]) continue;
    const md: Record<string, string> = Object.create(null);
    for (const i of cols) md[g.header[i]] = r[i] ?? '';
    metadata[r[idCol]] = md;
  }
  return { metadata, fields: [...new Set(cols.map((i) => g.header[i]))], notes };
}

/** Classification confidence from a QIIME 2 taxonomy.tsv (null when the file has none). */
export function parseTaxonomyConfidence(text: string): Record<string, number> | null {
  const g = parseGrid(text);
  // of the deepest rank
  if (isRdp(g)) return hashKeys(Object.fromEntries([g.header, ...g.rows].filter((r) => r[0]).map((r) => [r[0], Number(r[Math.max(...rankColumns(r)) + 1])])));
  const c = parseConfidence(g);
  return c && hashKeys(c);
}

export { parseAnyAbundance } from './parseAny'; // with the reader for HDF5, which only pages that read files need
