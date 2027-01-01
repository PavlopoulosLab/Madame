// Found by the review of the changes of January 2027: batches named by numbers that were fitted as a line, times with a minus or
// decimals, rarefaction of deep tables, and the batch correction of many samples.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { associations, beta, buildContext } from '../../server/analysis';
import { levelsOf, sortLevels } from '../lib/core/defaults';
import { rarefy } from '../lib/core/rarefy';
import type { Dataset } from '../lib/core/types';
import { adjustBatch, covariateColumns, encodeCovariates } from '../lib/methods/batch';
import { detectLongitudinal, inTimeOrder, structure } from '../lib/methods/longitudinal';
import { rarefyTo } from '../lib/methods/neutral';
import { distanceMatrix } from '../lib/stats/diversity';
import { mulberry32 } from '../lib/stats/stats';
import { TASKS } from '../workers/tasks';

const failed: string[] = [];
function test(name: string, run: () => void) { try { run(); } catch (e) { failed.push(name); console.log(`FAILED ${name}\n  ${(e as Error).message.split('\n').slice(0, 12).join('\n  ')}`); } }

// 30 samples in three batches; in batch 2 alone six taxa are ten times higher
const ids = Array.from({ length: 30 }, (_, j) => `s${j + 1}`), noise = mulberry32(3);
const table = ['taxon\t' + ids.join('\t'), ...Array.from({ length: 20 }, (_, i) => `T${i + 1}\t` + ids.map((_, j) => Math.round(1000 * (0.8 + 0.4 * noise()) * (j % 3 === 1 && i < 6 ? 10 : 1))).join('\t'))].join('\n');
const metadata = (name: (batch: number) => string, field = 'batch') => [`sample\t${field}`, ...ids.map((s, j) => `${s}\t${name((j % 3) + 1)}`)].join('\n');
const context = (meta: string, settings = {}) => buildContext({ table, metadata: meta, settings: { rank: 'Species', minPrevalence: 0, ...settings } } as never);

test('a batch named 1, 2, 3 explains as much as one named b1, b2, b3, on the page and in the API', () => {
  const words = associations(context(metadata((b) => `b${b}`))).results[0];
  assert.equal(words.df, 2); assert.ok(words.R2! > 0.9);
  const c = context(metadata(String));
  assert.deepEqual(associations(c).results[0], words);
  const [page] = TASKS.varianceExplained({ D: distanceMatrix(c.proc, 'Bray–Curtis'), samples: c.proc.samples, metadata: c.ds.metadata, fields: c.ds.metaFields, perms: 499 });
  assert.deepEqual([page.type, page.df, +page.r2.toPrecision(6)], ['categorical', 2, words.R2]);
  // a measurement stays a number, also in days on a study
  assert.deepEqual(associations(context(metadata((b) => String(b * 7), 'days_on_study'))).results.map((r) => [r.type, r.df]), [['numeric', 1]]);
});

test('the variables of db-RDA and the protected variables of the batch correction follow the same rule', () => {
  const meta = Object.fromEntries(['1', '2', '3', '2'].map((v, j) => [`s${j}`, { batch: v, age: String(20 + +v), sex: +v % 2 ? 'f' : 'm', dose: ['5', 'none', '10', '20'][j] }])), s = Object.keys(meta);
  assert.deepEqual(encodeCovariates(s, meta, ['batch']), [[0, 1, 0, 1], [0, 0, 1, 0]]);
  assert.deepEqual(covariateColumns(s, meta, ['batch', 'age', 'sex']).map((c) => c.label), ['batch: 2', 'batch: 3', 'age', 'sex: m']);
  assert.deepEqual(encodeCovariates(s, meta, ['age']), [[21, 22, 23, 22]]);
  assert.throws(() => encodeCovariates(s, meta, ['dose']), /missing values/); // "none" is no amount, and does not make a group of every amount
});

test('times and groups with a minus or decimals are in the order of their numbers', () => {
  const orders = [
    ['day -14', 'day -7', 'day 0', 'day 7'], ['T-2', 'T-1', 'T0', 'T1'], ['T-1', 'T+1', 'T+2'], ['0h', '0.5h', '1h', '24h'], ['month 1.25', 'month 1.5', 'month 2'], ['-14 days', '-7 days', '3 days'], ['day \u22127', 'day \u22122', 'day 1'],
    // here the line is no minus
    ['visit-1', 'visit-2', 'visit-10'], ['2020-01-05', '2020-02-01', '2021-01-01'], ['0-1 cm', '3-4 cm', '6-7 cm', '10-12 cm'], ['v1.2.9', 'v1.2.10'],
  ];
  for (const o of orders) { assert.deepEqual(inTimeOrder([...o].reverse()), o); assert.deepEqual(sortLevels([...o].reverse()), o); }
  assert.deepEqual(inTimeOrder(['day 7', 'follow-up', 'day -7', 'baseline']), ['baseline', 'day -7', 'day 7', 'follow-up']);
  assert.deepEqual(sortLevels(['case 10', 'Case 2', 'case 2', 'Control']), ['Case 2', 'case 2', 'case 10', 'Control']);
});

