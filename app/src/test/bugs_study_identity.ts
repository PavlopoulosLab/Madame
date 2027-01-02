// What identifies a study: names, known boundaries, the user's choice, the words, and that no number depends on any of them.
import { strict as assert } from 'node:assert';
import { exampleDataset } from '../data/example';
import { defaultSettings } from '../lib/core/defaults';
import { CAVEAT, identityOf, kindByName, kindOfLoaded, NO_STUDIES, olderChoice, sayer, sourceField, splitFields, VALIDATION } from '../lib/core/studyIdentity';
import { subsetDataset } from '../lib/core/subset';
import type { Dataset, SampleFilter, Settings } from '../lib/core/types';
import { evidence, filterVariants, splitStudies } from '../lib/methods/evidence';
import { CROSS_DEFAULTS, crossData, crossStudyML } from '../lib/ml/crossStudy';
import { evaluate } from '../lib/ml/evaluate';
import { LEARNERS } from '../lib/ml/learners';
import { checkPlan, makePlan, type PlanOptions } from '../lib/ml/plan';
import { screenPredictors } from '../lib/ml/screen';
import { crossManifest, crossNotes, headline, resultTable } from '../features/compare/ml/CrossText';
import { schemeText } from '../features/compare/ml/sentences';
import { splitTable } from '../lib/io/figureTable';
import { toTsv } from '../lib/io/export';
import { readStudies } from '../lib/io/readSession';
import { packStudies } from '../lib/io/sessionParts';
import { example } from './examples';

// ---------- names ----------
const NAMES = {
  study: ['study', 'Study', 'STUDY', 'study_id', 'Study_ID', 'studyID', 'StudyId', 'STUDYID', 'study.name', 'study name', 'study_accession', 'cohort', 'Cohort', 'cohort_name', 'cohorts', 'BioProject', 'bioproject', 'bioproject_id', 'Bio_Project', 'project', 'project_name', 'projectID', 'dataset', 'dataset_name', 'data_set', 'PMID', 'publication', 'GSE', 'trial', 'study1'],
  domain: ['site', 'Site', 'site_id', 'centre', 'center', 'center_name', 'CenterName', 'study_center', 'study_site', 'hospital', 'lab', 'country', 'Country', 'geo_loc_name', 'geo_loc_name_country', 'region', 'city', 'run', 'Run', 'run_id', 'sequencing_run', 'SeqRun', 'batch', 'Batch', 'batch_id', 'batchID', 'BATCHID', 'batch2', 'study_batch', 'plate', 'PlateID', 'lane', 'library_prep', 'sequencing_platform', 'instrument', 'DNA_extraction_kit'],
  subgroup: ['sex', 'Sex', 'gender', 'age', 'age_category', 'ageClass', 'subtype', 'disease_subtype', 'disease_stage', 'stage', 'treatment', 'diagnosis', 'study_condition', 'StudyCondition', 'study_day', 'studyDay', 'study_week', 'days_in_study', 'time_in_study', 'study_arm', 'study_group', 'study_phase', 'study_visit', 'cohort_entry', 'age_cohort', 'birth_cohort', 'birth_country', 'body_site', 'bodysite', 'tumor_site', 'biopsy_location', 'site_pH', 'colon_region', 'runner', 'running', 'student', 'studious', 'platelets', 'planet', 'laboratory_age', 'prune', 'drug', 'smoker', 'BMI', 'run_date', 'batch_date', 'project_year'],
} as const;
for (const [kind, names] of Object.entries(NAMES)) for (const n of names) assert.equal(kindByName(n), kind, n);

