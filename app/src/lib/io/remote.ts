// Public-data client for MGnify. Only public, read-only API calls go out; user data never does. SRAscout is only linked.

import { notRecorded } from '../core/missing';
import { parseAbundanceTable } from '../core/parse';
import type { Dataset } from '../core/types';

const SRASCOUT_WEB = 'https://www.srascout.com';
const MGNIFY_API = '/proxy/mgnify';
const MGNIFY_DIRECT = 'https://www.ebi.ac.uk/metagenomics/api/v1';
// the present interface of MGnify and its file server; links made before 2027 name tables of the first interface (above)
const MGNIFY_V2 = '/proxy/mgnify2';
const MGNIFY_FILES = '/proxy/mgnify-files/';
const MGNIFY_FILES_DIRECT = 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/';
const PAGE = 100; // the most that MGnify sends at once
const MAX_PAGES = 100;

const cache = new Map<string, unknown>();

function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (cache.has(key)) return Promise.resolve(cache.get(key) as T);
  try {
    const s = sessionStorage.getItem('madame:' + key);
    if (s) { const v = JSON.parse(s); cache.set(key, v); return Promise.resolve(v); }
  } catch { /* storage unavailable */ }
  return fn().then((v) => {
    cache.set(key, v);
    try { sessionStorage.setItem('madame:' + key, JSON.stringify(v)); } catch { /* quota */ }
    return v;
  });
}

// without the relay the app itself answers, with HTML; the relay passes a page of MGnify (maintenance) on as plain text
const jsonOf = (r: Response) => {
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('json')) throw new Error(ct.includes('html') ? 'The API proxy is not available (run MADAME with `npm run dev` or `npm run preview`).' : 'MGnify did not answer as expected; try again later.');
  return r.json();
};
const refusal = async (r: Response) => new Error((await r.json().catch(() => null))?.error ?? `MGnify answered ${r.status}`); // the relay explains its limits
async function getJson(url: string) {
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw await refusal(r);
  return jsonOf(r);
}

export type Filters = Record<string, string>;

const qs = (f: Filters) => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null)).toString();

export function srascoutSearchLink(f: Filters) {
  const { limit: _l, offset: _o, ...rest } = f;
  return `${SRASCOUT_WEB}/search?${qs(rest)}`;
}
export const ncbiLink = (acc: string) => `https://www.ncbi.nlm.nih.gov/bioproject/${encodeURIComponent(acc)}`;
/** NCBI's list of the runs of a project with every attribute that its authors gave */
export const runSelectorLink = (acc: string) => `https://www.ncbi.nlm.nih.gov/Traces/study/?acc=${encodeURIComponent(acc)}`;
export const mgnifyStudyLink = (mgys: string) => `https://www.ebi.ac.uk/metagenomics/studies/${encodeURIComponent(mgys)}`;

/** What a study was sequenced as, in the words of MGnify's interface and in ours. */
export const SEQUENCING: Record<string, string> = { AMPLI: 'Amplicon', METAG: 'Shotgun metagenome', METAT: 'Metatranscriptome', METAB: 'Metabarcoding', ASSEM: 'Assembly' };

export interface MgnifyHit { accession: string; name: string; biome: string; bioproject: string; secondary: string; centre: string; updated: string; abstract: string; sequencing: string[] }
export interface MgnifyPage { count: number; page: number; pages: number; results: MgnifyHit[] }
const biomeLabel = (id: string) => id.replace(/^root:/, '').split(':').slice(-2).join(' › ');
const unexpected = () => new Error('MGnify did not answer as expected; try again later.');

