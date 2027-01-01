// Shareable links.
// 1. Settings link (default): the analysis state is compressed into the URL hash (#s=1.<base64url>). Nothing leaves the browser.
//    The recipient's browser loads public data again from their source and compares them with the checksum in the link;
//    uploaded data must be loaded again by the recipient.
// 2. Snapshot link (opt-in): POST /api/v1/share stores the parsed dataset + state on the server; the link is #share=<id>.
import { checkSettings } from '../core/settings';
import type { Dataset, DatasetRef, Provenance, Settings } from '../core/types';
import { compareProvenance, day, releaseName } from './provenance';
import { cleanRef } from './session';
import { sourceById } from './sources';

export interface SharedList {
  id: string; name: string; taxa: string[]; source: string;
  /** the group in which these taxa are higher: the list has the colour of that group */
  group?: string;
}

export interface ShareState {
  v: 1;
  /** `check`: what the sender had, to see whether the source has changed since; absent in links made before 2027 */
  dataset: DatasetRef & { name: string; samples: number; features: number; check?: Pick<Provenance, 'retrieved' | 'release' | 'sha256'> & { metadataFrom?: string } };
  settings: Settings;
  tab: string;
  selected: string[];
  lists: SharedList[];
  palette: string;
  created: string;
}

export function datasetRef(ds: Dataset): DatasetRef {
  if (ds.ref) return ds.ref;
  if (ds.source === 'example') return { kind: 'example' };
  if (ds.source === 'example-timecourse') return { kind: 'example', example: 'timecourse' };
  if (ds.source === 'example-lowbiomass') return { kind: 'example', example: 'lowbiomass' };
  return { kind: 'upload' };
}

/** Whether a list names a taxon of these data, at any rank. Names of a figure can carry the parent in brackets. */
export function listsOf(ds: Pick<Dataset, 'features' | 'taxonomy'>, lists: SharedList[]): { here: SharedList[]; elsewhere: SharedList[] } {
  const names = new Set([...ds.features, ...Object.values(ds.taxonomy).flat()]);
  const known = (t: string) => [t, t.replace(/ \([^()]*\)$/, ''), t.replace(/^unclassified /i, '')].some((x) => x !== '' && names.has(x));
  return { here: lists.filter((l) => l.taxa.some(known)), elsewhere: lists.filter((l) => !l.taxa.some(known)) };
}

// MGnify studies: the metadata come from ENA, or from MGnify itself while ENA does not answer
const metadataFrom = (p?: Provenance) => p?.settings?.['Sample metadata from'];

export function buildState(p: { ds: Dataset; st: Settings; tab: string; selected: Set<string>; lists: SharedList[]; palette: string }): ShareState {
  const from = p.ds.provenance;
  return {
    v: 1,
    dataset: { ...datasetRef(p.ds), name: p.ds.name, samples: p.ds.samples.length, features: p.ds.features.length,
      ...(from ? { check: { retrieved: from.retrieved, ...(from.release ? { release: from.release } : {}), ...(from.sha256 ? { sha256: from.sha256 } : {}), ...(metadataFrom(from) ? { metadataFrom: metadataFrom(from) } : {}) } } : {}) },
    settings: p.st, tab: p.tab, selected: [...p.selected], lists: p.lists, palette: p.palette, created: new Date().toISOString(),
  };
}

const some = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));

/** What the browser of the recipient will ask for, and where, before it does so; nothing for data that come with MADAME. */
export function contactOf(d: DatasetRef): { what: string; seen: string } | null {
  if (d.kind === 'mgnify') return { what: `${d.mgys} from MGnify (EMBL-EBI)`, seen: 'EMBL-EBI sees your internet address' };
  if (d.kind === 'curated') return { what: `${some(d.studies)} from curatedMetagenomicData (Waldron lab, at GitHub and ExperimentHub)`, seen: 'GitHub and Europe PMC (EMBL-EBI), which gives the titles of the publications, see your internet address' };
  const source = d.kind === 'public' ? sourceById(d.id) : undefined;
  return source?.hosts ? { what: `“${source.name}” from the ${source.provider.split(';')[0]} (public repository at GitHub)`, seen: 'GitHub sees your internet address' } : null;
}

export interface Verdict { kind: 'same' | 'changed' | 'unverified'; /** the settings of the sender belong to a table of another size */ size: boolean; text: string }
/** Whether the data that were loaded for a link are those of its sender. */
export function compareWithSender(sent: ShareState['dataset'], now: Dataset): Verdict {
  const { check } = sent, when = check ? ` on ${day(check.retrieved)}` : '', release = now.provenance?.release;
  const releases = check?.release && release && check.release !== release ? ` Then: ${releaseName(check.release)}. Now: ${releaseName(release)}.` : '';
  const why = 'The repository has changed its data, or this version of MADAME reads them in another way.';
  const samples = now.samples.length, taxa = now.features.length;
  if (sent.samples !== samples || sent.features !== taxa)
    return { kind: 'changed', size: true, text: `The data are not the same as those of the sender, who had ${sent.samples} samples and ${sent.features} taxa${when}. Now there are ${samples} samples and ${taxa} taxa.${releases} ${why}` };
  const found = compareProvenance(check, now.provenance);
  if (found === 'same') return { kind: 'same', size: false, text: `The data are identical to those of the sender, retrieved${when}.` };
  if (found === 'table') return { kind: 'changed', size: false, text: `The table has changed since the sender retrieved it${when}, so results can differ.${releases} ${why}` };
  const a = check?.metadataFrom, b = metadataFrom(now.provenance);
  if (found === 'metadata') return { kind: 'changed', size: false, text: now.metaFields.length && a && b && a !== b
    ? `The table is identical to that of the sender, retrieved${when}. The sample metadata came from ${b} this time and from ${a} for the sender, so names and values can differ. Check the groups before you compare results.`
    : now.metaFields.length
    ? `The table is identical to that of the sender, but the sample metadata have changed since the sender retrieved them${when}. Check the groups before you compare results.${releases}`
    : `The table is identical to that of the sender, retrieved${when}, but the sample metadata could not be loaded this time. Try the link again later.` };
  return { kind: 'unverified', size: false, text: check?.sha256 ? 'This browser could not compute a checksum, so it is not known whether the data are those of the sender.'
    : 'The link was made before checksums were recorded, so it is not known whether the source has changed since.' };
}

