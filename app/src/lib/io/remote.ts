// MGnify: search, study records, tables of taxa and sample metadata. The browser reads tables from the file server of EMBL-EBI
// and metadata from the European Nucleotide Archive (ENA). Search and study records pass through the relay of this server,
// because MGnify itself does not answer other websites; so do the metadata when ENA does not have them or does not answer.
// Only search words and accessions go out. SRAscout is only linked.

import { notRecorded } from '../core/missing';
import { parseAbundanceTable } from '../core/parse';
import type { Dataset, Provenance } from '../core/types';
import { download, downloadJson, DownloadError, type DownloadOptions } from './download';
import { recordProvenance, sha256 } from './provenance';
import { termsOf } from './sources';

const SRASCOUT_WEB = 'https://www.srascout.com';
const RELAY = '/relay/mgnify/';
const MGNIFY = 'https://www.ebi.ac.uk/metagenomics/api/v2/'; // what the relay asks
const FILES = 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/';
const ENA = 'https://www.ebi.ac.uk/ena/portal/api/';
const PAGE = 100; // the most that MGnify sends at once
const MAX_PAGES = 100;

const cache = new Map<string, unknown>();
/** Keeps an answer while the page is open; `tab` also keeps it when the page is loaded again. Never for metadata of samples. */
async function cached<T>(key: string, tab: boolean, ask: () => Promise<T>): Promise<T> {
  if (cache.has(key)) return cache.get(key) as T;
  if (tab) try {
    const s = sessionStorage.getItem('madame:' + key);
    if (s) { const v = JSON.parse(s); cache.set(key, v); return v; }
  } catch { /* storage unavailable */ }
  const v = await ask();
  cache.set(key, v);
  if (tab) try { sessionStorage.setItem('madame:' + key, JSON.stringify(v)); } catch { /* quota */ }
  return v;
}

