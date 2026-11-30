import { writeFileSync } from 'node:fs';
import { cohortDataset, makeCohort, COHORT_COUNT } from '../../app/src/data/multicohort';
import { metaAnalyse, studyEffects } from '../../app/src/lib/methods/meta';
const settings = { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 1000, normalisation: 'relative', groupField: 'diagnosis', groupA: 'Control', groupB: 'IBD', alpha: 0.05, topN: 15 } as any;
const studies = Array.from({ length: COHORT_COUNT }, (_, k) => ({ id: `s${k}`, name: `C${k + 1}`, ds: cohortDataset(k), field: 'diagnosis', a: 'Control', b: 'IBD' }));
for (const kind of ['clr', 'linda'] as const) {
  const eff = studies.map((s) => studyEffects(s, settings, kind));
  const rows = metaAnalyse(eff, 'Genus', 'REML', 2, 0.1);
  writeFileSync(`meta/pipeline_${kind}.tsv`, ['taxon\tlabels\tk\test\tse\tp\ttau2\tI2\tq\t' + eff.map((e) => `${e.study}_eff\t${e.study}_se`).join('\t'), ...rows.map((r) => [r.taxon, r.labels.join(';'), r.k, r.fit.est, r.fit.se, r.fit.p, r.fit.tau2, r.fit.I2, r.q, ...r.perStudy.flatMap((p) => (p ? [p.effect, p.se] : ['NA', 'NA']))].join('\t'))].join('\n'));
  console.log(kind, rows.length, 'taxa;', rows.filter((r) => r.q < 0.05).length, 'significant; merged names:', rows.filter((r) => r.labels.length > 1).map((r) => r.labels.join('=')).join(', '));
}
for (let k = 0; k < COHORT_COUNT; k++) { const c = makeCohort(k); writeFileSync(`meta/cohort${k + 1}_counts.tsv`, c.table); writeFileSync(`meta/cohort${k + 1}_meta.tsv`, c.metadata); }