/** MGnify study search: free text or an accession, biome and sequencing type; only studies that MGnify has analysed. */
export function searchMgnify(p: { search?: string; lineage?: string; sequencing?: string; page?: number; pageSize?: number }): Promise<MgnifyPage> {
  const size = p.pageSize ?? 15;
  const url = `${MGNIFY_V2}/studies/?${qs({ search: p.search ?? '', biome_lineage: p.lineage ?? '', experiment_type: p.sequencing ?? '', order: '-updated_at', page: String(p.page ?? 1), page_size: String(size) })}`;
  return cached(url, async () => {
    const j = await getJson(url);
    if (!Array.isArray(j?.items)) throw unexpected();
    return {
      count: j.count ?? 0, page: p.page ?? 1, pages: Math.max(1, Math.ceil((j.count ?? 0) / size)),
      results: (j.items as any[]).map((d) => {
        const md = d.metadata ?? {}, acc: string[] = d.ena_accessions ?? [];
        return {
          accession: d.accession, name: d.title || md.study_title || d.accession, biome: biomeLabel(d.biome?.lineage ?? ''),
          bioproject: acc.find((a) => /^PRJ/.test(a)) ?? '', secondary: acc.find((a) => !/^PRJ/.test(a)) ?? '', centre: md.center_name ?? '',
          updated: String(d.updated_at ?? '').slice(0, 10), abstract: md.study_description ?? '',
          sequencing: [...new Set<string>((d.features?.experiment_types ?? []).map((t: string) => SEQUENCING[t] ?? t))],
        };
      }),
    };
  });
}

export interface MgnifyTable { label: string; pipeline: string; url: string; file: string; marker: string }
/** A field of the sample metadata: its values with the number of samples, most frequent first. `groups`: it could define the groups of a comparison. */
export interface MgnifyField { name: string; values: [string, number][]; filled: number; groups: boolean }
/** `read` is the number of samples that the fields were read from: the first 100 of a study. */
export interface MgnifyStudy { accession: string; name: string; samples: number; read: number; downloads: MgnifyTable[]; best: string; fields: MgnifyField[] }

const MARKERS: [RegExp, string][] = [[/_SSU_/, 'small-subunit rRNA (16S/18S)'], [/_LSU_/, 'large-subunit rRNA (23S/28S)'], [/_unite_/i, 'ITS of fungi (UNITE)'], [/_itsonedb_/i, 'ITS1 (ITSoneDB)'], [/_pr2_/i, 'protists (PR2)']];
/** The tables of taxa among the files of a study: the newest pipeline first and, within it, the 16S/18S table first. */
function taxonTables(files: any[]): MgnifyTable[] {
  const rank = (t: MgnifyTable) => Math.max(0, MARKERS.findIndex(([, m]) => m === t.marker));
  return files
    .filter((d) => String(d?.download_type ?? '').startsWith('Taxonomic') && d.file_type === 'tsv' && String(d.url).startsWith(MGNIFY_FILES_DIRECT) && !/phylum/i.test(`${d.alias}${d.short_description}`))
    .map((d) => {
      const file = String(d.alias ?? d.url.split('/').pop());
      return { label: d.short_description || file, pipeline: file.match(/_v([\d.]+)\.tsv$/)?.[1] ?? '', url: d.url.replace(MGNIFY_FILES_DIRECT, MGNIFY_FILES), file, marker: MARKERS.find(([re]) => re.test(file))?.[1] ?? 'rRNA reads' };
    })
    .sort((a, b) => Number(b.pipeline) - Number(a.pipeline) || rank(a) - rank(b));
}

/** Entries that describe the record in the archive, not the sample. */
const BOOKKEEPING = new Set(['tag', 'status', 'datahub', 'checklist', 'tax_id', 'tax_lineage', 'first_public', 'last_updated', 'location', 'location_start', 'location_end', 'collection_date_start', 'collection_date_end', 'ncbi_reporting_standard', 'broker_name', 'center_name', 'host_tax_id', 'study_accession', 'secondary_sample_accession', 'sample_accession', 'project_name']);

/** The metadata of samples without empty entries, the bookkeeping of the archive, and fields that repeat an earlier one. */
function tidy(rows: Record<string, unknown>[]): Record<string, string>[] {
  const names = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((k) => !BOOKKEEPING.has(k)).sort();
  const seen = new Set<string>();
  const kept = names.filter((k) => {
    const column = rows.map((r) => String(r[k] ?? '')).join('\n');
    if (!column.trim() || seen.has(column)) return false;
    seen.add(column);
    return true;
  });
  return rows.map((r) => Object.fromEntries(kept.filter((k) => String(r[k] ?? '') !== '').map((k) => [k, String(r[k])])));
}

