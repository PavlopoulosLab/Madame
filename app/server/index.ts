// MADAME REST API + static host. No dependencies beyond Node itself.
//   npm run api    → API only (dev; the Vite dev server proxies /api here)
//   npm start      → API + the built web app (dist/) on one port: a complete deployment
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { isMainThread } from 'node:worker_threads';
import pkg from '../package.json';
import { ApiError, exampleFiles } from './analysis';
import { analysisNames, isAnalysis, toJson } from './compute';
import { oneByOne, parseJson, slots, uploadBudget } from './limits';
import { openapi } from './openapi';
import { analyse, serveAnalyses } from './pool';
import { SHARE_DAYS, SHARE_DIR, SHARE_ENABLED, SHARE_MAX_BYTES, closeShareFolder, createShare, deleteShare, getShare, sweepShares } from './share';
import { createRJob, getRJob, prepareJobFolder, rStatus } from './rbackend';
import { clientIp, limitSending, limited, rateLimiter, setSecurityHeaders } from './security';
import { sendArena3d, sendItol, sendNorma } from './send';
import { STATIC_DIR, serveStatic, warmUp } from './static';

const PORT = Number(process.env.PORT) || 8787;
// listen on this machine only unless a deployment asks for more (MADAME_HOST=0.0.0.0 in a container that only the proxy can reach)
const HOST = process.env.MADAME_HOST || '127.0.0.1';
const MAX_BODY = 25 * 1024 * 1024;
const VERSION = pkg.version;
/** the commit of the web app that is served, from the file its build leaves beside it */
const REVISION: string = (() => { try { return String(JSON.parse(readFileSync(join(STATIC_DIR, 'release.json'), 'utf8')).revision); } catch { return 'unknown'; } })();
const UA = `MADAME/${VERSION} (microbiome analysis tool)`;

// ---------- helpers ----------
const JSON_TYPE = 'application/json; charset=utf-8';

function send(res: ServerResponse, status: number, body: unknown, type = JSON_TYPE) {
  const text = typeof body === 'string' || body instanceof Uint8Array ? body : toJson(body);
  setSecurityHeaders(res, type.startsWith('text/html'));
  limitSending(res);
  res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
  res.end(text);
}

/** An error answer. A client that is still sending would miss it if the connection closed at once, so what it sends is
 * taken in and dropped for up to 10 s. */
