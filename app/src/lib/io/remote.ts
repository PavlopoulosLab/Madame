// Public-data clients. Only public, read-only API calls go out; user data never does.
// SRAscout allows 1 request per 5 s per IP: every call goes through a queue that spaces them and caches results.

import { parseAbundanceTable } from '../core/parse';
import type { Dataset } from '../core/types';

const SRASCOUT_WEB = 'https://www.srascout.com';
const SRASCOUT_API = '/proxy/srascout/v1';
const MGNIFY_API = '/proxy/mgnify';
const MGNIFY_DIRECT = 'https://www.ebi.ac.uk/metagenomics/api/v1';

const cache = new Map<string, unknown>();
let lastSrascout = 0;
let chain: Promise<unknown> = Promise.resolve();

export function srascoutCooldown(): number {
  return Math.max(0, 5000 - (Date.now() - lastSrascout));
}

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

async function getJson(url: string) {
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('json')) throw new Error('The API proxy is not available (run MADAME with `npm run dev` or `npm run preview`).');
  return r.json();
}

export interface SrascoutProject {
  bioproject: string; sra_study: string | null; n_experiments: number; title: string | null; name: string | null; description: string | null;
  organism_name: string | null; release_date: string | null; organization: string | null; organization_country: string | null;
  publication_count: number; pubmed_ids: string | null; tags: string[] | null; data_types: string | null;
}
export interface SrascoutPage { total: number; limit: number; offset: number; results: SrascoutProject[] }

export type Filters = Record<string, string>;

const qs = (f: Filters) => new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null)).toString();

export function srascoutSearchLink(f: Filters) {
  const { limit: _l, offset: _o, ...rest } = f;
  return `${SRASCOUT_WEB}/search?${qs(rest)}`;
}
export const srascoutProjectLink = (acc: string) => `${SRASCOUT_WEB}/search?accession=${encodeURIComponent(acc)}`;
export const ncbiLink = (acc: string) => `https://www.ncbi.nlm.nih.gov/bioproject/${encodeURIComponent(acc)}`;
export const mgnifyStudyLink = (mgys: string) => `https://www.ebi.ac.uk/metagenomics/studies/${encodeURIComponent(mgys)}`;

/** Rate-limited, cached SRAscout project search. */
export function searchSrascout(f: Filters): Promise<SrascoutPage> {
  const url = `${SRASCOUT_API}/projects?${qs(f)}`;
  return cached(url, () => {
    const run = chain.then(async () => {
      const wait = srascoutCooldown();
      if (wait) await new Promise((r) => setTimeout(r, wait));
      lastSrascout = Date.now();
      return getJson(url) as Promise<SrascoutPage>;
    });
    chain = run.catch(() => undefined);
    return run;
  });
}

export interface MgnifyHit { accession: string; name: string; samples: number; biomes: string[]; bioproject: string; secondary: string; centre: string; updated: string; abstract: string }
export interface MgnifyPage { count: number; page: number; pages: number; results: MgnifyHit[] }
const biomeLabel = (id: string) => id.replace(/^root:/, '').split(':').slice(-2).join(' › ');

/** MGnify study search: free text and biome lineage; studies MGnify has analysed, so their tables can be imported. */
export function searchMgnify(p: { search?: string; lineage?: string; ordering?: string; page?: number; pageSize?: number }): Promise<MgnifyPage> {
  const q = new URLSearchParams();
  if (p.search) q.set('search', p.search);
  if (p.lineage) q.set('lineage', p.lineage);
  q.set('ordering', p.ordering || '-last_update');
  q.set('page', String(p.page ?? 1));
  q.set('page_size', String(p.pageSize ?? 15));
  const url = `${MGNIFY_API}/studies?${q}`;
  return cached(url, async () => {
    const j = await getJson(url);
    return {
      count: j.meta?.pagination?.count ?? 0, page: j.meta?.pagination?.page ?? 1, pages: j.meta?.pagination?.pages ?? 1,
      results: (j.data as any[]).map((d) => ({
        accession: d.id, name: d.attributes['study-name'] || d.id, samples: d.attributes['samples-count'] ?? 0,
        biomes: [...new Set<string>((d.relationships?.biomes?.data ?? []).map((b: any) => biomeLabel(b.id)))],
        bioproject: d.attributes.bioproject || '', secondary: d.attributes['secondary-accession'] || '', centre: d.attributes['centre-name'] || '',
        updated: (d.attributes['last-update'] || '').slice(0, 10), abstract: d.attributes['study-abstract'] || '',
      })),
    };
  });
}

