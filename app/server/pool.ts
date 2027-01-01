// Analyses run in worker threads, so health checks, the app's files and shared links keep answering meanwhile.
// Each worker has a memory limit and each analysis a time limit; passing either ends only that worker.
import { availableParallelism } from 'node:os';
import { Worker, parentPort } from 'node:worker_threads';
import { ApiError } from './analysis';
import { runAnalysis, type AnalysisRequest } from './compute';

const MAX_WORKERS = Number(process.env.MADAME_API_WORKERS) || Math.min(2, availableParallelism());
const MAX_WAITING = Number(process.env.MADAME_API_MAX_QUEUE) || 10;
export const TIMEOUT_MS = (Number(process.env.MADAME_API_TIMEOUT_S) || 120) * 1000;
const MEMORY_MB = Number(process.env.MADAME_API_MEMORY_MB) || 512;

interface Reply { type: string; body: Uint8Array; headers: Record<string, string> }
type Outcome = Reply | { status: number; message: string };
interface Job { ip: string; request: AnalysisRequest; signal: AbortSignal; settle: (o: Outcome) => void }
const GONE = { status: 499, message: 'The client closed the connection.' };

/** Worker side: one analysis per message. */
export function serveAnalyses() {
  const port = parentPort!;
  port.on('message', (request: AnalysisRequest) => {
    try {
      const { type, text, headers } = runAnalysis(request);
      const body = new TextEncoder().encode(text);
      port.postMessage({ type, body, headers } satisfies Outcome, [body.buffer]);
    } catch (e) {
      port.postMessage((e instanceof ApiError ? { status: e.status, message: e.message } : { status: 500, message: e instanceof Error ? e.stack ?? e.message : String(e) }) satisfies Outcome);
    }
  });
}

const waiting: Job[] = [];
const idle: Worker[] = [];
let workers = 0;

/** Run one analysis. `signal` drops it when the client has gone away. */
export function analyse(ip: string, request: AnalysisRequest, signal: AbortSignal): Promise<Reply> {
  if (signal.aborted) return Promise.reject(new ApiError(GONE.status, GONE.message));
  if (waiting.length >= MAX_WAITING) return Promise.reject(new ApiError(429, 'The server is busy with other analyses. Try again in a minute.'));
  return new Promise((ok, fail) => {
    const settle = (o: Outcome) => ('body' in o ? ok(o) : fail(o.status === 500 ? new Error(o.message) : new ApiError(o.status, o.message)));
    const job = { ip, request, signal, settle };
    waiting.push(job);
    // a client that leaves gives its place in the queue back at once
    signal.addEventListener('abort', () => {
      const i = waiting.indexOf(job);
      if (i >= 0) { waiting.splice(i, 1); settle(GONE); }
    }, { once: true });
    next();
  });
}

// One address never holds all workers, and with a single worker the addresses take turns.
const PER_ADDRESS = Math.max(1, MAX_WORKERS - 1);
const running: string[] = [];
let served = '';

function next() {
  for (;;) {
    const ready = waiting.filter((j) => running.filter((ip) => ip === j.ip).length < PER_ADDRESS);
    const job = ready.find((j) => j.ip !== served) ?? ready[0];
    if (!job) return;
    const worker = idle.pop() ?? (workers < MAX_WORKERS ? startWorker() : undefined);
    if (!worker) return;
    waiting.splice(waiting.indexOf(job), 1);
    running.push(served = job.ip);
    run(worker, job);
  }
}

function startWorker(): Worker {
  workers++;
  // the bundle is a single file: index.ts starts serveAnalyses() instead of the server when it runs as a worker
  const worker = new Worker(new URL(import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: MEMORY_MB } });
  worker.on('error', () => undefined); // run() reports it; without a listener it would end the server
  worker.once('exit', () => {
    workers--;
    const i = idle.indexOf(worker);
    if (i >= 0) idle.splice(i, 1);
    next();
  });
  return worker;
}

function run(worker: Worker, job: Job) {
  const finish = (outcome: Outcome, reusable: boolean) => {
    clearTimeout(timer);
    running.splice(running.indexOf(job.ip), 1);
    worker.off('message', onMessage).off('error', onError);
    job.signal.removeEventListener('abort', onAbort);
    job.settle(outcome);
    if (reusable) { idle.push(worker); next(); } else void worker.terminate(); // 'exit' frees the slot
  };
  const onMessage = (outcome: Outcome) => finish(outcome, true);
  const onError = (e: NodeJS.ErrnoException) => finish(e.code === 'ERR_WORKER_OUT_OF_MEMORY'
    ? { status: 413, message: 'This analysis needs more memory than the server allows. Use a smaller table, or load the file in the web app, which runs on your own computer.' }
    : { status: 500, message: e.stack ?? String(e) }, false);
  const onAbort = () => finish(GONE, false);
  const timer = setTimeout(() => finish({ status: 503, message: `The analysis took longer than ${TIMEOUT_MS / 1000} s and was stopped. Use a smaller table or fewer permutations, or load the file in the web app, which runs on your own computer.` }, false), TIMEOUT_MS);
  worker.on('message', onMessage).on('error', onError);
  job.signal.addEventListener('abort', onAbort);
  worker.postMessage(job.request);
}
