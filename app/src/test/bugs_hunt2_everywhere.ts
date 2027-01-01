// What holds for every page, without a browser: the order of times in words, names that are shortened, and the power of many taxa.
import { strict as assert } from 'node:assert';
import type { Dataset } from '../lib/core/types';
import { detectLongitudinal, inTimeOrder } from '../lib/methods/longitudinal';
import { bhLevels, changedSpread, daPower, daSampleSize } from '../lib/methods/power';
import { SIZES, powerTaxa } from '../lib/methods/powerTaxa';
import { shortNames } from '../ui/format';
import { axisLabels } from '../ui/scales';

// ---------- times in words ----------
assert.deepEqual(inTimeOrder(['after', 'before']), ['before', 'after']);
assert.deepEqual(inTimeOrder(['post-treatment', 'during treatment', 'pre-treatment']), ['pre-treatment', 'during treatment', 'post-treatment']);
assert.deepEqual(inTimeOrder(['week 4', 'follow-up', 'baseline']), ['baseline', 'week 4', 'follow-up']);

// ---------- which field is the time ----------
const subjects = ['a', 'a', 'b', 'b', 'c', 'c'], samples = subjects.map((_, j) => `s${j}`);
const withFields = (fields: Record<string, string[]>): Dataset => ({
  name: 'made', source: 'test', samples, features: ['x'], counts: [samples.map(() => 1)], isRelative: false, notes: [], taxonomy: {},
  metaFields: Object.keys(fields), metadata: Object.fromEntries(samples.map((s, j) => [s, Object.fromEntries(Object.entries(fields).map(([f, v]) => [f, v[j]]))])),
} as Dataset);
const diagnosis = ['CD', 'CD', 'UC', 'UC', 'no', 'no'], day = ['0', '14', '0', '14', '0', '14'];
assert.equal(detectLongitudinal(withFields({ diagnosis_at_time_of_sampling: diagnosis, subject: subjects })).time, undefined, 'a field that never changes within a subject is not the time');
assert.equal(detectLongitudinal(withFields({ diagnosis_at_time_of_sampling: diagnosis, subject: subjects, day })).time, 'day');

// ---------- names ----------
const runs = ['Vogtmann_2016.stool.MMRS1001', 'Vogtmann_2016.stool.MMRS1002', 'Other'];
const short = shortNames(runs, 14);
assert.equal(new Set(short).size, 3, 'names that differ at the end stay different');
assert.ok(short.every((n) => n.length <= 14));
// the first and the last label of a time axis stay inside the drawing
const labels = axisLabels([20, 300, 585], ['before treatment', 'during', 'after treatment'], 600);
assert.deepEqual(labels.map((l) => l.text), ['before treatment', 'during', 'after treatment']);
assert.ok(labels[0].x - 40 > 0 && labels[2].x + 35 < 600);

// ---------- power of many taxa: the call for the worker gives what the single functions give ----------
{
  const n = 12, counts = Array.from({ length: 30 }, (_, i) => Array.from({ length: n }, (_, j) => (i * 37 + j * 53 + i * j * 17) % 97));
  const logs = counts.map((r) => r.map((v) => Math.log(v + 0.5))), mean = logs[0].map((_, j) => logs.reduce((s, r) => s + r[j], 0) / logs.length), clr = logs.map((r) => r.map((v, j) => v - mean[j]));
  const idxA = [0, 1, 2, 3, 4, 5], idxB = [6, 7, 8, 9, 10, 11], all = powerTaxa({ clr, counts, pseudo: 0.5, idxA, idxB, foldChange: 2, alpha: 0.05, share: 0.1, target: 0.8, now: 6 });
  const [up, down] = changedSpread(clr, counts, 0.5, idxA, idxB, 2), level = bhLevels([...up, ...down], 2, [...SIZES, 500, 1000, 2000], 0.05, 0.1);
  assert.equal(all.rows.length, 30);
  assert.equal(all.curve.length, SIZES.length);
  for (const r of all.rows) {
    assert.equal(r.need, daSampleSize([up[r.i], down[r.i]], 2, level, 0.8));
    assert.equal(r.now, (daPower(up[r.i], 2, 6, level(6)) + daPower(down[r.i], 2, 6, level(6))) / 2);
  }
}
console.log('everywhere: all checks passed');
