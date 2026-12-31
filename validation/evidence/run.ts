// The evidence matrix on two colorectal cancer examples, as the page "robustness" calls it, written as JSON for check.R.
// Usage (from validation/, done by check.R): node run.mjs OUT.json
import { readFileSync, writeFileSync } from 'node:fs';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { processDataset } from '../../app/src/lib/core/process';
import type { Dataset, Settings } from '../../app/src/lib/core/types';
import { direction } from '../../app/src/lib/methods/da';
import { covariatesFor, covariatesKept, evidence, filterVariants, filtersKept, heterogeneity, likelyStudyField, lostWith, studiesLeftOut, studyFields, suspects, usualCovariates } from '../../app/src/lib/methods/evidence';
import type { PoolTest } from '../../app/src/lib/methods/meta';

const CASES: { name: string; file: string; patch?: Partial<Settings>; test?: PoolTest }[] = [
  { name: 'zeller', file: 'crc_zeller' },
  { name: 'five_cohorts', file: 'crc_multistudy' },
  // the same data asked differently: another test of the pooled effect, the groups swapped, species instead of genera
  { name: 'five_cohorts_knha', file: 'crc_multistudy', test: 'knha' },
  { name: 'five_cohorts_swapped', file: 'crc_multistudy', patch: { groupA: 'CRC', groupB: 'control' } },
  { name: 'five_cohorts_species', file: 'crc_multistudy', patch: { rank: 'Species' } },
  { name: 'zeller_species', file: 'crc_zeller', patch: { rank: 'Species' } },
];
const out = CASES.map(({ name, file, patch, test = 'z' }) => {
  const ds = JSON.parse(readFileSync(`../app/public/examples/${file}.json`, 'utf8')) as Dataset, st: Settings = { ...defaultSettings(ds), ...patch };
  // what the page offers and ticks at the start
  const offered = covariatesFor(ds, processDataset(ds, { ...st, normalisation: 'relative' }), st), covariates = usualCovariates(offered), studies = likelyStudyField(studyFields(ds, st));
  const e = evidence({ ds, st, variants: filterVariants(st, ds.isRelative), covariates, studies, test });
  return {
    name, file, test, st, offered, chosen: covariates, studyField: studies, filters: e.filters, skipped: e.skipped, covariates: e.covariates, studies: e.studies, model: e.model,
    variants: filterVariants(st, ds.isRelative), methods: e.methods.map((m) => m.id),
    rows: e.rows.map((r) => ({
      ...r, path: r.lineage.join('|'), toward: e.methods.map((m) => direction(r.methods[m.id])), filtersKept: filtersKept(r), covariatesKept: covariatesKept(r), lostWith: lostWith(r, e.covariates), suspects: suspects(r, e.covariates).map((s) => s.field),
      leftOutKept: studiesLeftOut(r), word: r.pooled ? heterogeneity(r.pooled.I2) : null,
    })),
  };
});
writeFileSync(process.argv[2], JSON.stringify(out));
for (const c of out) console.log(`${c.name}: ${c.st.groupA} vs ${c.st.groupB}, ${c.rows.length} taxa found, filters ${c.filters.length} + ${c.skipped.length} equal, covariates ${c.chosen.join(', ')}, studies ${c.studies.length}`);
