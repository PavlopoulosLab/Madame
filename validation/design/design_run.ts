// Run MADAME's design-formula DA on a counts table + metadata with a JSON design spec.
// Usage: node design_run.mjs counts.tsv meta.tsv spec.json out.tsv
import { readFileSync, writeFileSync } from 'node:fs';
import { parseAbundanceTable, parseMetadata } from '../../app/src/lib/core/parse';
import { processDataset } from '../../app/src/lib/core/process';
import { buildDesign, type DesignSpec } from '../../app/src/lib/stats/lm';
import { runDesignDA, DESIGN_METHODS } from '../../app/src/lib/methods/designDA';
const [cp, mp, sp, out] = process.argv.slice(2);
const ds = parseAbundanceTable(readFileSync(cp, 'utf8'), cp);
const md = parseMetadata(readFileSync(mp, 'utf8'));
ds.metadata = md.metadata; ds.metaFields = md.fields;
const spec: DesignSpec & { coef: string } = JSON.parse(readFileSync(sp, 'utf8'));
const p = processDataset(ds, { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: '', groupA: '', groupB: '', alpha: 0.05, topN: 15 } as any);
const d = buildDesign(p.samples, ds.metadata, spec);
const col = d.colNames.indexOf(spec.coef);
if (col < 0) throw new Error(`coefficient ${spec.coef} not in ${d.colNames.join(', ')}`);
const t0 = performance.now();
const rows = runDesignDA(p, d, col);
// the prevalence model does not run with a blocking factor
const methods = DESIGN_METHODS.filter((m) => rows[0].methods[m.id]);
const head = ['feature', ...methods.flatMap((m) => [`${m.id}_effect`, `${m.id}_p`, `${m.id}_q`]), 'call'];
writeFileSync(out, [head.join('\t'), ...rows.map((r) => [r.taxon, ...methods.flatMap((m) => [r.methods[m.id].effect, r.methods[m.id].p, r.methods[m.id].q]), r.call].join('\t'))].join('\n'));
console.log(`${sp}: ${d.formula}, coef ${spec.coef}, n=${d.samples.length} (dropped ${d.dropped}), p=${d.colNames.length}, ${rows.filter((r) => r.call !== 'ns').length} consensus calls, ${(performance.now() - t0).toFixed(0)} ms`);