function sendError(req: IncomingMessage, res: ServerResponse, status: number, message: string) {
  if (req.complete) return send(res, status, { error: message, status });
  const text = Buffer.from(toJson({ error: message, status }));
  setSecurityHeaders(res);
  res.writeHead(status, { 'Content-Type': JSON_TYPE, 'Content-Length': text.length, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', Connection: 'close' });
  res.write(text);
  const end = () => { clearTimeout(timer); res.end(); };
  const timer = setTimeout(end, 10_000);
  req.once('close', end).once('end', end).resume();
}

/** Sends bytes as they are read, so a large answer is never whole in memory. Returns when the client has them. */
async function sendStream(res: ServerResponse, status: number, type: string, bytes: Iterable<Uint8Array> | AsyncIterable<Uint8Array>, length?: number) {
  setSecurityHeaders(res);
  limitSending(res);
  res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', ...(length === undefined ? {} : { 'Content-Length': length }) });
  await pipeline(bytes, res);
}

// request bodies are read into memory, so all of them together have a limit; one address may use half of it
const MAX_ANY_BODY = Math.max(MAX_BODY, SHARE_MAX_BYTES);
const UPLOADS = (Number(process.env.MADAME_UPLOADS_MB) || 200) * 1024 * 1024;
const uploads = uploadBudget(Math.max(UPLOADS, MAX_ANY_BODY), Math.max(UPLOADS / 2, MAX_ANY_BODY));

/** Reads the request body, passes it to `use` and counts it in the upload limit until `use` has finished. */
async function withBody<T>(req: IncomingMessage, ip: string, use: (body: Buffer) => T | Promise<T>, limit = MAX_BODY): Promise<T> {
  const held = uploads(ip);
  try { return await use(await readBody(req, limit, held)); } finally { held.release(); }
}

function readBody(req: IncomingMessage, limit: number, held: ReturnType<typeof uploads>): Promise<Buffer> {
  return new Promise((ok, fail) => {
    let chunks: Buffer[] = [];
    let joined = 0;
    let size = 0;
    let refused = false;
    const refuse = (e: unknown) => { refused = true; chunks = []; held.release(); fail(e); };
    const check = (total: number, more: () => void) => {
      if (total > limit) refuse(new ApiError(413, `Body larger than ${limit / 1048576} MB. MADAME takes processed tables only.`));
      else try { more(); } catch (e) { refuse(e); }
    };
    const announced = Number(req.headers['content-length'] || 0);
    check(announced, () => held.check(announced)); // refused before anything is read
    req.on('data', (c: Buffer) => {
      if (refused) return; // see sendError
      size += c.length;
      check(size, () => {
        held.add(c.length);
        chunks.push(c);
        // a piece of one byte takes several hundred bytes of memory, so every 500 pieces are joined into one
        if (chunks.length - joined === 500) joined = chunks.push(Buffer.concat(chunks.splice(joined)));
      });
    });
    req.on('end', () => { if (!refused) ok(Buffer.concat(chunks)); });
    req.on('error', () => fail(new ApiError(499, 'The client closed the connection.')));
  });
}

// ---------- public-data relay ----------
/** `size` is the length that the service announced, so that the page can show how much of a large table has arrived. */
interface Entry { t: number; status: number; type: string; body: Buffer; size?: string }
/** `rest` is the part of a large answer that is still to come; `close` ends the upstream request. */
interface Answer extends Entry { rest?: AsyncIterable<Uint8Array>; close?: () => void }
const cache = new Map<string, Entry>();
const TTL = 10 * 60 * 1000;
const RELAY_TIMEOUT_MS = 30_000;           // until a small answer is complete, or a large one has begun
const RELAY_MAX_BYTES = 100 * 1024 * 1024; // MGnify taxonomy tables can be tens of MB
const CACHE_MAX_BYTES = 5 * 1024 * 1024;   // only small responses are cached; larger ones are passed on as they arrive
const CACHE_TOTAL_BYTES = 100 * 1024 * 1024;
const CACHE_MAX_ENTRIES = 500;
const RELAY_HOSTS = new Set(['www.srascout.com', 'www.ebi.ac.uk', 'ftp.ebi.ac.uk']);
// a place is kept until the client has the whole answer; one address cannot take all places
const mgnifyPlace = slots(12, 3, 120, 'The MGnify relay is busy; try again in a minute.');
const srascoutPlace = slots(20, 5, 0, 'The SRAscout relay is busy (one request per 5 s); try again shortly.');
const srascoutInTurn = oneByOne();
let srascoutLast = 0;
let cacheBytes = 0;

function forget(url: string) {
  cacheBytes -= cache.get(url)?.body.length ?? 0;
  cache.delete(url);
}

function remember(url: string, entry: Entry) {
  forget(url); // so that the Map stays ordered from oldest to newest
  cache.set(url, entry);
  cacheBytes += entry.body.length;
  for (const [key, old] of cache) {
    if (cacheBytes <= CACHE_TOTAL_BYTES && cache.size <= CACHE_MAX_ENTRIES && Date.now() - old.t < TTL) break;
    forget(key);
  }
}

/** Aborted when the connection to the client ends, so that nothing is done for a client that has left. */
function clientGone(res: ServerResponse): AbortSignal {
  const gone = new AbortController();
  res.once('close', () => gone.abort());
  return gone.signal;
}

/** Asks the upstream service: a small answer comes back whole (and is remembered), a large one with its `rest`. */
async function ask(url: string, gone: AbortSignal): Promise<Answer> {
  gone.throwIfAborted();
  const stop = new AbortController();
  const close = () => stop.abort();
  gone.addEventListener('abort', close, { once: true });
  const timer = setTimeout(() => stop.abort(new DOMException('Upstream service timed out.', 'TimeoutError')), RELAY_TIMEOUT_MS);
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA }, redirect: 'error', signal: stop.signal });
    // redirects may only stay on the relayed hosts
    if (!RELAY_HOSTS.has(new URL(r.url).hostname)) throw new ApiError(502, 'Upstream redirected outside the allowed hosts.');
    // never relay upstream HTML/script types on this origin: JSON stays JSON, everything else is plain text
    const type = /json/i.test(r.headers.get('content-type') || '') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
    const announced = r.headers.get('content-encoding') ? undefined : r.headers.get('content-length')?.match(/^\d{1,12}$/)?.[0];
    const answer = (chunks: Uint8Array[]) => ({ t: Date.now(), status: r.status, type, body: Buffer.concat(chunks), size: announced });
    const rest = limited(r, RELAY_MAX_BYTES), first: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await rest.next();
      if (done) break;
      first.push(value);
      if ((size += value.length) > CACHE_MAX_BYTES) return { ...answer(first), rest, close };
    }
    const entry = answer(first);
    if (r.ok) remember(url, entry);
    return entry;
  } catch (e) { close(); throw e; } finally { clearTimeout(timer); }
}

