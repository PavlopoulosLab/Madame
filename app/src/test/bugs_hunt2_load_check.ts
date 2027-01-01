// The second hunt, where no browser is needed: the groups of a comparison, filters on numbers, and the sentences of Check data.
import assert from 'node:assert/strict';
import { exampleDataset } from '../data/example';
import { completeness, losses, lossNotes, tally, tallyBy } from '../lib/core/completeness';
import { dataChecks, openPoints, inputChecks, studyDesign } from '../lib/core/checks';
import { defaultSettings, groupsAmong, levelsOf, sortLevels } from '../lib/core/defaults';
import { groupsOf, processDataset } from '../lib/core/process';
import { describeFilters, keptSamples } from '../lib/core/subset';
import type { Dataset, Settings } from '../lib/core/types';
import { checkTable } from '../lib/core/validate';

// numbers stand in the order of their value, also in names
assert.deepEqual(sortLevels(['10', '2', '1']), ['1', '2', '10']);
assert.deepEqual(sortLevels(['0.5', '-1', '0.25', '-2']), ['-2', '-1', '0.25', '0.5']);
assert.deepEqual(sortLevels(['case', 'Control', 'Case']), ['Case', 'case', 'Control']); // a misspelt group does not come before the real one
assert.deepEqual(sortLevels(['week 10', 'week 2', 'Baseline']), ['Baseline', 'week 2', 'week 10']);

// a group that is still there keeps its side, whatever its place in the alphabet
assert.deepEqual(groupsAmong(['Case', 'Control'], { groupA: 'Control', groupB: 'Case' }), { groupA: 'Control', groupB: 'Case' });
assert.deepEqual(groupsAmong(['Case'], { groupA: 'Control', groupB: 'Case' }), { groupA: '', groupB: 'Case' });
assert.deepEqual(groupsAmong(['Case', 'Control'], { groupA: '', groupB: 'Case' }), { groupA: 'Control', groupB: 'Case' });
assert.deepEqual(groupsAmong(['CD', 'UC'], { groupA: 'Healthy', groupB: 'CD' }), { groupA: 'UC', groupB: 'CD' });
assert.deepEqual(groupsAmong(['Ctrl', 'Disease'], { groupA: 'Control', groupB: 'Case' }), { groupA: 'Ctrl', groupB: 'Disease' });
assert.deepEqual(groupsAmong([], { groupA: 'Control', groupB: 'Case' }), { groupA: '', groupB: '' });

const made = (groups: string[], ages?: string[]): Dataset => {
  const samples = groups.map((_, j) => `s${j + 1}`), features = Array.from({ length: 15 }, (_, i) => `t${i}`);
  return { name: 'made', source: 'test', samples, features, counts: features.map((_, i) => samples.map((_, j) => 400 + ((i * 37 + j * 53 + i * j * 7) % 160))), isRelative: false, taxonomy: {}, notes: [], ref: { kind: 'upload' },
    metadata: Object.fromEntries(samples.map((s, j) => [s, { group: groups[j], ...(ages && { age: ages[j] }) }])), metaFields: ['group', ...(ages ? ['age'] : [])] };
};
const repeat = (g: string, n: number) => Array.from({ length: n }, () => g);
const look = (ds: Dataset, more: Partial<Settings> = {}) => {
  const st = { ...defaultSettings(ds), minPrevalence: 0, ...more }, proc = processDataset(ds, st), groups = groupsOf(ds, proc.samples, st.groupField), idxA = groups.get(st.groupA) ?? [], idxB = groups.get(st.groupB) ?? [];
  const checks = dataChecks({ dsAll: ds, ds, proc, st, idxA, idxB }), design = studyDesign({ proc, ds, st, idxA, idxB, design: null }, checks, idxA.length > 1 && idxB.length > 1);
  const count = completeness(ds, ds, proc, st, null), whole = tally(count, st, 'all'), rows = tallyBy(count, ds, st, 'group');
  return { st, checks, points: openPoints({ input: inputChecks(checks), design }), notes: lossNotes(count, rows, whole, losses(count, rows, whole, ds, proc, ''), ds, st, 'group') };
};

const doses = made([...repeat('10', 3), ...repeat('1', 3), ...repeat('2', 3)]);
doses.metadata = Object.fromEntries(doses.samples.map((s) => [s, { group: doses.metadata[s].group === '1' ? 'dose 1' : `dose ${doses.metadata[s].group}` }]));
assert.deepEqual(levelsOf(doses, 'group'), ['dose 1', 'dose 2', 'dose 10']);
assert.deepEqual([defaultSettings(doses).groupA, defaultSettings(doses).groupB], ['dose 1', 'dose 2']);

// two samples in each group are few, but not too few for the tests; one is
assert.equal(look(made(['A', 'A', 'B', 'B'])).notes.find((n) => n.id === 'few'), undefined);
assert.match(look(made(['A', 'A', 'A', 'B'])).notes.find((n) => n.id === 'few')!.text, /1 in B\. At least 2 are needed in each group/);

// samples without a group: one point, and a sentence that says what happens to them
const open = look(made([...repeat('A', 8), ...repeat('B', 8), '', 'NA', 'unknown']));
assert.equal(open.points.filter((p) => p.id === 'metadata').length, 1);
assert.equal(open.points.filter((p) => p.kind === 'missing').length, 0);
assert.deepEqual(open.notes.map((n) => n.text), ['3 samples have no group and are left out.']);

// a range that keeps the samples without a value says so in the methods text
const aged = made([...repeat('A', 4), ...repeat('B', 4)], ['20', '', '30', 'NA', '40', '50', '60', '70']), rule = { kind: 'range' as const, field: 'age', min: 25, max: 60 };
assert.deepEqual(keptSamples(aged, { filters: [{ ...rule, keepMissing: true }] }), ['s2', 's3', 's4', 's5', 's6', 's7']);
assert.equal(describeFilters({ filters: [{ ...rule, keepMissing: true }] }), 'age 25–60 or without a value');
assert.equal(describeFilters({ filters: [rule] }), 'age 25–60');

// one sample is no plural, and no message names a place that is not on the page
const one = look(made(['A']));
assert.deepEqual(one.checks.filter((c) => c.id === 'samples' || c.id === 'reads').map((c) => c.title.replace(/[\d,]+/, 'N')), ['The sample can be analysed', 'N reads in the sample']);
const told = checkTable('id\ts1\ts2\nt1\t4\t5', 'x.tsv', { ...made(['A', 'B']), source: 'table', samplesInRows: false } as Parameters<typeof checkTable>[2]).map((i) => i.text).join(' ');
assert.match(told, /under “More files”/); assert.doesNotMatch(told, /slot/);

// the example opens with the comparison it always had
const { groupField, groupA, groupB } = defaultSettings(exampleDataset());
assert.deepEqual([groupField, groupA, groupB], ['diagnosis', 'Control', 'IBD']);
console.log('Load data, Check data and settings of the second hunt passed');
