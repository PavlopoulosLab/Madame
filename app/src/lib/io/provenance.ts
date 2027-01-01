// The record of retrieved data: where they came from, when, and a checksum of what arrived, so that a shared link or a saved
// session can say whether the source has changed since.
import type { Dataset, Provenance } from '../core/types';
import { sourceById } from './sources';

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** SHA-256, or undefined where the browser offers none (a page that is neither https nor localhost). */
export async function sha256(data: string | Uint8Array): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return undefined;
  return hex(await crypto.subtle.digest('SHA-256', (typeof data === 'string' ? new TextEncoder().encode(data) : data) as BufferSource));
}

/** A tab, a line break or (in a field name) an equals sign inside a text must not look like the next value. */
const esc = (s: string) => s.replace(/[\\\t\n]/g, (c) => '\\' + (c === '\t' ? 't' : c === '\n' ? 'n' : c));
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Checksums of the table and of the metadata as MADAME has read them. The parsed data are used, not the file, because several
 * sources are put together in the browser. The order of samples, taxa and fields does not matter.
 */
export async function datasetChecksums(ds: Pick<Dataset, 'samples' | 'features' | 'counts' | 'metadata'>): Promise<Provenance['sha256']> {
  if (!globalThis.crypto?.subtle) return undefined;
  const samples = ds.samples.map((s, i) => [s, i] as const).sort((a, b) => byCode(a[0], b[0]));
  const rows = ds.features.map((f, i) => [f, i] as const).sort((a, b) => byCode(a[0], b[0]));
  const table = [samples.map(([s]) => esc(s)).join('\t'), ...rows.map(([f, i]) => esc(f) + samples.flatMap(([, j], k) => (ds.counts[i][j] ? [`\t${k}:${ds.counts[i][j]}`] : [])).join(''))].join('\n');
  const metadata = samples.map(([s]) => esc(s) + Object.entries(ds.metadata[s] ?? {}).filter(([, v]) => v !== '').sort((a, b) => byCode(a[0], b[0])).map(([k, v]) => `\t${esc(k).replace(/=/g, '\\=')}=${esc(v)}`).join('')).join('\n');
  return { table: (await sha256(table))!, metadata: (await sha256(metadata))! };
}

/** Completes the record of a dataset that was just read: date and checksums. Call it before anything in the data is changed. */
export async function recordProvenance(ds: Dataset, p: Omit<Provenance, 'v' | 'retrieved' | 'sha256'>): Promise<Dataset> {
  return { ...ds, provenance: { v: 1, ...p, retrieved: new Date().toISOString(), sha256: await datasetChecksums(ds) } };
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
// without line breaks, which would end a comment in an exported script
const text = (x: unknown, max = 500) => (typeof x === 'string' && x.trim() ? x.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').slice(0, max) : undefined);
const texts = (x: unknown, max: number) => (Array.isArray(x) ? x.map((v) => text(v)).filter((v): v is string => !!v).slice(0, max) : []);
const isHash = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const https = (x: string) => /^https:\/\/[^\s]+$/.test(x);
const plain = (x: unknown, ok: (v: unknown) => v is string, max: number) => Object.fromEntries(Object.entries(isObj(x) ? x : {}).filter((e): e is [string, string] => ok(e[1])).slice(0, max).map(([k, v]) => [k.slice(0, 200), v.slice(0, 1000)]));

/** The record of a saved file, if it is well formed: it may come from anybody, so addresses must be https and texts have a limit. */
export function cleanProvenance(x: unknown): Provenance | undefined {
  if (!isObj(x) || x.v !== 1) return undefined;
  const source = text(x.source, 40), repository = text(x.repository, 200), retrieved = text(x.retrieved, 40);
  if (!source || !repository || !retrieved || Number.isNaN(Date.parse(retrieved))) return undefined;
  const settings = plain(x.settings, (v): v is string => typeof v === 'string', 50), files = plain(x.files, isHash, 200);
  const publications = (Array.isArray(x.publications) ? x.publications : []).filter(isObj).slice(0, 100)
    .map((p) => ({ text: text(p.text, 1000) ?? '', doi: text(p.doi, 200), pmid: /^\d{1,9}$/.test(String(p.pmid)) ? String(p.pmid) : undefined })).filter((p) => p.text || p.doi || p.pmid);
  const termsUrl = isObj(x.terms) ? text(x.terms.url) : undefined, sums = isObj(x.sha256) ? x.sha256 : {};
  return {
    v: 1, source, repository, retrieved, accessions: texts(x.accessions, 200), urls: texts(x.urls, 200).filter(https),
    ...(text(x.release) ? { release: text(x.release) } : {}), ...(text(x.pipeline) ? { pipeline: text(x.pipeline) } : {}),
    ...(publications.length ? { publications } : {}), ...(Object.keys(settings).length ? { settings } : {}), ...(Object.keys(files).length ? { files } : {}),
    ...(termsUrl && https(termsUrl) ? { terms: { text: text((x.terms as Record<string, unknown>).text) ?? 'Terms of use', url: termsUrl } } : {}),
    ...(isHash(sums.table) && isHash(sums.metadata) ? { sha256: { table: sums.table, metadata: sums.metadata } } : {}),
  };
}

export type Comparison = 'same' | 'table' | 'metadata' | 'unknown';
/** Whether data that were retrieved again are those of an earlier record. 'unknown': one of the two has no checksum. */
export function compareProvenance(before: Pick<Provenance, 'sha256'> | undefined, now: Pick<Provenance, 'sha256'> | undefined): Comparison {
  if (!before?.sha256 || !now?.sha256) return 'unknown';
  return before.sha256.table !== now.sha256.table ? 'table' : before.sha256.metadata !== now.sha256.metadata ? 'metadata' : 'same';
}

export const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "release 1.4.0", "commit 1a2b3c4", or "table of 3 May 2026" for a source that has dates only */
export const releaseName = (r: string) => (/^(release|version|commit) /i.test(r) ? r : /^\d{4}-\d\d-\d\d$/.test(r) ? `table of ${day(r)}` : `release ${r}`);

/** One sentence for reports and for the methods text, without the publications. */
export function describeProvenance(p: Provenance): string {
  const extra = [p.release && releaseName(p.release), p.pipeline].filter(Boolean).join(', ');
  const what = `${p.repository}${p.accessions.length ? ` (${p.accessions.join(', ')}${extra ? `; ${extra}` : ''})` : extra ? ` (${extra})` : ''}`;
  const s = sourceById(p.source);
  if (s?.kind === 'example' && !s.hosts) return `Data were those of ${what}, in the copy that comes with MADAME.`;
  if (s?.kind === 'link') return `Data were downloaded from ${what} and opened in MADAME on ${day(p.retrieved)}.`;
  return `Data were retrieved from ${what} on ${day(p.retrieved)}.`;
}

/** The repository that data came from, or nothing for the user's own and for simulated data. Such data are not stored on the
 *  server. `ref` tells it for sessions that were saved before provenance was recorded. */
export function repositoryOf(ds: Pick<Dataset, 'provenance' | 'ref'>): string | undefined {
  if (ds.provenance) return ds.provenance.repository;
  return ds.ref?.kind === 'mgnify' ? 'MGnify' : ds.ref?.kind === 'curated' ? 'curatedMetagenomicData' : ds.ref?.kind === 'public' ? 'a published study' : undefined;
}

export const publicationLink = (p: { doi?: string; pmid?: string }) => (p.doi ? `https://doi.org/${encodeURI(p.doi)}` : p.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/` : undefined);