/** SRAscout allows one request per 5 s, so these go one after another. */
function askSrascout(url: string, gone: AbortSignal): Promise<Answer> {
  const spaced = async () => {
    gone.throwIfAborted();
    const wait = 5200 - (Date.now() - srascoutLast); // 5 s rule plus a margin
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    srascoutLast = Date.now();
    return ask(url, gone);
  };
  return srascoutInTurn(async () => {
    const a = await spaced();
    if (a.status !== 429) return a;
    a.close?.();
    return spaced();
  });
}

/** Gets a public address, from the cache if it can, and passes the answer to `use`. */
async function upstream<T>(url: string, srascout: boolean, ip: string, gone: AbortSignal, use: (a: Answer) => T | Promise<T>): Promise<T> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < TTL) return use(hit);
  limitRelay(ip); // answers from the cache are free
  const leave = await (srascout ? srascoutPlace : mgnifyPlace)(ip, gone);
  let a: Answer | undefined;
  try {
    // somebody may have asked for the same while this one waited
    const now = cache.get(url);
    if (now && Date.now() - now.t < TTL) return await use(now);
    // a connection that could not be made is tried once more; EBI drops one now and then
    const again = async (e: unknown) => { if (!(e instanceof TypeError) || gone.aborted) throw e; await new Promise((r) => setTimeout(r, 500)); return ask(url, gone); };
    a = await (srascout ? askSrascout(url, gone) : ask(url, gone).catch(again));
    return await use(a);
  } finally { a?.close?.(); leave(); }
}

const relay = (res: ServerResponse, url: string, srascout: boolean, ip: string) => upstream(url, srascout, ip, clientGone(res), ({ status, type, body, rest, size }) => {
  if (size) res.setHeader('X-Size', size);
  if (!rest) return sendStream(res, status, type, [body], body.length);
  return sendStream(res, status, type, (async function* () { yield body; yield* rest; })());
});

const MGNIFY_V1 = 'https://www.ebi.ac.uk/metagenomics/api/v1'; // only for links that were made with it
const MGNIFY = 'https://www.ebi.ac.uk/metagenomics/api/v2';
const MGNIFY_FILES = 'https://ftp.ebi.ac.uk/pub/databases/metagenomics/mgnify_results/';

// during maintenance the service can answer with a page instead of data
const notMgnify = () => new ApiError(502, 'MGnify did not answer as expected; try again later.');
function mgnifyData(a: Answer): any { try { return JSON.parse(a.body.toString()); } catch { throw notMgnify(); } }

