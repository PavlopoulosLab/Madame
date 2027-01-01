// MADAME REST API + static host. No dependencies beyond Node itself.
//   npm run api    → API only (dev; the Vite dev server proxies /api here)
//   npm start      → API + the built web app (dist/) on one port: a complete deployment
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { isMainThread } from 'node:worker_threads';
import pkg from '../package.json';
import { ApiError, MAX_CELLS, exampleFiles } from './analysis';
import { analysisNames, toJson } from './compute';
import { memoryBudget, parseJson, slots } from './limits';
import { API_VERSION, PRIVACY, openapi } from './openapi';
import { TIMEOUT_MS, analyse, serveAnalyses } from './pool';
import { SHARE_DAYS, SHARE_DIR, SHARE_ENABLED, SHARE_MAX_BYTES, closeShareFolder, createShare, deleteShare, getShare, shareTooBig, sweepShares } from './share';
import { relay } from './relay';
import { createRJob, getRJob, prepareJobFolder, rStatus, stopRJobs } from './rbackend';
import { clientIp, limitSending, ownPagesOnly, rateLimiter, setSecurityHeaders } from './security';
import { sendItol } from './send';
import { STATIC_DIR, serveStatic, warmUp } from './static';

const PORT = Number(process.env.PORT) || 8787;
// listen on this machine only unless a deployment asks for more (MADAME_HOST=0.0.0.0 in a container that only the proxy can reach)
const HOST = process.env.MADAME_HOST || '127.0.0.1';
const MAX_BODY = 25 * 1024 * 1024;
const VERSION = pkg.version;
/** the commit of the web app that is served, from the file its build leaves beside it */
const REVISION: string = (() => { try { return String(JSON.parse(readFileSync(join(STATIC_DIR, 'release.json'), 'utf8')).revision); } catch { return 'unknown'; } })();

// ---------- helpers ----------
const JSON_TYPE = 'application/json; charset=utf-8';

/** Every answer of the API can be read by the pages of other websites; only MADAME's own pages get those of these addresses. */
const OWN_PAGES = /^\/(relay|api(\/v1)?\/send)(\/|$)/;
const ANY_SITE = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Retry-After, Allow, X-Compute-Ms, X-Madame-Design-Warning' };
const corsOf = (res: ServerResponse) => (OWN_PAGES.test(res.req.url ?? '') ? {} : ANY_SITE);

function send(res: ServerResponse, status: number, body: unknown, type = JSON_TYPE) {
  const text = typeof body === 'string' || body instanceof Uint8Array ? body : toJson(body);
  setSecurityHeaders(res, type.startsWith('text/html'));
  limitSending(res);
  res.writeHead(status, { 'Content-Type': type, ...corsOf(res), 'Cache-Control': 'no-store' });
  res.end(text);
}

/** An error answer. A client that is still sending would miss it if the connection closed at once, so what it sends is
 * taken in and dropped for up to 10 s. */
function sendError(req: IncomingMessage, res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}) {
  for (const [k, v] of Object.entries({ ...(status === 429 ? { 'Retry-After': '60' } : {}), ...headers })) res.setHeader(k, v);
  if (req.complete) return send(res, status, { error: message, status });
  const text = Buffer.from(toJson({ error: message, status }));
  setSecurityHeaders(res);
  res.writeHead(status, { 'Content-Type': JSON_TYPE, 'Content-Length': text.length, ...corsOf(res), 'Cache-Control': 'no-store', Connection: 'close' });
  res.write(text);
  const end = () => { clearTimeout(timer); res.end(); };
  const timer = setTimeout(end, 10_000);
  req.once('close', end).once('end', end).resume();
}

/** Sends bytes as they are read, so a large answer is never whole in memory. Returns when the client has them. */
async function sendStream(res: ServerResponse, status: number, type: string, bytes: Iterable<Uint8Array> | AsyncIterable<Uint8Array>, length?: number) {
  setSecurityHeaders(res);
  limitSending(res);
  res.writeHead(status, { 'Content-Type': type, ...corsOf(res), 'Cache-Control': 'no-store', ...(length === undefined ? {} : { 'Content-Length': length }) });
  await pipeline(bytes, res);
}

