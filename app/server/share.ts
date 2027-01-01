// Opt-in snapshot links: the parsed dataset + analysis state, stored as JSON on disk under an unguessable ID.
// Only for data of the user: what was retrieved from a repository or a published study is refused, so that MADAME neither
// stores nor passes on data of others. Only the SHA-256 of the delete token is stored. Snapshots expire (MADAME_SHARE_DAYS, default 30).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { chmod, mkdir, open, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ApiError } from './analysis';
import { parseJson, storeInTurn } from './limits';
import { rateLimiter } from './security';

export const SHARE_DIR = resolve(process.env.MADAME_SHARE_DIR || join(process.cwd(), 'server-data', 'shares'));
export const SHARE_DAYS = Math.max(1, Math.min(365, Number(process.env.MADAME_SHARE_DAYS) || 30));
export const SHARE_MAX_BYTES = (Number(process.env.MADAME_SHARE_MAX_MB) || 20) * 1024 * 1024;
export const SHARE_ENABLED = (process.env.MADAME_SHARE ?? 'on') !== 'off';
// storage caps across all snapshots: total size and number of files
const SHARE_TOTAL_BYTES = (Number(process.env.MADAME_SHARE_TOTAL_MB) || 1024) * 1024 * 1024;
const SHARE_MAX_FILES = Number(process.env.MADAME_SHARE_MAX_FILES) || 2000;

// what one address may store per day, so that nobody fills the storage alone
const limitStored = rateLimiter(Math.max(Number(process.env.MADAME_SHARE_MB_PER_DAY) || 200, SHARE_MAX_BYTES / 1048576), 86400_000, 'megabytes of snapshots');

// and how many: with 50 a day for 30 days one address stays below MADAME_SHARE_MAX_FILES
const limitCount = rateLimiter(Number(process.env.MADAME_SHARE_PER_DAY) || 50, 86400_000, 'snapshot links');

async function storageUsed(): Promise<{ files: number; bytes: number }> {
  let names: string[] = [];
  try { names = (await readdir(SHARE_DIR)).filter((n) => n.endsWith('.json')); } catch { return { files: 0, bytes: 0 }; }
  let bytes = 0;
  for (const n of names) { try { bytes += (await stat(join(SHARE_DIR, n))).size; } catch { /* removed meanwhile */ } }
  return { files: names.length, bytes };
}

const ID_RE = /^[A-Za-z0-9_-]{24}$/; // 18 random bytes = 144 bits
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const file = (id: string) => join(SHARE_DIR, `${id}.json`);
export const shareTooBig = () => new ApiError(413, `The snapshot is larger than ${SHARE_MAX_BYTES / 1048576} MB, the limit of this server. Use a settings link instead.`);

// A stored file is {header fields…,"payload":{"dataset":…,"state":…}}. The header is short and comes first, so a snapshot
// is opened, deleted or expired without reading its data into memory.
interface Header { id: string; createdAt: string; expiresAt: string; deleteTokenSha256: string; bytes: number }
const HEADER_MAX = 512; // about 250 bytes are used
const PAYLOAD = ',"payload":{';

async function readHeader(path: string): Promise<{ header: Header; dataStart: number; size: number }> {
  const f = await open(path);
  try {
    const { buffer, bytesRead } = await f.read(Buffer.alloc(HEADER_MAX), 0, HEADER_MAX, 0);
    const text = buffer.toString('latin1', 0, bytesRead);
    const at = text.indexOf(PAYLOAD);
    if (at < 0) throw Error(`${path} is not a snapshot`);
    return { header: JSON.parse(text.slice(0, at) + '}'), dataStart: at + PAYLOAD.length, size: (await f.stat()).size };
  } finally { await f.close(); }
}

const RETRIEVED = ['mgnify', 'curated', 'public'];
/** Whether a dataset, as its own record or the state beside it says, was retrieved and is not the user's own. */
const isRetrieved = (ds: any, state: any) => !!ds.provenance || RETRIEVED.includes(ds.ref?.kind) || RETRIEVED.includes(state.dataset?.kind);

/** In turn also because simultaneous uploads must not pass the storage check together. */
export const createShare = (body: Buffer, ip: string) => storeInTurn(() => store(body, ip));