async function mgnifyStudy(acc: string, ip: string, gone: AbortSignal) {
  if (!/^[A-Za-z0-9_.-]{4,40}$/.test(acc)) throw new ApiError(400, 'Invalid accession');
  const whole = (a: Answer) => { if (a.rest) throw new ApiError(502, 'The answer of MGnify is too large.'); return a; };
  const s = await upstream(`${MGNIFY}/studies/${/^MGYS/i.test(acc) ? '' : 'insdc/'}${encodeURIComponent(acc)}`, false, ip, gone, whole);
  if (s.status === 404) throw new ApiError(404, `${acc} was not found among the studies that MGnify has analysed. Check the accession.`);
  if (s.status >= 400) throw new ApiError(502, `MGnify answered ${s.status}`);
  const study = mgnifyData(s);
  if (!study?.accession || !Array.isArray(study.downloads)) throw notMgnify();
  const samples = mgnifyData(await upstream(`${MGNIFY}/studies/${encodeURIComponent(study.accession)}/samples/?page_size=1`, false, ip, gone, whole));
  if (typeof samples?.count !== 'number') throw notMgnify();
  const downloads = (study.downloads as any[])
    .filter((x) => typeof x?.url === 'string' && String(x.download_type).startsWith('Taxonomic') && x.file_type === 'tsv')
    .map((x) => ({ label: x.short_description, pipeline: String(x.alias).match(/_v([\d.]+)\.tsv$/)?.[1], file: x.alias, url: x.url }));
  const ena: string[] = study.ena_accessions ?? [];
  return {
    accession: study.accession, query: acc, name: study.title, bioproject: ena.find((a) => a.startsWith('PRJ')), secondaryAccession: ena.find((a) => !a.startsWith('PRJ')),
    samples: samples.count, biome: study.biome?.lineage ?? null,
    url: `https://www.ebi.ac.uk/metagenomics/studies/${study.accession}`, taxonomicTables: downloads,
  };
}

// ---------- routes ----------
// the page tells users these numbers before they upload anything
const SNAPSHOTS = { enabled: SHARE_ENABLED, days: SHARE_DAYS, maxMB: SHARE_MAX_BYTES / 1048576 };

const index = () => ({
  name: 'MADAME API', version: VERSION, docs: '/api/v1/openapi.json',
  privacy: 'Analysis endpoints are stateless: uploaded tables are analysed in memory and never stored. Only POST /share stores data, and only when a user explicitly creates a snapshot link.',
  endpoints: {
    'GET /api/v1/health': 'liveness',
    'GET /api/v1/example/{table|taxonomy|metadata}': 'files of the built-in simulated example',
    ...Object.fromEntries(analysisNames.map((k) => [`POST /api/v1/${k}`, openapi.paths[`/${k}` as keyof typeof openapi.paths] && (openapi.paths[`/${k}` as keyof typeof openapi.paths] as any).post.summary])),
    'GET /api/v1/public/srascout/projects?…': 'SRAscout search relay (1 request / 5 s, cached)',
    'GET /api/v1/public/mgnify/{accession}': 'MGnify study lookup with taxonomic tables',
    'POST /api/v1/share': 'store an opt-in snapshot (dataset + state), returns id and delete token',
    'GET /api/v1/share/{id}': 'fetch a snapshot',
    'DELETE /api/v1/share/{id}': 'delete a snapshot (Authorization: Bearer <deleteToken>)',
  },
  example: 'curl -X POST localhost:8787/api/v1/differential -H "Content-Type: application/json" -d \'{"example":true}\'',
});

// per-address limits on the endpoints that store data, run jobs or compute
const limitShares = rateLimiter(Number(process.env.MADAME_SHARE_PER_HOUR) || 20, 3600_000, 'snapshot links');
const limitRJobs = rateLimiter(Number(process.env.MADAME_R_PER_HOUR) || 30, 3600_000, 'R jobs');
const limitSend = rateLimiter(Number(process.env.MADAME_SEND_PER_HOUR) || 60, 3600_000, 'requests to external tools');
const limitRelay = rateLimiter(Number(process.env.MADAME_RELAY_PER_MIN) || 300, 60_000, 'public data requests');
const limitShareReads = rateLimiter(Number(process.env.MADAME_SHARE_READS_PER_HOUR) || 300, 3600_000, 'snapshot downloads');
const limitAnalyses = rateLimiter(Number(process.env.MADAME_API_PER_MIN) || 120, 60_000, 'API requests');
// analyses of one address at a time, from the upload to the delivered answer, so that nobody fills the queue alone
const API_PER_IP = Number(process.env.MADAME_API_PER_IP) || 4;
const analysisPlace = slots(Infinity, API_PER_IP, 0, `At most ${API_PER_IP} analyses per address can wait or run at the same time. Send the next one when an earlier one has finished.`);

