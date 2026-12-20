// MADAME REST API + static host. No dependencies beyond Node itself.
//   npm run api    → API only (dev; the Vite dev server proxies /api here)
//   npm start      → API + the built web app (dist/) on one port: a complete deployment
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat, realpath } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { ApiError, alpha, beta, buildContext, composition, differential, exampleFiles, heatTree, report, summary, toTsvTable, type AnalysisInput, type Context } from './analysis';
import { openapi } from './openapi';
import { SHARE_DAYS, SHARE_DIR, createShare, deleteShare, getShare, sweepShares } from './share';
import { createRJob, getRJob, rStatus } from './rbackend';
import { clientIp, rateLimiter, readLimited, setSecurityHeaders } from './security';
import { sendArena3d, sendItol, sendNorma } from './send';

const PORT = Number(process.env.PORT) || 8787;
// listen on this machine only unless a deployment asks for more (MADAME_HOST=0.0.0.0 behind a reverse proxy)
const HOST = process.env.MADAME_HOST || '127.0.0.1';
const STATIC_DIR = resolve(process.env.MADAME_STATIC || join(process.cwd(), 'dist'));
const MAX_BODY = 25 * 1024 * 1024;
const VERSION = '0.1.0';
const UA = `MADAME/${VERSION} (microbiome analysis tool)`;

// ---------- helpers ----------
function send(res: ServerResponse, status: number, body: unknown, type = 'application/json; charset=utf-8') {
  const text = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body, null, 2);
  setSecurityHeaders(res, type.startsWith('text/html'));
  res.writeHead(status, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
  res.end(text);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  const tooBig = () => new ApiError(413, `Body larger than ${MAX_BODY / 1048576} MB. MADAME takes processed tables only.`);
  if (Number(req.headers['content-length'] || 0) > MAX_BODY) { req.resume(); return Promise.reject(tooBig()); }
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = false;
    req.on('data', (c: Buffer) => {
      if (over) return; // keep draining so the 413 reply reaches the client
      size += c.length;
      if (size > MAX_BODY) { over = true; chunks.length = 0; fail(tooBig()); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!over) ok(Buffer.concat(chunks)); });
    req.on('error', fail);
  });
}

/** Minimal multipart/form-data parser (text parts and files). */
function parseMultipart(buf: Buffer, contentType: string): Record<string, { value: string; filename?: string }> {
  const m = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) throw new ApiError(400, 'multipart body without boundary');
  const boundary = Buffer.from('--' + (m[1] || m[2]).trim());
  const out: Record<string, { value: string; filename?: string }> = {};
  let pos = buf.indexOf(boundary);
  while (pos !== -1) {
    const start = pos + boundary.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    const next = buf.indexOf(boundary, start);
    if (next === -1) break;
    const part = buf.slice(start + 2, next - 2); // skip CRLF after boundary and before the next one
    const sep = part.indexOf('\r\n\r\n');
    if (sep !== -1) {
      const head = part.slice(0, sep).toString('utf8');
      const name = head.match(/name="([^"]*)"/i)?.[1];
      const filename = head.match(/filename="([^"]*)"/i)?.[1];
      if (name) out[name] = { value: part.slice(sep + 4).toString('utf8'), filename };
    }
    pos = next;
  }
  return out;
}

const SETTING_KEYS = ['minCount','minCountPrev','varFilter','varDrop','removedFeatures','absolute','design','marker','lengthNorm','minBreadth','tree','magQuality','viralFilter','rank', 'minPrevalence', 'minRelAbundance', 'minDepth', 'normalisation', 'groupField', 'groupA', 'groupB', 'alpha', 'topN', 'distance', 'permutations', 'filters', 'excluded'];

