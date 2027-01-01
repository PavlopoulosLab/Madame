// React hook around the worker pool: runs a task whenever its key changes (or on demand), exposes progress,
// cancels the previous run when inputs change, and never returns a result computed for other inputs.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Cancelled, runTask } from './pool';
import type { TaskArgs, TaskName, TaskResult } from './tasks';
import type { ProgressStore } from './progressStore';
import { announce } from '../lib/announce';

// Finished results of tasks that opted in with { cache: true }, newest last. Keys carry object ids (idOf), so a result
// can only be found again for the same inputs.
const CACHE_SIZE = 24;
const cache = new Map<string, unknown>();
function remember(id: string, data: unknown) {
  cache.delete(id);
  cache.set(id, data);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  watching.forEach((f) => f());
}
const watching = new Set<() => void>();
const watch = (f: () => void) => { watching.add(f); return () => { watching.delete(f); }; };
/** The finished result of a cached task of another page, or null. It only reads: nothing is started, taken over or stopped. */
export const useCalculated = <K extends TaskName>(name: K, key: string): TaskResult<K> | null => useSyncExternalStore(watch, () => (cache.get(`${name}|${key}`) as TaskResult<K> | undefined) ?? null);
// A calculation the user started keeps running when they look at another page, and its page picks it up again. At most one
// does, which leaves the other workers free for the page on screen.
interface Running { id: string; promise: Promise<unknown>; cancel: () => void; progress: number; tick?: (f: number) => void }
let background: Running | null = null;
function toBackground(job: Running) {
  background?.cancel();
  background = job;
  job.tick = undefined;
  const done = (text: string) => { if (background === job) { background = null; announce(text); } };
  job.promise.then(() => done('The calculation you started on another page has finished'), (e) => { if (!(e instanceof Cancelled)) done('The calculation you started on another page failed'); });
}
/** other data were loaded: nobody will come back for the old result */
export function stopBackground() { background?.cancel(); background = null; }

let hear: ((name: TaskName) => () => void) | null = null;
/** App hears of every calculation that the user starts with a button; the function that it gives back is called when the result is there. */
export const onUserRun = (f: NonNullable<typeof hear>) => { hear = f; return () => { if (hear === f) hear = null; }; };

/** tasks shorter than this finish silently for screen readers */
const ANNOUNCE_MS = 1000;

export interface TaskState<T> {
  data: T | null;
  busy: boolean;
  progress: number;
  error: string | null;
  /** start (or restart) the task now */
  run: () => void;
  cancel: () => void;
}

/**
 * useTask(name, makeArgs, key, { auto }) — `key` identifies the inputs (a string); when it changes the old result is
 * dropped. With auto (default) the task starts by itself; otherwise call run(). makeArgs returning null = nothing to do.
 * `progress` sends ticks to a store instead of React state (for tasks owned by a component high in the tree); `cache`
 * keeps the result when the component unmounts, so returning to a page does not repeat the work; a cached task that the user
 * started also keeps running meanwhile.
 */
