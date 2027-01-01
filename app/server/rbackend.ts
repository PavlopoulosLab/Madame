// Optional R backend: runs reference R packages (ANCOM-BC2, MaAsLin 3, LinDA with random effects, ALDEx2) as jobs.
// Opt-in from the UI (data leave the browser for this server). Disable with MADAME_R=off.
// Security: no user-supplied text reaches R as code. Fields, levels, samples and features are replaced by safe
// tokens (V1.., L1.., S1.., F1..) and a fixed script builds formulas from those tokens only.
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fieldType } from '../src/lib/stats/lm';
import { isMissing, notRecorded } from '../src/lib/core/missing';
import { ApiError } from './analysis';
import { toJson } from './compute';
import { parseJson, storeInTurn } from './limits';
import { openapi } from './openapi';

const ENABLED = (process.env.MADAME_R ?? 'on') !== 'off';
const RSCRIPT = process.env.MADAME_RSCRIPT || 'Rscript';
const SCRIPT = resolve(process.env.MADAME_R_SCRIPT || join(process.cwd(), 'server', 'r', 'run_methods.R'));
const LIBS = process.env.MADAME_R_LIBS ?? (existsSync(resolve(process.cwd(), '..', 'validation', 'Rlib')) ? resolve(process.cwd(), '..', 'validation', 'Rlib') : '');
const TIMEOUT_MS = (Number(process.env.MADAME_R_TIMEOUT_S) || 900) * 1000;
const KEEP_MS = 60 * 60 * 1000;
const KEEP_BYTES = 200 * 1024 * 1024; // the answers of all finished jobs together
const R_MEMORY_MB = Number(process.env.MADAME_R_MEMORY_MB) || 4096; // for the data of one job in R
const MAX_CELLS = 2_000_000;
// bounded queue: at most MAX_QUEUE waiting jobs in total, and PER_IP queued or running jobs per address
const MAX_QUEUE = Number(process.env.MADAME_R_MAX_QUEUE) || 10;
const PER_IP = Number(process.env.MADAME_R_PER_IP) || 2;

// one folder per port, so that two servers on one machine do not clear each other's jobs
const JOB_DIR = join(tmpdir(), `madame-r-${Number(process.env.PORT) || 8787}`);
let jobFolderReady = false;

/** Start-up: remove job files left by an earlier run (no job survives a restart) and make a folder only this user can
 * read. Recreating it also corrects the permissions, and fails if the name belongs to another user. */
export async function prepareJobFolder() {
  if (!ENABLED) return;
  await rm(JOB_DIR, { recursive: true, force: true });
  await mkdir(JOB_DIR, { mode: 0o700 });
  jobFolderReady = true;
}

export const R_METHODS = [
  { id: 'ancombc2', name: 'ANCOM-BC2', pkg: 'ANCOMBC', note: 'bias-corrected log fold changes; sensitivity analysis for pseudo-counts (passed_ss); random intercept for the block' },
  { id: 'maaslin3', name: 'MaAsLin 3 (abundance)', pkg: 'maaslin3', note: 'TSS + log, linear mixed model; prevalence results returned too' },
  { id: 'maaslin3_prev', name: 'MaAsLin 3 (prevalence)', pkg: 'maaslin3', note: 'logistic model of presence (log-odds); produced by the MaAsLin 3 run' },
  { id: 'linda', name: 'LinDA (R, mixed model)', pkg: 'MicrobiomeStat', note: 'MicrobiomeStat::linda with (1 | block) when a block is set' },
  { id: 'aldex2', name: 'ALDEx2 (R, aldex.glm)', pkg: 'ALDEx2', note: '128 Monte-Carlo instances; block as a fixed effect (ALDEx2 has no random effects)' },
] as const;
type MethodId = (typeof R_METHODS)[number]['id'];

let statusCache: { at: number; value: unknown } | null = null;
let statusInFlight: Promise<unknown> | null = null;

