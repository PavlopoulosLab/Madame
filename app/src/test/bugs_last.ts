// Last follow-ups: small groups among the confounders, and the order of levels in the metadata question.
import assert from 'node:assert/strict';
import { codeMetadata } from '../lib/ml/screen';
import { confounderScreen } from '../lib/methods/ml';
import { association } from '../lib/stats/contingency';
import { mulberry32 } from '../lib/stats/stats';

// 3 rare levels among 40 samples, labels at random: the chi-square distribution calls too many of them
const rng = mulberry32(7), levels = Array.from({ length: 40 }, (_, i) => (i < 34 ? 'common' : `rare${i % 3}`));
let low = 0;
for (let k = 0; k < 300; k++) {
  const y = levels.map(() => Number(rng() < 0.25));
  if (!y.includes(1) || !y.includes(0)) continue;
  const [r] = confounderScreen(levels.map((l) => [l]), ['site'], y);
  if (r.p < 0.05) low++;
}
assert.ok(low / 300 < 0.08, `${low} of 300 random labels reported`);
const big = confounderScreen(Array.from({ length: 200 }, (_, i) => [i % 2 ? 'F' : 'M']), ['sex'], Array.from({ length: 200 }, (_, i) => Number(i % 3 === 0)))[0];
assert.equal(big.p, association([[33, 67], [34, 66]].map((r) => [...r])).p, 'large groups keep the chi-square distribution');

const days = ['day 0', 'day -14', 'day -7'], samples = Array.from({ length: 30 }, (_, i) => `S${i}`);
const ds = { samples, taxa: [], counts: [], lineages: {}, metaFields: ['visit'], metadata: Object.fromEntries(samples.map((s, i) => [s, { visit: days[i % 3] }])) };
assert.deepEqual(codeMetadata(ds as never, samples, ['visit']).names, ['visit: day -7', 'visit: day 0'], 'the first day is the reference');
console.log('last follow-ups: ok');