const PER_GROUP = 3;
/** what was studied before who, where and how: the first field becomes the comparison that a study opens with */
const order = (f: MgnifyField) => (!f.groups ? 2 : /^(host_)?sex$|country|instrument|sequencing/.test(f.name) ? 1 : 0);
/** The fields of the metadata, those that could define groups first: 2 to 12 values, at least two of them with several samples. */
export function describeFields(rows: Record<string, string>[]): MgnifyField[] {
  return [...new Set(rows.flatMap((r) => Object.keys(r)))].map((name) => {
    const n = new Map<string, number>();
    for (const r of rows) if (!notRecorded(r[name])) n.set(r[name], (n.get(r[name]) ?? 0) + 1);
    const values = [...n].sort((a, b) => b[1] - a[1]), filled = values.reduce((sum, [, k]) => sum + k, 0);
    // not coordinates, dates and ages, nor the standard texts of a submission form
    const groups = values.length > 1 && values.length <= 12 && values[1][1] >= PER_GROUP && !/^(lat|lon|age|collection_date|sample_alias)$/.test(name) && !values.some(([v]) => /^Keywords: |sample (from|for) /.test(v));
    return { name, values, filled, groups };
  }).filter((f) => f.filled > 0).sort((a, b) => order(a) - order(b));
}

/** Look a study up in MGnify, by its own or its BioProject/SRA accession: its tables of taxa and the metadata of its first samples. */
export function mgnifyLookup(acc: string): Promise<MgnifyStudy | null> {
  return cached(`mgnify3:${acc}`, async () => {
    const r = await fetch(`${MGNIFY_V2}/studies/${/^MGYS/i.test(acc) ? '' : 'insdc/'}${encodeURIComponent(acc)}`, { headers: { Accept: 'application/json' } });
    if (r.status === 404) return null;
    if (!r.ok) throw await refusal(r);
    const s = await jsonOf(r);
    if (!s?.accession || !Array.isArray(s.downloads)) throw unexpected();
    const first = await getJson(`${MGNIFY_V2}/studies/${s.accession}/samples/?page_size=${PAGE}`);
    if (!Array.isArray(first?.items)) throw unexpected();
    const downloads = taxonTables(s.downloads);
    // a study of fungi is read from its ITS table; otherwise the first of the list
    const fungal = /\bITS[12]?\b|fung|mycobio/i.test(s.title ?? '') ? downloads.find((d) => d.pipeline === downloads[0].pipeline && /UNITE/.test(d.marker)) : undefined;
    return {
      accession: s.accession, name: s.title ?? s.accession, samples: first.count ?? first.items.length, read: first.items.length,
      downloads, best: (fungal ?? downloads[0])?.url ?? '', fields: describeFields(tidy(first.items.map((x: any) => x.metadata ?? {}))),
    };
  });
}

/** What the page shows while something is read: how much of the whole is done (0 to 1), if that is known. */
export type Progress = (text: string, done?: number) => void;

export async function fetchText(url: string, progress?: (read: number, all: number) => void): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw await refusal(r);
  if (!progress || !r.body) return r.text();
  const all = Number(r.headers.get('x-size') ?? r.headers.get('content-length')) || 0, reader = r.body.getReader(), decode = new TextDecoder();
  const parts: string[] = [];
  for (let read = 0; ;) {
    const { done, value } = await reader.read();
    if (done) return parts.join('') + decode.decode();
    parts.push(decode.decode(value, { stream: true }));
    progress(read += value.length, all);
  }
}

