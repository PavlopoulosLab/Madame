// Opt-in snapshot links: the parsed dataset + analysis state, stored as JSON on disk under an unguessable ID.
// Only the SHA-256 of the delete token is stored. Snapshots expire (MADAME_SHARE_DAYS, default 30).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ApiError } from './analysis';

export const SHARE_DIR = resolve(process.env.MADAME_SHARE_DIR || join(process.cwd(), 'server-data', 'shares'));
export const SHARE_DAYS = Math.max(1, Math.min(365, Number(process.env.MADAME_SHARE_DAYS) || 30));
export const SHARE_MAX_BYTES = Number(process.env.MADAME_SHARE_MAX_MB || 20) * 1024 * 1024;
export const SHARE_ENABLED = (process.env.MADAME_SHARE ?? 'on') !== 'off';
// storage caps across all snapshots: total size and number of files
const SHARE_TOTAL_BYTES = Number(process.env.MADAME_SHARE_TOTAL_MB || 1024) * 1024 * 1024;
const SHARE_MAX_FILES = Number(process.env.MADAME_SHARE_MAX_FILES) || 2000;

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

interface Stored { id: string; createdAt: string; expiresAt: string; deleteTokenSha256: string; bytes: number; payload: { dataset: unknown; state: unknown } }

function validId(id: string) {
  if (!ID_RE.test(id)) throw new ApiError(404, 'No such shared analysis.');
}

export async function createShare(body: Buffer) {
  if (!SHARE_ENABLED) throw new ApiError(503, 'Snapshot links are disabled on this server; use a settings link instead.');
  if (body.length > SHARE_MAX_BYTES) throw new ApiError(413, `Snapshot is ${(body.length / 1048576).toFixed(1)} MB; the limit is ${SHARE_MAX_BYTES / 1048576} MB. Use a settings link instead.`);
  let j: any;
  try { j = JSON.parse(body.toString('utf8')); } catch { throw new ApiError(400, 'Body must be JSON {dataset, state}.'); }
  const ds = j?.dataset;
  if (!ds || !Array.isArray(ds.samples) || !Array.isArray(ds.features) || !Array.isArray(ds.counts) || typeof ds.taxonomy !== 'object')
    throw new ApiError(422, 'dataset must have samples, features, counts and taxonomy.');
  if (!j.state || j.state.v !== 1) throw new ApiError(422, 'state must be a MADAME share state (v: 1).');
  await mkdir(SHARE_DIR, { recursive: true });
  const used = await storageUsed();
  if (used.files >= SHARE_MAX_FILES || used.bytes + body.length > SHARE_TOTAL_BYTES) throw new ApiError(507, 'Snapshot storage on this server is full; use a settings link instead, or try again after older snapshots expire.');
  const id = randomBytes(18).toString('base64url');
  const deleteToken = randomBytes(24).toString('base64url');
  const now = Date.now();
  const rec: Stored = {
    id, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + SHARE_DAYS * 86400000).toISOString(),
    deleteTokenSha256: sha256(deleteToken), bytes: body.length, payload: { dataset: ds, state: j.state },
  };
  await writeFile(file(id), JSON.stringify(rec), { flag: 'wx', mode: 0o600 });
  return { id, path: `/s/${id}`, url: `/#share=${id}`, expiresAt: rec.expiresAt, deleteToken, bytes: body.length, days: SHARE_DAYS };
}

async function load(id: string): Promise<Stored> {
  validId(id);
  let rec: Stored;
  try { rec = JSON.parse(await readFile(file(id), 'utf8')); } catch { throw new ApiError(404, 'No such shared analysis (it may have expired or been deleted).'); }
  if (Date.parse(rec.expiresAt) < Date.now()) {
    await rm(file(id), { force: true });
    throw new ApiError(410, 'This shared analysis has expired.');
  }
  return rec;
}

export async function getShare(id: string) {
  const rec = await load(id);
  return { id: rec.id, createdAt: rec.createdAt, expiresAt: rec.expiresAt, dataset: rec.payload.dataset, state: rec.payload.state };
}

export async function deleteShare(id: string, token: string | null) {
  const rec = await load(id);
  if (!token) throw new ApiError(401, 'Send the delete token as `Authorization: Bearer <token>` or `?token=`.');
  const a = Buffer.from(sha256(token), 'hex'), b = Buffer.from(rec.deleteTokenSha256, 'hex');
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new ApiError(403, 'Wrong delete token.');
  await rm(file(id), { force: true });
  return { deleted: true, id };
}

/** Remove expired snapshots (run at start-up and hourly). */
export async function sweepShares() {
  let removed = 0;
  try {
    for (const f of await readdir(SHARE_DIR)) {
      if (!f.endsWith('.json')) continue;
      try {
        const rec = JSON.parse(await readFile(join(SHARE_DIR, f), 'utf8')) as Stored;
        if (Date.parse(rec.expiresAt) < Date.now()) { await rm(join(SHARE_DIR, f), { force: true }); removed++; }
      } catch { /* skip unreadable */ }
    }
  } catch { /* directory does not exist yet */ }
  return removed;
}
