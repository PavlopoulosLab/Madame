// React hook around the worker pool: runs a task whenever its key changes (or on demand), exposes progress,
// cancels the previous run when inputs change, and never returns a result computed for other inputs.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Cancelled, runTask } from './pool';
import type { TaskArgs, TaskName, TaskResult } from './tasks';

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
 */
export function useTask<K extends TaskName>(name: K, makeArgs: () => TaskArgs<K> | null, key: string, opts: { auto?: boolean; retain?: boolean } = {}): TaskState<TaskResult<K>> {
  const auto = opts.auto ?? true;
  const retain = opts.retain ?? false;
  const generation = useRef(0);
  const [state, setState] = useState<{ key: string; data: TaskResult<K> | null; busy: boolean; progress: number; error: string | null }>({ key: '', data: null, busy: false, progress: 0, error: null });
  const cancelRef = useRef<(() => void) | null>(null);
  const argsRef = useRef(makeArgs);
  argsRef.current = makeArgs;
  const keyRef = useRef(key);
  keyRef.current = key;

  const run = useCallback(() => {
    const runId = ++generation.current;
    cancelRef.current?.();
    const args = argsRef.current();
    const k = keyRef.current;
    if (args === null) { setState({ key: k, data: null, busy: false, progress: 0, error: null }); return; }
    setState({ key: k, data: null, busy: true, progress: 0, error: null });
    const t = runTask(name, args, (f) => setState((s) => (generation.current === runId && s.key === k && s.busy ? { ...s, progress: f } : s)));
    cancelRef.current = t.cancel;
    t.promise.then(
      (data) => setState((s) => (generation.current === runId && s.key === k ? { key: k, data, busy: false, progress: 1, error: null } : s)),
      (e) => setState((s) => (generation.current === runId && s.key === k ? { ...s, busy: false, error: e instanceof Cancelled ? null : (e as Error).message } : s)),
    );
  }, [name]);

  // A retained task can finish while navigating away. Only a new input invalidates its result.
  const enabled = retain || auto;
  useEffect(() => {
    if (!retain && enabled) run();
    else setState({ key, data: null, busy: false, progress: 0, error: null });
    return () => { ++generation.current; cancelRef.current?.(); cancelRef.current = null; };
  }, [key, enabled, retain, run]);
  const hasResult = state.key === key && state.data !== null;
  useEffect(() => {
    if (retain && auto && !hasResult && !cancelRef.current) run();
  }, [key, auto, retain, run, hasResult]);

  const cancel = useCallback(() => { ++generation.current; cancelRef.current?.(); cancelRef.current = null; setState((s) => ({ ...s, busy: false })); }, []);
  const current = state.key === key;
  return { data: current ? state.data : null, busy: current && state.busy, progress: current ? state.progress : 0, error: current ? state.error : null, run, cancel };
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