/** Run Rscript -e code asynchronously (never blocks the event loop), with a timeout. */
function runR(code: string, timeoutMs: number): Promise<{ status: number | null; stdout: string; stderr: string; error?: Error }> {
  return new Promise((done) => {
    let stdout = '', stderr = '';
    let child: ReturnType<typeof spawn>;
    try { child = spawn(RSCRIPT, ['-e', code], { env: { ...process.env, MADAME_R_LIBS: LIBS } }); } catch (e) { return done({ status: null, stdout, stderr, error: e as Error }); }
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout!.on('data', (d: Buffer) => { if (stdout.length < 100_000) stdout += d.toString(); });
    child.stderr!.on('data', (d: Buffer) => { if (stderr.length < 100_000) stderr += d.toString(); });
    child.on('error', (e) => { clearTimeout(timer); done({ status: null, stdout, stderr, error: e }); });
    child.on('close', (status) => { clearTimeout(timer); done({ status, stdout, stderr }); });
  });
}

export async function rStatus(): Promise<unknown> {
  if (!ENABLED) return { available: false, reason: 'disabled on this server (MADAME_R=off)', methods: [] };
  if (statusCache && Date.now() - statusCache.at < 10 * 60 * 1000) return { ...(statusCache.value as object), queue: queue.length, running: running ? 1 : 0 };
  statusInFlight ??= checkR().finally(() => { statusInFlight = null; });
  return statusInFlight;
}

async function checkR(): Promise<unknown> {
  const code = `l <- Sys.getenv("MADAME_R_LIBS"); if (nzchar(l)) .libPaths(c(strsplit(l, .Platform$path.sep)[[1]], .libPaths())); cat(R.version.string, "\\n"); for (p in c(${R_METHODS.map((m) => `"${m.pkg}"`).join(',')}, "jsonlite", "phyloseq")) cat(p, tryCatch(as.character(packageVersion(p)), error = function(e) "-"), "\\n")`;
  const r = await runR(code, 60000);
  if (r.error || r.status !== 0) {
    const value = { available: false, reason: r.error ? `Rscript not found (${RSCRIPT})` : (r.stderr || '').slice(0, 300), methods: [] };
    statusCache = { at: Date.now(), value };
    return value;
  }
  const lines = r.stdout.trim().split('\n');
  const versions = Object.fromEntries(lines.slice(1).map((l) => l.trim().split(/\s+/)).map(([p, v]) => [p, v === '-' ? null : v]));
  const value = {
    available: !!versions.jsonlite, R: lines[0], jsonlite: versions.jsonlite,
    methods: R_METHODS.map((m) => ({ ...m, version: versions[m.pkg] ?? null, available: !!versions[m.pkg] && (m.id !== 'ancombc2' || !!versions.phyloseq) })),
    queue: queue.length, running: running ? 1 : 0,
  };
  statusCache = { at: Date.now(), value };
  return value;
}

interface Job {
  id: string; status: 'queued' | 'running' | 'done' | 'error'; created: number; started?: number; finished?: number;
  methods: MethodId[]; log: string[]; dir: string; features: string[]; error?: string; ip?: string;
  results?: Record<string, { effect: number | null; se: number | null; p: number | null; q: number | null; extra: string }[]>;
  failed?: Record<string, string>;
  answer?: Buffer; // of a finished job: written once and shared by everybody who asks for it
}
const jobs = new Map<string, Job>();
const queue: Job[] = [];
let running: Job | null = null;
let rProcess: ReturnType<typeof spawn> | undefined; // R, while it runs

/** When the server stops: R would go on without it, and the table would stay on disk. */
export function stopRJobs() {
  rProcess?.kill('SIGKILL');
  if (jobFolderReady) try { rmSync(JOB_DIR, { recursive: true, force: true, maxRetries: 5 }); } catch (e) { console.error(`${JOB_DIR} could not be removed.`, e); }
}

export interface RJobInput {
  taxa: string[]; samples: string[]; counts: number[][]; // taxa × samples
  metadata: Record<string, Record<string, string>>;
  main: string; mainType: 'categorical' | 'numeric'; reference?: string; contrast?: string;
  covariates?: string[]; block?: string; alpha?: number; methods: string[];
  /** false: the effect of a number is per unit, not per standard deviation */
  standardise?: boolean;
}

const NAMES = Object.keys(openapi.components.schemas.RJobRequest.properties!);

// jobs still being checked and written, per address: they already hold their place in the limits
const submitting: string[] = [];

