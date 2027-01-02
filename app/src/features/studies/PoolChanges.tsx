// How much does the pooled result depend on the test, and on any one study? Both sides are fits of the same model as above.
import { useMemo } from 'react';
import type { Ctx } from '../../app/context';
import { useKept } from '../../app/kept';
import { pooledChange, withoutStudy } from '../../lib/methods/crossStudy';
import { metaAnalyse, type MetaRow, type PoolTest, type StudyEffects } from '../../lib/methods/meta';
import { trunc } from '../../ui';
import { Changes } from '../changes/Changes';
import { splitNotes } from '../../lib/io/figureTable';
import { useParts, useWords } from './words';

const TEST: Record<PoolTest, string> = { z: 'z-test', knha: 'Hartung–Knapp' };

export function PoolChanges({ ctx, eff, rows, groups, method, test, minStudies, minPrev }: { ctx: Ctx; eff: StudyEffects[]; /** the result of the page */ rows: MetaRow[]; /** "CRC vs control", or each study with its own names */ groups: string; method: 'REML' | 'DL'; test: PoolTest; minStudies: number; minPrev: number }) {
  const say = useWords(), kind = useParts(), [which, setWhich] = useKept('view meta change', 'test'), left = eff.length > 2 ? eff.findIndex((e) => e.study === which) : -1;
  const samples = (list: StudyEffects[]) => list.reduce((n, e) => n + e.nA + e.nB, 0);
  const comparison = useMemo(() => {
    const fit = (studies: StudyEffects[], by: PoolTest, least = minStudies) => metaAnalyse(studies, ctx.st.rank, method, least, minPrev, by);
    if (left < 0) {
      return pooledChange(test === 'z' ? rows : fit(eff, 'z'), test === 'knha' ? rows : fit(eff, 'knha'), { id: 'test', label: 'z-test against Hartung–Knapp', from: TEST.z, to: TEST.knha, quantities: ['q', 'rank'], samples: [samples(eff), samples(eff)],
        why: say('The pooled effect of every taxon is the same on both sides; the two tests differ in how sure they are of it. The z-test takes the spread between the studies as known. Hartung–Knapp estimates it from the few studies there are, which usually gives a larger P. A taxon that is no longer found has the same estimate as before, with more doubt about it.') }, { from: '', to: '' }); // both tests use the same taxa
    }
    const name = eff[left].study, least = Math.min(minStudies, eff.length - 1);
    return pooledChange(rows, fit(withoutStudy(eff, left), test, least), { id: `without_${name.replace(/\W+/g, '_')}`, label: say`All studies against all but ${name}`, from: say`All ${eff.length} studies`, to: `Without ${name}`, quantities: ['effect', 'q', 'rank'], samples: [samples(eff), samples(eff) - eff[left].nA - eff[left].nB],
      why: say`The same model and the same test (${TEST[test]}), once with all studies and once without ${name}. With a study less, P usually becomes larger even where the effect stays.` }, { to: say`in fewer than ${least} of the studies without ${name}`, from: say`in fewer than ${minStudies} of all studies` });
  }, [eff, rows, left, method, test, minStudies, minPrev, ctx.st.rank, say]);
  return <Changes ctx={ctx} name="meta_changes" title="How does the pooled result change?" comparison={comparison} groups={groups}
    notes={[...splitNotes(kind), [say('studies'), eff.map((e) => `${e.study} (n = ${e.nA} and ${e.nB})`).join('; ')], ['model', say`random effects, ${method}${left < 0 ? '' : `, ${TEST[test]}`}; taxa in at least ${minStudies} studies, in at least ${Math.round(100 * minPrev)}% of a study's samples`]]}
    tools={eff.length > 2 ? <select className="input" aria-label="What to compare" value={left < 0 ? 'test' : which} onChange={(e) => setWhich(e.target.value)}><option value="test">z-test against Hartung–Knapp</option>{eff.map((e) => <option key={e.study} value={e.study}>Leave out {trunc(e.study, 30)}</option>)}</select> : undefined} />;
}
