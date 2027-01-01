// Tables with more values than a browser takes as arguments of one function. Every test failed before its fix.
import { strict as assert } from 'node:assert';
import { spls, transformLayer } from '../lib/methods/integration';

// 500,000 values: the smallest positive one is 0.5, so 0.25 is added before the logarithm
{
  const values = Array.from({ length: 10_000 }, (_, i) => Array.from({ length: 50 }, (_, j) => (i === 7 && j === 3 ? 0.5 : i === 8 && j === 4 ? 0 : 1 + ((i + j) % 9))));
  const log = transformLayer(values, 'log');
  assert.equal(log[7][3], Math.log10(0.75));
  assert.equal(log[8][4], Math.log10(0.25));
  assert.equal(transformLayer([[0, 0]], 'log')[0][0], 0); // nothing positive: 1 is added
}
// sparse PLS with 200,000 features keeps the three that follow the taxa. The CLR values of two taxa mirror each other, and
// the first vector was orthogonal to them, so that nothing was chosen
{
  const taxon = [1, 2, 4, 3, 6, 5], noise = [[1, -1, 1, -1, -1, 1], [1, 1, -1, -1, 1, -1]];
  const Y = taxon.map((t, s) => Array.from({ length: 200_000 }, (_, f) => (f < 3 ? t * (f + 1) : noise[f % 2][s])));
  const r = spls(taxon.map((t) => [t, 7 - t]), Y, 1, [2], [3]);
  assert.deepEqual(r.loadingsY[0].flatMap((v, i) => (v ? [i] : [])), [0, 1, 2]);
  assert.ok(Math.abs(r.loadingsX[0][0] + r.loadingsX[0][1]) < 1e-12 && Math.abs(Math.abs(r.loadingsX[0][0]) - Math.SQRT1_2) < 1e-12, 'both taxa, with opposite signs');
}
console.log('Large tables in the browsers: all checks passed.');