async function readInput(req: IncomingMessage, url: URL): Promise<AnalysisInput> {
  const ct = req.headers['content-type'] || '';
  const buf = await readBody(req);
  const measurement = (value: string) => {
    if (value !== 'true' && value !== 'false') throw new ApiError(400, 'relativeInput must be true or false.');
    return value === 'true';
  };
  let input: AnalysisInput = {};
  if (/multipart\/form-data/i.test(ct)) {
    const f = parseMultipart(buf, ct);
    input = { table: f.table?.value, tableName: f.table?.filename, taxonomy: f.taxonomy?.value, metadata: f.metadata?.value, relativeInput: f.relativeInput ? measurement(f.relativeInput.value) : false, example: f.example?.value === 'true' };
    const settings: Record<string, unknown> = {};
    if (f.settings?.value) { try { const value=JSON.parse(f.settings.value); if(!value || typeof value!=='object' || Array.isArray(value)) throw Error(); Object.assign(settings,value); } catch { throw new ApiError(400, 'settings must be JSON'); } }
    for (const k of SETTING_KEYS) if (f[k]) settings[k] = f[k].value;
    input.settings = settings;
  } else if (buf.length) {
    const text = buf.toString('utf8');
    if (/json/i.test(ct) || /^\s*\{/.test(text)) {
      let j: any;
      try { j = JSON.parse(text); } catch { throw new ApiError(400, 'Body is not valid JSON'); }
      if (!j || typeof j!=='object' || Array.isArray(j)) throw new ApiError(400,'Expected an analysis object.');
      if (j.settings!==undefined && (!j.settings || typeof j.settings!=='object' || Array.isArray(j.settings))) throw new ApiError(400,'Settings must be an object.');
      if (j.relativeInput!==undefined && typeof j.relativeInput!=='boolean') throw new ApiError(400,'relativeInput must be true or false.');
      // a raw BIOM 1.0 JSON body is also accepted as the table itself
      if (j.rows && j.columns && j.data) input = { table: text, tableName: 'table.biom' };
      else input = { table: j.table, relativeInput: j.relativeInput === true, tableName: j.tableName, taxonomy: j.taxonomy, metadata: j.metadata, example: !!j.example, settings: j.settings || {} };
    } else {
      input = { table: text, tableName: 'table.tsv' }; // raw TSV/CSV body
    }
  }
  // query-string settings override body settings
  input.settings = { ...(input.settings || {}) };
  for (const k of SETTING_KEYS) { const v = url.searchParams.get(k); if (v !== null) (input.settings as Record<string, unknown>)[k] = v; }
  const relative = url.searchParams.get('relativeInput');
  if (relative !== null) input.relativeInput = measurement(relative);
  if (url.searchParams.get('example') === 'true') input.example = true;
  return input;
}

// ---------- public-data relay ----------
const cache = new Map<string, { t: number; status: number; type: string; body: Buffer }>();
const TTL = 10 * 60 * 1000;
const RELAY_TIMEOUT_MS = 30_000;
const RELAY_MAX_BYTES = 100 * 1024 * 1024; // MGnify taxonomy tables can be tens of MB
const CACHE_MAX_BYTES = 5 * 1024 * 1024;   // only small responses are cached
const RELAY_HOSTS = new Set(['www.srascout.com', 'www.ebi.ac.uk']);
const MAX_SRASCOUT_PENDING = 20;
let srascoutChain: Promise<unknown> = Promise.resolve();
let srascoutLast = 0;
let srascoutPending = 0;

async function upstream(url: string, rateLimited: boolean) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < TTL) return hit;
  const run = async () => {
    const spaced = async () => {
      const wait = 5200 - (Date.now() - srascoutLast); // 5 s rule plus a margin
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      srascoutLast = Date.now();
    };
    const get = async () => {
      const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA }, redirect: 'error', signal: AbortSignal.timeout(RELAY_TIMEOUT_MS) });
      // redirects may only stay on the relayed hosts
      if (!RELAY_HOSTS.has(new URL(r.url).hostname)) throw new ApiError(502, 'Upstream redirected outside the allowed hosts.');
      return r;
    };
    if (rateLimited) await spaced();
    let r = await get();
    if (rateLimited && r.status === 429) { await spaced(); r = await get(); }
    const body = await readLimited(r, RELAY_MAX_BYTES);
    // never relay upstream HTML/script types on this origin: JSON stays JSON, everything else is plain text
    const type = /json/i.test(r.headers.get('content-type') || '') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8';
    const entry = { t: Date.now(), status: r.status, type, body };
    if (r.ok && body.length <= CACHE_MAX_BYTES) cache.set(url, entry);
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    return entry;
  };
  if (!rateLimited) return run();
  if (srascoutPending >= MAX_SRASCOUT_PENDING) throw new ApiError(429, 'The SRAscout relay is busy (one request per 5 s); try again shortly.');
  srascoutPending++;
  const p = srascoutChain.then(run).finally(() => { srascoutPending--; });
  srascoutChain = p.catch(() => undefined);
  return p;
}

async function relay(res: ServerResponse, url: string, rateLimited: boolean) {
  const r = await upstream(url, rateLimited);
  setSecurityHeaders(res);
  res.writeHead(r.status, { 'Content-Type': r.type, 'Access-Control-Allow-Origin': '*' });
  res.end(r.body);
}

const MGNIFY = 'https://www.ebi.ac.uk/metagenomics/api/v1';

