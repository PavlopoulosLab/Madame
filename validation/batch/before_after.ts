// MMUPHin's colorectal cancer counts (5 studies) before and after the app's correction, and the app's comparison of the two.
import { readFileSync, writeFileSync } from 'node:fs';
// Run by before_after.R.
import { adjustBatch, encodeCovariates } from '../../app/src/lib/methods/batch';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { evidence, filterVariants } from '../../app/src/lib/methods/evidence';
import { undoBatch } from '../../app/src/lib/core/edits';
import { judge, counts, tested } from '../../app/src/lib/methods/changes';
Object.assign(globalThis, { __APP_VERSION__: 't', __REVISION__: 't' });
const V = process.argv[3], read = (f: string) => readFileSync(V + f, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
const meta = new Map(read('crc_meta.tsv').slice(1).map((r) => [r[0], { study: r[1], condition: r[2] }])), out: any = {};
for (const file of ['crc_counts.tsv', 'crc_abd.tsv']) {
  const t = read(file), samples = t[0].slice(1), features = t.slice(1).map((r) => r[0]), counts0 = t.slice(1).map((r) => r.slice(1).map(Number)), metadata: any = Object.fromEntries(samples.map((s) => [s, meta.get(s)]));
  const adj = adjustBatch(counts0, samples.map((s) => metadata[s].study), encodeCovariates(samples, metadata, ['condition']));
  const dsAll: any = { name: 'x', source: 'x', samples, features, counts: adj.adjusted, taxonomy: {}, metadata, metaFields: ['condition', 'study'], isRelative: file === 'crc_abd.tsv', notes: [], batchCorrection: { field: 'study', covariates: ['condition'], nAdjusted: adj.nAdjusted, original: counts0 } };
  const st: any = { ...defaultSettings(dsAll), rank: 'Species', groupField: 'condition', groupA: 'control', groupB: 'CRC', minPrevalence: 0.1, minRelAbundance: 0.0001, minDepth: 0 };
  const e = evidence({ ds: dsAll, st, variants: [filterVariants(st, dsAll.isRelative)[0]], covariates: ['study'], studies: '', test: 'z', uncorrected: undoBatch(dsAll) });
  const c = e.changes.find((x) => x.id === 'batch_correction')!; out[file] = c;
  console.log(file, tested(c), counts(judge(c, 0.05)));
}
writeFileSync(process.argv[2], JSON.stringify(out));
