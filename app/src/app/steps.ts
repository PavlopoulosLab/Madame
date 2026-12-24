// State of each step of the guided path, for the path of steps. "seen" means the user opened the step, not that
// the analysis passed; "warn" marks something worth a look. Notes are one short fact each.
import { worst, type DataCheck } from '../lib/core/checks';
import type { GroupId } from './navigation';

export interface StepState { mark: 'todo' | 'seen' | 'warn'; note: string }
export interface StepFacts {
  /** files chosen on the Load page but not loaded yet */
  waiting: number;
  example: boolean; name: string; samples: number; visited: ReadonlySet<string>; checks: DataCheck[];
  /** "IBD vs Control", or '' when no comparison is possible */
  contrast: string;
  /** taxa that differ, once the tests have run */
  hits: number | null;
}

export function stepState(id: GroupId, f: StepFacts): StepState {
  const seen = f.visited.has(id) ? 'seen' as const : 'todo' as const;
  switch (id) {
    case 'load':
      if (f.waiting) return { mark: 'warn', note: `${f.waiting} ${f.waiting === 1 ? 'file' : 'files'} chosen, not loaded yet` };
      return f.example ? { mark: 'todo', note: 'Example data, not yours' } : { mark: 'seen', note: `${f.samples} samples loaded` };
    case 'check': {
      const open = f.checks.filter((c) => c.level !== 'ok').length;
      if (!open) return { mark: seen, note: f.visited.has(id) ? 'No problems found' : 'Samples, reads and groups' };
      return { mark: 'warn', note: worst(f.checks) === 'stop' ? 'No sample left' : `${open} ${open === 1 ? 'thing' : 'things'} to look at` };
    }
    case 'explore': return { mark: seen, note: 'Who is there, how diverse' };
    case 'compare':
      if (!f.contrast) return { mark: 'warn', note: worst(f.checks) === 'stop' ? 'No sample left' : f.checks.some((c) => c.id === 'groups') ? 'Needs two groups' : 'Needs sample metadata' };
      return { mark: seen, note: f.contrast + (f.hits !== null && f.visited.has(id) ? `: ${f.hits} ${f.hits === 1 ? 'taxon differs' : 'taxa differ'}` : '') };
    case 'report': return { mark: seen, note: 'Methods, figures, tables' };
    default: return { mark: seen, note: '' };
  }
}