// a malformed address is the client's mistake (400), not a server fault
function parseUrl(address: string): URL {
  try { return new URL(address, 'http://localhost'); } catch { throw new ApiError(400, 'The address is not valid.'); }
}
function decode(part: string): string {
  try { return decodeURIComponent(part); } catch { throw new ApiError(400, 'The address is not valid.'); }
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = parseUrl(req.url || '/');
  const p = url.pathname.replace(/(?<!\/)\/+$/, '') || '/'; // the look-behind keeps a long run of slashes cheap
  const method = req.method || 'GET';

  const ip = clientIp(req);
  if (method === 'OPTIONS') {
    setSecurityHeaders(res);
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400' });
    return res.end();
  }

  // the same relay the Vite dev server provides, so the built app works unchanged
  if (method === 'GET') {
    if (p.startsWith('/proxy/mgnify/')) return relay(res, `${MGNIFY_V1}/` + p.slice('/proxy/mgnify/'.length) + url.search, false, ip);
    // the lists of the present interface end in a slash, which `p` has lost
    if (p.startsWith('/proxy/mgnify2/')) return relay(res, `${MGNIFY}/` + url.pathname.slice('/proxy/mgnify2/'.length) + url.search, false, ip);
    const file = p.match(/^\/proxy\/mgnify-files\/((?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/)+[A-Za-z0-9_-][A-Za-z0-9_.-]*\.tsv)$/);
    if (file) return relay(res, MGNIFY_FILES + file[1], false, ip);
  }

  // short snapshot links: /s/<id> → the app, which loads the snapshot
  const short = p.match(/^\/s\/([A-Za-z0-9_-]{24})$/);
  if (short && method === 'GET') { setSecurityHeaders(res); res.writeHead(302, { Location: `/#share=${short[1]}` }); return res.end(); }

  if (p === '/api' || p.startsWith('/api/')) {
    const route = p.replace(/^\/api(\/v1)?/, '') || '/';
    // opt-in snapshot links (the only endpoints that store anything)
    // optional R backend (opt-in from the UI): status, submit a job, poll a job
    // "Open in Arena3D / NORMA / iTOL": relay to the tool's API and return the link it creates
    const sendTo = route.match(/^\/send\/(arena3d|norma|itol)$/);
    if (sendTo && method === 'POST') {
      limitSend(ip);
      const fn = { arena3d: sendArena3d, norma: sendNorma, itol: sendItol }[sendTo[1] as 'arena3d' | 'norma' | 'itol'];
      return send(res, 200, await withBody<unknown>(req, ip, (body) => fn(parseJson(body, 'Body must be JSON.'))));
    }
    if (route === '/r/status' && method === 'GET') return send(res, 200, await rStatus());
    if (route === '/r/jobs' && method === 'POST') { limitRJobs(ip); return send(res, 202, await withBody(req, ip, (body) => createRJob(body, ip))); }
    const rj = route.match(/^\/r\/jobs\/([A-Za-z0-9_-]{16})$/);
    if (rj && method === 'GET') { const answer = getRJob(rj[1]); return sendStream(res, 200, JSON_TYPE, [answer], answer.length); }
    const sh = route.match(/^\/share(?:\/([^/]+))?$/);
    if (sh) {
      if (!sh[1] && method === 'POST') { limitShares(ip); return send(res, 201, await withBody(req, ip, (body) => createShare(body, ip), MAX_ANY_BODY)); }
      if (sh[1] && method === 'GET') {
        limitShareReads(ip);
        const { bytes, length } = await getShare(sh[1]);
        return sendStream(res, 200, JSON_TYPE, bytes, length);
      }
      if (sh[1] && method === 'DELETE') {
        // the delete token is accepted in the Authorization header only (URLs end up in logs)
        const auth = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
        return send(res, 200, await deleteShare(sh[1], auth ?? null));
      }
      throw new ApiError(405, `Method ${method} not allowed on ${p}`);
    }
    // answered from memory, so HEAD costs nothing (uptime monitors use it)
    if (method === 'GET' || method === 'HEAD') {
      if (route === '/') return send(res, 200, index());
      if (route === '/health') return send(res, 200, { status: 'ok', version: VERSION, revision: REVISION, uptime: Math.round(process.uptime()), snapshots: SNAPSHOTS });
      if (route === '/openapi.json') return send(res, 200, openapi);
      const ex = route.match(/^\/example\/(table|taxonomy|metadata)$/);
      if (ex) return send(res, 200, exampleFiles()[ex[1] as 'table' | 'taxonomy' | 'metadata'], 'text/tab-separated-values; charset=utf-8');
    }
    if (method === 'GET') {
      if (route === '/public/srascout/projects') return relay(res, 'https://www.srascout.com/api/v1/projects' + url.search, true, ip);
      const mg = route.match(/^\/public\/mgnify\/([^/]+)$/);
      if (mg) return send(res, 200, await mgnifyStudy(decode(mg[1]), ip, clientGone(res)));
      if (isAnalysis(route.slice(1))) throw new ApiError(405, `Use POST for ${route}`);
      throw new ApiError(404, `No such endpoint: GET ${p}. See /api/v1`);
    }
    if (method === 'POST') {
      limitAnalyses(ip);
      const name = route.slice(1);
      if (!isAnalysis(name)) throw new ApiError(404, `No such endpoint: POST ${p}. See /api/v1`);
      const gone = clientGone(res);
      const leave = await analysisPlace(ip, gone);
      try {
        const reply = await withBody(req, ip, (body) => analyse(ip, { name, contentType: req.headers['content-type'] || '', query: url.search, body }, gone));
        for (const [k, v] of Object.entries(reply.headers)) res.setHeader(k, v);
        return await sendStream(res, 200, reply.type, [reply.body], reply.body.length);
      } finally { leave(); }
    }
    throw new ApiError(405, `Method ${method} not allowed`);
  }

  if (method !== 'GET' && method !== 'HEAD') throw new ApiError(405, `Method ${method} not allowed`);
  return serveStatic(req, res, p);
}

