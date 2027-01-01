// The card "Shared and study-specific taxa" on the five colorectal cancer cohorts, as the Meta-analysis page calls it, written as
// JSON for check.R. Usage (from validation/, done by check.R): node run.mjs OUT.json
import { writeFileSync } from 'node:fs';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { crossTaxa, pooledChange, resultOf, studySets, testStudies, withoutStudy, type Membership } from '../../app/src/lib/methods/crossStudy';
import { judge } from '../../app/src/lib/methods/changes';
import { likelyStudyField, splitStudies, studyFields } from '../../app/src/lib/methods/evidence';
import { metaAnalyse, studyEffects, type PoolTest, type StudyEffects } from '../../app/src/lib/methods/meta';
import { exactIntersections } from '../../app/src/lib/core/sets';
import { example } from '../../app/src/test/examples';

const ds = example('crc_multistudy'), st = { ...defaultSettings(ds), rank: 'Genus' as const };
const studies = splitStudies(ds, st, likelyStudyField(studyFields(ds, st))), eff = studies.map((s) => studyEffects(s, { ...st, minPrevalence: 0, minRelAbundance: 0 }, 'linda'));
const { taxa, unnamed } = crossTaxa(eff, studies, 'Genus', 0), tests = testStudies(studies, st);
const sets = (membership: Membership, prevalence = 0) => studySets(taxa, eff, { membership, prevalence }, tests, ['#000']);
const member = (m: Membership, p?: number) => { const own = sets(m, p); return { combinations: exactIntersections(own).map((x) => ({ key: x.key, n: x.entities.length, taxa: [...x.entities].sort() })), sizes: own.map((s) => s.members.size) }; };
const fit = (e: StudyEffects[], test: PoolTest) => metaAnalyse(e, 'Genus', 'REML', 2, 0.1, test), z = fit(eff, 'z'), knha = fit(eff, 'knha');
const pooled = (rows: typeof z) => rows.map((r) => ({ taxon: r.taxon, k: r.k, est: r.fit.est, se: r.fit.se, p: r.fit.p, q: r.q, I2: r.fit.I2, tau2: r.fit.tau2 }));
const about = { id: '', label: '', from: '', to: '', why: '', quantities: ['q' as const] }, tally = (to: typeof z) => Object.fromEntries(['both', 'lost', 'gained', 'neither', 'apart'].map((o) => [o, judge(pooledChange(z, to, about, { from: '', to: '' }), st.alpha).filter((r) => r.outcome === o).length]));
writeFileSync(process.argv[2], JSON.stringify({
  settings: { groupA: st.groupA, groupB: st.groupB, minPrevalence: st.minPrevalence, minRelAbundance: st.minRelAbundance, alpha: st.alpha }, unnamed, studies: studies.map((s, k) => ({ name: s.name, nA: eff[k].nA, nB: eff[k].nB })),
  counts: taxa.flatMap((t) => studies.map((s, k) => ({ taxon: t.taxon, study: s.name, a: t.a[k]?.n ?? null, b: t.b[k]?.n ?? null, row: typeof t.in[k] === 'object' ? 'found' : t.in[k], result: resultOf(t, k, eff, tests) }))),
  detected: member('detected'), prevalent: member('prevalent', 0.1), significant: member('significant'), up: member('up'), down: member('down'),
  z: pooled(z), knha: pooled(knha), changes: { knha: tally(knha), without: studies.map((s, k) => ({ study: s.name, ...tally(fit(withoutStudy(eff, k), 'z')) })) },
}));
