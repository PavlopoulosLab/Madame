// Shareable links.
// 1. Settings link (default): the analysis state is compressed into the URL hash (#s=1.<base64url>). Nothing leaves the browser.
//    The example and public MGnify studies are re-loaded by the recipient; uploaded data must be loaded again by them.
// 2. Snapshot link (opt-in): POST /api/v1/share stores the parsed dataset + state on the server; the link is #share=<id>.
import type { Dataset, DatasetRef, Settings } from '../core/types';

export interface SharedList { id: string; name: string; taxa: string[]; source: string }

export interface ShareState {
  v: 1;
  dataset: DatasetRef & { name: string; samples: number; features: number };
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

export function buildState(p: { ds: Dataset; st: Settings; tab: string; selected: Set<string>; lists: SharedList[]; palette: string }): ShareState {
  return {
    v: 1,
    dataset: { ...datasetRef(p.ds), name: p.ds.name, samples: p.ds.samples.length, features: p.ds.features.length },
    settings: p.st, tab: p.tab, selected: [...p.selected], lists: p.lists, palette: p.palette, created: new Date().toISOString(),
  };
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
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function encodeState(state: ShareState): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(state));
  if (typeof CompressionStream !== 'undefined') return '1.' + b64url(await pipe(raw, new CompressionStream('deflate-raw')));
  return '0.' + b64url(raw);
}

export async function decodeState(token: string): Promise<ShareState> {
  const [ver, body] = token.split('.', 2);
  if (!body) throw new Error('This shared link is incomplete.');
  const bytes = unb64url(body);
  const raw = ver === '1' ? await pipe(bytes, new DecompressionStream('deflate-raw')) : bytes;
  const st = JSON.parse(new TextDecoder().decode(raw));
  if (st?.v !== 1 || !st.settings) throw new Error('Unsupported shared-link version.');
  return st as ShareState;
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

export const createSnapshot = (dataset: Dataset, state: ShareState) =>
  api<SnapshotCreated>('/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dataset, state }) });
export const getSnapshot = (id: string) => api<Snapshot>(`/share/${encodeURIComponent(id)}`);
export const deleteSnapshot = (id: string, token: string) =>
  api<{ deleted: boolean }>(`/share/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
