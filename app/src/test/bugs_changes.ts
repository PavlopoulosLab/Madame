// "How does the result change?": the pairs are those of the model, and what is missing is never an effect of zero.
import assert from 'node:assert/strict';
import { defaultSettings } from '../lib/core/defaults';
import { processDataset } from '../lib/core/process';
import type { Dataset, Settings } from '../lib/core/types';
import { apart, byChange, changesTable, counts, judge, tested, type Comparison } from '../lib/methods/changes';
import { evidence, filterVariants } from '../lib/methods/evidence';
import { mulberry32, randNormal } from '../lib/stats/stats';

Object.assign(globalThis, { __APP_VERSION__: 'test', __REVISION__: 'test' });
const near = (a: number, b: number, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

// ---------- reading a comparison ----------
const v = (effect: number, q: number, p = q / 2) => ({ effect, p, q });
const c: Comparison = { id: 'x', label: 'X', from: 'before', to: 'after', why: 'Made up.', pName: 'FDR', quantities: ['q', 'effect', 'rank'], rows: [
  { taxon: 'stays', from: v(2, 0.001), to: v(1.8, 0.002) }, { taxon: 'goes', from: v(1, 0.049), to: v(0.9, 0.05) }, { taxon: 'comes', from: v(1, 0.2), to: v(1, 0.01) },
  { taxon: 'turns', from: v(-0.5, 0.01), to: v(0.5, 0.04) }, { taxon: 'never', from: v(0.1, 0.9), to: v(0, 0.9) },
  { taxon: 'filtered', from: v(3, 1e-9), to: null, lostBecause: 'removed by the other filter' }, { taxon: 'unfit', from: v(1, 0.01), to: v(NaN, NaN, NaN) }] };
const j = new Map(judge(c, 0.05).map((r) => [r.taxon, r]));
assert.deepEqual([...j.values()].map((r) => r.outcome), ['both', 'lost', 'gained', 'both', 'neither', 'apart', 'apart']); // 0.05 itself is not below 0.05
assert.deepEqual([...j].filter(([, r]) => r.turned).map(([t]) => t), ['turns']); // an effect of exactly 0 has no direction
assert.deepEqual(counts([...j.values()]), { both: 2, lost: 1, gained: 1, neither: 1, apart: 2, turned: 1, turnedFound: 1 });
assert.deepEqual(tested(c), [7, 5]);
// ranks only among the five that can be compared, so the filtered taxon does not push the others down
assert.deepEqual(['stays', 'turns', 'goes', 'comes', 'never'].map((t) => j.get(t)!.ranks), [[1, 1], [2, 3], [3, 4], [4, 2], [5, 5]]);
assert.equal(j.get('filtered')!.ranks, null);
assert.deepEqual(judge({ ...c, rows: [c.rows[0], { ...c.rows[0], taxon: 'same' }, c.rows[4]] }, 0.05).map((r) => r.ranks![0]), [1, 1, 3]);
assert.deepEqual([...j.values()].sort(byChange).slice(0, 3).map((r) => r.taxon), ['comes', 'turns', 'goes']); // what changes first, then the smallest FDR, then the name
// without comparable effects a direction is not judged, and a missing effect does not matter
const onlyP = judge({ ...c, quantities: ['q', 'rank'], rows: [c.rows[3], { taxon: 'p', from: v(NaN, 0.01), to: v(NaN, 0.2) }] }, 0.05);
assert.deepEqual(onlyP.map((r) => [r.outcome, r.turned]), [['both', false], ['lost', false]]);
assert.deepEqual(judge({ ...c, rows: [] }, 0.05), []);

const lines = changesTable(c, [...j.values()], 0.05, new Set(['goes']), []).split('\n'), body = lines.filter((l) => !l.startsWith('#')).map((l) => l.split('\t'));
const row = (t: string) => body.find((r) => r[0] === t)!;
assert.ok(body.every((r) => r.length === body[0].length));
assert.deepEqual(row('filtered').slice(1, 9), ['3', '5e-10', '1e-9', 'NA', 'NA', 'NA', 'NA', 'NA']);
assert.deepEqual(row('filtered').slice(9), ['cannot be compared', 'NA', 'removed by the other filter', 'no']);
assert.equal(row('goes').at(-1), 'yes'); assert.equal(row('turns')[10], 'opposite');
assert.ok(lines.some((l) => l === '# tested: 7 on the first side, 5 on the second'));

// labels: in order, apart, within the limits, and not moved when there is room
assert.deepEqual(apart([10, 50, 90], 12, 0, 100), [10, 50, 90]);
assert.deepEqual(apart([50, 50, 50], 10, 0, 100), [40, 50, 60]);
const ys = Array.from({ length: 30 }, (_, i) => 300 * ((i * 37) % 31) / 90), at = apart(ys, 10, 0, 300), order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b] || a - b);
order.forEach((i, k) => { if (k) assert.ok(at[i] - at[order[k - 1]] >= 10 - 1e-9); });
assert.ok(Math.min(...at) >= 0 && Math.max(...at) <= 300);

