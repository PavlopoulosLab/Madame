// Which diversity tests have a result for the current data and settings. The methods text describes only these.
import { useEffect } from 'react';
import type { Ctx } from '../../app/context';
import { permutationsFor } from '../../lib/stats/permanova';
import { idOf } from '../../workers/useTask';

export const DIVERSITY_TESTS = ['alpha', 'permanova', 'permanovaDesign', 'permdisp'] as const;
export type DiversityTest = (typeof DIVERSITY_TESTS)[number];
type Setup = Pick<Ctx, 'div' | 'st' | 'design' | 'proc'>;

const done = new Set<string>();
const keyOf = (test: DiversityTest, { div, st, design, proc }: Setup) => JSON.stringify([test, idOf(div),
  test === 'permanovaDesign' ? idOf(design?.d) : st.groupField,
  ...(test === 'alpha' ? [st.groupA, st.groupB] : [st.distance ?? 'Bray–Curtis', permutationsFor(st, test === 'permanovaDesign' ? 'design' : 'groups', proc.samples.length)])]);

export const testsRun = (ctx: Setup): DiversityTest[] => DIVERSITY_TESTS.filter((t) => done.has(keyOf(t, ctx)));
/** Notes a test once its result is on the page. */
export function useRan(ctx: Setup, test: DiversityTest, finished: boolean) {
  const key = keyOf(test, ctx);
  useEffect(() => { if (finished) done.add(key); }, [key, finished]);
}