async function store(body: Buffer, ip: string) {
  if (!SHARE_ENABLED) throw new ApiError(503, 'Snapshot links are disabled on this server; use a settings link instead.');
  const j = parseJson(body, 'Body must be JSON {dataset, state}.');
  const ds = j?.dataset;
  if (!ds || !Array.isArray(ds.samples) || !Array.isArray(ds.features) || !Array.isArray(ds.counts) || typeof ds.taxonomy !== 'object')
    throw new ApiError(422, 'dataset must have samples, features, counts and taxonomy.');
  if (!j.state || j.state.v !== 1) throw new ApiError(422, 'state must be a MADAME share state (v: 1).');
  if (isRetrieved(ds, j.state)) throw new ApiError(422, 'These data come from a public repository or a published study. MADAME does not store or pass on such data. Share a settings link, which loads them again from their source, or a session file.');
  // checked again as it will be stored: 1e20 is written back as 100000000000000000000
  const payload = Buffer.from(JSON.stringify({ dataset: ds, state: j.state }));
  if (payload.length > SHARE_MAX_BYTES) throw shareTooBig();

  const id = randomBytes(18).toString('base64url');
  const deleteToken = randomBytes(24).toString('base64url');
  const now = Date.now();
  const header: Header = {
    id, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + SHARE_DAYS * 86400000).toISOString(),
    deleteTokenSha256: sha256(deleteToken), bytes: payload.length,
  };
  const parts = [Buffer.from(JSON.stringify(header).slice(0, -1) + ',"payload":'), payload, Buffer.from('}')];
  const size = parts.reduce((n, p) => n + p.length, 0);
  await mkdir(SHARE_DIR, { recursive: true, mode: 0o700 }); // the file names are the secret part of the links
  const used = await storageUsed();
  if (used.files >= SHARE_MAX_FILES || used.bytes + size > SHARE_TOTAL_BYTES) throw new ApiError(507, 'Snapshot storage on this server is full; use a settings link instead, or try again after older snapshots expire.');
  limitCount(ip);
  limitStored(ip, payload.length / 1048576);
  try { await writeFile(file(id), parts, { flag: 'wx', mode: 0o600 }); }
  catch (e) { await rm(file(id), { force: true }); throw e; } // no half-written file stays (disk full)
  return { id, path: `/s/${id}`, url: `/#share=${id}`, expiresAt: header.expiresAt, deleteToken, bytes: payload.length, days: SHARE_DAYS };
}

async function find(id: string) {
  if (!ID_RE.test(id)) throw new ApiError(404, 'No such shared analysis.');
  let found: Awaited<ReturnType<typeof readHeader>>;
  try { found = await readHeader(file(id)); } catch { throw new ApiError(404, 'No such shared analysis (it may have expired or been deleted).'); }
  if (Date.parse(found.header.expiresAt) < Date.now()) {
    await rm(file(id), { force: true });
    throw new ApiError(410, 'This shared analysis has expired.');
  }
  return found;
}

/** The JSON answer {id, createdAt, expiresAt, dataset, state} as bytes: a short start, then the stored data unchanged. */
export async function getShare(id: string): Promise<{ length: number; bytes: AsyncIterable<Uint8Array> }> {
  const { header: { createdAt, expiresAt }, dataStart, size } = await find(id);
  const start = Buffer.from(JSON.stringify({ id, createdAt, expiresAt }).slice(0, -1) + ',');
  async function* bytes() {
    yield start;
    yield* createReadStream(file(id), { start: dataStart, end: size - 2 }); // without the brace that closes the file
  }
  return { length: start.length + size - 1 - dataStart, bytes: bytes() };
}

export async function deleteShare(id: string, token: string | null) {
  const { header } = await find(id);
  if (!token) throw new ApiError(401, 'Send the delete token as `Authorization: Bearer <token>`.');
  const a = Buffer.from(sha256(token), 'hex'), b = Buffer.from(header.deleteTokenSha256, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ApiError(403, 'Wrong delete token.');
  await rm(file(id), { force: true });
  return { deleted: true, id };
}

/** Closes a folder of an earlier version, or one made by an installer, to other users of this machine. */
export const closeShareFolder = () => chmod(SHARE_DIR, 0o700).catch((e: NodeJS.ErrnoException) => { if (e.code !== 'ENOENT') console.error('Other users of this machine may be able to list the snapshot folder.', e); });

/** Remove expired snapshots (run at start-up and hourly). */
export async function sweepShares() {
  let removed = 0;
  try {
    for (const f of await readdir(SHARE_DIR)) {
      if (!f.endsWith('.json')) continue;
      try {
        const { header } = await readHeader(join(SHARE_DIR, f));
        if (Date.parse(header.expiresAt) < Date.now()) { await rm(join(SHARE_DIR, f), { force: true }); removed++; }
      } catch { /* skip unreadable */ }
    }
  } catch { /* directory does not exist yet */ }
  return removed;
}