// ---------- the example with one study ----------
{
  const ds = exampleDataset(), st = defaultSettings(ds), fields = splitFields(ds, st);
  assert.ok(fields.includes('sex') && fields.includes('country'), 'both split the data, which says nothing about studies');
  const id = identityOf(ds, fields, null);
  assert.deepEqual([id.now, id.suggestion, sourceField(ds)], [null, '', ''], 'the simulated IBD data offer no study');
  assert.equal(NO_STUDIES, 'Independent study information is required for cross-study validation. Select a study identifier or load additional studies.');
  // sex is flagged by nothing, whatever else is chosen; country names a place, not a study
  const y = ds.samples.map((s) => Number(ds.metadata[s][st.groupField] === st.groupB)), flags = (split: Parameters<typeof screenPredictors>[3]['split'], field: string) => screenPredictors(ds, ds.samples, y, { outcome: st.groupField, groups: [st.groupA, st.groupB], split }).find((p) => p.field === field)!.flags.map((f) => f.id);
  for (const split of [null, { field: 'country', kind: 'domain' as const }, { field: 'sex', kind: 'subgroup' as const }]) assert.ok(!flags(split, 'sex').includes('study'), JSON.stringify(split));
  assert.ok(!flags(null, 'country').includes('study'));
  assert.ok(flags({ field: 'country', kind: 'domain' }, 'country').includes('study'), 'confirmed as the centres or countries');
  // the user may split by sex, and it is called a subgroup
  const own = identityOf(ds, fields, { field: 'sex', kind: kindByName('sex') });
  assert.deepEqual([own.now, VALIDATION[own.now!.kind]], [{ field: 'sex', kind: 'subgroup', by: 'user' }, 'Subgroup validation']);
}

// ---------- suggestion, source, and the choice of the user ----------
const crc = example('crc_multistudy'), cs: Settings = { ...defaultSettings(crc), groupField: 'study_condition', groupA: 'control', groupB: 'CRC' }, crcFields = splitFields(crc, cs);
{
  assert.deepEqual(identityOf(crc, crcFields, null).now, { field: 'study', kind: 'study', by: 'source' }, 'the source says that these are five studies');
  // the same table as a file of the user: only suggested
  const file: Dataset = { ...crc, ref: undefined, provenance: undefined }, asked = identityOf(file, crcFields, null);
  assert.deepEqual([asked.now, asked.suggestion], [null, 'study']);
  assert.deepEqual(identityOf(file, crcFields, { field: 'study', kind: 'study' }).now, { field: 'study', kind: 'study', by: 'user' });
  // a value that no study of the source has: no longer known, only suggested
  const first = crc.samples[0], changed: Dataset = { ...crc, metadata: { ...crc.metadata, [first]: { ...crc.metadata[first], study: 'mine' } } };
  assert.equal(sourceField(changed), '');
  // curated sets: known by their accessions
  const curated = (accessions: string[]) => sourceField({ ...crc, ref: undefined, provenance: { ...crc.provenance!, source: 'curated', accessions } });
  assert.deepEqual([curated([...new Set(crc.samples.map((s) => crc.metadata[s].study))]), curated(['ZellerG_2014'])], ['study', '']);
  // the choice wins over the source; taking it back gives the source again; a field that does not split is told, not used
  assert.deepEqual(identityOf(crc, crcFields, { field: 'country', kind: 'domain' }).now?.field, 'country');
  assert.deepEqual(identityOf(crc, crcFields, { field: '', kind: 'study' }).now?.by, 'source');
  const gone = identityOf(file, crcFields.filter((f) => f !== 'country'), { field: 'country', kind: 'domain' });
  assert.deepEqual([gone.now, gone.chosen?.field], [null, 'country']);
}
// choices of older sessions: what was chosen by hand counts, a fallback that was never written does not
{
  const f = ['study', 'country', 'sex'];
  assert.equal(olderChoice({}, f), null);
  assert.equal(olderChoice({ 'compare models': { scheme: 'study', study: '' }, 'cross-study models': { source: null }, 'evidence choices': { fields: ['sex'] }, 'view meta split': '' }, f), null);
  assert.equal(olderChoice({ 'cross-study models': { source: ' loaded' }, 'evidence choices': { source: '\0loaded' } }, f), null);
  assert.deepEqual(olderChoice({ 'compare models': { study: 'country' } }, f), { field: 'country', kind: 'domain' });
  assert.deepEqual(olderChoice({ 'evidence choices': { source: 'sex' } }, f), { field: 'sex', kind: 'subgroup' });
  assert.deepEqual(olderChoice({ 'view meta split': 'study' }, f), { field: 'study', kind: 'study' });
  assert.equal(olderChoice({ 'view meta split': 'not in the data' }, f), null);
}

