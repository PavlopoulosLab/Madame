// The built web app. Text files are compressed once per version of the file, and every file has an ETag, so a returning
// browser downloads only what changed.
import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { ApiError } from './analysis';
import { limitSending, setSecurityHeaders } from './security';

export const STATIC_DIR = resolve(process.env.MADAME_STATIC || join(process.cwd(), 'dist'));

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.json', '.txt', '.md']);
const MIN_COMPRESS = 1024;

const compressors = {
  // quality 5 takes about 1% of the time of the default (11) and gives a file about 15% larger
  br: (b: Buffer, quality = 5) => promisify(brotliCompress)(b, { params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: b.length } }),
  gzip: (b: Buffer) => promisify(gzip)(b),
};
type Encoding = keyof typeof compressors;

interface Cached { version: string; etag: Promise<string>; encoded: Partial<Record<Encoding | 'plain', Promise<Buffer>>> }
// promises, not results: simultaneous first requests share the work
const cache = new Map<string, Cached>();

function cached(file: string, version: string): Cached {
  const hit = cache.get(file);
  if (hit?.version === version) return hit;
  // weak, because the compressed and plain forms share it
  const etag = readFile(file).then((b) => `W/"${createHash('sha1').update(b).digest('base64url')}"`);
  const entry: Cached = { version, etag, encoded: {} };
  cache.set(file, entry);
  etag.catch(() => cache.delete(file));
  return entry;
}

function pickEncoding(header: string | undefined): Encoding | null {
  const accepted = new Set((header ?? '').toLowerCase().split(',')
    .map((part) => part.split(';').map((x) => x.trim()))
    .filter(([, ...params]) => params.every((x) => !x.startsWith('q=') || Number(x.slice(2)) > 0))
    .map(([name]) => name));
  return accepted.has('br') ? 'br' : accepted.has('gzip') ? 'gzip' : null;
}

const strip = (tag: string) => tag.trim().replace(/^W\//, '');
const matches = (header: string | undefined, etag: string) =>
  !!header && (header.trim() === '*' || header.split(',').some((t) => strip(t) === strip(etag)));

function notFound(res: ServerResponse, status: number, text: string) {
  setSecurityHeaders(res);
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

/** A file as it is sent. Every form is kept once and shared, so a waiting client holds no copy of its own (all files
 * together are about 9 MB). */
function form(entry: Cached, file: string, encoding: Encoding | null, quality?: number) {
  const key = encoding ?? 'plain';
  return (entry.encoded[key] ??= encoding ? readFile(file).then((b) => compressors[encoding](b, quality)) : readFile(file))
    .catch((e) => { delete entry.encoded[key]; throw e; }); // the next request tries again
}

/** Compresses the files the app starts with as soon as the server runs: the first visitor does not wait for it, and there is
 * time for the best compression, which makes them smaller for everybody. */
export async function warmUp() {
  const root = await realpath(STATIC_DIR), html = await readFile(join(root, 'index.html'), 'utf8');
  const first = [...html.matchAll(/(?:src|href)="\.\/([\w./-]+\.(?:js|css|svg))"/g)].map((m) => m[1]);
  for (const name of ['index.html', ...first, 'madame-dark.svg', 'madame-symbol.svg', 'madame-symbol-light.svg']) {
    const file = join(root, name), { size, mtimeMs } = await stat(file);
    if (size >= MIN_COMPRESS) await form(cached(file, `${size}-${mtimeMs}`), file, 'br', constants.BROTLI_MAX_QUALITY);
  }
}

export async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { throw new ApiError(400, 'The address is not valid.'); }
  if (/[/\\]\./.test(decoded)) return notFound(res, 404, 'File not found.'); // .DS_Store and the like, and any way up
  const wanted = join(STATIC_DIR, normalize(decoded).replace(/^(\.\.[/\\])+/, ''));
  if (wanted !== STATIC_DIR && !wanted.startsWith(STATIC_DIR + sep)) return notFound(res, 403, 'Forbidden');
  let file: string;
  try {
    file = await realpath((await stat(wanted)).isDirectory() ? join(wanted, 'index.html') : wanted);
  } catch {
    // Only app routes fall back to the home page. A missing script answered with HTML would leave an open tab broken
    // after an update, with an error that does not say why.
    if (decoded.startsWith('/assets/') || extname(decoded)) return notFound(res, 404, 'File not found. MADAME may have been updated: reload the page.');
    try { file = await realpath(join(STATIC_DIR, 'index.html')); }
    catch { return notFound(res, 404, 'MADAME web app not built. Run `npm run build` first (the API under /api/v1 works without it).'); }
  }
  const root = await realpath(STATIC_DIR);
  if (!file.startsWith(root + sep)) return notFound(res, 403, 'Forbidden');

  const ext = extname(file);
  const { size, mtimeMs } = await stat(file);
  const entry = cached(file, `${size}-${mtimeMs}`);
  const etag = await entry.etag;
  setSecurityHeaders(res, ext === '.html' || ext === '.svg');
  res.setHeader('ETag', etag);
  // only files under /assets carry a content hash in their name; the others are checked on every visit
  res.setHeader('Cache-Control', file.startsWith(join(root, 'assets') + sep) ? 'public, max-age=31536000, immutable' : 'no-cache');
  const compressible = COMPRESSIBLE.has(ext) && size >= MIN_COMPRESS;
  if (compressible) res.setHeader('Vary', 'Accept-Encoding');
  if (matches(req.headers['if-none-match'], etag)) { res.writeHead(304); return res.end(); }

  const encoding = compressible ? pickEncoding(req.headers['accept-encoding']) : null;
  const body = await form(entry, file, encoding);
  if (encoding) res.setHeader('Content-Encoding', encoding);
  limitSending(res);
  res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Content-Length': body.length });
  res.end(body);
}
