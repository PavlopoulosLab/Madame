// Security helpers for the MADAME server: response headers (CSP, nosniff, framing), a per-IP rate limiter,
// and a bounded body reader for upstream (relay) responses.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ApiError } from './analysis';

/**
 * Content Security Policy for the web app: scripts only from this origin (no inline script), network calls only to
 * this origin (SRAscout and MGnify go through the relay), no plugins, no framing. Inline styles stay allowed
 * because React and d3 set style attributes; images may be data:/blob: (figure export, QR codes).
 */
export const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
  "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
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

/** Client address (the socket address; X-Forwarded-For only when MADAME_TRUST_PROXY=1, i.e. behind your own proxy). */
export function clientIp(req: IncomingMessage): string {
  if (process.env.MADAME_TRUST_PROXY === '1') {
    const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xf) return xf;
  }
  return req.socket.remoteAddress || 'unknown';
}

/** Fixed-window rate limiter: at most `max` events per `windowMs` per key. */
export function rateLimiter(max: number, windowMs: number, what: string) {
  const hits = new Map<string, { start: number; n: number }>();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k); }, windowMs).unref();
  return (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || now - h.start > windowMs) { hits.set(key, { start: now, n: 1 }); return; }
    if (++h.n > max) throw new ApiError(429, `Too many ${what} from this address; try again in ${Math.ceil((h.start + windowMs - now) / 60000)} min.`);
  };
}

/** Read a fetch Response body up to `max` bytes (throws 502 when larger). */
export async function readLimited(r: Response, max: number): Promise<Buffer> {
  const len = Number(r.headers.get('content-length') || 0);
  if (len > max) throw new ApiError(502, `Upstream response too large (${(len / 1048576).toFixed(1)} MB).`);
  if (!r.body) return Buffer.alloc(0);
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); throw new ApiError(502, `Upstream response larger than ${max / 1048576} MB.`); }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
