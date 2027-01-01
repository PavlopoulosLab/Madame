// Any file with an abundance table, as text or as the bytes of BIOM 2. Apart from parse.ts, because the example at the start needs
// no reader for HDF5.
import type { Dataset } from './types';
import { hashSequenceIds } from './marker';
import { assertCells } from './large';
import { looksLikeLineage, parseLineage } from './taxonomy';
import { Hdf5, Hdf5Error } from '../io/hdf5';
import { emptyDataset, parseAbundanceTable, addRepeated, type ParsedTable, type ParseOptions } from './parse';

const listed = (v: unknown[]) => v.map(String).filter(Boolean);

/** BIOM 2.1, an HDF5 file: a sparse table with the IDs, the lineages and the metadata of the samples beside it. */
export function parseBiomHdf5(bytes: Uint8Array, name = 'BIOM table', opts: ParseOptions = {}): Dataset {
  const h = new Hdf5(bytes), read = (path: string) => h.read(path) ?? (() => { throw Error(`This is an HDF5 file, but not a BIOM 2.1 table: ${path} is missing.`); })();
  const numbers = (path: string) => { const { values } = read(path); if (values.length && typeof values[0] === 'string') throw Error(`${path} does not hold numbers.`); return values as ArrayLike<number>; };
  const ds = emptyDataset(name, 'BIOM');
  ds.features = Array.from<unknown>(read('observation/ids').values).map(String);
  ds.samples = Array.from<unknown>(read('sample/ids').values).map(String);
  assertCells(ds.features.length, ds.samples.length, opts.maxCells);
  const start = numbers('observation/matrix/indptr'), column = numbers('observation/matrix/indices'), data = numbers('observation/matrix/data');
  if (start.length !== ds.features.length + 1 || column.length !== data.length || start[start.length - 1] !== data.length) throw Error('The parts of this BIOM table do not fit together. Export it again.');
  ds.counts = ds.features.map((_, i) => {
    const row = new Array<number>(ds.samples.length).fill(0);
    if (!(start[i] >= 0 && start[i] <= start[i + 1])) throw Error('Invalid BIOM index.');
    for (let k = start[i]; k < start[i + 1]; k++) {
      if (!(column[k] >= 0 && column[k] < row.length)) throw Error('Invalid BIOM index.');
      if (!Number.isFinite(data[k]) || data[k] < 0) throw Error('Invalid BIOM abundance.');
      row[column[k]] += data[k];
    }
    return row;
  });
  // the same table is in the file a second time, by sample; where the two differ, one of them is damaged
  if (h.children('sample/matrix').length) {
    const from = numbers('sample/matrix/indptr'), again = numbers('sample/matrix/data');
    ds.samples.forEach((s, j) => {
      let sum = 0, other = 0;
      for (const row of ds.counts) sum += row[j];
      for (let k = from[j]; k < from[j + 1]; k++) other += again[k];
      if (!(Math.abs(sum - other) <= 1e-6 * sum)) throw Error(`The two copies of the table in this BIOM file differ (sample ${s}), so it is damaged. Download or export it again.`);
    });
  }
  /** the values of row `i` of an array with one row per feature or sample */
  const rowOf = (a: { shape: number[]; values: ArrayLike<unknown> }, i: number) => { const n = a.values.length / a.shape[0]; return Array.from({ length: n }, (_, k) => a.values[i * n + k]); };
  const lineages = h.read(h.children('observation/metadata').includes('taxonomy') ? 'observation/metadata/taxonomy' : 'observation/metadata/Taxonomy');
  ds.features.forEach((f, i) => { ds.taxonomy[f] = parseLineage(lineages ? listed(rowOf(lineages, i)).join(';') : looksLikeLineage(f) ? f : ''); });
  for (const s of ds.samples) ds.metadata[s] = Object.create(null);
  const unread: string[] = [];
  for (const key of h.children('sample/metadata')) {
    const field = key.replace(/@@SLASH@@/g, '/'); // the writer of BIOM files puts this for a slash
    try {
      const a = read(`sample/metadata/${key}`);
      if (a.shape[0] !== ds.samples.length) { unread.push(field); continue; }
      ds.samples.forEach((s, j) => { ds.metadata[s][field] = listed(rowOf(a, j)).join('; '); });
      ds.metaFields.push(field);
    } catch (e) { if (!(e instanceof Hdf5Error)) throw e; unread.push(field); }
  }
  if (unread.length) ds.notes.push(`Sample metadata that could not be read from the BIOM file: ${unread.join(', ')}.`);
  addRepeated(ds);
  ds.isRelative = ds.counts.some((r) => r.some((v) => v % 1 !== 0));
  return ds;
}

