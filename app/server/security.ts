// Security helpers for the MADAME server: response headers (CSP, nosniff, framing), the client address, a rate limiter
// per address, and a bounded body reader for upstream (relay) responses.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isIPv6 } from 'node:net';
import { BROWSER_HOSTS } from '../src/lib/io/sources';
import { ApiError } from './errors';

/**
 * Content Security Policy for the web app: scripts only from this origin (no inline script), network calls only to
 * this origin and to the listed places of the data sources (src/lib/io/sources.ts), no plugins, no framing. Inline styles stay allowed
 * because React and d3 set style attributes; images may be data:/blob: (figure export, QR codes).
 */
export const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self' data:", `connect-src 'self' ${BROWSER_HOSTS.join(' ')}`, "object-src 'none'", "base-uri 'self'", "form-action 'self'",
  "frame-ancestors 'none'", "worker-src 'self' blob:",
].join('; ');

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

export function setSecurityHeaders(res: ServerResponse, html = false) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  if (html) res.setHeader('Content-Security-Policy', CSP);
}

/** For addresses that serve the pages of MADAME only. Browsers say where a request comes from; where they do not (an address
 * without https, an old version) the origin has to be the address of this server. A program that says nothing is held back by
 * the limits. */
export function ownPagesOnly(req: IncomingMessage) {
  const site = req.headers['sec-fetch-site'], origin = req.headers.origin;
  const foreign = site ? site !== 'same-origin' && site !== 'none' : !!origin && origin.replace(/^https?:\/\//, '') !== req.headers.host;
  if (foreign) throw new ApiError(403, 'This address serves the pages of MADAME only. Ask for public data at their source: see the page "Data sources & licences".');
}

// how many of your own proxies stand in front of the server (0 = none)
const PROXIES = Math.max(0, Math.floor(Number(process.env.MADAME_TRUST_PROXY)) || 0);

/** The address that limits count by. IPv6 visitors get a whole /64 network, so its addresses count as one. */
export function addressKey(address: string): string {
  // "[2001:db8::1]:443" and "192.0.2.1:443" are forms that some proxies write
  const ip = address.trim().replace(/^\[(.*)\](:\d+)?$/, '$1').replace(/^([\d.]+):\d+$/, '$1').replace(/%.*$/, '');
  if (!isIPv6(ip)) return ip;
  // the URL parser writes every IPv6 address in one way: hexadecimal groups with at most one "::"
  const [head, tail = []] = new URL(`http://[${ip}]`).hostname.slice(1, -1).split('::').map((x) => x.split(':').filter(Boolean));
  const groups = [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail];
  // ::ffff:a.b.c.d is an IPv4 visitor on an IPv6 socket
  if (groups.slice(0, 6).join(':') === '0:0:0:0:0:ffff') return groups.slice(6).flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 255]).join('.');
  return groups.slice(0, 4).join(':') + '::/64';
}

/** Client address. Behind your own proxies (MADAME_TRUST_PROXY = how many) it is taken from the right-hand end of
 * X-Forwarded-For: each proxy adds the address it saw there, and anything further left can be invented by the visitor. */
export function clientIp(req: IncomingMessage): string {
  const seen = PROXIES ? String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean) : [];
  return addressKey(seen.at(-PROXIES) ?? seen[0] ?? req.socket.remoteAddress ?? 'unknown');
}

/** Fixed-window rate limiter: at most `max` (events, or any other amount) per `windowMs` per key. */
export function rateLimiter(max: number, windowMs: number, what: string) {
  const hits = new Map<string, { start: number; n: number }>();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k); }, windowMs).unref();
  return (key: string, amount = 1) => {
    const now = Date.now();
    let h = hits.get(key);
    if (!h || now - h.start > windowMs) hits.set(key, h = { start: now, n: 0 });
    if (h.n + amount > max) {
      const minutes = Math.ceil((h.start + windowMs - now) / 60000);
      throw new ApiError(429, `Too many ${what} from this address; try again in ${minutes > 120 ? `${Math.ceil(minutes / 60)} hours` : `${minutes} min`}.`, { 'Retry-After': String(Math.max(1, Math.ceil((h.start + windowMs - now) / 1000))) });
    }
    h.n += amount;
  };
}

const STALL_MS = 30_000; // a client that takes nothing is cut off after one or two of these
const SEND_MAX_MS = 600_000; // and so is one that needs longer than this for the whole answer

/** Cuts off a client that does not take its answer, so that it cannot hold memory and a connection. */
export function limitSending(res: ServerResponse) {
  res.setTimeout(STALL_MS, () => res.destroy());
  const timer = setTimeout(() => res.destroy(), SEND_MAX_MS);
  res.once('close', () => clearTimeout(timer));
}

/** The body of a fetch Response, piece by piece; fails with 502 after `max` bytes. */
export async function* limited(r: Response, max: number): AsyncGenerator<Uint8Array> {
  const tooLarge = () => new ApiError(502, `Upstream response larger than ${max / 1048576} MB.`);
  if (Number(r.headers.get('content-length') || 0) > max) { await r.body?.cancel(); throw tooLarge(); }
  let size = 0;
  for await (const chunk of (r.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > max) throw tooLarge();
    yield chunk;
  }
}

/** Read a whole fetch Response body of at most `max` bytes. */
export async function readLimited(r: Response, max: number): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of limited(r, max)) chunks.push(chunk);
  return Buffer.concat(chunks);
}