const TRIES = 7;
/** EBI's file server refuses connections for some seconds at a time: try for about half a minute, and say so. */
async function persist<T>(work: () => Promise<T>, again: (n: number) => void): Promise<T> {
  for (let n = 1; ; n++) {
    try { return await work(); } catch (e) {
      if (n > TRIES || !/could not be reached|answered 50\d/.test((e as Error).message)) throw e;
      again(n);
      await new Promise((r) => setTimeout(r, Math.min(6000, 700 * 1.6 ** (n - 1))));
    }
  }
}

/** Every page of a list of MGnify, three at a time. */
async function allPages(path: string, progress: (done: number, all: number) => void): Promise<any[]> {
  const page = async (n: number) => { const j = await getJson(`${MGNIFY_V2}/${path}?page_size=${PAGE}&page=${n}`); if (!Array.isArray(j?.items)) throw unexpected(); return j; };
  const first = await page(1), pages = Math.min(MAX_PAGES, Math.max(1, Math.ceil((first.count ?? 0) / PAGE))), out: any[][] = [first.items];
  let next = 2, done = 1;
  progress(done, pages);
  await Promise.all([1, 2, 3].map(async () => { while (next <= pages) { const n = next++; out[n - 1] = (await page(n)).items; progress(++done, pages); } }));
  return out.flat();
}

/** Sample metadata, keyed by run, assembly and sample accession (tables use any of them), with how each run was sequenced. */
export async function mgnifyMetadata(mgys: string, progress: (done: number) => void = () => {}): Promise<Record<string, Record<string, string>>> {
  let a = 0, b = 0;
  const tell = () => progress((a + b) / 2);
  const [samples, analyses] = await Promise.all([
    allPages(`studies/${mgys}/samples/`, (d, n) => { a = d / n; tell(); }),
    allPages(`studies/${mgys}/analyses/`, (d, n) => { b = d / n; tell(); }).catch(() => []),
  ]);
  const rows = tidy(samples.map((s) => ({ sample_title: s.sample_title, ...s.metadata })));
  const out: Record<string, Record<string, string>> = {}, bySample: Record<string, Record<string, string>> = {};
  samples.forEach((s, i) => {
    const row = { sample_accession: s.accession, ...rows[i] };
    for (const acc of new Set<string>([s.accession, ...(s.ena_accessions ?? [])])) bySample[acc] = out[acc] = row;
  });
  for (const x of analyses) {
    const row = bySample[x.sample?.accession], id = x.run?.accession ?? x.assembly?.accession;
    if (!row || !id) continue;
    const how = { ...(x.experiment_type ? { sequencing_type: x.experiment_type } : {}), ...(x.run?.instrument_model ? { instrument: x.run.instrument_model } : {}) };
    for (const acc of [x.run?.accession, x.assembly?.accession]) if (acc) out[acc] = { ...row, run_accession: id, ...how };
  }
  return out;
}

/** The same from the first interface, whose fields have other names: for links that were made with it. */
async function firstMetadata(mgys: string): Promise<Record<string, Record<string, string>>> {
  const pages = async (start: string) => {
    const rows: any[] = [];
    let url: string | null = start;
    for (let k = 0; url && k < 100; k++) {
      const j: any = await getJson(url);
      rows.push(...j.data);
      url = j.links?.next ? String(j.links.next).replace(MGNIFY_DIRECT, MGNIFY_API) : null;
    }
    return rows;
  };
  const samples = await pages(`${MGNIFY_API}/studies/${mgys}/samples?page_size=100`);
  const bySample: Record<string, Record<string, string>> = {};
  for (const s of samples) {
    const md: Record<string, string> = { sample_accession: s.id, sample_name: s.attributes['sample-name'] || '' };
    for (const m of s.attributes['sample-metadata'] || []) md[m.key] = String(m.value);
    bySample[s.id] = md;
  }
  const out: Record<string, Record<string, string>> = { ...bySample };
  const analyses = await pages(`${MGNIFY_API}/studies/${mgys}/analyses?page_size=100`).catch(() => []);
  for (const a of analyses) {
    const run = a.relationships?.run?.data?.id;
    const smp = a.relationships?.sample?.data?.id;
    if (run && smp && bySample[smp]) out[run] = { ...bySample[smp], run_accession: run };
  }
  return out;
}

