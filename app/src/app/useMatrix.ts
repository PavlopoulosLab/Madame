import { useEffect, useState } from 'react';
import { runTask } from '../workers/pool';
import type { Distance } from '../lib/stats/diversity';
import type { Diversity } from './usePhylo';

type Job = ReturnType<typeof runTask<'matrix'>> & { users: number; resolved?: boolean };
const jobs = new WeakMap<Diversity, Map<Distance, Job>>();

// Multiple cards often request the same distance at once. Share the job, and release it
// when the last subscriber leaves. A changed dataset owns a new Diversity object.
export function useMatrix(div: Diversity, kind: Distance): {data?: number[][]; error?: string} {
  const [result, set] = useState<{ div: Diversity; kind: Distance; data?: number[][]; error?: string }>();
  useEffect(() => {
    set(undefined);
    if (!div.distances.includes(kind)) return;
    const cache = jobs.get(div) ?? new Map<Distance, Job>();
    jobs.set(div, cache);
    let job = cache.get(kind);
    if (!job) {
      job = { ...runTask('matrix', { src: div.source(kind), kind }), users: 0 };
      cache.set(kind, job);
    }
    const current = job;
    current.users++;
    let live = true;
    current.promise.then(data => {
      current.resolved = true;
      if (live) set({ div, kind, data });
    }, e => {
      if (live) set({ div, kind, error: String(e.message) });
    });
    return () => {
      live = false;
      if (--current.users === 0) {
        if (!current.resolved) current.cancel();
        cache.delete(kind);
      }
    };
  }, [div, kind]);
  if (!div.distances.includes(kind)) return { error: kind + ' is unavailable. Choose a distance supported by this dataset.' };
  return result?.div === div && result.kind === kind ? result : {};
}