// ---------- what the robustness page makes ----------
const N = 60, rng = mulberry32(9), samples = Array.from({ length: N }, (_, k) => `s${k}`), age = samples.map((_, k) => 40 + (k % 2) * 12 + 6 * randNormal(rng));
const features = ['Group', 'Aged', 'Rare', ...Array.from({ length: 20 }, (_, i) => `Other${i}`)];
const count = features.map((f, i) => samples.map((_, k) => (f === 'Rare' ? (k % 10 === 1 || k % 10 === 3 ? 60 : 0) : Math.round(200 * (1 + (i % 3)) * Math.exp((f === 'Group' ? (k % 2) * 2 : f === 'Aged' ? (age[k] - 46) * 0.12 : 0) + 0.3 * randNormal(rng))))));
const metadata: Dataset['metadata'] = Object.fromEntries(samples.map((s, k) => [s, { group: k % 2 ? 'case' : 'control', age: k < 8 ? 'NA' : age[k].toFixed(2), batch: String(1 + Math.floor(k / 20)), town: `t${1 + Math.floor(k / 20)}` }]));
const made = (isRelative: boolean): Dataset => { const sum = samples.map((_, k) => count.reduce((t, r) => t + r[k], 0)); return { name: 'made', source: 'test', samples, features, counts: isRelative ? count.map((r) => r.map((x, k) => x / sum[k])) : count, taxonomy: {}, metadata, metaFields: ['group', 'age', 'batch', 'town'], isRelative, notes: [] }; };
const settings = (ds: Dataset, more: Partial<Settings> = {}): Settings => ({ ...defaultSettings(ds), groupField: 'group', groupA: 'control', groupB: 'case', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 0, ...more });
const run = (ds: Dataset, covariates: string[], more: Partial<Settings> = {}) => { const st = settings(ds, more); return evidence({ ds, st, variants: filterVariants(st, ds.isRelative), covariates, studies: '', test: 'z' }); };

for (const relative of [false, true]) {
  const ds = made(relative), e = run(ds, ['age', 'batch']), labels = e.changes.map((x) => x.label);
  assert.deepEqual(labels.slice(0, 3), ['Without and with age and batch', 'Without and with age', 'Without and with batch']);
  assert.ok(labels.slice(3).every((l) => l.startsWith('Filter: ')));
  const one = e.changes[1];
  assert.deepEqual(one.samples, [52, 52]); // both sides on the samples that have an age
  // the unadjusted effect is the difference of the mean log-ratios of these samples, worked out here without the model
  const proc = processDataset(ds, { ...settings(ds), normalisation: 'relative' });
  for (const r of one.rows) {
    const clr = proc.clr[proc.taxa.indexOf(r.taxon)].slice(8), mean = (odd: number) => { const x = clr.filter((_, k) => k % 2 === odd); return x.reduce((a, b) => a + b, 0) / x.length; };
    near(r.from!.effect, (mean(1) - mean(0)) / Math.LN2);
  }
  // they are the numbers that the table shows
  const shown = e.rows.find((r) => r.taxon === 'Group')!, drawn = one.rows.find((r) => r.taxon === 'Group')!;
  near(shown.covariates[0]!.without, drawn.from!.effect); near(shown.covariates[0]!.effect, drawn.to!.effect);
  assert.equal(judge(one, 0.05).find((r) => r.taxon === 'Aged')!.outcome, 'lost');
  assert.match(e.changes[2].why, /before and after a batch correction/); assert.doesNotMatch(one.why, /batch/);

  // another filter: what it removes stands apart with its reason and is not zero
  const strict = e.changes.find((x) => x.label === 'Filter: in at least 30% of samples')!, rare = judge(strict, 0.05).find((r) => r.taxon === 'Rare')!;
  assert.deepEqual([rare.outcome, rare.to, rare.lostBecause], ['apart', null, 'removed by the other filter']);
  assert.ok(rare.from);
  assert.deepEqual(tested(strict), [23, 22]);
  assert.equal(strict.quantities.includes('effect'), !relative); // LinDA has comparable effects, a plain log-ratio has not
  if (relative) assert.match(strict.why, /Effects are not compared/);
}
// two fields that say the same cannot enter together: no comparison, and the reason
const tied = run(made(false), ['batch', 'town']);
assert.match(tied.together, /singular/); assert.ok(!tied.changes.some((x) => /and town/.test(x.label)));
// a design formula is compared with itself without its covariates, and then with one more field
const design = { enabled: true, main: 'group', mainAsFactor: true, covariates: ['age'], block: '', standardise: true }, own = run(made(false), ['batch'], { design });
assert.deepEqual(own.changes.slice(0, 2).map((x) => [x.from, x.to]), [['Unadjusted', 'Adjusted for age'], ['Your design', 'Your design and batch']]);
near(own.changes[0].rows.find((r) => r.taxon === 'Group')!.to!.effect, own.changes[1].rows.find((r) => r.taxon === 'Group')!.from!.effect);
// nothing found: nothing to compare
assert.deepEqual(run(made(false), ['age'], { alpha: 1e-90 }).changes, []);
console.log('Changes of the result passed');
