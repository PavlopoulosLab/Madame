// Run MADAME's differential-abundance code (the exact app code) on a counts table + group file.
// Usage: node madame_run.mjs <counts.tsv> <groups.tsv> <groupA> <groupB> <out.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { parseAbundanceTable, parseMetadata } from '../app/src/lib/core/parse';
import { processDataset, groupsOf } from '../app/src/lib/core/process';
import { runDA, TWO_GROUP_METHODS as METHODS } from '../app/src/lib/methods/da';
import type { Settings } from '../app/src/lib/core/types';

const [countsPath, groupsPath, A, B, out] = process.argv.slice(2);
const ds = parseAbundanceTable(readFileSync(countsPath, 'utf8'), countsPath);
const md = parseMetadata(readFileSync(groupsPath, 'utf8'));
ds.metadata = md.metadata;
ds.metaFields = md.fields;
// validation runs on the table exactly as given: no extra filtering, no collapsing (features carry no taxonomy)
const st: Settings = { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative', groupField: 'group', groupA: A, groupB: B, alpha: 0.05, topN: 15 };
const p = processDataset(ds, st);
const g = groupsOf(ds, p.samples, 'group');
const t0 = performance.now();
const rows = runDA(p, g.get(A)!, g.get(B)!, 0.05);
const ms = performance.now() - t0;
const head = ['feature', ...METHODS.flatMap((m) => [`${m.id}_effect`, `${m.id}_p`, `${m.id}_q`]), 'consensus_effect', 'n_sig', 'call'];
const lines = rows.map((r) => [r.taxon, ...METHODS.flatMap((m) => [r.methods[m.id].effect, r.methods[m.id].p, r.methods[m.id].q]), r.consensusEffect, r.nSig, r.call].join('\t'));
writeFileSync(out, [head.join('\t'), ...lines].join('\n'));
console.log(`${countsPath}: ${p.samples.length} samples (${g.get(A)!.length} ${A} / ${g.get(B)!.length} ${B}), ${p.taxa.length} features, ${ms.toFixed(0)} ms`);