export async function createRJob(body: Buffer, ip = 'unknown'): Promise<{ id: string; status: string; position: number }> {
  if (!ENABLED) throw new ApiError(503, 'The R backend is disabled on this server.');
  if (!jobFolderReady) throw new ApiError(503, 'The R backend is not ready on this server.');
  if (queue.length + submitting.length >= MAX_QUEUE) throw new ApiError(429, `The R queue is full (${queue.length + submitting.length} jobs waiting); try again later.`);
  if ([...queue.map((j) => j.ip), running?.ip, ...submitting].filter((x) => x === ip).length >= PER_IP) throw new ApiError(429, `At most ${PER_IP} R jobs per user can be queued or running at once.`);
  submitting.push(ip);
  try {
    const st = await rStatus() as RStatus;
    if (!st.available) throw new ApiError(503, `R backend unavailable: ${st.reason ?? 'R or jsonlite missing'}`);
    return await storeInTurn(() => submitRJob(body, ip, st));
  } finally { submitting.splice(submitting.indexOf(ip), 1); }
}

interface RStatus { available: boolean; reason?: string; methods: { id: string; available: boolean }[] }

async function submitRJob(body: Buffer, ip: string, st: RStatus): Promise<{ id: string; status: string; position: number }> {
  const inp: RJobInput = parseJson(body, 'Body must be JSON.');
  if (!inp || typeof inp !== 'object') throw new ApiError(400, 'Body must be a JSON object.');
  for (const k of Object.keys(inp)) if (!NAMES.includes(k)) throw new ApiError(400, `There is no "${k}" in an R job. Allowed: ${NAMES.join(', ')}.`);
  const { taxa, samples, counts, metadata } = inp;
  if (!Array.isArray(taxa) || !Array.isArray(samples) || !Array.isArray(counts) || counts.length !== taxa.length) throw new ApiError(400, 'taxa, samples and counts (taxa × samples) are required.');
  if (taxa.length * samples.length > MAX_CELLS) throw new ApiError(413, `Table too large for the R backend (${taxa.length} × ${samples.length}).`);
  const named = (x: unknown) => typeof x === 'string' || typeof x === 'number'; // JSON clients may send numbers as numbers
  if (![...taxa, ...samples].every(named)) throw new ApiError(400, 'taxa and samples must be lists of names.');
  if (new Set(samples).size !== samples.length) throw new ApiError(400, 'Sample names must be distinct.');
  if (inp.covariates != null && !Array.isArray(inp.covariates)) throw new ApiError(400, 'covariates must be a list of variables.');
  if (samples.length < 4) throw new ApiError(422, 'At least 4 samples are needed.');
  if (counts.some((r) => !Array.isArray(r) || r.length !== samples.length || r.some((v) => !(Number.isFinite(v) && v >= 0)))) throw new ApiError(400, 'counts must be non-negative numbers, one row per taxon, one column per sample.');
  // R gets whole numbers: rounding would turn proportions into zeros
  if (counts.some((r) => r.some((v) => !Number.isInteger(v)))) throw new ApiError(400, 'counts must be read counts, thus whole numbers. The R methods cannot use proportions; round estimated counts first.');
  if (inp.mainType !== 'categorical' && inp.mainType !== 'numeric') throw new ApiError(400, 'mainType must be categorical or numeric.');
  if (inp.alpha != null && !(typeof inp.alpha === 'number' && inp.alpha > 0 && inp.alpha < 1)) throw new ApiError(400, 'alpha must be between 0 and 1.');
  if (inp.standardise !== undefined && typeof inp.standardise !== 'boolean') throw new ApiError(400, 'standardise must be true or false.');
  if (!Array.isArray(inp.methods)) throw new ApiError(400, 'methods must be a list.');
  const methods = [...new Set(inp.methods)] as MethodId[];
  if (!methods.length || methods.some((m) => !R_METHODS.some((x) => x.id === m))) throw new ApiError(400, `methods must be a list with one or more of ${R_METHODS.map((m) => m.id).join(', ')}`);
  const unavailable = methods.filter((m) => !st.methods.find((x) => x.id === m)?.available);
  if (unavailable.length) throw new ApiError(503, `Not installed on this server: ${unavailable.join(', ')}`);
  const vars = [inp.main, ...(inp.covariates ?? []), ...(inp.block ? [inp.block] : [])];
  if (vars.length > 100 || !vars.every((v) => typeof v === 'string')) throw new ApiError(400, 'main, covariates and block must be names of variables, 100 at most.');
  if (new Set(vars).size !== vars.length) throw new ApiError(400, 'main, covariates and block must be different variables.');
  const own = (o: unknown, k: string): unknown => (o && typeof o === 'object' && Object.hasOwn(o, k) ? (o as Record<string, unknown>)[k] : undefined); // a sample may be called "constructor"
  const text = (x: unknown) => (named(x) || typeof x === 'boolean' ? String(x) : '');
  const value = (s: string, v: string) => text(own(own(metadata, s), v));
  const reference = text(inp.reference), contrast = text(inp.contrast);
  // the words for "no value" that the app knows; "none" is a group, but no number and no subject
  for (const v of vars) {
    const missing = v === inp.block || fieldType(samples.map((s) => value(s, v))) === 'numeric' ? notRecorded : isMissing, without = samples.find((s) => missing(value(s, v)));
    if (without !== undefined) throw new ApiError(422, `Sample ${without} has no value for ${v}; subset samples with complete metadata first.`);
  }
  // ---- safe tokens ----
  const vTok = new Map(vars.map((v, i) => [v, `V${i + 1}`]));
  const levelTok = new Map<string, Map<string, string>>();
  const isNumber = (x: string) => x.trim() !== '' && Number.isFinite(Number(x));
  const isNum = (v: string) => samples.every((s) => isNumber(value(s, v)));
  if (inp.mainType === 'numeric') {
    const word = samples.find((s) => !isNumber(value(s, inp.main)));
    if (word !== undefined) throw new ApiError(400, `${inp.main} must be a number in every sample when mainType is numeric: sample ${word} has "${value(word, inp.main)}".`);
  }
  for (const v of vars) {
    const numeric = v === inp.main ? inp.mainType === 'numeric' : v !== inp.block && isNum(v);
    if (!numeric) levelTok.set(v, new Map([...new Set(samples.map((s) => value(s, v)))].sort().map((l, i) => [l, `L${i + 1}`])));
  }
  if (inp.mainType === 'categorical') {
    const lt = levelTok.get(inp.main)!;
    if (!lt.has(reference) || !lt.has(contrast) || reference === contrast) throw new ApiError(400, 'reference and contrast must be two different levels of main present in the samples.');
  }
  const id = randomBytes(12).toString('base64url');
  const dir = join(JOB_DIR, id);
  await mkdir(dir, { mode: 0o700 });
  try {
    const sTok = samples.map((_, j) => `S${j + 1}`), fTok = taxa.map((_, i) => `F${i + 1}`);
    await writeFile(join(dir, 'counts.tsv'), [['feature', ...sTok].join('\t'), ...counts.map((r, i) => [fTok[i], ...r.map((v) => Math.round(v))].join('\t'))].join('\n'), { mode: 0o600 });
    await writeFile(join(dir, 'meta.tsv'), [['sample', ...vars.map((v) => vTok.get(v))].join('\t'), ...samples.map((s, j) => [sTok[j], ...vars.map((v) => (levelTok.has(v) ? levelTok.get(v)!.get(value(s, v)) : String(Number(value(s, v)))))].join('\t'))].join('\n'), { mode: 0o600 });
    const lt = levelTok.get(inp.main);
    const spec = {
      methods: methods.includes('maaslin3_prev') && !methods.includes('maaslin3') ? [...methods.filter((m) => m !== 'maaslin3_prev'), 'maaslin3'] : methods.filter((m) => m !== 'maaslin3_prev'),
      main: vTok.get(inp.main), main_type: inp.mainType, reference: lt?.get(reference) ?? null, contrast: lt?.get(contrast) ?? null,
      covariates: (inp.covariates ?? []).map((c) => vTok.get(c)), block: inp.block ? vTok.get(inp.block) : null, alpha: Number(inp.alpha) || 0.05, standardise: inp.standardise !== false,
    };
    await writeFile(join(dir, 'spec.json'), JSON.stringify(spec), { mode: 0o600 });
  } catch (e) { await rm(dir, { recursive: true, force: true }); throw e; } // nothing of a refused job stays on disk
  const job: Job = { id, status: 'queued', created: Date.now(), methods, log: [], dir, features: taxa, ip };
  jobs.set(id, job);
  queue.push(job);
  pump();
  return { id, status: job.status, position: queue.indexOf(job) + (running ? 1 : 0) };
}

