// A small pool of Web Workers for heavy computations. Tasks are queued; cancelling a running task terminates its
// worker (the only way to stop synchronous code) and a fresh one takes its place. Without Worker support (tests,
// very old browsers) tasks run inline, still asynchronously.
import { setProgressSink } from '../lib/progress';
import type { TaskArgs, TaskName, TaskResult } from './tasks';

interface Job { id: number; task: TaskName; args: unknown; onProgress?: (f: number) => void; resolve: (v: unknown) => void; reject: (e: Error) => void; cancelled?: boolean }
interface Slot { w: Worker; job: Job | null }

const SIZE = typeof navigator !== 'undefined' ? Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1)) : 1;
const slots: Slot[] = [];
const queue: Job[] = [];
let nextId = 1;
const canUseWorkers = typeof Worker !== 'undefined';

function spawn(): Slot {
  const w = new Worker(new URL('./compute.worker.ts', import.meta.url), { type: 'module', name: 'madame-compute' });
  const slot: Slot = { w, job: null };
  w.onmessage = (e: MessageEvent<{ id: number; progress?: number; result?: unknown; error?: string }>) => {
    const job = slot.job;
    if (!job || job.id !== e.data.id) return;
    if (e.data.progress !== undefined) { job.onProgress?.(e.data.progress); return; }
    slot.job = null;
    if (e.data.error !== undefined) job.reject(new Error(e.data.error)); else job.resolve(e.data.result);
    pump();
  };
  w.onerror = (e) => {
    const job = slot.job;
    slot.job = null;
    // no message: the program of the worker could not be loaded (offline, or replaced by a newer version of MADAME)
    job?.reject(new Error(e.message || 'The calculation could not start. Reload the page and try again.'));
    // the next task starts a new one; starting it here would ask for a missing file again and again
    w.terminate();
    if (slots.includes(slot)) slots.splice(slots.indexOf(slot), 1);
    pump();
  };
  return slot;
}

function replace(slot: Slot) {
  slot.w.terminate();
  const fresh = spawn();
  slots[slots.indexOf(slot)] = fresh;
}

function pump() {
  while (queue.length) {
    let slot = slots.find((s) => !s.job);
    if (!slot && slots.length < SIZE) { slot = spawn(); slots.push(slot); }
    if (!slot) return;
    const job = queue.shift()!;
    if (job.cancelled) continue;
    slot.job = job;
    // a table too large to copy throws here; the worker stays free for the next task
    try { slot.w.postMessage({ id: job.id, task: job.task, args: job.args }); }
    catch (e) { slot.job = null; job.reject(new Error(`The data could not be passed to the calculation: ${(e as Error).message}`)); }
  }
}

export class Cancelled extends Error { constructor() { super('cancelled'); this.name = 'Cancelled'; } }

/** Run a task in a worker. Returns the result promise and a cancel function. */
export function runTask<K extends TaskName>(task: K, args: TaskArgs<K>, onProgress?: (f: number) => void): { promise: Promise<TaskResult<K>>; cancel: () => void } {
  const id = nextId++;
  if (!canUseWorkers) {
    let cancelled = false;
    const promise = (async () => {
      await new Promise((r) => setTimeout(r, 0));
      const { TASKS } = await import('./tasks');
      if (cancelled) throw new Cancelled();
      setProgressSink((f) => onProgress?.(f));
      try { const out = await (TASKS[task] as (a: unknown) => unknown)(args); if (cancelled) throw new Cancelled(); return out as TaskResult<K>; }
      finally { setProgressSink(null); }
    })();
    return { promise, cancel: () => { cancelled = true; } };
  }
  let job!: Job;
  const promise = new Promise<TaskResult<K>>((resolve, reject) => {
    job = { id, task, args, onProgress, resolve: resolve as (v: unknown) => void, reject };
  });
  queue.push(job);
  pump();
  const cancel = () => {
    if (job.cancelled) return;
    job.cancelled = true;
    const slot = slots.find((s) => s.job === job);
    if (slot) { slot.job = null; replace(slot); }
    job.reject(new Cancelled());
    pump();
  };
  return { promise, cancel };
}
