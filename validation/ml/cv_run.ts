import { writeFileSync } from 'node:fs';
import { exampleDataset } from '../../app/src/data/example';
import { processDataset, groupsOf } from '../../app/src/lib/core/process';
import { crossValidate } from '../../app/src/lib/methods/ml';
const ds = exampleDataset();
const p = processDataset(ds, { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 1000, normalisation: 'relative' } as any);
// SIAMCAT-style abundance filter: keep taxa with max relative abundance >= 1e-3
const keep = p.taxa.map((_, i) => i).filter((i) => Math.max(...p.rel[i]) >= 1e-3);
const rel = p.samples.map((_, j) => Float64Array.from(keep.map((i) => p.rel[i][j])));
const y = p.samples.map((s) => (ds.metadata[s].diagnosis === 'IBD' ? 1 : 0));
writeFileSync('ml/cv_rel.tsv', ['sample\t' + keep.map((i) => p.taxa[i].replace(/[^A-Za-z0-9_.-]/g, '_')).join('\t'), ...rel.map((r, j) => p.samples[j] + '\t' + Array.from(r).join('\t'))].join('\n'));
writeFileSync('ml/cv_y.tsv', p.samples.map((s, j) => `${s}\t${y[j]}`).join('\n'));
const out: string[] = [];
for (const seed of [1, 2, 3]) {
  const t0 = performance.now();
  const r = await crossValidate(rel, y, { alpha: 1, folds: 5, repeats: 5, innerFolds: 5, nLambda: 30, norm: 'log.std', seed });
  out.push(`${seed}\t${r.auc.auc}\t${r.ap}\t${(performance.now() - t0).toFixed(0)}`);
  if (seed === 1) writeFileSync('ml/cv_weights.tsv', ['feature\tmedian\trobustness', ...r.weights.slice(0, 15).map((w) => `${p.taxa[keep[w.feature]]}\t${w.median}\t${w.robustness}`)].join('\n'));
}
writeFileSync('ml/cv_madame.tsv', 'seed\tauroc\tap\tms\n' + out.join('\n'));
console.log(out.join(' | '));
