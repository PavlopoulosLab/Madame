// A study saved from "What is in the files" opens again as the same data.
import { strict as assert } from 'node:assert';
import { parseAbundanceTable, parseMetadata } from '../lib/core/parse';
import type { Dataset } from '../lib/core/types';
import { abundanceGrid, metadataGrid } from '../lib/io/dataFiles';
import { applyEdits, describeEdits, editRows, fieldError, readValue, saveEdits, undoEdits, withEdit, type Edit } from '../lib/core/edits';
import { toTsv } from '../lib/io/export';
import { example } from './examples';

const small = { name: 'Small', samples: ['S1', 'S2', 'S3'], features: ['otu1', 'otu2', 'otu3'], counts: [[5, 0, 12], [0, 0, 1], [7, 3, 0]], isRelative: false,
  taxonomy: { otu1: ['Bacteria', 'Firmicutes', '', '', '', 'Blautia', ''], otu2: ['Bacteria', '', '', '', '', '', ''] }, metadata: { S1: { age: '30', site: 'A' }, S2: { age: '', site: 'B' }, S3: { age: '41' } }, metaFields: ['age', 'site'], notes: [] } as unknown as Dataset;
const g = abundanceGrid(small);
assert.deepEqual(g.head, ['feature-id', 'S1', 'S2', 'S3', 'taxonomy']);
assert.deepEqual(g.rows[2], ['otu3', 7, 3, 0, '']);
assert.deepEqual(metadataGrid(small).rows, [['S1', '30', 'A'], ['S2', '', 'B'], ['S3', '41', '']]);

for (const ds of [small, ...['dietswap', 'globalpatterns', 'smokers', 'crc_zeller'].map(example)]) {
  const t = abundanceGrid(ds), m = metadataGrid(ds);
  const back = parseAbundanceTable(toTsv(t.head, t.rows), ds.name), meta = parseMetadata(toTsv(m.head, m.rows));
  assert.deepEqual(back.samples, ds.samples, ds.name);
  assert.deepEqual(back.features, ds.features, ds.name);
  assert.deepEqual(back.counts, ds.counts, `${ds.name}: values`);
  const ranks = (d: Pick<Dataset, 'taxonomy'>, f: string) => Array.from({ length: 7 }, (_, k) => d.taxonomy[f]?.[k] ?? '');
  // names that only say "not known" are read as no name, as in every file
  for (const f of ds.features) assert.deepEqual(ranks(back, f), ranks(ds, f).map((x) => (/^uncultured/i.test(x) ? '' : x)), `${ds.name}: ${f}`);
  for (const s of ds.samples) for (const f of ds.metaFields) assert.equal(meta.metadata[s]?.[f] ?? '', (ds.metadata[s]?.[f] ?? '').trim(), `${ds.name}: ${s} ${f}`);
}

// changes by hand
const frozen = JSON.stringify(small);
let e: Edit[] = withEdit([], { kind: 'value', row: 'otu1', column: 'S2', from: 0, to: 4 });
e = withEdit(e, { kind: 'value', row: 'otu1', column: 'S2', from: 4, to: 9 });
assert.deepEqual(e, [{ kind: 'value', row: 'otu1', column: 'S2', from: 0, to: 9 }], 'the second change of a cell keeps the first value as the one before');
assert.deepEqual(withEdit(e, { kind: 'value', row: 'otu1', column: 'S2', from: 9, to: 0 }), [], 'back to the old value is no change');
e = [...e, { kind: 'field', column: 'group' }];
e = withEdit(e, { kind: 'metadata', row: 'S1', column: 'group', from: '', to: 'case' });
e = withEdit(e, { kind: 'taxonomy', row: 'otu3', column: 'Genus', from: '', to: 'Roseburia' });
assert.equal(describeEdits(e), '1 abundance value, 1 metadata entry, 1 taxon name and 1 new metadata field');
const d = applyEdits(small, e);
assert.equal(JSON.stringify(small), frozen, 'the loaded data stay as they are');
assert.deepEqual(d.counts, [[5, 9, 12], [0, 0, 1], [7, 3, 0]]);
assert.equal(d.counts[1], small.counts[1], 'other rows are not copied');
assert.deepEqual(d.metaFields, ['age', 'site', 'group']);
assert.equal(d.metadata.S1.group, 'case');
assert.deepEqual(d.taxonomy.otu3, ['', '', '', '', '', 'Roseburia', '']);
const saved = saveEdits(small, e), twice = saveEdits(saved, [{ kind: 'value', row: 'otu1', column: 'S2', from: 9, to: 2 }]);
assert.equal(saved.edited, true);
assert.deepEqual(twice.edits!.filter((x) => x.kind === 'value'), [{ kind: 'value', row: 'otu1', column: 'S2', from: 0, to: 2 }]);
assert.equal(twice.notes.length, 1);
assert.equal(editRows(twice.edits!).length, 4);
const back = saveEdits(twice, undoEdits(twice));
assert.deepEqual(back.counts, small.counts, 'everything can be put back');
assert.equal(back.metadata.S1.group, '');
assert.deepEqual(back.edits, [{ kind: 'field', column: 'group' }]);
for (const bad of ['', '-1', 'abc', '1,5', 'NaN', 'Infinity', '1.5']) assert.ok('error' in readValue(small, bad), `“${bad}” is refused`);
assert.deepEqual(readValue(small, ' 12 '), { value: 12 });
assert.deepEqual(readValue({ ...small, isRelative: true }, '1.5e-3'), { value: 0.0015 });
for (const bad of ['', 'age', 'group', 'constructor']) assert.ok(fieldError(small, e, bad), `“${bad}” is no name for a field`);
assert.equal(fieldError(small, e, 'treatment'), '');
// a sample with the name of something every object has
const odd = { ...small, samples: ['constructor'], counts: [[1], [2], [3]], metadata: {} } as unknown as Dataset;
assert.deepEqual(applyEdits(odd, [{ kind: 'metadata', row: 'constructor', column: 'age', from: '', to: '5' }]).metadata.constructor as unknown, { age: '5' });
console.log('bugs_data_files: a saved study opens again, and changes by hand can be listed and put back');
