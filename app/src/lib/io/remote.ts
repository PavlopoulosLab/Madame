// Public-data client for MGnify. Only public, read-only API calls go out; user data never does. SRAscout is only linked.

import { parseAbundanceTable } from '../core/parse';
import type { Dataset } from '../core/types';

const SRASCOUT_WEB = 'https://www.srascout.com';
const MGNIFY_API = '/proxy/mgnify';
const MGNIFY_DIRECT = 'https://www.ebi.ac.uk/metagenomics/api/v1';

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
export const mgnifyStudyLink = (mgys: string) => `https://www.ebi.ac.uk/metagenomics/studies/${encodeURIComponent(mgys)}`;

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
    if (!r.ok) throw await refusal(r);
    const s = (await jsonOf(r)).data;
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
  if (!r.ok) throw await refusal(r);
  return r.text();
}

/** Sample metadata from MGnify, keyed by run and sample accession (tables use either). A few paged requests, not one per sample. */
export async function mgnifySampleMetadata(mgys: string): Promise<Record<string, Record<string, string>>> {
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
  const [text, meta] = await Promise.all([fetchText(tableUrl), mgnifySampleMetadata(mgys).catch(() => null)]);
  const ds = parseAbundanceTable(text, `${accession} · ${studyName}`);
  ds.source = 'MGnify';
  ds.metadata = Object.fromEntries(ds.samples.map((s) => [s, meta?.[s] ?? {}]));
  const fields = new Set<string>();
  Object.values(ds.metadata).forEach((md) => Object.keys(md).forEach((k) => fields.add(k)));
  ds.metaFields = [...fields];
  const bare = meta ? ds.samples.filter((s) => !meta[s]).length : 0; // samples without metadata, or beyond the first 10,000
  ds.notes.unshift(`Imported from MGnify ${mgys} (${label}). ${meta ? 'Sample metadata from MGnify; check that the grouping field is what you expect.' + (bare ? ` ${bare} of ${ds.samples.length} samples have no metadata from MGnify, so they are in no group; add a metadata table for them.` : '') : 'MGnify did not send the sample metadata. Load the study again in a minute, or add a metadata table.'}`);
  ds.ref = { kind: 'mgnify', accession, mgys, studyName, tableUrl, label };
  return ds;
}
