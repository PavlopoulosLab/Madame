import { readFileSync, writeFileSync } from 'node:fs';
import { parseAbundanceTable, parseMetadata } from '../../app/src/lib/core/parse';
import { processDataset } from '../../app/src/lib/core/process';
import { crossValidate } from '../../app/src/lib/methods/ml';
const out: string[] = ['dataset\tseed\tauroc\tap'];
for (const [name, pos] of [['smokers', 'smoker'], ['dietswap', 'AFR']] as const) {
  const ds = parseAbundanceTable(readFileSync(`data/${name}_counts.tsv`, 'utf8'), name);
  const md = parseMetadata(readFileSync(`data/${name}_groups.tsv`, 'utf8')); ds.metadata = md.metadata; ds.metaFields = md.fields;
  const p = processDataset(ds, { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative' } as any);
  const keep = p.taxa.map((_, i) => i).filter((i) => Math.max(...p.rel[i]) >= 1e-3);
  const rel = p.samples.map((_, j) => Float64Array.from(keep.map((i) => p.rel[i][j])));
  const y = p.samples.map((s) => (ds.metadata[s].group === pos ? 1 : 0));
  for (const seed of [1, 2, 3]) { const r = await crossValidate(rel, y, { alpha: 1, folds: 5, repeats: 5, innerFolds: 5, nLambda: 30, norm: 'log.std', seed }); out.push(`${name}\t${seed}\t${r.auc.auc}\t${r.ap}`); }
}
writeFileSync('ml/cv_real_madame.tsv', out.join('\n'));
console.log(out.slice(1).join(' | '));