// ---------- studies of the Meta-analysis page ----------
{
  const whole = { id: 's1', name: 'Mine', ds: crc, field: 'study_condition', a: 'control', b: 'CRC' }, other = { ...whole, id: 's2', name: 'Other', ds: exampleDataset(), field: 'diagnosis' };
  assert.equal(kindOfLoaded([whole, other]), 'study', 'tables that were loaded one by one');
  const by = (field: string, kind?: 'study' | 'domain' | 'subgroup') => splitStudies(crc, cs, field).map((s) => ({ ...s, ...(kind && { split: { field, kind } }) }));
  assert.deepEqual([kindOfLoaded(by('study', 'study')), kindOfLoaded(by('country', 'domain')), kindOfLoaded([...by('gender', 'subgroup'), other])], ['study', 'domain', 'subgroup'], 'one part that is no study decides');
  assert.deepEqual([kindOfLoaded(by('study')), kindOfLoaded(by('gender'))], ['study', 'subgroup'], 'files from before the field was written');
  assert.equal(kindOfLoaded(by('country', 'domain'), { field: 'country', kind: 'study' }, crc.name), 'study', 'the choice of now holds for the parts that were cut by it');
  assert.equal(kindOfLoaded(by('country', 'domain'), { field: 'country', kind: 'study' }, 'other data'), 'domain', 'a choice for other data says nothing about these parts');
  // the current data added once with each of two filters, under the name of the whole
  const part = (name: string, f: SampleFilter[], excluded: string[] = []) => ({ ...whole, name, ds: subsetDataset(crc, { filters: f, excluded }) }), only = (field: string, v: string): SampleFilter[] => [{ field, kind: 'in', values: [v] }];
  assert.deepEqual([['gender', 'male', 'female'], ['country', 'FRA', 'AUT'], ['study', 'ZellerG_2014', 'YuJ_2015']].map(([f, a, b]) => kindOfLoaded([part('CRC', only(f, a)), part('CRC (2)', only(f, b))])), ['subgroup', 'study', 'study'], 'men and women are no studies; in these data each country is one study');
  assert.equal(kindOfLoaded([part('CRC', [{ field: 'age', kind: 'range', max: 60 }]), part('CRC (2)', [{ field: 'age', kind: 'range', min: 61 }])]), 'subgroup', 'cut by a number');
  assert.equal(kindOfLoaded([part('CRC', only('gender', 'male')), other]), 'study', 'one part beside another study');
  // the field goes through a file
  const back = readStudies(JSON.parse(JSON.stringify(packStudies(by('gender', 'subgroup'), crc))), crc, (d) => d as Dataset).studies;
  assert.deepEqual(back.map((s) => s.split), [{ field: 'gender', kind: 'subgroup' }, { field: 'gender', kind: 'subgroup' }]);
}

// ---------- words ----------
{
  const d = sayer('domain'), g = sayer('subgroup'), name = 'Study of studies';
  assert.equal(d`Leave one study out of ${name}: studies, Studies and a study's table`, `Leave one domain out of ${name}: domains, Domains and a domain's table`);
  assert.deepEqual([d('Cross-study validation'), g('Cross-study validation'), g('of_these_zero_in_test_study'), d('a student studied')], ['Cross-domain validation', 'Subgroup validation', 'of_these_zero_in_test_subgroup', 'a student studied']);
  assert.equal(sayer()('Leave one study out'), 'Leave one study out');
  assert.equal(schemeText({ scheme: 'study', folds: 2, repeats: [[]], unit: 'subgroup' }, 'sex'), 'leaving out one of the 2 subgroups at a time (sex)');
  assert.ok(!CAVEAT.study && CAVEAT.domain.includes('not independent studies') && CAVEAT.subgroup.includes('not independent studies'));
}

// ---------- files ----------
{
  Object.assign(globalThis, { __APP_VERSION__: 'test', __REVISION__: 'test' });
  const head = ['study', 'log2FC'], rows = [['A', 1], ['B', 2]];
  assert.equal(splitTable('study', head, rows), toTsv(head, rows)); // the file of real studies stays as it was
  const file = splitTable('subgroup', head, rows).split('\n');
  assert.deepEqual([file[1], file[2], file[3]], ['# split kind: subgroup', `# note: ${CAVEAT.subgroup}`, 'study\tlog2FC']);
}

