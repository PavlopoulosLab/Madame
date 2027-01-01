// Relay for the three questions that a browser cannot ask by itself, because the source does not answer other websites:
//   /relay/mgnify/…   small JSON answers of MGnify          (relays/mgnify.ts)
//   /relay/curated/…  one profile of curatedMetagenomicData (relays/curated.ts)
//   /relay/qiita?…    studies of Qiita that mention a word  (relays/redbiom.ts)
// Each of them builds the outside address itself from checked parts; there is no free address. Nothing is written to disk or
// to a log. Other websites cannot use the relay: it sends no CORS header and refuses requests that they start.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { ApiError } from './analysis';
import { memoryBudget, slots } from './limits';
import { curated } from './relays/curated';
import { mgnify } from './relays/mgnify';
import { redbiom } from './relays/redbiom';
import { limitSending, limited, ownPagesOnly, rateLimiter, setSecurityHeaders } from './security';

/** a generic name: the sources are not told whose server asks */
const AGENT = 'microbiome-analysis-tool';
const TIMEOUT_MS = 30_000; // until an answer is complete
const KEEP_MS = 10 * 60_000, KEEP_ONE = 2e6, KEEP_ALL = 50e6;
const limitRelay = rateLimiter(Number(process.env.MADAME_RELAY_PER_MIN) || 300, 60_000, 'public data requests');

export interface Question {
  url: string;
  /** name of the source, for messages */
  from: string;
  maxBytes: number;
  method?: 'GET' | 'POST';
  body?: string;
  accept?: string;
  /** throws when an answer with status 200 is not what was asked for, such as a page about maintenance; it is then not kept */
  check?: (a: Answer) => unknown;
  /** keep the answer in memory for 10 minutes; never for metadata of samples */
  keep?: boolean;
}
export interface Answer { status: number; body: Buffer; lastModified?: string; etag?: string }
/** What a relay needs: to ask, as often as its answer takes. */
export type Ask = (q: Question) => Promise<Answer>;
/** What a relay returns. */
export interface Reply { type: string; body: Buffer | string; headers?: Record<string, string> }

const kept = new Map<string, { until: number; answer: Answer }>();
let keptBytes = 0;
const sizeOf = (key: string, a: Answer) => a.body.length + 2 * key.length + 500; // with its entry: many short answers take memory too
const forget = (key: string) => { const old = kept.get(key); if (old) keptBytes -= sizeOf(key, old.answer); kept.delete(key); };
setInterval(() => { for (const [key, k] of kept) if (k.until < Date.now()) forget(key); }, 60_000).unref();

// a place is held until the answer is complete; one visitor cannot take all of them
const place = slots(12, 4, 120, 'Many public datasets are being read at the moment; try again in a minute.');

// an answer stays in memory until the visitor has taken it, which can last minutes, long after its place is free again
const RELAY_BYTES = Math.max(Number(process.env.MADAME_RELAY_MB) || 200, 40) * 1048576; // one address may hold half: at least one answer of 20 MB
const memory = memoryBudget(RELAY_BYTES, RELAY_BYTES / 2, 'Too many large public datasets are on their way to this address; try again in a minute.', 'Many large public datasets are being read at the moment; try again in a minute.');
type Held = ReturnType<typeof memory>;

async function askOnce(q: Question, gone: AbortSignal, held: Held): Promise<Answer> {
  const r = await fetch(q.url, { method: q.method ?? 'GET', body: q.body, headers: { Accept: q.accept ?? 'application/json', 'User-Agent': AGENT }, redirect: 'error', signal: AbortSignal.any([gone, AbortSignal.timeout(TIMEOUT_MS)]) });
  const parts: Uint8Array[] = [];
  for await (const part of limited(r, q.maxBytes)) { held.add(part.length); parts.push(part); }
  if (r.status === 429) throw new ApiError(429, `${q.from} receives too many requests at the moment; try again in a minute.`);
  if (r.status >= 500) throw new ApiError(502, `${q.from} has a problem at the moment (error ${r.status}); try again later.`);
  return { status: r.status, body: Buffer.concat(parts), lastModified: r.headers.get('last-modified') ?? undefined, etag: r.headers.get('etag') ?? undefined };
}

export async function relay(req: IncomingMessage, res: ServerResponse, url: URL, ip: string) {
  ownPagesOnly(req);
  if (req.method !== 'GET') throw new ApiError(405, 'Use GET for this address.', { Allow: 'GET' });
  const serve = new Map([['mgnify', mgnify], ['curated', curated], ['qiita', redbiom]]).get(url.pathname.split('/')[2]);
  if (!serve) throw new ApiError(404, 'There is no such relay.');

  const gone = new AbortController();
  res.once('close', () => gone.abort());
  const answers: Held[] = [];
  const ask: Ask = async (q) => {
    const key = `${q.url} ${q.body ?? ''}`, hit = kept.get(key);
    if (hit && hit.until > Date.now()) return hit.answer;
    limitRelay(ip);
    const leave = await place(ip, gone.signal), once = async () => {
      const held = memory(ip);
      answers.push(held);
      return askOnce(q, gone.signal, held).catch((e) => { held.release(); throw e; });
    };
    try {
      // EBI drops a connection now and then, so one that could not be made is tried once more
      const answer = await once().catch(async (e) => {
        if (!(e instanceof TypeError) || gone.signal.aborted) throw e;
        await new Promise((go) => setTimeout(go, 500));
        return once();
      }).catch((e) => {
        if (gone.signal.aborted || e instanceof ApiError) throw e;
        throw e?.name === 'TimeoutError' ? new ApiError(504, `${q.from} did not answer in time; try again later.`) : new ApiError(502, `${q.from} could not be reached; try again later.`);
      });
      if (answer.status === 200) q.check?.(answer);
      if (q.keep && answer.status === 200 && answer.body.length <= KEEP_ONE) {
        forget(key);
        kept.set(key, { until: Date.now() + KEEP_MS, answer });
        keptBytes += sizeOf(key, answer);
        for (const old of kept.keys()) { if (keptBytes <= KEEP_ALL) break; forget(old); }
      }
      return answer;
    } finally { leave(); }
  };

  try {
    const reply = await serve(url, ask), body = typeof reply.body === 'string' ? Buffer.from(reply.body) : reply.body; // no copy of a kept answer
    setSecurityHeaders(res);
    limitSending(res);
    res.writeHead(200, { 'Content-Type': reply.type, 'Content-Length': body.length, 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin', ...reply.headers });
    await pipeline([body], res);
  } finally { for (const held of answers) held.release(); }
}

/** The JSON of an answer. During maintenance a service can send a page instead. */
export function jsonOf(a: Answer, from: string): any {
  try { return JSON.parse(a.body.toString()); } catch { throw new ApiError(502, `${from} did not answer as expected; try again later.`); }
}