// ---------- compact encoding ----------
const b64url = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const reader = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 2**21) {
      await reader.cancel();
      throw Error('Shared settings exceed 2 MiB.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk,offset); offset += chunk.byteLength; }
  return out;
}

export async function encodeState(state: ShareState): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(state));
  if (raw.length > 2**21) throw Error('Shared settings exceed 2 MiB. Save a local session instead.');
  if (typeof CompressionStream !== 'undefined') return '1.' + b64url(await pipe(raw, new CompressionStream('deflate-raw')));
  return '0.' + b64url(raw);
}

export async function decodeState(token: string): Promise<ShareState> {
  if (token.length > 3000000 || !/^[01]\.[a-zA-Z0-9_-]+$/.test(token)) throw Error('Invalid shared settings link.');
  const [ver, body] = token.split('.', 2);
  if (!body) throw new Error('This shared link is incomplete.');
  let st;
  try {
    const bytes = unb64url(body);
    const raw = ver === '1' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes;
    if (raw.length > 2**21) throw Error('Shared settings exceed 2 MiB.');
    st = JSON.parse(new TextDecoder().decode(raw));
  } catch (e) { // messages and mail programs cut long links
    throw /2 MiB/.test((e as Error).message) ? e : new Error('This shared link is incomplete or damaged. Copy all of it, or ask for it again.');
  }
  if (st?.v !== 1 || !st.settings) throw new Error('Unsupported shared-link version.');
  if (!st.dataset || typeof st.settings !== 'object' || Array.isArray(st.settings) ||
      !Array.isArray(st.selected) || !st.selected.every((x:unknown)=>typeof x==='string') ||
      !Array.isArray(st.lists) || !st.lists.every((x:SharedList)=>x && typeof x.id==='string' && typeof x.name==='string' && Array.isArray(x.taxa) && x.taxa.every(t=>typeof t==='string')))
    throw Error('Invalid shared settings.');
  checkSettings(st.settings);
  // the link may come from anybody: only a known source with well-formed parts is ever asked
  const { name, samples, features, check } = st.dataset, hash = (x: unknown) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
  if (typeof name !== 'string' || ![samples, features].every((n) => Number.isInteger(n) && n >= 0)) throw Error('Invalid shared settings.');
  const short = (x: unknown) => (typeof x === 'string' && x ? x.slice(0, 200) : undefined);
  const dated = typeof check?.retrieved === 'string' && !Number.isNaN(Date.parse(check.retrieved));
  return { ...st, dataset: { ...(cleanRef(st.dataset) ?? { kind: 'upload' }), name, samples, features,
    check: dated ? { retrieved: check.retrieved, release: short(check.release), metadataFrom: short(check.metadataFrom),
      sha256: hash(check.sha256?.table) && hash(check.sha256?.metadata) ? { table: check.sha256.table, metadata: check.sha256.metadata } : undefined } : undefined } } as ShareState;
}

// ---------- link parsing ----------
export type ParsedLink = { kind: 'settings'; token: string } | { kind: 'snapshot'; id: string; del?: string } | null;

export function parseShareHash(hash: string): ParsedLink {
  const h = hash.replace(/^#/, '');
  const params = new URLSearchParams(h);
  if (params.get('s')) return { kind: 'settings', token: params.get('s')! };
  if (params.get('share')) return { kind: 'snapshot', id: params.get('share')!, del: params.get('delete') || undefined };
  return null;
}

export const settingsLink = (token: string) => `${location.origin}${location.pathname}#s=${token}`;
export const snapshotLink = (id: string) => `${location.origin}${location.pathname}#share=${id}`;

// ---------- snapshot API ----------
export interface SnapshotCreated { id: string; url: string; path: string; expiresAt: string; deleteToken: string; bytes: number }
export interface Snapshot { id: string; createdAt: string; expiresAt: string; dataset: Dataset; state: ShareState }

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(`/api/v1${path}`, init); } catch { throw new Error('The MADAME API server is not reachable (start it with `npm run api` or `npm start`).'); }
  const ct = r.headers.get('content-type') || '';
  if (!ct.includes('json')) throw new Error('The MADAME API server is not reachable (start it with `npm run api` or `npm start`).');
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j as T;
}

/** What this server does with snapshots: users must know it before they agree to upload anything. */
export interface SnapshotRules { enabled: boolean; days: number; maxMB: number }
export const snapshotRules = async (): Promise<SnapshotRules> => {
  const { snapshots } = await api<{ snapshots?: SnapshotRules }>('/health');
  if (!snapshots) throw new Error('This server does not say how long it keeps snapshots, so nothing can be uploaded. Use a settings link instead.');
  return snapshots;
};
/** A table derived from another one keeps a link to it (virome → hosts); that detailed table is not uploaded. */
export const createSnapshot = ({ hostOf: _, ...dataset }: Dataset, state: ShareState) =>
  api<SnapshotCreated>('/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataset, state }) });
export const getSnapshot = (id: string) => api<Snapshot>(`/share/${encodeURIComponent(id)}`);
export const deleteSnapshot = (id: string, token: string) =>
  api<{ deleted: boolean }>(`/share/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