// ---------- no number depends on the kind ----------
const KINDS = ['study', 'domain', 'subgroup'] as const;
{
  const studies = splitStudies(crc, cs, 'study'), d = crossData(studies, { ...cs, rank: 'Genus' });
  const runs: Awaited<ReturnType<typeof crossStudyML>>[] = []; for (const unit of KINDS) runs.push(await crossStudyML(d, [LEARNERS.ridge], { unit, splitBy: 'study', draws: 50, shuffles: 0, folds: 3, repeats: 1, innerFolds: 3 }));
  const numbers = (o: (typeof runs)[number]) => JSON.stringify([o.cells.map(({ warnings: _, runs: r, ...c }) => [c, r.map(({ fitMs: _f, predictMs: _p, ...x }) => x)]), o.loso, o.taxa, o.studies]);
  assert.equal(numbers(runs[1]), numbers(runs[0])); assert.equal(numbers(runs[2]), numbers(runs[0]));
  const text = runs.map((o) => JSON.stringify([headline(o, 'ridge', 'auroc'), o.cells.flatMap((c) => c.warnings)]));
  // a program finds the same keys and columns whatever splits the samples; what the parts are stands in a field of its own
  for (const o of runs.slice(1)) {
    assert.deepEqual(resultTable(o).head, resultTable(runs[0]).head);
    const own = crossManifest(o, 'MADAME'), real = crossManifest(runs[0], 'MADAME');
    assert.deepEqual(own.studies, real.studies); assert.equal(own.splitKind, o.options.unit); assert.ok(!('splitKind' in real));
    assert.deepEqual(crossNotes(o).filter(([k]) => k === 'split kind'), [['split kind', o.options.unit]]);
  }
  assert.ok(!crossNotes(runs[0]).some(([k]) => k === 'split kind'));
  assert.match(text[0], /in studies it has not seen/); assert.match(text[1], /in domains it has not seen/); assert.match(text[2], /in subgroups it has not seen/);
  for (const t of text.slice(1)) assert.doesNotMatch(t, /(?<![a-z])stud(y|ies)(?![a-z])/i);
  assert.equal(CROSS_DEFAULTS.unit, 'study');

  const rows = d.studies.flatMap((s) => s.rows), y = d.studies.flatMap((s) => [...s.y]), of = d.studies.flatMap((s) => s.y.map(() => s.name)), samples = d.studies.flatMap((s) => s.samples), plans: string[] = [], texts: string[] = [];
  for (const unit of KINDS) {
    const o: PlanOptions = { scheme: 'study', folds: 5, repeats: 1, innerFolds: 3, seed: 1, studies: of, unit }, plan = makePlan(y, o), e = await evaluate({ rows, names: d.taxa, taxa: d.taxa.length }, y, samples, plan, [LEARNERS.ridge], { draws: 50, shuffles: 0 });
    plans.push(JSON.stringify([plan.repeats, e.metrics, e.runs.map((r) => r.prob)]));
    texts.push(checkPlan(y, { ...o, studies: of.map(() => 'one') }, { features: 1, groups: ['a', 'b'] }).error);
  }
  assert.ok(plans[1] === plans[0] && plans[2] === plans[0]);
  assert.match(texts[0], /one study only/); assert.match(texts[1], /one domain only/); assert.match(texts[2], /one subgroup only/);

  const args = { ds: crc, st: { ...cs, rank: 'Genus' as const }, variants: filterVariants(cs, true).slice(0, 1), covariates: [], studies: 'study', test: 'z' as const }, e = KINDS.map((unit) => evidence({ ...args, unit }));
  assert.deepEqual(e.map((x) => x.unit), [...KINDS]);
  const bare = e.map(({ unit: _, ...x }) => JSON.stringify(x)); assert.ok(bare[1] === bare[0] && bare[2] === bare[0]);
}
console.log('study identity: names, source, choices, words and equal numbers agree');
