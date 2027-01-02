// State of each step of the guided path. Two things are kept apart: whether the step was opened ("visited"), and whether
// a check was made and what it found ("badge"). A tick is given only when the input and the study design were both checked,
// which MADAME does itself; without a comparison the design is not assessed, and the step shows neither tick nor mark. Having
// opened a page never looks like having passed a check or finished an export. Notes are one short fact each.
import { openPoints, worst, type DataCheck, type StudyDesign } from '../lib/core/checks';
import type { GroupId } from './navigation';

export interface StepState { visited: boolean; badge?: 'warn' | 'passed'; note: string; /** the state in words, when a badge does not say it all */ say?: string }
export interface StepFacts {
  /** files chosen on the Load page but not loaded yet */
  waiting: number;
  example: boolean; samples: number; visited: ReadonlySet<string>;
  /** checks of the input files */
  input: DataCheck[];
  design: StudyDesign;
  /** "IBD vs Control", or '' when no comparison is possible */
  contrast: string;
  /** taxa that differ, once the tests have run */
  hits: number | null;
}
/** the words of the overview on Check data */
const times = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function stepState(id: GroupId, f: StepFacts): StepState {
  const visited = f.visited.has(id), stop = worst(f.input) === 'stop';
  switch (id) {
    case 'load':
      if (f.waiting) return { visited, badge: 'warn', note: `${f.waiting} ${f.waiting === 1 ? 'file' : 'files'} chosen, not loaded yet` };
      return { visited, note: f.example ? 'Example data, not yours' : `${f.samples} ${f.samples === 1 ? 'sample' : 'samples'} loaded` };
    case 'check': {
      const all = openPoints(f), design = all.filter((p) => p.from === 'design').length, open = all.length - design;
      if (stop) return { visited, badge: 'warn', note: 'No sample left' };
      if (open) return { visited, badge: 'warn', note: `Input: ${times(open, 'issue')}${design ? `, ${times(design, 'design concern')}` : ''}` };
      if (design) return { visited, badge: 'warn', note: `Input fine, ${times(design, 'design concern')}` };
      if (f.design.level === 'none') return { visited, note: 'Input fine, design not assessed', say: 'input checks passed, study design not assessed' };
      return { visited, badge: 'passed', note: 'Input and design checked' };
    }
    case 'explore': return { visited, note: 'Who is there, how diverse' };
    case 'compare':
      if (!f.contrast) return { visited, badge: 'warn', note: stop ? 'No sample left' : f.design.checks.length ? 'Requires two groups' : 'Requires sample metadata' };
      return { visited, note: f.contrast + (f.hits !== null && visited ? `: ${f.hits} ${f.hits === 1 ? 'taxon' : 'taxa'}` : '') };
    case 'report': return { visited, note: 'Methods, figures, tables' };
    default: return { visited, note: '' };
  }
}
/** The state in words, for the accessible name of a step. */
export const spoken = (s: StepState, current: boolean) => (s.visited && !current ? ', visited' : '') + (s.badge === 'warn' ? ', needs attention' : s.badge === 'passed' ? ', checks passed' : s.say ? `, ${s.say}` : '');