test('the first sample of a subject is its earliest one', () => {
  const days = ['day 0', 'day -7', 'day 7', 'day -14'], samples = days.flatMap((_, k) => ['P1', 'P2'].map((p) => `${p}_${k}`));
  const ds = { samples, metaFields: ['subject', 'day'], metadata: Object.fromEntries(samples.map((s) => [s, { subject: s.slice(0, 2), day: days[+s.slice(3)] }])) } as unknown as Dataset;
  const L = structure(ds, samples, { baseline: '', group: '', ...detectLongitudinal(ds) } as never);
  assert.deepEqual(L.timeLabels, ['day -14', 'day -7', 'day 0', 'day 7']);
  assert.deepEqual(L.subjects.map((x) => x.samples.map((j) => samples[j])), [['P1_3', 'P1_1', 'P1_0', 'P1_2'], ['P2_3', 'P2_1', 'P2_0', 'P2_2']]);
});

test('the API compares groups in the order of the page', () => {
  const c = context(['sample\tvisit', ...ids.map((s, j) => `${s}\tweek ${[10, 2, 3, 1][j % 4]}`)].join('\n'), { groupField: 'visit' });
  assert.deepEqual(beta(c).permdisp!.groups.map((g) => g.group), ['week 1', 'week 2', 'week 3', 'week 10']);
});

test('the reads of an ordinary table stay the ones that earlier results were made with', () => {
  assert.deepEqual(rarefy([[500, 20, 3], [300, 4000, 70], [0, 9, 800]], 100), [[61, 0, 0], [39, 99, 8], [0, 1, 92]]);
});


test('the batch correction takes thousands of samples in many batches', () => {
  const n = 3000, rng = mulberry32(5), batch = Array.from({ length: n }, (_, j) => `b${j % 60}`);
  const r = adjustBatch(Array.from({ length: 6 }, () => Array.from({ length: n }, () => 1 + Math.floor(100 * rng()))), batch, [batch.map(() => rng())]);
  assert.equal(r.nAdjusted, 6);
});

test('the licence texts of others can be read in the browser, and name an address for the data sources', () => {
  assert.match(readFileSync('server/static.ts', 'utf8'), /'\.md': 'text\/plain; charset=utf-8'/);
  assert.doesNotMatch(readFileSync('public/THIRD_PARTY_NOTICES.md', 'utf8'), /\]\((?!https:)/);
});

test('a deep table is rarefied at once, and the draw is right', () => {
  const deep = Array.from({ length: 12 }, (_, i) => Array.from({ length: 6 }, (_, j) => 1e8 * (i + 1) + 1e7 * j)), start = performance.now();
  const r = rarefy(deep, 5e8);
  assert.ok(performance.now() - start < 2000);
  for (let j = 0; j < 6; j++) {
    assert.equal(r.reduce((s, row) => s + row[j], 0), 5e8);
    const all = deep.reduce((s, row) => s + row[j], 0);
    r.forEach((row, i) => { const p = deep[i][j] / all, sd = Math.sqrt(5e8 * p * (1 - p) * (1 - 5e8 / all)); assert.ok(Number.isInteger(row[j]) && row[j] <= deep[i][j] && Math.abs(row[j] - 5e8 * p) < 5 * sd, `${i} ${j}: ${row[j]}`); });
  }
  assert.deepEqual(rarefy(deep, 5e8), r);
  // one depth for each sample, and none of the reads or all of them
  const own = rarefy(deep, [0, 1e9, 1e12, 7, 5e8, 1]);
  assert.deepEqual(own[0].map((_, j) => own.reduce((s, row) => s + row[j], 0)), [0, 1e9, deep.reduce((s, row) => s + row[2], 0), 7, 5e8, 1]);
  assert.equal(rarefyTo(deep).depth, 7.8e9);
});

if (failed.length) process.exit(1);
console.log('Review of January 2027 passed');