async function mgnifyStudy(acc: string) {
  if (!/^[A-Za-z0-9_.-]{4,40}$/.test(acc)) throw new ApiError(400, 'Invalid accession');
  const s = await upstream(`${MGNIFY}/studies/${encodeURIComponent(acc)}`, false);
  if (s.status === 404) throw new ApiError(404, `${acc} is not in MGnify (not processed yet, or a different accession).`);
  if (s.status >= 400) throw new ApiError(502, `MGnify answered ${s.status}`);
  const study = JSON.parse(s.body.toString()).data;
  const d = await upstream(`${MGNIFY}/studies/${study.id}/downloads?page_size=100`, false);
  const downloads = (JSON.parse(d.body.toString()).data as any[])
    .filter((x) => x.attributes['group-type']?.startsWith('Taxonomic analysis') && /tsv/i.test(x.attributes['file-format']?.name || ''))
    .map((x) => ({ label: x.attributes.description?.label, pipeline: x.relationships?.pipeline?.data?.id, file: String(x.links.self).split('/').pop(), url: x.links.self }));
  return {
    accession: study.id, query: acc, name: study.attributes['study-name'], bioproject: study.attributes.bioproject, secondaryAccession: study.attributes['secondary-accession'],
    samples: study.attributes['samples-count'], biome: study.relationships?.biomes?.data?.[0]?.id ?? null,
    url: `https://www.ebi.ac.uk/metagenomics/studies/${study.id}`, taxonomicTables: downloads,
  };
}

// ---------- static files ----------
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

async function serveStatic(res: ServerResponse, pathname: string) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(STATIC_DIR, safe);
  if (file !== STATIC_DIR && !file.startsWith(STATIC_DIR + sep)) return send(res, 403, { error: 'Forbidden' });
  try {
    const st = await stat(file);
    if (st.isDirectory()) file = join(file, 'index.html');
  } catch {
    file = join(STATIC_DIR, 'index.html'); // SPA fallback
  }
  try {
    const root = await realpath(STATIC_DIR);
    file = await realpath(file);
    if (!file.startsWith(root + sep)) return send(res, 403, { error: 'Forbidden' });
    const body = await readFile(file);
    setSecurityHeaders(res, extname(file) === '.html' || extname(file) === '.svg');
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' });
    res.end(body);
  } catch {
    send(res, 404, 'MADAME web app not built. Run `npm run build` first (the API under /api/v1 works without it).', 'text/plain; charset=utf-8');
  }
}

// ---------- routes ----------
const ANALYSES: Record<string, (c: Context, url: URL) => unknown> = {
  summary: (c) => summary(c),
  composition: (c, url) => composition(c, url.searchParams.get('all') === 'true'),
  alpha: (c) => alpha(c),
  beta: (c) => beta(c),
  differential: (c) => differential(c),
  'heat-tree': (c) => heatTree(c),
  report: (c) => report(c),
};

