// Worker entry: runs one task at a time from tasks.ts and streams throttled progress back to the page.
import { setProgressSink } from '../lib/progress';
import { TASKS, type TaskName } from './tasks';

self.onmessage = async (e: MessageEvent<{ id: number; task: TaskName; args: unknown }>) => {
  const { id, task, args } = e.data;
  let last = 0;
  setProgressSink((f) => {
    const now = performance.now();
    if (now - last > 80) { last = now; (self as unknown as Worker).postMessage({ id, progress: f }); }
  });
  try {
    const fn = TASKS[task] as (a: unknown) => unknown;
    const result = await fn(args);
    (self as unknown as Worker).postMessage({ id, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  } finally {
    setProgressSink(null);
  }
};
