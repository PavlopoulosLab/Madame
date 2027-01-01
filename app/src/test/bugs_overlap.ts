// What the overlap charts of the differential and the core page count: agreement in direction, what was not tested, the samples of a
// model, and cores of groups of different size. Every answer is worked out by hand.
import assert from 'node:assert/strict';
import { comparedSamples, groupCores, occurrence, share, wilson } from '../lib/core/occurrence';
import { exactIntersections, intersectionTable, membershipTable } from '../lib/core/sets';
import { figureTable } from '../lib/io/figureTable';
import { buildDesign } from '../lib/stats/lm';
import { consensusRows, type MethodDef, type MethodResult } from '../lib/methods/da';
import { addList } from '../features/overlap/addList';
import { fold, points } from '../features/overlap/Dumbbell';
import { agreement, methodSets } from '../features/overlap/methodSets';
import { MAX_LISTS } from '../features/lists/limits';
import type { Processed } from '../lib/core/types';
(globalThis as Record<string, unknown>).__APP_VERSION__ = 'test'; (globalThis as Record<string, unknown>).__REVISION__ = 'test';

// ---------- methods ----------
const methods: MethodDef[] = ['M1', 'M2', 'M3'].map((id) => ({ id, name: id, short: id, desc: '' }));
const up = { effect: 1, p: 0.001, q: 0.01 }, down = { effect: -1, p: 0.001, q: 0.01 }, no = { effect: 1, p: 0.5, q: 0.6 }, none = { effect: 0, p: NaN, q: NaN };
// the test says lower although the reported effect is above 0, as Wilcoxon can: the test counts
const turned = { effect: 1, p: 0.001, q: 0.01, toward: -1 }, edge = { effect: 1, p: 0.01, q: 0.05 };
const table: Record<string, MethodResult[]> = {
  agreeUp: [up, up, up], twoUp: [up, up, no], opposite: [up, down, no], majority: [down, down, up], alone: [no, no, down], silent: [no, no, no], untested: [up, up, none], turned: [up, turned, no], edge: [edge, no, no],
};
const taxa = Object.keys(table), rel = taxa.map(() => [0.1, 0.1]);
const da = consensusRows({ taxa, samples: ['a', 'b'], lineage: taxa.map(() => []), rel } as unknown as Processed, methods, Object.fromEntries(methods.map((m, k) => [m.id, taxa.map((t) => table[t][k])])), 0.05, taxa.map(() => 0), taxa.map(() => 0));
const words = { up: 'higher', down: 'lower' }, sets = (view: Parameters<typeof methodSets>[3]) => methodSets(da, methods, 0.05, view, words);
const bars = (view: Parameters<typeof methodSets>[3]) => Object.fromEntries(exactIntersections(sets(view)).map((x) => [x.key, x.entities]));
assert.deepEqual(bars('all'), { 111: ['agreeUp', 'majority'], 110: ['twoUp', 'opposite', 'untested', 'turned'], '001': ['alone'] });
assert.deepEqual(bars('up'), { 111: ['agreeUp'], 110: ['twoUp', 'untested'], 100: ['opposite', 'turned'], '001': ['majority'] });
assert.deepEqual(bars('down'), { '010': ['opposite', 'turned'], 110: ['majority'], '001': ['alone'] });
// the conflicts have a set per method and direction, and only for taxa with both directions
assert.deepEqual(sets('conflict').map((s) => [s.name, [...s.members]]), [['M1 ↑ higher', ['opposite', 'turned']], ['M1 ↓ lower', ['majority']], ['M2 ↓ lower', ['opposite', 'majority', 'turned']], ['M3 ↑ higher', ['majority']]]);
assert.deepEqual(bars('conflict'), { 1010: ['opposite', 'turned'], '0111': ['majority'] });
// all significant 7 (edge is not below 0.05, silent is not); only one method: alone; the agreement rule needs 2 of 3, more than the opposite, and a median effect that points the same way
assert.deepEqual(agreement(da, methods, 0.05), { significant: 7, consensus: 4, single: 1, conflicting: 3, untested: 1 });
assert.deepEqual(da.filter((r) => r.call !== 'ns').map((r) => [r.taxon, r.call]), [['agreeUp', 'up'], ['twoUp', 'up'], ['majority', 'down'], ['untested', 'up']]);
// no estimate is neither a yes nor a no, in the chart and in the file
assert.deepEqual(exactIntersections(sets('all')).find((x) => x.key === '110')!.unknown, [0, 0, 1]);
const whole = membershipTable(sets('all')), rowOf = (t: string) => whole.rows.find((r) => r[0] === t);
assert.deepEqual(rowOf('untested'), ['untested', 'yes', 'yes', 'no estimate']); assert.deepEqual(rowOf('twoUp'), ['twoUp', 'yes', 'yes', 'no']);
// the file has the numbers of the bars
assert.deepEqual(intersectionTable(sets('all')).rows.map((r) => [r[0], r[2], r[3], r[4]]), [['M1 & M2', 4, 6, 'M3: 1'], ['M1 & M2 & M3', 2, 2, ''], ['M3', 1, 3, '']]);
assert.deepEqual(methodSets([], methods, 0.05, 'conflict', words), []);

