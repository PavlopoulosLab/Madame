// Reports and advanced analyses: untrue or missing words of the second hunt. Each check failed before its correction.
import { strict as assert } from 'node:assert';
import { rowsName } from '../features/compare/wording';
import { potentialAsFunctions } from '../lib/core/mags';
import { levelChoices, levelWord } from '../lib/core/process';
import { addStrainFile } from '../lib/core/strains';
import { describeFilters, percentText } from '../lib/core/subset';
import { tutorialDataset } from '../features/data/tutorials';
import { resistomeDataset } from '../lib/core/resistome';
import { adjustBatch } from '../lib/methods/batch';

// the filters of genomes and viruses, and the length, are part of the description
assert.match(describeFilters({ magQuality: 'high' }), /genomes below high MIMAG quality removed/);
assert.match(describeFilters({ viralFilter: { minQuality: 'High-quality', minLength: 5000 } }), /only vOTUs with CheckV quality “High quality” or better and a length of at least 5 kb/);
assert.match(describeFilters({ viralFilter: { minQuality: 'Complete' } }), /CheckV quality “Complete”$/);
assert.equal(describeFilters({ viralFilter: { minQuality: 'Not-determined' } }), '');
assert.match(describeFilters({ minBreadth: 0.5, lengthNorm: true }), /less than 50% of their length counted as absent; reads divided by the length of each feature/);
assert.deepEqual([0.125, 0.004, 0.1, 0.07].map(percentText), ['12.5', '0.4', '10', '7']);

const virome = tutorialDataset('virome'), genes = tutorialDataset('resistome');
// a level is offered once, and only when it sorts the features
const names = (ds: Parameters<typeof levelChoices>[0], now: Parameters<typeof levelChoices>[1] = 'Species') => levelChoices(ds, now).map((c) => c.name);
for (const ds of [tutorialDataset('functions'), potentialAsFunctions(tutorialDataset('mags'))!, resistomeDataset(genes.resistome!, genes), virome]) {
  const offered = names(ds);
  assert.equal(new Set(offered).size, offered.length, offered.join());
  assert.equal(offered.at(-1), ds.rankNames![6]);
  for (const { rank } of levelChoices(ds, 'Species')) {
    const i = ['Kingdom', 'Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species'].indexOf(rank);
    assert.ok(new Set(ds.features.map((f) => ds.taxonomy[f]?.[i])).size > 1, `${ds.name}: ${rank} puts all features together`);
  }
}
assert.deepEqual(names(tutorialDataset('ibd'), 'Genus'), ['Phylum', 'Class', 'Order', 'Family', 'Genus', 'Species']);
assert.equal(names(tutorialDataset('ibd'), 'Kingdom')[0], 'Kingdom'); // the one in use is always there

assert.equal(levelWord(virome, { rank: 'Species' }), 'vOTU');
assert.equal(rowsName(virome, { rank: 'Species' }), 'vOTU-level features');
assert.equal(levelWord(tutorialDataset('ibd'), { rank: 'Genus' }), 'genus');

// batch correction: a table in percent gives the corrected shares, and not whole percents with zeros for the rare taxa
{
  const batch = Array.from({ length: 12 }, (_, j) => 'ab'[j % 2]), raw = Array.from({ length: 10 }, (_, i) => batch.map((b, j) => 2 ** -i * (1 + ((i * 7 + j * 5) % 11) / 10) * (b === 'b' ? 1 + (i % 3) : 1)));
  const total = batch.map((_, j) => raw.reduce((s, r) => s + r[j], 0)), share = raw.map((r) => r.map((v, j) => v / total[j]));
  const own = adjustBatch(share, batch, []).adjusted, percent = adjustBatch(share.map((r) => r.map((v) => 100 * v)), batch, []).adjusted;
  percent.forEach((r, i) => r.forEach((v, j) => assert.ok(Math.abs(v - 100 * own[i][j]) < 1e-6, `${v} is not ${100 * own[i][j]}`)));
  assert.ok(adjustBatch(share.map((r) => r.map((v) => Math.round(1e4 * v))), batch, []).adjusted.flat().every(Number.isInteger)); // counts stay counts
}

// a strain file without two of the loaded samples is refused, and the data stay as they were
for (const [name, text] of [['s__A_b.tre', '((Q1:1,Q2:1):1,S1:2);'], ['p.tsv', 'species\tsample1\tsample2\tdistance\nX\tq\tw\t0.1'], ['i.tsv', 'genome\tname1\tname2\tpercent_genome_compared\tpopANI\ng\tS1\tS2\t0.2\t0.99999']])
  assert.throws(() => addStrainFile(undefined, text, name, ['S1', 'S2']), /no two loaded samples are compared in it/, name);

console.log('Reports and advanced analyses: all checks passed');