export function useTask<K extends TaskName>(name: K, makeArgs: () => TaskArgs<K> | null, key: string, opts: { auto?: boolean; retain?: boolean; progress?: ProgressStore; cache?: boolean } = {}): TaskState<TaskResult<K>> {
  const auto = opts.auto ?? true;
  const retain = opts.retain ?? false;
  const store = opts.progress;
  const keep = opts.cache ?? false;
  const generation = useRef(0);
  const [state, setState] = useState<{ key: string; data: TaskResult<K> | null; busy: boolean; progress: number; error: string | null }>({ key: '', data: null, busy: false, progress: 0, error: null });
  const jobRef = useRef<Running | null>(null);
  const leaving = useRef(false);
  useEffect(() => { leaving.current = false; return () => { leaving.current = true; }; }, []); // before the effect below, so its cleanup can tell an unmount from new inputs
  const argsRef = useRef(makeArgs);
  argsRef.current = makeArgs;
  const keyRef = useRef(key);
  keyRef.current = key;

  /** shows a new or a returning calculation in this component */
  const follow = useCallback((job: Running, k: string) => {
    const runId = ++generation.current;
    jobRef.current = job;
    setState({ key: k, data: null, busy: true, progress: job.progress, error: null });
    store?.set(job.progress);
    const started = performance.now();
    const say = (text: string) => { if (generation.current === runId && performance.now() - started > ANNOUNCE_MS) announce(text); };
    const end = () => { if (jobRef.current === job) jobRef.current = null; };
    job.tick = (f) => {
      if (generation.current !== runId) return;
      if (store) store.set(f);
      else setState((s) => (s.key === k && s.busy ? { ...s, progress: f } : s));
    };
    job.promise.then(
      (data) => {
        end();
        say('Results ready');
        setState((s) => (generation.current === runId && s.key === k ? { key: k, data: data as TaskResult<K>, busy: false, progress: 1, error: null } : s));
      },
      (e) => {
        end();
        if (!(e instanceof Cancelled)) say('Calculation failed: ' + (e as Error).message);
        setState((s) => (generation.current === runId && s.key === k ? { ...s, busy: false, error: e instanceof Cancelled ? null : (e as Error).message } : s));
      },
    );
  }, [store]);

  // A retained task can finish while navigating away. Only a new input invalidates its result.
  const enabled = retain || auto;
  const begin = useCallback((byUser: boolean) => {
    ++generation.current;
    jobRef.current?.cancel();
    jobRef.current = null;
    const args = argsRef.current();
    const k = keyRef.current;
    if (args === null) { setState({ key: k, data: null, busy: false, progress: 0, error: null }); return; }
    const id = `${name}|${k}`;
    const t = runTask(name, args, (f) => { job.progress = f; job.tick?.(f); });
    const ended = byUser && keep && !enabled ? hear?.(name) : undefined; // not a quick preview, and not one that starts by itself
    const job: Running = { id, cancel: t.cancel, progress: 0, promise: keep ? t.promise.then((data) => { remember(id, data); ended?.(); return data; }) : t.promise };
    follow(job, k);
  }, [name, keep, follow, enabled]);
  const run = useCallback(() => begin(true), [begin]), runByItself = useCallback(() => begin(false), [begin]);

  useEffect(() => {
    const known = keep ? cache.get(`${name}|${key}`) as TaskResult<K> | undefined : undefined;
    if (known !== undefined) setState({ key, data: known, busy: false, progress: 1, error: null });
    else if (background?.id === `${name}|${key}`) { const job = background; background = null; follow(job, key); }
    else if (!retain && enabled) runByItself();
    else setState({ key, data: null, busy: false, progress: 0, error: null });
    return () => {
      ++generation.current;
      const job = jobRef.current;
      jobRef.current = null;
      if (job && leaving.current && keep && !enabled) toBackground(job); else job?.cancel();
    };
  }, [key, enabled, retain, runByItself, follow, keep, name]);
  const hasResult = state.key === key && state.data !== null;
  useEffect(() => {
    if (retain && auto && !hasResult && !jobRef.current) runByItself();
  }, [key, auto, retain, runByItself, hasResult]);

  const cancel = useCallback(() => { ++generation.current; jobRef.current?.cancel(); jobRef.current = null; announce('Calculation cancelled'); setState((s) => ({ ...s, busy: false })); }, []);
  const current = state.key === key;
  return { data: current ? state.data : null, busy: current && state.busy, progress: current ? state.progress : 0, error: current ? state.error : null, run, cancel };
}

/** more taxa than this are calculated in a worker by useQuickTask */
export const LARGE = 500;

/** useTask for a calculation that is quick for most tables: with `here` it is done at once, and a large table (`here` = null)
 *  goes to a worker, because it would hold up the page. `make` must not depend on anything that is not in the key. */
export function useQuickTask<K extends TaskName>(name: K, make: () => TaskArgs<K> | null, key: string, here: ((args: TaskArgs<K>) => TaskResult<K>) | null): { data: TaskResult<K> | null; task: TaskState<TaskResult<K>> } {
  const now = useMemo(() => { const args = here && make(); return args ? here!(args) : null; }, [name, key]);
  const task = useTask(name, () => (here ? null : make()), key, { cache: true });
  return { data: here ? now : task.data, task };
}

/** A stable numeric id per object (for building task keys from large inputs without serialising them). */
const ids = new WeakMap<object, number>();
let nextObjId = 1;
export function idOf(o: object | null | undefined): number {
  if (!o) return 0;
  let v = ids.get(o);
  if (v === undefined) { v = nextObjId++; ids.set(o, v); }
  return v;
}
