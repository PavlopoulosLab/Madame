// Axis ticks, the reading of table cells for sorting, and the counts in the texts of the shell.
import { strict as assert } from 'node:assert';
import { stepState } from '../app/steps';
import { niceTicks } from '../ui/scales';
import { cellValue } from '../ui/sortTables';

// a range that is only rounding noise once filled the memory with ticks
assert.deepEqual(niceTicks(0.3, 0.30000000000000004), [0.3]);
assert.ok(niceTicks(1.7, 1.7000000000000004).length <= 2);
assert.deepEqual(niceTicks(5, 5), [5]);
assert.deepEqual(niceTicks(NaN, 1).length, 1);
for (const [lo, hi] of [[0, 1e-12], [0, 1e-15], [-2e-17, 3e-17], [1e12, 1e12 + 3], [0, 1e300]]) {
  const t = niceTicks(lo, hi);
  assert.ok(t.length > 1 && t.length <= 12, `${lo} to ${hi}: ${t.length} ticks`);
  assert.equal(new Set(t).size, t.length, 'every tick has a value of its own');
}
// ordinary axes stay as they were
assert.deepEqual(niceTicks(0, 1), [0, 0.2, 0.4, 0.6, 0.8, 1]);
assert.deepEqual(niceTicks(-0.2, 1), [0, 0.25, 0.5, 0.75, 1]);
assert.deepEqual(niceTicks(0, 0.3), [0, 0.1, 0.2, 0.3]);
assert.deepEqual(niceTicks(0, 100), [0, 20, 40, 60, 80, 100]);

for (const [text, value] of [['0,125', 0.125], ['0,5', 0.5], ['1,25', 1.25], ['-0,250', -0.25], ['1,234', 1234], ['1,234,567', 1234567], ['12,345.6', 12345.6], ['1,234 reads', 1234], ['0.125', 0.125], ['1.2e-5', 1.2e-5]] as const)
  assert.equal(cellValue(text), value, text);
assert.ok(cellValue('< 0.001') < 0.001);
assert.equal(cellValue('1,234', true), 1.234, 'in a column with decimal commas');
for (const text of ['', '—', 'NA']) assert.ok(Number.isNaN(cellValue(text)), text);

const note = (samples: number) => stepState('load', { waiting: 0, samples, example: false, visited: new Set(), input: [] } as unknown as Parameters<typeof stepState>[1]).note;
assert.equal(note(1), '1 sample loaded');
assert.equal(note(2), '2 samples loaded');
console.log('shell: ticks, cells and counts ok');