function pump() {
  if (running || !queue.length) return;
  const job = queue.shift()!;
  running = job;
  job.status = 'running'; job.started = Date.now();
  let ended = false, stopped = '';
  const finish = async (failure: string | null, code: number | null = null) => {
    if (ended) return; // 'error' and 'close' can both arrive
    ended = true;
    clearTimeout(timer);
    try {
      if (failure) throw Error(failure);
      await readResults(job, code, stopped);
    } catch (e) { job.status = 'error'; job.error = (e as Error).message; }
    job.finished = Date.now();
    keepAnswer(job);
    await rm(job.dir, { recursive: true, force: true }).catch(() => undefined);
    running = null; rProcess = undefined;
    pump();
  };
  const notStarted = (e: Error) => {
    console.error(e);
    statusCache = null; // R may have been removed or updated: check again before the next job
    void finish('R could not be started on this server.');
  };
  let child: ReturnType<typeof spawn> | undefined;
  const timer = setTimeout(() => { stopped = `Stopped after ${TIMEOUT_MS / 1000} s, the time limit of this server.`; job.log.push(stopped); child?.kill('SIGKILL'); }, TIMEOUT_MS);
  try { child = spawn(RSCRIPT, ['--vanilla', SCRIPT, job.dir], { env: { ...process.env, MADAME_R_LIBS: LIBS, R_MAX_VSIZE: `${R_MEMORY_MB}Mb` } }); }
  catch (e) { return notStarted(e as Error); }
  rProcess = child;
  const onData = (d: Buffer) => { for (const l of d.toString().split('\n')) if (l.trim()) job.log.push(l.trim().slice(0, 300)); if (job.log.length > 200) job.log.splice(0, job.log.length - 200); };
  child.on('error', notStarted);
  child.on('close', (code) => void finish(null, code));
  // the streams are missing when the process could not be created
  child.stdout?.on('data', onData);
  child.stderr?.on('data', onData);
}