const askMgnify = (path: string, signal?: AbortSignal) => downloadJson(RELAY + path, { from: 'MGnify', signal });
/** the rows of a list of MGnify, and how many there are in all */
async function list(path: string, signal?: AbortSignal): Promise<{ count: number; items: any[] }> {
  const j = await askMgnify(path, signal);
  if (!Array.isArray(j?.items)) throw new DownloadError('MGnify did not answer as expected; try again later.', RELAY + path, 502);
  return { count: j.count ?? j.items.length, items: j.items };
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

/** MGnify study search: free text or an accession, biome and sequencing type; only studies that MGnify has analysed. */
export function searchMgnify(p: { search?: string; lineage?: string; sequencing?: string; page?: number; pageSize?: number }): Promise<MgnifyPage> {
  const size = p.pageSize ?? 15;
  const path = `studies/?${qs({ search: p.search ?? '', biome_lineage: p.lineage ?? '', experiment_type: p.sequencing ?? '', order: '-updated_at', page: String(p.page ?? 1), page_size: String(size) })}`;
  return cached(path, true, async () => {
    const { count, items } = await list(path);
    return {
      count, page: p.page ?? 1, pages: Math.max(1, Math.ceil(count / size)),
      results: items.map((d) => {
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

// ---------- the record of a study and its tables ----------

export interface MgnifyTable { label: string; pipeline: string; url: string; file: string; marker: string }
/** What MGnify says about a study. `files` has the address of every table by its name, `downloads` the tables of taxa. */
export interface MgnifyRecord { accession: string; name: string; ena: string[]; downloads: MgnifyTable[]; best: string; files: Record<string, string> }
/** A field of the sample metadata: its values with the number of samples, most frequent first. `groups`: it could define the groups of a comparison. */
export interface MgnifyField { name: string; values: [string, number][]; filled: number; groups: boolean }
/** `read` is the number of samples that the fields were read from: the first 100 of a study. */
export interface MgnifyStudy extends MgnifyRecord { samples: number; read: number; fields: MgnifyField[] }

// by the names of the files, in the order in which a table is recommended: SSU covers every run, and pipelines 4 to 6 have it
const MARKERS: [RegExp, string][] = [
  [/DADA2-SILVA/, 'sequence variants of 16S/18S (DADA2, SILVA)'], [/DADA2-PR2/, 'sequence variants, protists (DADA2, PR2)'], [/[_-]SSU_/i, 'small-subunit rRNA (16S/18S)'], [/[_-]LSU_/i, 'large-subunit rRNA (23S/28S)'],
  [/_unite_/i, 'ITS of fungi (UNITE)'], [/_itsonedb_/i, 'ITS1 (ITSoneDB)'], [/_pr2_/i, 'protists (PR2)'], [/_motus_/i, 'marker genes of species (mOTUs)'],
];
const RANKING = [/^small|^rRNA/, /SILVA/, /mOTUs/, /^large/, /UNITE/, /ITSoneDB/, /PR2/];
/** Pipeline, marker and name of a table, all of which MGnify writes into the name of the file: ERP1_taxonomy_abundances_SSU_v5.0.tsv, ERP1_DADA2-SILVA_16S-V3-V4_study_summary.tsv */
export function describeTable(file: string, said = ''): Omit<MgnifyTable, 'url'> {
  const six = /^[A-Z]+\d+_(.+)_study_summary\.tsv$/.exec(file)?.[1]; // pipeline 6 does not name itself
  const region = six && /_(1[68]S-\S+|ITS\S*)$/.exec(six)?.[1];
  return {
    file, pipeline: six ? '6' : /_v([\d.]+)\.tsv$/.exec(file)?.[1] ?? '',
    marker: (MARKERS.find(([re]) => re.test(file))?.[1] ?? 'rRNA reads') + (region ? `, region ${region.replace(/-/g, ' ')}` : ''),
    label: six ? `Taxonomic assignments ${six.replace(/_/g, ' ')}` : said || file,
  };
}
/** The tables of taxa among the files of a study: the newest pipeline first and, within it, the 16S/18S table first. */
function taxonTables(files: any[]): MgnifyTable[] {
  const rank = (t: MgnifyTable) => RANKING.findIndex((re) => re.test(t.marker));
  return files
    .filter((d) => String(d.download_type ?? '').startsWith('Taxonomic') && !/phylum/i.test(`${d.alias}${d.short_description}`))
    .map((d) => ({ ...describeTable(nameOf(d), d.short_description), url: d.url }))
    .sort((a, b) => Number(b.pipeline) - Number(a.pipeline) || rank(a) - rank(b));
}
const nameOf = (d: any) => String(d.alias ?? d.url.split('/').pop());

/** The record of a study, by its own or its BioProject or SRA accession; null if MGnify does not have it. */
export async function studyRecord(acc: string, signal?: AbortSignal): Promise<MgnifyRecord | null> {
  const id = acc.trim().toUpperCase();
  if (!/^(MGYS\d{8}|[A-Z]{3,6}\d{3,12})$/.test(id)) return null;
  return cached(`study:${id}`, true, async () => {
    try {
      // for the accession of an archive MGnify sends its own accession and nothing else
      const own = id.startsWith('MGYS') ? id : (await askMgnify(`studies/insdc/${id}`, signal))?.accession, path = `studies/${own}`, s = own && await askMgnify(path, signal);
      if (!s?.accession || !Array.isArray(s.downloads)) throw new DownloadError('MGnify did not answer as expected; try again later.', RELAY + path, 502);
      const files = s.downloads.filter((d: any) => d?.file_type === 'tsv' && String(d.url).startsWith(FILES)), downloads = taxonTables(files);
      // a study of fungi is read from its ITS table; otherwise the first of the list
      const fungal = /\bITS[12]?\b|fung|mycobio/i.test(s.title ?? '') ? downloads.find((d) => d.pipeline === downloads[0].pipeline && /UNITE/.test(d.marker)) : undefined;
      return { accession: s.accession, name: s.title ?? s.accession, ena: s.ena_accessions ?? [], downloads, best: (fungal ?? downloads[0])?.url ?? '', files: Object.fromEntries(files.map((d: any) => [nameOf(d), d.url])) };
    } catch (e) {
      if (e instanceof DownloadError && e.status === 404) return null;
      throw e;
    }
  });
}

/** the accession of a study in MGnify or in an archive, among other words of a search */
export const isStudyAccession = (words: string) => /^(MGYS\d{8}|PRJ[A-Z]{2}\d+|[SED]RP\d+)$/i.test(words);

/** Look a study up in MGnify: its tables of taxa and the metadata of its first samples. */
export async function mgnifyLookup(acc: string, signal?: AbortSignal): Promise<MgnifyStudy | null> {
  const record = await studyRecord(acc, signal);
  return record && cached(`samples:${record.accession}`, false, async () => {
    const first = await enaSamples(record, PAGE, signal) ?? await mgnifySamples(`studies/${record.accession}/samples/?page_size=${PAGE}`, signal);
    return { ...record, samples: first.count, read: first.items.length, fields: describeFields(tidy(first.items.map((s) => s.fields))) };
  });
}

// ---------- metadata of samples ----------

type Row = Record<string, string>;
interface Sample { accession: string; also: string[]; fields: Record<string, unknown> }
interface Run { id: string; also?: string; sample: string; type?: string; instrument?: string }
/** Metadata by the accession of run, assembly and sample (tables use any of them). `missing`: what could not be read. */
export interface MgnifyMetadata { rows: Record<string, Row>; from: string; urls: string[]; missing?: string }

/** Entries that describe the record in the archive, not the sample, and three that only ENA sends: the metadata, and their
 * checksum, must not depend on which of the two has answered. */
const BOOKKEEPING = new Set(['accession', 'size_fraction_lower_threshold', 'size_fraction_upper_threshold', 'surveillance_target', 'tag', 'status', 'datahub', 'checklist', 'tax_id', 'tax_lineage', 'first_public', 'last_updated', 'location', 'location_start', 'location_end', 'collection_date_start', 'collection_date_end', 'ncbi_reporting_standard', 'broker_name', 'center_name', 'host_tax_id', 'study_accession', 'secondary_sample_accession', 'sample_accession', 'project_name']);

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

function byAccession(samples: Sample[], runs: Run[]): Record<string, Row> {
  const rows = tidy(samples.map((s) => s.fields)), out: Record<string, Row> = {};
  samples.forEach((s, i) => { for (const acc of [s.accession, ...s.also]) out[acc] = { sample_accession: s.accession, ...rows[i] }; });
  const bySample = { ...out };
  for (const r of runs) {
    const row = bySample[r.sample];
    if (row) for (const acc of [r.id, r.also]) if (acc) out[acc] = { ...row, run_accession: r.id, ...(r.type ? { sequencing_type: r.type } : {}), ...(r.instrument ? { instrument: r.instrument } : {}) };
  }
  return out;
}

const ENA_NAME = 'European Nucleotide Archive', ENA_SILENT = 8_000, ENA_MAX = 40_000, ENA_REST = 10 * 60_000;
let enaRests = 0;
/**
 * Something that ENA has, or null where MGnify has to be asked instead. On a busy day ENA needs minutes for an answer, or leaves
 * records out without saying so: `work` gives null for an answer that is not complete, there is a limit of time, and after
 * either of them MGnify, which has the same records, is asked at once for ten minutes.
 */
async function fromEna<T>(work: (ask: (path: string, query: Filters) => Promise<any>) => Promise<T | null>, signal?: AbortSignal): Promise<T | null> {
  if (Date.now() < enaRests) return null;
  const stop = new AbortController(), leave = () => stop.abort();
  signal?.addEventListener('abort', leave, { once: true });
  const timer = setTimeout(leave, ENA_MAX);
  const answer = await work((path, query) => downloadJson(enaUrl(path, query), { from: ENA_NAME, signal: stop.signal, timeout: ENA_SILENT, tries: 1 })).catch(() => null);
  clearTimeout(timer); signal?.removeEventListener('abort', leave); stop.abort();
  signal?.throwIfAborted();
  if (!answer) enaRests = Date.now() + ENA_REST;
  return answer;
}
const enaUrl = (path: string, query: Filters) => `${ENA}${path}?${qs({ ...query, format: 'json' })}`;
const sampleQuery = (project: string): Filters => ({ result: 'sample', query: `study_accession="${project}"` });
const runQuery = (project: string): Filters => ({ result: 'read_run', accession: project, fields: 'run_accession,sample_accession,library_strategy,library_source,instrument_model', limit: '0' });
const projectOf = (s: MgnifyRecord) => s.ena.find((a) => /^PRJ/.test(a));

/** The samples of a project, the first `limit` of them or all (0). */
async function enaSamples(s: MgnifyRecord, limit: number, signal?: AbortSignal): Promise<{ count: number; items: Sample[] } | null> {
  const project = projectOf(s);
  const answer = project && await fromEna(async (ask) => {
    const [n, rows] = await Promise.all([ask('count', sampleQuery(project)), ask('search', { ...sampleQuery(project), fields: 'all', limit: String(limit) })]);
    const count = Number(n?.count);
    return Array.isArray(rows) && rows.length === (limit ? Math.min(limit, count) : count) ? { count, items: rows.map((r: any): Sample => ({ accession: r.sample_accession, also: [r.secondary_sample_accession].filter(Boolean), fields: r })) } : null;
  }, signal);
  return answer && answer.count ? answer : null; // none: a project that only holds other projects
}

/** How a run was sequenced, in the words of MGnify. */
const sequencingType = (strategy = '', source = '') => (strategy === 'AMPLICON' ? 'Amplicon' : source === 'METATRANSCRIPTOMIC' ? 'Metatranscriptomic' : source === 'METAGENOMIC' ? 'Metagenomic' : undefined);

async function enaMetadata(s: MgnifyRecord, signal?: AbortSignal): Promise<MgnifyMetadata | null> {
  const project = projectOf(s);
  if (!project) return null;
  const [samples, runs] = await Promise.all([enaSamples(s, 0, signal), fromEna(async (ask) => { const r = await ask('filereport', runQuery(project)); return Array.isArray(r) ? r : null; }, signal)]);
  return samples && runs && {
    rows: byAccession(samples.items, runs.map((r) => ({ id: r.run_accession, sample: r.sample_accession, type: sequencingType(r.library_strategy, r.library_source), instrument: r.instrument_model }))),
    from: `the ${ENA_NAME}`, urls: [enaUrl('search', { ...sampleQuery(project), fields: 'all', limit: '0' }), enaUrl('filereport', runQuery(project))],
  };
}

const mgnifySamples = async (path: string, signal?: AbortSignal) => {
  const { count, items } = await list(path, signal);
  return { count, items: items.map((s): Sample => ({ accession: s.accession, also: s.ena_accessions ?? [], fields: { sample_title: s.sample_title, ...s.metadata } })) };
};
/** Every page of a list of MGnify, three at a time. */
async function allPages<T>(path: string, read: (path: string, signal?: AbortSignal) => Promise<{ count: number; items: T[] }>, progress: (done: number) => void, signal?: AbortSignal): Promise<T[]> {
  const page = (n: number) => read(`${path}?page_size=${PAGE}&page=${n}`, signal);
  const first = await page(1), pages = Math.min(MAX_PAGES, Math.max(1, Math.ceil(first.count / PAGE))), out: T[][] = [first.items];
  let next = 2, done = 1;
  progress(done / pages);
  await Promise.all([1, 2, 3].map(async () => { while (next <= pages) { const n = next++; out[n - 1] = (await page(n)).items; progress(++done / pages); } }));
  return out.flat();
}

async function mgnifyMetadata(mgys: string, progress: (done: number) => void, signal?: AbortSignal): Promise<MgnifyMetadata> {
  const paths = [`studies/${mgys}/samples/`, `studies/${mgys}/analyses/`];
  let a = 0, b = 0, missing: string | undefined;
  const [samples, analyses] = await Promise.all([
    allPages(paths[0], mgnifySamples, (d) => { a = d; progress((a + b) / 2); }, signal),
    allPages(paths[1], list, (d) => { b = d; progress((a + b) / 2); }, signal).catch((e) => { signal?.throwIfAborted(); missing = `The list of runs could not be read: ${(e as Error).message}`; return [] as any[]; }),
  ]);
  const runs = analyses.flatMap((x): Run[] => {
    const id = x.run?.accession ?? x.assembly?.accession;
    return id && x.sample ? [{ id, also: x.assembly?.accession, sample: x.sample.accession, type: x.experiment_type, instrument: x.run?.instrument_model }] : [];
  });
  return { rows: byAccession(samples, runs), from: 'MGnify', urls: paths.map((p) => MGNIFY + p), missing };
}

// ---------- import ----------

/** What the page shows while something is read: how much of the whole is done (0 to 1), if that is known. */
export type Progress = (text: string, done?: number) => void;

/**
 * Shared links carry the address of a table. Only places of MGnify are accepted, so that a crafted link cannot load data from
 * elsewhere: its file server, the relay that MADAME had for it until January 2027, and the first interface of MGnify.
 */
export function assertMgnifyUrl(url: string): URL {
  const here = typeof location === 'undefined' ? 'http://localhost' : location.origin;
  let u: URL;
  try { u = new URL(url, here); } catch { throw new Error('Invalid MGnify table URL.'); }
  const relay = u.origin === here && /^\/proxy\/mgnify(-files)?\//.test(u.pathname), first = u.origin === 'https://www.ebi.ac.uk' && u.pathname.startsWith('/metagenomics/api/');
  if (!relay && !first && !u.href.startsWith(FILES)) throw new Error('This link points to a table outside MGnify; it was not loaded.');
  return u;
}
/** The present address of a table. The first interface of MGnify is closed: its tables are found by their names. */
function presentAddress(url: string, study: MgnifyRecord): { url: string; file: string; old: boolean } {
  const u = assertMgnifyUrl(url), direct = u.href.startsWith(FILES) ? u.href : u.pathname.startsWith('/proxy/mgnify-files/') ? FILES + u.pathname.slice('/proxy/mgnify-files/'.length) : '';
  if (direct) return { url: direct, file: Object.entries(study.files).find(([, x]) => x === direct)?.[0] ?? direct.split('/').pop()!, old: false };
  const file = decodeURIComponent(/\/file\/([^/]+)$/.exec(u.pathname)?.[1] ?? ''), now = study.files[file];
  if (!now) throw new Error(`This link was made with an earlier interface of MGnify, and its table ${file ? `“${file}” ` : ''}is no longer among the files of ${study.accession}. Search for ${study.accession} under “Public repositories” and choose one of its present tables.`);
  return { url: now, file, old: true };
}

/** the papers of a study as MGnify has linked them; few studies have any */
async function publications(mgys: string, signal?: AbortSignal): Promise<NonNullable<Provenance['publications']>> {
  const { items } = await list(`studies/${mgys}/publications/`, signal);
  return items.map((p) => ({ text: `${p.metadata?.authors ?? ''} ${p.title ?? ''} ${p.metadata?.iso_journal ?? ''}${p.published_year ? ` (${p.published_year})` : ''}`.trim(), ...(p.metadata?.doi ? { doi: p.metadata.doi } : {}), ...(p.pubmed_id ? { pmid: String(p.pubmed_id) } : {}) }));
}

const TRIES = 6;
/** Download a table of taxa plus the sample metadata and turn them into a dataset (used by the search and by shared links). */
export async function importMgnify(accession: string, mgys: string, studyName: string, tableUrl: string, label: string, progress: Progress = () => {}, signal?: AbortSignal): Promise<Dataset> {
  if (!/^MGYS\d+$/.test(mgys)) throw new Error('Invalid MGnify study accession.');
  assertMgnifyUrl(tableUrl);
  progress(`Asking MGnify about ${mgys}`, 0);
  const study = await studyRecord(mgys, signal);
  if (!study) throw new Error(`MGnify does not have the study ${mgys}.`);
  const { url, file, old } = presentAddress(tableUrl, study), { pipeline, marker } = describeTable(file);

  const MB = (n: number) => (n / 1e6).toFixed(1);
  let table = 0, size = '', samples = 0, tries = 0, changed = '';
  const tell = () => progress(tries ? `The file server of EMBL-EBI refused the connection; trying again (${tries} of ${TRIES - 1})` : `Reading the table${size} and the sample metadata from EMBL-EBI`, 0.6 * table + 0.4 * samples);
  tell();
  const options: DownloadOptions = {
    from: 'The file server of EMBL-EBI', signal, tries: TRIES, again: (n) => { tries = n; tell(); }, answered: (h) => { changed = h.get('last-modified') ?? ''; },
    progress: (read, all) => { tries = 0; table = all ? Math.min(1, read / all) : 0; size = all ? ` (${MB(read)} of ${MB(all)} MB)` : ` (${MB(read)} MB)`; tell(); },
  };
  const [bytes, direct, papers] = await Promise.all([
    download(url, options).then((b) => { table = 1; tries = 0; tell(); return b; }, (e) => {
      // the file server does not let the browser read its "not found", which then looks like a refused connection
      throw e instanceof DownloadError && e.status === 0 ? new DownloadError(`${e.message} It is busy, or it no longer has this table. Try again in a minute, or choose another table.`, url) : e;
    }),
    enaMetadata(study, signal),
    publications(mgys, signal).catch(() => { signal?.throwIfAborted(); return null; }),
  ]);
  const ds = parseAbundanceTable(new TextDecoder().decode(bytes), `${accession} · ${studyName}`);
  if (!ds.samples.length || !ds.features.length) throw new Error(`The table “${file}” of MGnify is empty. Choose another table of this study.`);
  const known = (m: MgnifyMetadata | null) => (m ? ds.samples.filter((s) => m.rows[s]).length : -1);
  let meta = direct, problem = '';
  if (known(direct) < ds.samples.length) { // assemblies, umbrella projects, or ENA did not answer
    size = '';
    const other = await mgnifyMetadata(mgys, (done) => { samples = done; tell(); }, signal).catch((e) => { signal?.throwIfAborted(); problem = `The sample metadata could not be read: ${(e as Error).message}`; return null; });
    if (known(other) > known(direct)) { meta = other; problem = other!.missing ?? ''; }
  }
  progress('Reading the table', 1);
  ds.source = 'MGnify';
  ds.metadata = Object.fromEntries(ds.samples.map((s) => [s, meta?.rows[s] ?? {}]));
  const described = describeFields(ds.samples.map((s) => ds.metadata[s])).map((f) => f.name);
  ds.metaFields = [...new Set([...described, ...Object.values(ds.metadata).flatMap((md) => Object.keys(md))])];
  const bare = ds.samples.length - Math.max(0, known(meta));
  ds.notes.unshift([
    `Imported from MGnify ${mgys} (${label}).`,
    meta && bare < ds.samples.length && `Sample metadata from ${meta.from}; check that the grouping field is what you expect.`,
    bare > 0 && !problem && `${bare} of ${ds.samples.length} samples ${bare === 1 ? 'has' : 'have'} no metadata from ${meta?.from ?? 'MGnify'}, so ${bare === 1 ? 'it is' : 'they are'} in no group; add a metadata table for ${bare === 1 ? 'it' : 'them'}.`,
    bare > 0 && problem && `${problem} ${bare} of ${ds.samples.length} samples ${bare === 1 ? 'is' : 'are'} therefore in no group. Load the study again in a minute, or add a metadata table.`,
    old && 'The link was made with an earlier interface of MGnify, which named some fields of the metadata differently: check the groups.',
  ].filter(Boolean).join(' '));
  ds.ref = { kind: 'mgnify', accession, mgys, studyName, tableUrl: url, label };
  const hash = await sha256(bytes);
  return recordProvenance(ds, {
    source: 'mgnify', repository: 'MGnify', accessions: [mgys, ...study.ena], urls: [mgnifyStudyLink(mgys), url, ...(meta?.urls ?? [])],
    ...(Number.isNaN(Date.parse(changed)) ? {} : { release: new Date(changed).toISOString().slice(0, 10) }), ...(pipeline ? { pipeline: `MGnify pipeline ${pipeline}` } : {}),
    ...(papers?.length ? { publications: papers } : {}), terms: termsOf('mgnify'), ...(hash ? { files: { [file]: hash } } : {}),
    settings: {
      Table: file, Marker: marker, 'Size of the table': `${bytes.length} bytes`, ...(changed ? { 'Table last changed': changed } : {}), 'Sample metadata from': meta?.from ?? 'none', ...(bare ? { 'Samples without metadata': String(bare) } : {}),
      ...(papers ? {} : { Publications: 'could not be read' }),
    },
  });
}