// ---------- samples ----------
assert.deepEqual(occurrence([0, 0.5, 0.25, 0, 1], [0, 1, 2, 4], 0), { n: 3, of: 4, mean: 0.4375, median: 0.375 });
assert.equal(occurrence([0, 0.02, 0.001, 0, 0.3], [0, 1, 2, 4], 0.001).n, 2, 'exactly the threshold is not above it');
assert.ok(Number.isNaN(share(occurrence([1], []))));
// R: prop.test(21, 46, correct = FALSE)$conf.int is 0.321547 0.598198, and 0 of 28 gives 0 0.120643
assert.deepEqual(wilson(21, 46).map((v) => +v.toFixed(4)), [0.3215, 0.5982]);
assert.deepEqual([wilson(0, 28)[0], +wilson(0, 28)[1].toFixed(4), wilson(5, 5)[1]], [0, 0.1206, 1]);
assert.deepEqual([points(0.335), points(-0.107), points(0), points(NaN), points(0.00002)], ['+33.5', '−10.7', '0.0', '–', '+0.002']);
assert.deepEqual([fold(0.01, 0.02), fold(0, 0.02), fold(0.001, 0.05)], ['×2.0', '–', '×50']);

// a model has only the samples with every field: s2 has no age, s5 is in a third group
const samples = ['s0', 's1', 's2', 's3', 's4', 's5', 's6'], meta = Object.fromEntries(samples.map((s, j) => [s, { g: ['A', 'B', 'A', 'B', 'A', 'C', 'B'][j], age: ['30', '41', '', '37', '52', '28', '60'][j] }]));
const d = buildDesign(samples, meta, { main: { name: 'g', type: 'categorical', reference: 'A' }, covariates: [{ name: 'age', type: 'numeric' }], standardise: true });
const col = d.mainCols.find((m) => m.label === 'B vs A')!.col;
assert.deepEqual(comparedSamples([0, 2, 4], [1, 3, 6], { d, col }), [[0, 4], [1, 3, 6]]);
assert.deepEqual(comparedSamples([0, 2, 4], [1, 3, 6], null), [[0, 2, 4], [1, 3, 6]]);

// ---------- cores of groups of different size ----------
// X: 4 of 5 in the large group and 1 of 2 in the small one; together 5 of 7, which would hide that it is no core of the small group
const core = groupCores(['X', 'Y', 'Z'], [[1, 1, 1, 1, 0, 1, 0], [0, 0, 0, 0, 1, 1, 1], [0.05, 0.05, 0.05, 0.05, 0.05, 1, 1]], [['large', [0, 1, 2, 3, 4]], ['small', [5, 6]]], 0.05, 0.8);
assert.deepEqual(core.map((g) => [g.group, g.of, g.shares, [...g.core]]), [['large', 5, [0.8, 0.2, 0], ['X']], ['small', 2, [0.5, 1, 1], ['Y', 'Z']]]);
assert.deepEqual([...groupCores(['X'], [[1]], [['empty', []]], 0, 0.8)[0].core], []);

// ---------- files and lists ----------
assert.deepEqual(figureTable([['groups', 'A\tand\nB']], ['x', 'y'], [['t', NaN]]).split('\n'), ['# MADAME: test (test)', '# groups: A and B', 'x\ty', 't\tNA']);
let lists: { id: string; name: string; taxa: string[]; source: string }[] = [];
const save = () => addList({ lists, setLists: (l) => { lists = l as typeof lists; } }, { name: 'Same', taxa: ['a'], source: 'test' });
for (let k = 0; k < MAX_LISTS; k++) save();
assert.deepEqual(lists.slice(0, 3).map((l) => l.name), ['Same', 'Same (2)', 'Same (3)']);
assert.match(save(), /already 10 lists/); assert.equal(lists.length, MAX_LISTS);
console.log('Overlap charts passed');
