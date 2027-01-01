// "How many samples can be analysed?": every sample is counted once, and the count is that of the model itself.
import assert from 'node:assert/strict';
import { defaultSettings } from '../lib/core/defaults';
import { completeness, designWith, FATES, losses, lossNotes, missingBy, NO_VALUE, tally, tallyBy } from '../lib/core/completeness';
import { covariateFields, namesBatch, resolveDesign } from '../lib/core/design';
import { processDataset } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';

// three studies of 12, 8 and 6 samples, and 4 samples without a study. Control and case take turns; the last two of A are "other".
// North has every value, B has no age, C lacks the age of its controls. sex is missing twice; "none" is no number but a real drug.
const plan: [study: string, n: number][] = [['A', 12], ['B', 8], ['C', 6], ['', 4]];
const samples: string[] = [], metadata: Dataset['metadata'] = {};
for (const [study, n] of plan) for (let k = 0; k < n; k++) {
  const id = `${study || 'x'}${k}`, control = k % 2 === 0;
  samples.push(id);
  metadata[id] = { study, group: study === 'A' && k >= 10 ? 'other' : control ? 'control' : 'case', age: study === 'B' || (study === 'C' && control) ? 'NA' : k === 3 && study === 'A' ? 'none' : String(30 + ((k * 7) % 11) + samples.length % 3),
    sex: id === 'A0' || id === 'B1' ? '' : k % 4 < 2 ? 'f' : 'm', drug: k % 3 ? 'none' : 'aspirin', person: id === 'A1' ? 'unknown' : `p${Math.floor(samples.length / 2)}` };
}
const features = Array.from({ length: 8 }, (_, i) => `T${i}`);
const ds: Dataset = { name: 'made', source: 'test', samples, features, counts: features.map((_, i) => samples.map((s, j) => (s === 'A2' ? 1 : 100 + ((i * 31 + j * 17) % 50)))), taxonomy: {}, metadata, metaFields: Object.keys(metadata.A0), isRelative: false, notes: [] };
const st: Settings = { ...defaultSettings(ds), groupField: 'group', groupA: 'control', groupB: 'case', minDepth: 100, minPrevalence: 0 }, proc = processDataset(ds, st);
assert.ok(!proc.samples.includes('A2'), 'A2 is too shallow');

const look = (covariates: string[], block = '') => { const design = covariates.length || block ? designWith(st, covariates, block) : null, c = completeness(ds, ds, proc, st, design); return { design, c, whole: tally(c, st, 'all'), rows: tallyBy(c, ds, st, 'study') }; };
const sum = (n: Record<string, number>) => FATES.reduce((t, f) => t + n[f], 0);

// without covariates: 30 samples, 1 too shallow, 2 in the other group
const plain = look([]);
assert.deepEqual(plain.whole.n, { used: 27, missing: 0, other: 2, filtered: 1 });
assert.deepEqual(plain.rows.map((r) => [r.level, r.total, r.n.used]), [['A', 12, 9], ['B', 8, 8], ['C', 6, 6], [NO_VALUE, 4, 4]]);

// counted by hand: age takes A3 ("none" is no number), all of B and the 3 controls of C; sex takes A0 as well (B1 is gone already)
const aged = look(['age', 'sex']);
assert.deepEqual(aged.whole.n, { used: 29 - 1 - 8 - 3 - 1, missing: 13, other: 0, filtered: 1 });
assert.deepEqual(aged.rows.map((r) => r.n.used), [9, 0, 3, 4]);
assert.deepEqual(aged.rows[2].before, [3, 3]); assert.deepEqual(aged.rows[2].after, [0, 3]);
assert.equal(look(['drug']).whole.n.missing, 0, 'no drug is an answer');

for (const fields of [[], ['age'], ['sex'], ['drug'], ['age', 'sex', 'drug'], ['study', 'age']]) {
  const { design, c, whole, rows } = look(fields);
  // mutually exclusive: the parts make up the whole, in every row
  for (const r of [whole, ...rows]) assert.equal(sum(r.n), r.total, `${fields}: ${r.level}`);
  for (const f of FATES) assert.equal(rows.reduce((t, r) => t + r.n[f], 0), whole.n[f]);
  // the same samples as in the matrix of the model, one by one
  if (!design) continue;
  const fit = resolveDesign(ds, proc, { ...st, design });
  assert.ok(fit?.ok, fields.join());
  assert.deepEqual(fit.d.samples.map((j) => proc.samples[j]), c.samples.filter((r) => r.fate === 'used').map((r) => r.sample));
}
// a sample that the user took out is filtered, whatever its metadata lack
const fewer = { ...ds, samples: samples.filter((s) => s !== 'B0'), counts: ds.counts.map((r) => r.filter((_, j) => samples[j] !== 'B0')) };
assert.equal(completeness(ds, fewer, processDataset(fewer, st), st, aged.design).samples.find((r) => r.sample === 'B0')!.fate, 'filtered');

// what is said about it
const say = (fields: string[], block = '') => { const { c, whole, rows } = look(fields, block), loss = losses(c, rows, whole, ds, proc, block); return { loss, text: Object.fromEntries(lossNotes(c, rows, whole, loss, ds, st, 'study').map((n) => [n.id, n.text])) }; };
const both = say(['age', 'sex']);
assert.deepEqual([both.loss.gone, both.loss.thin], [['B'], ['C']]);
assert.match(both.text.gone, /^B loses every sample: age is not recorded there/);
assert.match(both.text.population, /16 of 29 are left/);
// 13 controls and 14 cases before; 5 controls (A4, A6, A8, two without a study) and 9 cases after: 38% and 64%
assert.deepEqual([aged.whole.before, aged.whole.after], [[13, 14], [5, 9]]);
assert.match(both.text.uneven, /38% of control and 64% of case can be used/);
assert.equal(say([]).text.population, undefined);
// repeated samples: a missing ID is named, and with the ID in the model the sample is left out
assert.match(look([], 'person').c.fields.join(), /person/);
assert.match(say([], 'person').text.subject, /^1 sample has no person, .*it repeats a subject, and they are left out/);

// by field: the numbers of the matrix are those of the chips
const m = missingBy(aged.c, ds, ['age', 'sex'], 'study');
assert.deepEqual(m.rows.map((r) => r.missing), [[1, 8, 3, 0], [1, 1, 0, 0]]);
assert.deepEqual(m.levels.map((l) => l.of), [11, 8, 6, 4]);

// one group or no metadata: nothing to compare, and nothing breaks
const bare = { ...ds, metaFields: [], metadata: {} }, none = completeness(bare, bare, { samples: [] }, { ...st, groupField: '' }, null);
assert.deepEqual(tally(none, st, 'all').n, { used: 0, missing: 0, other: 0, filtered: 30 });
assert.deepEqual(completeness({ ...bare, samples: [] }, { ...bare, samples: [] }, { samples: [] }, st, null).samples, []);

assert.deepEqual(covariateFields(ds, 'group', 'person'), ['study', 'age', 'sex', 'drug']);
assert.deepEqual(['batch', 'SequencingBatch', 'study_id', 'cohort_age', 'days_on_study', 'sex'].map(namesBatch), [true, true, true, false, false, false]);
console.log('Samples that can be analysed passed');