/**
 * Shared links carry the MGnify table URL: only MGnify download URLs (through this server's relay, or EBI directly)
 * are accepted, so a crafted link cannot make the page load data from an arbitrary host.
 */
export function assertMgnifyUrl(url: string): void {
  let u: URL;
  try { u = new URL(url, typeof location !== 'undefined' ? location.origin : 'http://localhost'); } catch { throw new Error('Invalid MGnify table URL.'); }
  const relay = typeof location !== 'undefined' && u.origin === location.origin && u.pathname.startsWith(`${MGNIFY_API}/`);
  const files = typeof location !== 'undefined' && u.origin === location.origin && u.pathname.startsWith(MGNIFY_FILES);
  const direct = (u.origin === 'https://www.ebi.ac.uk' && u.pathname.startsWith('/metagenomics/api/')) || u.href.startsWith(MGNIFY_FILES_DIRECT);
  if (!relay && !files && !direct) throw new Error('This link points to a table outside MGnify; it was not loaded.');
}

/** Download a table of taxa plus the sample metadata and turn them into a dataset (used by the search and by shared links). */
export async function importMgnify(accession: string, mgys: string, studyName: string, tableUrl: string, label: string, progress: Progress = () => {}): Promise<Dataset> {
  if (!/^MGYS\d+$/.test(mgys)) throw new Error('Invalid MGnify study accession.');
  assertMgnifyUrl(tableUrl);
  const first = tableUrl.includes('/metagenomics/api/v1/') || tableUrl.includes(`${MGNIFY_API}/`); // a link to the first interface
  const file = first ? /\/file\/([^/?]+)$/.exec(tableUrl)?.[1] : undefined; // the same file is now on the file server
  const url = (file && (await mgnifyLookup(mgys).catch(() => null))?.downloads.find((d) => d.file === file)?.url) || tableUrl;
  const MB = (n: number) => (n / 1e6).toFixed(1);
  let table = 0, size = '', samples = 0, tries = 0;
  const tell = () => progress(tries ? `The file server of EMBL-EBI refused the connection; trying again (${tries} of ${TRIES})` : `Downloading the table${size} and the sample metadata from MGnify`, 0.6 * table + 0.4 * samples);
  tell();
  const metadata = () => mgnifyMetadata(mgys, (done) => { samples = done; tell(); });
  const reading = (read: number, all: number) => { tries = 0; table = all ? Math.min(1, read / all) : 0; size = all ? ` (${MB(read)} of ${MB(all)} MB)` : ` (${MB(read)} MB)`; tell(); };
  const [text, meta] = await Promise.all([
    persist(() => fetchText(url, reading), (n) => { tries = n; tell(); }).then((t) => { table = 1; tries = 0; tell(); return t; }),
    (first ? firstMetadata(mgys).catch(metadata) : metadata()).catch(() => null),
  ]);
  progress('Reading the table', 1);
  const ds = parseAbundanceTable(text, `${accession} · ${studyName}`);
  ds.source = 'MGnify';
  ds.metadata = Object.fromEntries(ds.samples.map((s) => [s, meta?.[s] ?? {}]));
  const described = describeFields(ds.samples.map((s) => ds.metadata[s])).map((f) => f.name);
  ds.metaFields = [...new Set([...described, ...Object.values(ds.metadata).flatMap((md) => Object.keys(md))])];
  const bare = meta ? ds.samples.filter((s) => !meta[s]).length : 0; // samples without metadata, or beyond the first 10,000
  ds.notes.unshift(`Imported from MGnify ${mgys} (${label}). ${meta ? 'Sample metadata from MGnify; check that the grouping field is what you expect.' + (bare ? ` ${bare} of ${ds.samples.length} samples have no metadata from MGnify, so they are in no group; add a metadata table for them.` : '') : 'MGnify did not send the sample metadata. Load the study again in a minute, or add a metadata table.'}`);
  ds.ref = { kind: 'mgnify', accession, mgys, studyName, tableUrl, label };
  return ds;
}