export interface MgnifyStudy { accession: string; name: string; samples: number; biome: string; downloads: { label: string; pipeline: string; url: string; file: string }[] }

/** Look a BioProject/SRA study up in MGnify and list its taxonomic abundance tables. */
export function mgnifyLookup(acc: string): Promise<MgnifyStudy | null> {
  return cached(`mgnify2:${acc}`, async () => {
    const r = await fetch(`${MGNIFY_API}/studies/${encodeURIComponent(acc)}`, { headers: { Accept: 'application/json' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`MGnify: ${r.status}`);
    if (!(r.headers.get('content-type') || '').includes('json')) throw new Error('The API proxy is not available (run MADAME with `npm run dev`).');
    const s = (await r.json()).data;
    const dl = await getJson(`${MGNIFY_API}/studies/${s.id}/downloads?page_size=100`);
    const downloads = (dl.data as any[])
      .filter((d) => d.attributes['group-type']?.startsWith('Taxonomic analysis') && /tsv/i.test(d.attributes['file-format']?.name || ''))
      .map((d) => {
        const url: string = d.links.self;
        return { label: d.attributes.description?.label || d.id, pipeline: d.relationships?.pipeline?.data?.id || '', url: url.replace(MGNIFY_DIRECT, MGNIFY_API), file: url.split('/').pop() || d.id };
      })
      .filter((d) => !/phylum/i.test(d.label + d.file));
    return {
      accession: s.id, name: s.attributes['study-name'], samples: s.attributes['samples-count'],
      biome: (s.relationships?.biomes?.data?.[0]?.id || '').replace(/^root:/, '').replace(/:/g, ' › '),
      downloads,
    };
  });
}

export async function fetchText(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  return r.text();
}

/** Sample metadata from MGnify, keyed by run and sample accession (tables use either). A few paged requests, not one per sample. */
export async function mgnifySampleMetadata(mgys: string): Promise<Record<string, Record<string, string>>> {
  const pages = async (start: string) => {
    const rows: any[] = [];
    let url: string | null = start;
    for (let k = 0; url && k < 10; k++) {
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

/** Download an MGnify taxonomy table plus sample metadata and turn it into a dataset (used by the Public data tab and by shared links). */
/**
 * Shared links carry the MGnify table URL: only MGnify download URLs (through this server's relay, or EBI directly)
 * are accepted, so a crafted link cannot make the page load data from an arbitrary host.
 */
export function assertMgnifyUrl(url: string): void {
  let u: URL;
  try { u = new URL(url, typeof location !== 'undefined' ? location.origin : 'http://localhost'); } catch { throw new Error('Invalid MGnify table URL.'); }
  const relay = typeof location !== 'undefined' && u.origin === location.origin && u.pathname.startsWith(`${MGNIFY_API}/`);
  const direct = u.origin === 'https://www.ebi.ac.uk' && u.pathname.startsWith('/metagenomics/api/');
  if (!relay && !direct) throw new Error('This link points to a table outside MGnify; it was not loaded.');
}

export async function importMgnify(accession: string, mgys: string, studyName: string, tableUrl: string, label: string): Promise<Dataset> {
  if (!/^MGYS\d+$/.test(mgys)) throw new Error('Invalid MGnify study accession.');
  assertMgnifyUrl(tableUrl);
  const [text, meta] = await Promise.all([fetchText(tableUrl), mgnifySampleMetadata(mgys).catch(() => ({} as Record<string, Record<string, string>>))]);
  const ds = parseAbundanceTable(text, `${accession} · ${studyName}`);
  ds.source = 'MGnify';
  ds.metadata = Object.fromEntries(ds.samples.map((s) => [s, meta[s] ?? {}]));
  const fields = new Set<string>();
  Object.values(ds.metadata).forEach((md) => Object.keys(md).forEach((k) => fields.add(k)));
  ds.metaFields = [...fields];
  ds.notes.unshift(`Imported from MGnify ${mgys} (${label}). Sample metadata from MGnify; check that the grouping field is what you expect.`);
  ds.ref = { kind: 'mgnify', accession, mgys, studyName, tableUrl, label };
  return ds;
}