async function readResults(job: Job, code: number | null, stopped: string) {
  job.results = {}; job.failed = {};
  for (const m of job.methods) {
    const f = join(job.dir, 'results', `${m}.tsv`);
    if (!existsSync(f)) { job.failed[m] = job.log.filter((l) => l.startsWith(`ERROR ${m === 'maaslin3_prev' ? 'maaslin3' : m}`)).join(' ').replace(/^ERROR \S+ /, '') || stopped || 'no result'; continue; }
    const rows = (await readFile(f, 'utf8')).trim().split('\n').slice(1).map((l) => l.split('\t'));
    const byF = new Map(rows.map((r) => [r[0], r]));
    const num = (v?: string) => (v === undefined || v === 'NA' || v === '' ? null : Number(v));
    job.results[m] = job.features.map((_, i) => { const r = byF.get(`F${i + 1}`); return { effect: num(r?.[1]), se: num(r?.[2]), p: num(r?.[3]), q: num(r?.[4]), extra: r?.[5] ?? '' }; });
  }
  job.status = Object.keys(job.results).length ? 'done' : 'error';
  if (job.status === 'error') job.error = stopped || (code === 0 ? 'No method produced results.' : code === null ? 'R was stopped by the system, perhaps for lack of memory.' : `R exited with code ${code}.`);
}

/** Keeps only the written answer of a finished job; the oldest go first when all together take too much memory. */
function keepAnswer(job: Job) {
  job.answer = Buffer.from(toJson(view(job)));
  job.features = []; job.results = undefined;
  let kept = 0;
  for (const j of [...jobs.values()].reverse()) if (j.answer && (kept += j.answer.length) > KEEP_BYTES && j !== job) jobs.delete(j.id);
}

export function getRJob(id: string): Buffer {
  const j = jobs.get(id);
  if (!j) throw new ApiError(404, 'No such job (jobs are kept for one hour).');
  return j.answer ?? Buffer.from(toJson(view(j)));
}

function view(j: Job) {
  const now = Date.now();
  return {
    id: j.id, status: j.status, methods: j.methods, position: j.status === 'queued' ? queue.indexOf(j) + 1 : 0,
    elapsed_s: Math.round(((j.finished ?? now) - (j.started ?? now)) / 1000), log: j.log.slice(-12), error: j.error, failed: j.failed,
    results: j.status === 'done' ? j.results : undefined, features: j.status === 'done' ? j.features : undefined,
  };
}

// a job that still waits or runs is kept, however long that takes
setInterval(() => { const cut = Date.now() - KEEP_MS; for (const [k, j] of jobs) if (j.finished && j.finished < cut) jobs.delete(k); }, 10 * 60 * 1000).unref();
