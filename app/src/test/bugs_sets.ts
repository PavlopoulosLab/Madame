// Overlaps of sets: both ways of counting against a count by brute force, and what is not known is never a "no".
import assert from 'node:assert/strict';
import { arrange, exactIntersections, inclusiveIntersections, inOrder, intersectionTable, membershipTable, nameOf, type EntitySet } from '../lib/core/sets';
import { mulberry32 } from '../lib/stats/stats';

const make = (o: Record<string, string>): EntitySet[] => Object.entries(o).map(([id, m]) => ({ id, name: id, members: new Set(m.split(' ').filter(Boolean)) }));
const sizes = (l: { key: string; entities: string[] }[]) => Object.fromEntries(l.map((x) => [x.key, x.entities.length]));

const abc = make({ A: 'a b c d e', B: 'b c d f', C: 'd e' });
assert.deepEqual(sizes(exactIntersections(abc)), { 100: 1, 110: 2, 111: 1, 101: 1, '010': 1 });
assert.deepEqual(sizes(inclusiveIntersections(abc).list), { 100: 5, 110: 3, 111: 1, 101: 2, '010': 4 });
// AB occurs only inside ABC and ABD, and still has its own inclusive count
const abcd = make({ A: 'x y', B: 'x y', C: 'x', D: 'y' });
assert.deepEqual(sizes(inclusiveIntersections(abcd).list), { 1110: 1, 1101: 1, 1100: 2 });
assert.deepEqual(exactIntersections(make({ A: '', B: '' })), []);
assert.deepEqual(inclusiveIntersections([]).list, []);

// against brute force: every non-empty combination of 6 random sets has the entities of one listed combination
const rng = mulberry32(7), all = Array.from({ length: 120 }, (_, i) => `t${i}`);
const six = make(Object.fromEntries('ABCDEF'.split('').map((id, k) => [id, all.filter(() => rng() < 0.15 + k * 0.1).join(' ')])));
const exact = exactIntersections(six), inc = inclusiveIntersections(six, exact).list;
assert.equal(exact.reduce((n, x) => n + x.entities.length, 0), new Set(six.flatMap((s) => [...s.members])).size);
for (let m = 1; m < 64; m++) {
  const key = m.toString(2).padStart(6, '0'), within = six.filter((_, k) => key[k] === '1'), without = six.filter((_, k) => key[k] === '0');
  const inside = all.filter((t) => within.every((s) => s.members.has(t))), only = inside.filter((t) => !without.some((s) => s.members.has(t)));
  assert.deepEqual([...(exact.find((x) => x.key === key)?.entities ?? [])].sort(), [...only].sort(), key);
  if (inside.length) assert.ok(inc.some((x) => x.entities.length === inside.length && inside.every((t) => x.entities.includes(t))), key);
  const listed = inc.find((x) => x.key === key);
  if (listed) assert.deepEqual([...listed.entities].sort(), [...inside].sort(), key);
}

// many sets and entities: no 2^n
const many = make(Object.fromEntries(Array.from({ length: 40 }, (_, k) => [`S${k}`, all.filter((_, i) => (i + k) % 3 === 0).join(' ')])));
assert.equal(exactIntersections(many).length, 3);

// more combinations than are worked out: none that occurs is missing, and the largest bar is still the largest set
const wide = make(Object.fromEntries(Array.from({ length: 20 }, (_, k) => [`S${k}`, Array.from({ length: 300 }, (_, i) => `e${i}`).filter(() => rng() < 0.8).join(' ')])));
const seen = exactIntersections(wide), cut = inclusiveIntersections(wide, seen), keys = new Set(cut.list.map((i) => i.key));
assert.ok(cut.cut && seen.every((i) => keys.has(i.key)));
assert.equal(Math.max(...cut.list.map((i) => i.entities.length)), Math.max(...wide.map((s) => s.members.size)));
assert.ok(intersectionTable(wide).rows.every((r) => typeof r[3] === 'number'));

// not known is not "no"
const u: EntitySet[] = [abc[0], { ...abc[2], unknown: new Map([['a', 'filtered'], ['b', 'absent']] as const) }];
assert.deepEqual(exactIntersections(u).find((x) => x.key === '10')!.unknown, [0, 2]);
assert.deepEqual(membershipTable(u, ['a', 'b', 'c', 'd']).rows.map((r) => r[2]), ['removed by a filter before the test', 'not in this table', 'no', 'yes']);

const o = { sort: 'size' as const, minSize: 1, minDegree: 1, maxDegree: 3, limit: 20 }, x = exactIntersections(abc);
assert.deepEqual(arrange(x, o).shown.map((i) => i.key), ['110', '111', '101', '100', '010']);
assert.deepEqual(arrange(x, { ...o, sort: 'degree' }).shown.map((i) => i.key), ['111', '110', '101', '100', '010']);
assert.deepEqual([arrange(x, { ...o, minDegree: 2, limit: 2 }).shown.length, arrange(x, { ...o, minDegree: 2, limit: 2 }).filtered, arrange(x, { ...o, minDegree: 2, limit: 2 }).beyond], [2, 2, 1]);
assert.deepEqual(inOrder(abc, ['C']).map((s) => s.id), ['C', 'A', 'B']);
assert.deepEqual(inOrder(abc, 'size').map((s) => s.id), ['A', 'B', 'C']);
assert.equal(nameOf(abc, { key: '110', degree: 2 }, 'exact'), 'A and B only');
assert.deepEqual(intersectionTable(abc).rows[0].slice(0, 4), ['A & B', 2, 2, 3]);
console.log('Overlaps of sets passed');