const index = () => ({
  name: 'MADAME API', version: VERSION, docs: '/api/v1/openapi.json',
  privacy: 'Analysis endpoints are stateless: uploaded tables are analysed in memory and never stored. Only POST /share stores data, and only when a user explicitly creates a snapshot link.',
  endpoints: {
    'GET /api/v1/health': 'liveness',
    'GET /api/v1/example/{table|taxonomy|metadata}': 'files of the built-in simulated example',
    ...Object.fromEntries(Object.keys(ANALYSES).map((k) => [`POST /api/v1/${k}`, openapi.paths[`/${k}` as keyof typeof openapi.paths] && (openapi.paths[`/${k}` as keyof typeof openapi.paths] as any).post.summary])),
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
const limitAnalyses = rateLimiter(Number(process.env.MADAME_API_PER_MIN) || 120, 60_000, 'API requests');

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const method = req.method || 'GET';

  const ip = clientIp(req);
  if (method === 'OPTIONS') {
    setSecurityHeaders(res);
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400' });
    return res.end();
  }

  // same passthroughs the Vite dev server provides, so the built app works unchanged
  if (p.startsWith('/proxy/srascout/') && method === 'GET') return relay(res, 'https://www.srascout.com/api/' + p.slice('/proxy/srascout/'.length) + url.search, true);
  if (p.startsWith('/proxy/mgnify/') && method === 'GET') return relay(res, `${MGNIFY}/` + p.slice('/proxy/mgnify/'.length) + url.search, false);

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
      let body: unknown;
      try { body = JSON.parse((await readBody(req)).toString('utf8')); } catch { throw new ApiError(400, 'Body must be JSON.'); }
      const fn = { arena3d: sendArena3d, norma: sendNorma, itol: sendItol }[sendTo[1] as 'arena3d' | 'norma' | 'itol'];
      return send(res, 200, await fn(body));
    }
    if (route === '/r/status' && method === 'GET') return send(res, 200, await rStatus());
    if (route === '/r/jobs' && method === 'POST') { limitRJobs(ip); return send(res, 202, await createRJob(await readBody(req), ip)); }
    const rj = route.match(/^\/r\/jobs\/([A-Za-z0-9_-]{16})$/);
    if (rj && method === 'GET') return send(res, 200, getRJob(rj[1]));
    const sh = route.match(/^\/share(?:\/([^/]+))?$/);
    if (sh) {
      if (!sh[1] && method === 'POST') { limitShares(ip); return send(res, 201, await createShare(await readBody(req))); }
      if (sh[1] && method === 'GET') return send(res, 200, await getShare(sh[1]));
      if (sh[1] && method === 'DELETE') {
        // the delete token is accepted in the Authorization header only (URLs end up in logs)
        const auth = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
        return send(res, 200, await deleteShare(sh[1], auth ?? null));
      }
      throw new ApiError(405, `Method ${method} not allowed on ${p}`);
    }
    if (method === 'GET') {
      if (route === '/') return send(res, 200, index());
      if (route === '/health') return send(res, 200, { status: 'ok', version: VERSION, uptime: Math.round(process.uptime()) });
      if (route === '/openapi.json') return send(res, 200, openapi);
      const ex = route.match(/^\/example\/(table|taxonomy|metadata)$/);
      if (ex) return send(res, 200, exampleFiles()[ex[1] as 'table' | 'taxonomy' | 'metadata'], 'text/tab-separated-values; charset=utf-8');
      if (route === '/public/srascout/projects') return relay(res, 'https://www.srascout.com/api/v1/projects' + url.search, true);
      const mg = route.match(/^\/public\/mgnify\/([^/]+)$/);
      if (mg) return send(res, 200, await mgnifyStudy(decodeURIComponent(mg[1])));
      if (route.slice(1) in ANALYSES) throw new ApiError(405, `Use POST for ${route}`);
      throw new ApiError(404, `No such endpoint: GET ${p}. See /api/v1`);
    }
    if (method === 'POST') {
      limitAnalyses(ip);
      const name = route.slice(1);
      const fn = ANALYSES[name];
      if (!fn) throw new ApiError(404, `No such endpoint: POST ${p}. See /api/v1`);
      const input = await readInput(req, url);
      const t0 = performance.now();
      const ctx = buildContext(input);
      if (ctx.st.design?.enabled && ['alpha','beta','heat-tree'].includes(name))
        throw new ApiError(400, 'This endpoint only supports unadjusted tests. Use differential for design models.');
      const data = fn(ctx, url) as any;
      // Keep the TSV schema stable and expose a machine-readable warning for scripts.
      if (data.designChecks?.confounding || data.differential?.designChecks?.confounding) {
        res.setHeader('X-Madame-Design-Warning', 'potential-confounding');
        res.setHeader('Access-Control-Expose-Headers', 'X-Madame-Design-Warning');
      }
      if (url.searchParams.get('format') === 'tsv') {
        const tsv = toTsvTable(name, data);
        if (tsv === null) throw new ApiError(400, `${name} has no TSV form; use JSON.`);
        return send(res, 200, tsv, 'text/tab-separated-values; charset=utf-8');
      }
      res.setHeader('X-Compute-Ms', String(Math.round(performance.now() - t0)));
      return send(res, 200, data);
    }
    throw new ApiError(405, `Method ${method} not allowed`);
  }

  if (method !== 'GET' && method !== 'HEAD') throw new ApiError(405, `Method ${method} not allowed`);
  return serveStatic(res, p);
}

const server = createServer((req, res) => {
  handle(req, res).catch((e: unknown) => {
    const status = e instanceof ApiError ? e.status : 500;
    if (status === 500) console.error(e);
    if (status === 413) res.setHeader('Connection', 'close');
    // internal errors are logged, not echoed (messages can contain file paths)
    const message = status === 500 ? 'Internal server error.' : e instanceof Error ? e.message : String(e);
    if (e instanceof Error && e.name === 'TimeoutError') return void (!res.headersSent ? send(res, 504, { error: 'Upstream service timed out.', status: 504 }) : res.end());
    if (!res.headersSent) send(res, status, { error: message, status });
    else res.end();
  });
});

server.requestTimeout = 120_000;
server.headersTimeout = 30_000;
server.listen(PORT, HOST, () => {
  console.log(`MADAME API on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}/api/v1  (static app from ${STATIC_DIR}; listening on ${HOST})`);
  console.log(`Snapshot links stored in ${SHARE_DIR}, expiring after ${SHARE_DAYS} days`);
});
const sweep = () => sweepShares().then((n) => n && console.log(`Removed ${n} expired snapshot(s)`));
sweep();
setInterval(sweep, 3600_000).unref();