function start() {
  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      if (res.destroyed) return; // the client has left, or was cut off in the middle of an answer
      // fetch fails with these when another service cannot be reached, or stops in the middle of its answer
      if (e instanceof TypeError && /^(fetch failed|terminated)$/.test(e.message)) e = new ApiError(502, 'The other service could not be reached; try again later.');
      const status = e instanceof ApiError ? e.status : 500;
      if (status === 500) console.error(e);
      // internal errors are logged, not echoed (messages can contain file paths)
      const message = status === 500 ? 'Internal server error.' : e instanceof Error ? e.message : String(e);
      if (res.headersSent) res.destroy();
      else if (e instanceof Error && e.name === 'TimeoutError') sendError(req, res, 504, 'Upstream service timed out.');
      else sendError(req, res, status, message);
    });
  });

  server.requestTimeout = 120_000;
  server.headersTimeout = 30_000;
  server.listen(PORT, HOST, () => {
    console.log(`MADAME API on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/api/v1  (static app from ${STATIC_DIR}; listening on ${HOST})`);
    console.log(`Snapshot links stored in ${SHARE_DIR}, expiring after ${SHARE_DAYS} days`);
    warmUp().catch(() => { /* no built app: the server still offers its API */ });
    // only now, so that a second copy started by mistake on a busy port leaves the running server's jobs alone
    prepareJobFolder().catch((e) => console.error('The R job folder could not be prepared; R jobs are off.', e));
  });
  const sweep = () => sweepShares().then((n) => n && console.log(`Removed ${n} expired snapshot(s)`));
  void closeShareFolder();
  sweep();
  setInterval(sweep, 3600_000).unref();
}

// analysis workers load this same file (see pool.ts)
if (isMainThread) start();
else serveAnalyses();
