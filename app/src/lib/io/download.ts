// Reading public files and answers of other services. Every request from the browser to another site goes through here, so the
// addresses are limited to those of lib/io/sources.ts (the server allows no others: see CSP in server/security.ts).
import { BROWSER_HOSTS } from './sources';

/** A request that failed, with the reason for the user. `status` is 0 when no answer came. */
export class DownloadError extends Error {
  constructor(message: string, public url: string, public status = 0, public retryAfter?: number) { super(message); this.name = 'DownloadError'; }
}

export interface DownloadOptions {
  /** name of the service, for messages: "MGnify" */
  from: string;
  signal?: AbortSignal;
  /** bytes read so far and in all (0: not known) */
  progress?: (read: number, all: number) => void;
  /** called before the n-th repeat */
  again?: (n: number) => void;
  /** milliseconds without any byte after which a try counts as failed */
  timeout?: number;
  /** the most bytes that are read, unpacked */
  maxBytes?: number;
  headers?: Record<string, string>;
  /** called with the headers of the answer, e.g. for its date */
  answered?: (headers: Headers) => void;
  tries?: number;
}

/** whether the browser may ask this address: MADAME itself, or a listed place of a source */
export function allowed(url: string): boolean {
  const here = typeof location === 'undefined' ? 'http://localhost' : location.origin;
  let u: URL;
  try { u = new URL(url, here); } catch { return false; }
  return u.origin === here || BROWSER_HOSTS.some((h) => u.href.startsWith(h));
}

const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((go, stop) => {
  const end = () => { clearTimeout(timer); stop(signal!.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', end); go(); }, ms);
  signal?.addEventListener('abort', end, { once: true });
});

async function once(url: string, o: DownloadOptions): Promise<Uint8Array> {
  const stop = new AbortController(), timeout = o.timeout ?? 30_000, max = o.maxBytes ?? 150e6;
  const leave = () => stop.abort(o.signal!.reason);
  if (o.signal?.aborted) throw o.signal.reason;
  o.signal?.addEventListener('abort', leave, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined, late = false;
  const wait = () => { clearTimeout(timer); timer = setTimeout(() => { late = true; stop.abort(); }, timeout); };
  try {
    wait();
    // no-cache: an old copy in the browser would hide that the source has changed; an unchanged file is not sent again
    const r = await fetch(url, { headers: o.headers, signal: stop.signal, referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-cache' });
    if (!r.ok) {
      const said = (r.headers.get('content-type') ?? '').includes('json') ? await r.json().catch(() => null) : null;
      const why = typeof said?.error === 'string' ? said.error : r.status === 404 ? `${o.from} does not have this file or record.` : r.status === 429 ? `${o.from} receives too many requests at the moment.` : `${o.from} answered with error ${r.status}.`;
      throw new DownloadError(why, url, r.status, Number(r.headers.get('retry-after')) || undefined);
    }
    o.answered?.(r.headers);
    const all = r.headers.get('content-encoding') ? 0 : Number(r.headers.get('content-length')) || 0;
    const parts: Uint8Array[] = [];
    let read = 0;
    for (const reader = r.body!.getReader(); ;) {
      wait();
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      if ((read += value.length) > max) throw new DownloadError(`The file from ${o.from} is larger than ${Math.round(max / 1e6)} MB.`, url, 413);
      o.progress?.(read, all);
    }
    const out = new Uint8Array(read);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  } catch (e) {
    if (o.signal?.aborted) throw o.signal.reason;
    if (e instanceof DownloadError) throw e;
    // the browser does not say why: no network, a refused connection, or an error page of a service that other sites may not read
    throw new DownloadError(late ? `${o.from} did not answer in time.` : `${o.from} could not be reached.`, url);
  } finally { clearTimeout(timer); stop.abort(); o.signal?.removeEventListener('abort', leave); }
}

/** The bytes of a public file. Failed connections and busy services are tried again with growing pauses. */
export async function download(url: string, o: DownloadOptions): Promise<Uint8Array> {
  if (!allowed(url)) throw new DownloadError('This address does not belong to a data source of MADAME, so it was not opened.', url, 400);
  const tries = o.tries ?? 4;
  for (let n = 1; ; n++) {
    try { return await once(url, o); } catch (e) {
      if (!(e instanceof DownloadError) || n >= tries || ![0, 429, 500, 502, 503, 504].includes(e.status)) throw e;
      o.again?.(n);
      await pause(Math.min(20_000, e.retryAfter ? e.retryAfter * 1000 : 800 * 2 ** (n - 1)), o.signal);
    }
  }
}

export const downloadText = async (url: string, o: DownloadOptions) => new TextDecoder().decode(await download(url, o));

export async function downloadJson<T = any>(url: string, o: DownloadOptions): Promise<T> {
  const body = await downloadText(url, { ...o, headers: { Accept: 'application/json', ...o.headers } });
  try { return JSON.parse(body) as T; } catch { throw new DownloadError(`${o.from} did not answer as expected; try again later.`, url, 502); }
}
