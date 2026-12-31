// Read depth of the compared groups. The reference values come from validation/consensus_benchmark/depth_check.R.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { dataChecks, studyDesign } from '../lib/core/checks';
import { defaultSettings } from '../lib/core/defaults';
import { resolveDesign } from '../lib/core/design';
import { diagnostics } from '../lib/core/diagnostics';
import { groupsOf, processDataset } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';
import { differential, buildContext } from '../../server/analysis';

const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const example = (id: string): Dataset => JSON.parse(readFileSync(`public/examples/${id}.json`, 'utf8'));
const look = (ds: Dataset, over: Partial<Settings>) => {
  const st = { ...defaultSettings(ds), ...over }, proc = processDataset(ds, st), g = groupsOf(ds, proc.samples, st.groupField), info = resolveDesign(ds, proc, st);
  const c = { dsAll: ds, ds, proc, st, idxA: g.get(st.groupA) ?? [], idxB: g.get(st.groupB) ?? [], design: info?.ok ? info : null };
  return { ...diagnostics(c), shown: studyDesign(c, dataChecks(c), true).depth };
};
const design = (main: string, over = {}) => ({ design: { enabled: true, main, covariates: [], block: '', standardise: true, ...over } as Settings['design'] });

// the lean and obese twins: less than 1.5-fold, but depth goes along with the group
const twins = example('twins'), pair = { groupField: 'phenotype', groupA: 'Lean', groupB: 'Obese' };
{
  const { depth, shown, points } = look(twins, pair);
  assert.deepEqual(depth!.groups.map((g) => [g.group, g.samples, g.median, g.subjects]), [['Lean', 56, 1794, undefined], ['Obese', 175, 1604, undefined]]);
  near(depth!.ratio, 1.483999, 1e-6);
  near(depth!.p!, 0.00479796, 1e-8);
  assert.deepEqual([depth!.deeper, depth!.impact, points.find((p) => p.kind === 'depth')?.title], ['Lean', 'review', 'Mean read depth differs 1.48-fold between the groups']);
  assert.deepEqual(shown, depth);
  const all = look(twins, { ...pair, minDepth: 0, minPrevalence: 0 }).depth!;
  near(all.ratio, 1.467251, 1e-6);
  near(all.p!, 0.01144707, 1e-8);
  assert.equal(all.impact, 'low');
}
// a design formula compares the same depths; a number has no groups
assert.deepEqual(look(twins, { ...pair, ...design('phenotype') }).depth, look(twins, pair).depth);
const diet = example('dietswap'), nations = { groupField: 'nationality', groupA: 'AAM', groupB: 'AFR' };
assert.equal(look(diet, nations).depth, null, 'signals of a microarray have no read depth');
// repeated samples: one mean for each subject. The same numbers, taken as counts for this check
{
  const counted: Dataset = { ...diet, isRelative: false, measure: undefined }, d = look(counted, { ...nations, minDepth: 0 }).depth!;
  assert.equal(look(counted, { ...nations, ...design('timepoint') }).depth, null);
  assert.deepEqual(d.groups.map((g) => [g.samples, g.subjects]), [[123, 21], [99, 17]]);
  near(d.ratio, 1.214082, 1e-6);
  near(d.p!, 0.01910738, 1e-8);
}
// no table for proportions, nor for one group; a P that cannot be computed is null
assert.equal(look(example('crc_zeller'), {}).depth, null);
assert.equal(look(twins, { ...pair, groupB: 'Lean' }).depth, null);
{
  const samples = ['a', 'b', 'c', 'd'], ds = (counts: number[][]) => ({ name: 'made', source: 'test', samples, features: ['x', 'y'], counts, taxonomy: {}, metaFields: ['group'], metadata: Object.fromEntries(samples.map((s, i) => [s, { group: i < 2 ? 'A' : 'B' }])), isRelative: false, notes: [] }) as Dataset;
  const st = { groupField: 'group', groupA: 'A', groupB: 'B', minDepth: 0, minPrevalence: 0 };
  const even = look(ds([[60, 40, 50, 30], [40, 60, 50, 70]]), st), deep = look(ds([[60, 40, 100, 90], [40, 60, 90, 110]]), { ...st, ...design('group') });
  assert.deepEqual([even.depth!.ratio, even.depth!.p, even.depth!.impact], [1, null, 'low']);
  // each group rarefied to a depth of its own: no P, but the depths are apart
  const apart = look(ds([[60, 40, 70, 50], [40, 60, 70, 90]]), st);
  assert.deepEqual([apart.depth!.ratio, apart.depth!.p, apart.depth!.impact], [1.4, null, 'review']);
  assert.deepEqual([deep.depth!.impact, deep.points.some((p) => p.kind === 'depth')], ['review', true]);
}
// a small difference counts once it is clear, but not below 1.1-fold
{
  const n = 40, samples = Array.from({ length: 2 * n }, (_, i) => 's' + i), of = (factor: number) => {
    const reads = samples.map((_, i) => (1000 + 5 * (i % n)) * (i < n ? 1 : factor));
    const ds = { name: 'made', source: 'test', samples, features: ['x', 'y'], counts: [reads.map((r) => r * 0.4), reads.map((r) => r * 0.6)], taxonomy: {}, metaFields: ['group'], metadata: Object.fromEntries(samples.map((s, i) => [s, { group: i < n ? 'A' : 'B' }])), isRelative: false, notes: [] } as Dataset;
    return look(ds, { groupField: 'group', groupA: 'A', groupB: 'B', minDepth: 0, minPrevalence: 0 }).depth!;
  };
  assert.deepEqual([1.09, 1.11, 1.6].map((f) => [of(f).impact, of(f).p! < 0.01]), [['low', true], ['review', true], ['review', true]]);
}
// the API
{
  const table = ['id\ta\tb\tc\td\te\tf', 'x\t50\t60\t70\t90\t80\t95', 'y\t50\t45\t60\t70\t85\t75'].join('\n'), metadata = 'id\tgroup\na\tA\nb\tA\nc\tA\nd\tB\ne\tB\nf\tB';
  const settings = { groupField: 'group', groupA: 'A', groupB: 'B', minDepth: 0, minPrevalence: 0 };
  const { depth } = differential(buildContext({ table, metadata, settings })).designChecks;
  assert.deepEqual([depth!.groups.map((g) => g.samples), depth!.ratioOfMeans, depth!.impact], [[3, 3], 1.47761, 'low']);
  assert.equal(differential(buildContext({ table, metadata, settings, measure: 'proportions' } as never)).designChecks.depth, null);
}
console.log('Read depth of the compared groups passed');
