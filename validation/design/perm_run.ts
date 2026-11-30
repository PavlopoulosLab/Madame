import { readFileSync, writeFileSync } from 'node:fs';
import { parseAbundanceTable, parseMetadata } from '../../app/src/lib/core/parse';
import { processDataset } from '../../app/src/lib/core/process';
import { distanceMatrix } from '../../app/src/lib/stats/diversity';
import { buildDesign } from '../../app/src/lib/stats/lm';
import { permanovaDesign } from '../../app/src/lib/stats/permanova';
const out: string[] = ['case\tterm\tdf\tSS\tR2\tF\tp'];
for (const [name, cp, mp, spec] of [
  ['A', 'data/ibd_sim_counts.tsv', 'data/ibd_sim_meta.tsv', { main: { name: 'diagnosis', type: 'categorical', reference: 'Control' }, covariates: [{ name: 'age', type: 'numeric' }, { name: 'sex', type: 'categorical' }], standardise: true }],
  ['D', 'data/smokers_paired_counts.tsv', 'data/smokers_paired_meta.tsv', { main: { name: 'side', type: 'categorical', reference: 'Left' }, covariates: [], block: 'subject', standardise: true }],
] as const) {
  const ds = parseAbundanceTable(readFileSync(cp, 'utf8'), cp);
  const md = parseMetadata(readFileSync(mp, 'utf8')); ds.metadata = md.metadata; ds.metaFields = md.fields;
  const p = processDataset(ds, { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative' } as any);
  const d = buildDesign(p.samples, ds.metadata, spec as any);
  const D = distanceMatrix(p, 'Bray–Curtis');
  const blocks = (spec as any).block ? d.samples.map((j) => ds.metadata[p.samples[j]][(spec as any).block]) : undefined;
  const t0 = performance.now();
  const r = permanovaDesign(D, d, 999, blocks);
  r.rows.forEach((x) => out.push(`${name}\t${x.term}\t${x.df}\t${x.ss}\t${x.r2}\t${x.F}\t${x.p}`));
  out.push(`${name}\tResidual\t${r.residual.df}\t${r.residual.ss}\t${r.residual.r2}\t\t`);
  console.log(name, (performance.now() - t0).toFixed(0), 'ms');
}
writeFileSync('design/permanova_madame.tsv', out.join('\n'));
