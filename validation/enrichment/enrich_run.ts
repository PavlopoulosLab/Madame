// Run MADAME's enrichment on a DA ranking; export ranking, sets and results for comparison with TaxSEA.
// Needs the two files of ../enrichment/raw (addresses in ../enrichment/build_libraries.py).
import { readFileSync, writeFileSync } from 'node:fs';
import { exampleDataset } from '../../app/src/data/example';
import { processDataset, groupsOf } from '../../app/src/lib/core/process';
import { runDA } from '../../app/src/lib/methods/da';
import { buildBugSigDB, buildTraits } from '../../app/src/lib/io/referenceRules';
import { candidateKeys, conditionSets, enrich, traitSets } from '../../app/src/lib/methods/enrichment';
const ds = exampleDataset();
const st = { rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 1000, normalisation: 'relative', groupField: 'diagnosis', groupA: 'Control', groupB: 'IBD', alpha: 0.05, topN: 15 } as const;
const p = processDataset(ds, st as any);
const g = groupsOf(ds, p.samples, 'diagnosis');
const da = runDA(p, g.get('Control')!, g.get('IBD')!);
const effects = new Array(p.taxa.length).fill(0); da.forEach((r) => (effects[r.index] = r.consensusEffect));
const lib = buildBugSigDB(readFileSync('../enrichment/raw/full_dump.csv', 'utf8'));
const tlib = buildTraits(readFileSync('../enrichment/raw/madin_condensed_species.csv', 'utf8'));
const keys = p.taxa.map((t) => candidateKeys(t, 'Genus'));
const sets = [...conditionSets(lib, 'Genus', { host: 'Homo sapiens', site: 'any', minSignatures: 2 }), ...traitSets(tlib)];
const res = enrich(sets, keys, effects, null, 5, 1000);
writeFileSync('enrichment/ranks.tsv', ['taxon\teffect', ...p.taxa.map((t, i) => `${t}\t${effects[i]}`)].join('\n'));
writeFileSync('enrichment/sets.json', JSON.stringify(Object.fromEntries(res.map((r) => [r.set.id, r.members.map((i) => p.taxa[i])]))));
writeFileSync('enrichment/madame.tsv', ['set\tlibrary\tsize\tD\tp\tq', ...res.map((r) => `${r.set.id}\t${r.set.group.split(':')[0]}\t${r.size}\t${r.D}\t${r.p}\t${r.q}`)].join('\n'));
console.log(`${p.taxa.length} taxa ranked, ${sets.length} sets, ${res.length} testable; top: ${res.slice(0, 5).map((r) => `${r.set.name} (p=${r.p.toExponential(2)})`).join('; ')}`);