/** BIOM 1.0 (JSON). */
export function parseBiomJson(text: string, name = 'BIOM table', opts: ParseOptions = {}): Dataset {
  const b = JSON.parse(text);
  if (!b.rows || !b.columns || !b.data) throw new Error('This JSON file is not a BIOM table: it has no rows, columns or data.');
  if (!Array.isArray(b.rows) || !Array.isArray(b.columns) || !Array.isArray(b.data)) throw Error('Invalid BIOM dimensions.');
  assertCells(b.rows.length, b.columns.length, opts.maxCells);
  const ds = emptyDataset(name, 'BIOM');
  const ids = (list: any[], what: string) => list.map((x, i) => { if (x?.id == null) throw Error(`${what} ${i + 1} of this BIOM table has no ID. Export it again.`); return String(x.id); });
  ds.features = ids(b.rows, 'Row');
  ds.samples = ids(b.columns, 'Column');
  ds.counts = ds.features.map(() => new Array(ds.samples.length).fill(0));
  const value = (v: unknown) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw Error('Invalid BIOM abundance.');
    return v;
  };
  if (b.matrix_type === 'sparse') for (const e of b.data) {
    if (!Array.isArray(e)) throw Error('Invalid BIOM index.');
    const [i, j, v] = e;
    if (!Number.isInteger(i) || !Number.isInteger(j) || !ds.counts[i] || j<0 || j>=ds.samples.length) throw Error('Invalid BIOM index.');
    ds.counts[i][j] += value(v); // an entry that is there twice counts twice, as in every sparse table
  }
  else if (b.data.length!==ds.features.length || b.data.some((r:unknown[])=>!Array.isArray(r)||r.length!==ds.samples.length)) throw Error('Invalid BIOM dimensions.');
  else b.data.forEach((row: number[], i: number) => row.forEach((v, j) => (ds.counts[i][j] = value(v))));
  b.rows.forEach((r: any) => {
    const t = r.metadata?.taxonomy ?? r.metadata?.Taxonomy;
    const str = Array.isArray(t) ? t.join(';') : typeof t === 'string' ? t : looksLikeLineage(String(r.id)) ? String(r.id) : '';
    ds.taxonomy[String(r.id)] = parseLineage(str);
  });
  const fields = new Set<string>();
  b.columns.forEach((c: any) => {
    const md: Record<string, string> = Object.create(null);
    if (c.metadata) for (const [k, v] of Object.entries(c.metadata)) { md[k] = v == null ? '' : Array.isArray(v) ? listed(v).join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v); fields.add(k); }
    ds.metadata[String(c.id)] = md;
  });
  ds.metaFields = [...fields];
  addRepeated(ds);
  ds.isRelative = ds.counts.some((r) => r.some((v) => v % 1 !== 0));
  return ds;
}

/** Detect file kind by name and content, and parse as an abundance table. Bytes are BIOM 2 (HDF5); all else is text. */
export function parseAnyAbundance(content: string | Uint8Array, filename: string, opts: ParseOptions = {}): ParsedTable {
  if (typeof content !== 'string') return checked(parseBiomHdf5(content, filename, opts));
  const text = content, t = text.trimStart();
  if (/\.qza$/i.test(filename)) throw new Error('QIIME 2 .qza archives are not read directly: export them with `qiime tools export` and use the TSV or BIOM file.');
  if (/^[\u0089\uFFFD]HDF/.test(t)) // the first byte is not valid UTF-8
    throw new Error('This is BIOM 2 (HDF5). Convert with `biom convert -i table.biom -o table.json --to-json` or export TSV.');
  return checked(t.startsWith('{') ? parseBiomJson(text, filename, opts) : parseAbundanceTable(text, filename, opts));
}

/** A table with one value per sample and names that tell the samples apart. */
function checked(data: ParsedTable): ParsedTable {
  if (data.samples.some((id) => !id.trim())) throw Error('A sample has no name. Give every sample a name.');
  const names = new Set<string>(), twice = data.samples.find((id) => names.size === names.add(id).size);
  if (twice !== undefined) throw Error(`The sample name “${twice}” appears more than once. Give every sample a unique name.`);
  if (data.counts.some(row=>row.length!==data.samples.length || row.some(v=>!Number.isFinite(v)||v<0)))
    throw Error('Abundance tables require finite nonnegative values and one entry per sample.');
  const named: ParsedTable = hashSequenceIds(data); // DADA2 names ASVs by sequence: switch to QIIME 2-style MD5 IDs, keeping the sequences
  addRepeated(named); // the same sequence in small and in capital letters
  return named;
}