// request bodies are read into memory, so all of them together have a limit; one address may use half of it
const MAX_ANY_BODY = Math.max(MAX_BODY, SHARE_MAX_BYTES);
const UPLOADS = (Number(process.env.MADAME_UPLOADS_MB) || 200) * 1024 * 1024;
const uploads = memoryBudget(Math.max(UPLOADS, MAX_ANY_BODY), Math.max(UPLOADS / 2, MAX_ANY_BODY),
  'Too many large uploads from this address at the same time; try again in a minute.', 'The server is receiving other large uploads; try again in a minute.');

const bodyTooBig = () => new ApiError(413, `Body larger than ${MAX_BODY / 1048576} MB. MADAME takes processed tables only.`);

/** Reads the request body, passes it to `use` and counts it in the upload limit until `use` has finished. */
async function withBody<T>(req: IncomingMessage, ip: string, use: (body: Buffer) => T | Promise<T>, limit = MAX_BODY, tooBig = bodyTooBig): Promise<T> {
  const held = uploads(ip);
  try { return await use(await readBody(req, limit, held, tooBig)); } finally { held.release(); }
}

function readBody(req: IncomingMessage, limit: number, held: ReturnType<typeof uploads>, tooBig: () => ApiError): Promise<Buffer> {
  return new Promise((ok, fail) => {
    let chunks: Buffer[] = [];
    let joined = 0;
    let size = 0;
    let refused = false;
    const refuse = (e: unknown) => { refused = true; chunks = []; held.release(); fail(e); };
    const check = (total: number, more: () => void) => {
      if (total > limit) refuse(tooBig());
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

/** Aborted when the connection to the client ends, so that nothing is done for a client that has left. */
function clientGone(res: ServerResponse): AbortSignal {
  const gone = new AbortController();
  res.once('close', () => gone.abort());
  return gone.signal;
}

// ---------- routes ----------
// the page tells users these numbers before they upload anything
const SNAPSHOTS = { enabled: SHARE_ENABLED, days: SHARE_DAYS, maxMB: SHARE_MAX_BYTES / 1048576 };

/** The address of this server as the client wrote it, so that the first example can be pasted as it is. */
const ownAddress = (req: IncomingMessage) => `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${/^[\w.:[\]-]+$/.test(req.headers.host ?? '') ? req.headers.host : 'localhost'}`;

const index = (req: IncomingMessage) => ({
  name: 'MADAME API', version: VERSION, apiVersion: API_VERSION, docs: '/api/v1/openapi.json', privacy: PRIVACY,
  endpoints: Object.fromEntries(Object.entries(openapi.paths).flatMap(([path, item]) => Object.entries(item as Record<string, { summary: string }>).map(([method, op]) => [`${method.toUpperCase()} /api/v1${path === '/' ? '' : path}`, op.summary]))),
  example: `curl -X POST ${ownAddress(req)}/api/v1/differential -H "Content-Type: application/json" -d '{"example": true}'`,
});

// per-address limits on the endpoints that store data, run jobs or compute
const limitShares = rateLimiter(Number(process.env.MADAME_SHARE_PER_HOUR) || 20, 3600_000, 'snapshot links');
const limitRJobs = rateLimiter(Number(process.env.MADAME_R_PER_HOUR) || 30, 3600_000, 'R jobs');
const limitSend = rateLimiter(Number(process.env.MADAME_SEND_PER_HOUR) || 60, 3600_000, 'requests to external tools');
const limitShareReads = rateLimiter(Number(process.env.MADAME_SHARE_READS_PER_HOUR) || 300, 3600_000, 'snapshot downloads');
const API_PER_MIN = Number(process.env.MADAME_API_PER_MIN) || 120;
const limitAnalyses = rateLimiter(API_PER_MIN, 60_000, 'API requests');
// analyses of one address at a time, from the upload to the delivered answer, so that nobody fills the queue alone
const API_PER_IP = Number(process.env.MADAME_API_PER_IP) || 4;
const analysisPlace = slots(Infinity, API_PER_IP, 0, `At most ${API_PER_IP} analyses per address can wait or run at the same time. Send the next one when an earlier one has finished.`, 5);

const LIMITS = { bodyMB: MAX_BODY / 1048576, tableCells: MAX_CELLS, secondsPerAnalysis: TIMEOUT_MS / 1000, analysesAtATime: API_PER_IP, requestsPerMinute: API_PER_MIN };

// a malformed address is the client's mistake (400), not a server fault
function parseUrl(address: string): URL {
  try { return new URL(address, 'http://localhost'); } catch { throw new ApiError(400, 'The address is not valid.'); }
}
function checkEncoding(path: string) {
  try { decodeURIComponent(path); } catch { throw new ApiError(400, 'The address is not valid.'); }
}

// ---------- the API ----------
interface Call { req: IncomingMessage; res: ServerResponse; url: URL; ip: string; /** the part of the address in brackets */ part: string }
type Handler = (c: Call) => unknown;
/** HEAD is answered where GET costs nothing (uptime monitors use it). */
interface Route { path: RegExp; GET?: Handler; POST?: Handler; DELETE?: Handler; head?: boolean }

async function analysis({ req, res, url, ip, part: name }: Call) {
  limitAnalyses(ip);
  const gone = clientGone(res);
  const leave = await analysisPlace(ip, gone);
  try {
    const reply = await withBody(req, ip, (body) => analyse(ip, { name, contentType: req.headers['content-type'] || '', query: url.search, body }, gone));
    for (const [k, v] of Object.entries(reply.headers)) res.setHeader(k, v);
    await sendStream(res, 200, reply.type, [reply.body], reply.body.length);
  } finally { leave(); }
}

const ROUTES: Route[] = [
  { path: /^\/$/, head: true, GET: ({ req, res }) => send(res, 200, index(req)) },
  { path: /^\/health$/, head: true, GET: ({ res }) => send(res, 200, { status: 'ok', version: VERSION, apiVersion: API_VERSION, revision: REVISION, uptime: Math.round(process.uptime()), snapshots: SNAPSHOTS, limits: LIMITS }) },
  { path: /^\/openapi\.json$/, head: true, GET: ({ res }) => send(res, 200, JSON.stringify(openapi), JSON_TYPE) },
  { path: /^\/example\/(table|taxonomy|metadata)$/, head: true, GET: ({ res, part }) => send(res, 200, exampleFiles()[part as 'table' | 'taxonomy' | 'metadata'], 'text/tab-separated-values; charset=utf-8') },
  { path: new RegExp(`^/(${analysisNames.join('|')})$`), POST: analysis },
  // snapshots, the only data that stay on the server
  { path: /^\/share$/, POST: async ({ req, res, ip }) => { limitShares(ip); send(res, 201, await withBody(req, ip, (body) => createShare(body, ip), SHARE_MAX_BYTES, shareTooBig)); } },
  { path: /^\/share\/([^/]+)$/,
    GET: async ({ res, ip, part }) => { limitShareReads(ip); const { bytes, length } = await getShare(part); await sendStream(res, 200, JSON_TYPE, bytes, length); },
    // the delete token is accepted in the Authorization header only (addresses end up in logs)
    DELETE: async ({ req, res, part }) => send(res, 200, await deleteShare(part, req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null)) },
  // optional R backend: status, submit a job, poll a job
  { path: /^\/r\/status$/, GET: async ({ res }) => send(res, 200, await rStatus()) },
  { path: /^\/r\/jobs$/, POST: async ({ req, res, ip }) => { limitRJobs(ip); send(res, 202, await withBody(req, ip, (body) => createRJob(body, ip))); } },
  { path: /^\/r\/jobs\/([^/]+)$/, GET: ({ res, part }) => { const answer = getRJob(part); return sendStream(res, 200, JSON_TYPE, [answer], answer.length); } },
  // "Open in iTOL": passes a tree on and returns the link that iTOL creates; for the pages of MADAME only
  { path: /^\/send\/itol$/, POST: async ({ req, res, ip }) => { limitSend(ip); send(res, 200, await withBody<unknown>(req, ip, (body) => sendItol(parseJson(body, 'Body must be JSON.')))); } },
];

function api(c: Omit<Call, 'part'>, p: string) {
  const method = c.req.method as 'GET' | 'POST' | 'DELETE' | 'HEAD', path = p.replace(/^\/api(\/v1)?(?=\/|$)/, '') || '/';
  // until January 2027 MADAME passed on answers of these services; they have public interfaces of their own
  if (path.startsWith('/public/')) throw new ApiError(410, 'MADAME no longer passes on public data. Ask the sources themselves: MGnify at https://www.ebi.ac.uk/metagenomics/api/v2, SRAscout at https://www.srascout.com/api/v1.');
  for (const route of ROUTES) {
    const m = path.match(route.path);
    if (!m) continue;
    const handler = method === 'HEAD' ? route.head && route.GET : Object.hasOwn(route, method) && route[method];
    if (handler) return handler({ ...c, part: m[1] ?? '' });
    const allow = (['GET', 'POST', 'DELETE'] as const).filter((x) => route[x]).flatMap((x) => (x === 'GET' && route.head ? ['GET', 'HEAD'] : [x]));
    throw new ApiError(405, `Use ${allow.filter((x) => x !== 'HEAD').join(' or ')} for ${p}.`, { Allow: [...allow, 'OPTIONS'].join(', ') });
  }
  throw new ApiError(404, `No such endpoint: ${method} ${p}. See /api/v1`);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = parseUrl(req.url || '/');
  const p = url.pathname.replace(/(?<!\/)\/+$/, '') || '/'; // the look-behind keeps a long run of slashes cheap
  const method = req.method || 'GET', ip = clientIp(req);
  checkEncoding(p);

  if (OWN_PAGES.test(p)) ownPagesOnly(req);
  if (method === 'OPTIONS') {
    setSecurityHeaders(res);
    res.writeHead(204, { ...corsOf(res), 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400' });
    return res.end();
  }

  // answers of sources that browsers cannot ask themselves, for the pages of MADAME only
  if (p.startsWith('/relay/')) return relay(req, res, url, ip);

  // short snapshot links: /s/<id> → the app, which loads the snapshot
  const short = p.match(/^\/s\/([A-Za-z0-9_-]{24})$/);
  if (short && method === 'GET') { setSecurityHeaders(res); res.writeHead(302, { Location: `/#share=${short[1]}` }); return res.end(); }

  if (p === '/api' || p.startsWith('/api/')) return api({ req, res, url, ip }, p);

  if (method !== 'GET' && method !== 'HEAD') throw new ApiError(405, `Method ${method} not allowed`, { Allow: 'GET, HEAD' });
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
      else sendError(req, res, status, message, e instanceof ApiError ? e.headers : {});
    });
  });

  // longer than the proxy in front keeps an idle connection (Caddy: 2 min); otherwise a request can meet one that closes here
  server.keepAliveTimeout = 125_000;
  server.requestTimeout = 120_000;
  server.headersTimeout = 30_000;
  server.listen(PORT, HOST, () => {
    console.log(`MADAME API on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/api/v1  (static app from ${STATIC_DIR}; listening on ${HOST})`);
    console.log(`Snapshot links stored in ${SHARE_DIR}, expiring after ${SHARE_DAYS} days`);
    warmUp().catch(() => { /* no built app: the server still offers its API */ });
    // only now, so that a second copy started by mistake on a busy port leaves the running server's jobs alone
    prepareJobFolder().catch((e) => console.error('The R job folder could not be prepared; R jobs are off.', e));
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => { stopRJobs(); process.exit(0); });
  const sweep = () => sweepShares().then((n) => n && console.log(`Removed ${n} expired snapshot(s)`));
  void closeShareFolder();
  sweep();
  setInterval(sweep, 3600_000).unref();
}

// analysis workers load this same file (see pool.ts)
if (isMainThread) start();
else serveAnalyses();
