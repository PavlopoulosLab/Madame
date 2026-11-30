import { exampleDataset } from '../data/example';
import { processDataset, groupsOf } from '../lib/core/process';
import { alphaDiversity, distanceMatrix, pcoa, permanova } from '../lib/stats/diversity';
import { runDA, treeStats } from '../lib/methods/da';
import { welchT, mannWhitney, kruskalWallis, bh } from '../lib/stats/stats';
import { parseLineage } from '../lib/core/taxonomy';
import type { Settings } from '../lib/core/types';
const st: Settings = { rank: 'Genus', minPrevalence: 0.1, minRelAbundance: 0, minDepth: 1000, normalisation: 'relative', groupField: 'diagnosis', groupA: 'Control', groupB: 'IBD', alpha: 0.05, topN: 15 };
console.log('welch', welchT([1,2,3,4,5],[3,4,5,6,9]));  // R: t=-1.94, df≈6.5, p≈0.096
console.log('mw', mannWhitney([1,2,3,4,5],[3,4,5,6,9]).p);
console.log('kw', kruskalWallis([[1,2,3],[4,5,6],[7,8,9]]).p); // R: 0.02732
console.log('bh', bh([0.01,0.04,0.03,0.2]));
console.log(parseLineage('k__Bacteria|p__Firmicutes|c__Bacilli|o__Lactobacillales|f__Streptococcaceae|g__Streptococcus|s__Streptococcus_salivarius'));
console.log(parseLineage('Root;k__Archaea;p__Euryarchaeota;c__Thermoplasmata;o__E2;f__[Methanomassiliicoccaceae];g__;s__'));
console.log(parseLineage('D_0__Bacteria;D_1__Firmicutes;D_2__Clostridia;D_3__Clostridiales;D_4__Ruminococcaceae;D_5__uncultured'));
const ds = exampleDataset();
console.log(ds.samples.length, ds.features.length, ds.metaFields);
let t = performance.now();
const p = processDataset(ds, st);
console.log('taxa', p.taxa.length, p.taxa.slice(-4), 'dropped', p.dropped);
const g = groupsOf(ds, p.samples, 'diagnosis');
const a = alphaDiversity(p);
const A = g.get('Control')!, B = g.get('IBD')!;
console.log('shannon MW p', mannWhitney(A.map(j=>a.Shannon[j]), B.map(j=>a.Shannon[j])).p);
for (const d of ['Bray–Curtis','Aitchison'] as const) { const D = distanceMatrix(p, d); const pc = pcoa(D); const lab = p.samples.map(s=>ds.metadata[s].diagnosis); console.log(d, pc.explained.map(x=>x.toFixed(3)), permanova(D, lab)); }
const da = runDA(p, A, B);
console.log('DA ms', (performance.now()-t).toFixed(0));
da.sort((x,y)=>x.rra-y.rra).slice(0,10).forEach(r=>console.log(r.taxon.padEnd(30), r.consensusEffect.toFixed(2), r.nSig, r.call, r.rra.toExponential(1), Object.values(r.methods).map(m=>m.q.toFixed(3)).join(' ')));
console.log('calls', da.filter(r=>r.call!=='ns').length, 'tree nodes', treeStats(p,A,B).length);
console.log('UP', da.filter(r=>r.call==='up').map(r=>r.taxon).join(', '));
console.log('DOWN', da.filter(r=>r.call==='down').map(r=>r.taxon).join(', '));
const f = da.find(r=>r.taxon==='Faecalibacterium')!; console.log('Faecali', f.consensusEffect, Object.values(f.methods).map(m=>m.q.toFixed(3)));
import { parseAbundanceTable, parseAnyAbundance, parseMetadata as pm } from '../lib/core/parse';
import { defaultSettings } from '../lib/core/defaults';
const mpa = `#mpa_v31_CHOCOPhlAn_201901
clade_name\tNCBI_tax_id\tS1\tS2
k__Bacteria\t2\t100\t100
k__Bacteria|p__Firmicutes|c__Clostridia|o__Clostridiales|f__Ruminococcaceae|g__Faecalibacterium|s__Faecalibacterium_prausnitzii\t2|1239|186801|186802|216572|216851|853\t30.5\t10.2
k__Bacteria|p__Bacteroidetes|c__Bacteroidia|o__Bacteroidales|f__Bacteroidaceae|g__Bacteroides|s__Bacteroides_vulgatus\t2|976|200643|171549|815|816|821\t69.5\t89.8`;
const m1 = parseAnyAbundance(mpa, 'mpa.tsv'); console.log('MetaPhlAn', m1.samples, m1.features.length, m1.isRelative, m1.taxonomy[m1.features[0]][6]);
const biom = JSON.stringify({ id: 'x', format: 'Biological Observation Matrix 1.0.0', matrix_type: 'sparse', shape: [2, 2], rows: [{ id: 'OTU1', metadata: { taxonomy: ['k__Bacteria', 'p__Firmicutes', 'g__Blautia'] } }, { id: 'OTU2', metadata: null }], columns: [{ id: 'A', metadata: { group: 'x' } }, { id: 'B', metadata: { group: 'y' } }], data: [[0, 0, 5], [1, 1, 7]] });
const b1 = parseAnyAbundance(biom, 't.biom'); console.log('BIOM', b1.counts, b1.taxonomy.OTU1[5], b1.metaFields);
const q2 = pm('sample-id\tbody-site\n#q2:types\tcategorical\nS1\tgut\nS2\ttongue'); console.log('Q2 meta', q2.metadata);
const dada = 'sample\tACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGTACGT\tTTGGTTGGTTGGTTGGTTGGTTGGTTGGTTGGTTGGTTGGTTGGTTGGTTGGTTGG\nS1\t10\t5\nS2\t3\t8';
const d1 = parseAnyAbundance(dada, 'seqtab.tsv'); console.log('DADA2', d1.samples, d1.features.length, d1.notes[0]);

// ---------- phylogeny, functional profiles, multi-omics, SparCC ----------
{
  const { parseNewick, taxonomyTree } = await import('../lib/core/newick');
  const t = parseNewick("((A:1,'B c':2)90:0.5,(C:1,D:1):0.25)root;");
  console.log('Newick', t.tips.map((k) => t.label[k]), t.hasLengths, t.tips.length === 4 ? 'ok' : 'FAIL');
  const { matchTree, faithPD, unifrac } = await import('../lib/stats/phylo');
  const dsT = { ...parseAbundanceTable('#OTU ID\tS1\tS2\tS3\nA\t5\t0\t1\nB c\t0\t3\t1\nC\t2\t2\t0\nD\t0\t1\t4\n'), };
  const m = matchTree(t, dsT);
  console.log('Faith PD', faithPD(t, m, dsT, [0, 1, 2]).map((v) => v.toFixed(2)), 'UniFrac', unifrac(t, m, dsT, [0, 1, 2], 'Unweighted UniFrac')[0].map((v) => v.toFixed(3)));
  const tt = taxonomyTree(dsT.features, { A: ['Bacteria', 'Firmicutes', '', '', '', '', ''] });
  console.log('taxonomy tree tips', tt.tips.length);
}
{
  const humann = '# Pathway\tS1_Abundance\tS2_Abundance\nUNMAPPED\t100\t120\nPWY-101: test pathway\t10\t20\nPWY-101: test pathway|g__Bacteroides.s__Bacteroides_vulgatus\t6\t15\nPWY-101: test pathway|unclassified\t4\t5\nEC:1.1.1.1: alcohol dehydrogenase\t3\t4\n';
  const f = parseAbundanceTable(humann, 'humann');
  console.log('HUMAnN', f.kind, f.samples, f.features, f.taxonomy['EC:1.1.1.1']?.slice(0, 3), f.contrib?.taxa, f.contrib?.rows['PWY-101']?.length === 2 ? 'ok' : 'FAIL');
  const pic = 'sample\tfunction\ttaxon\ttaxon_abun\ttaxon_rel_abun\tgenome_function_count\ttaxon_function_abun\ttaxon_rel_function_abun\nS1\tK00001\tASV1\t10\t0.5\t2\t20\t0.4\nS1\tK00001\tASV2\t10\t0.5\t1\t10\t0.2\nS2\tK00001\tASV1\t5\t1\t2\t10\t1\n';
  const pc = parseAbundanceTable(pic, 'contrib');
  console.log('PICRUSt2 contrib', pc.samples, pc.counts, pc.contrib?.taxa);
  const { functionsDataset } = await import('../data/functions');
  const fx = functionsDataset();
  console.log('functional example', fx.features.length, 'pathways', fx.contrib?.taxa.length, 'contributors');
}
{
  const { multiOmicsExample } = await import('../data/multiomics');
  const mo = multiOmicsExample();
  const { corTest } = await import('../lib/methods/integration');
  const L = mo.omics![0];
  const butyrate = L.values[0];
  const pm = processDataset(mo, defaultSettings(mo));
  const fae = pm.taxa.findIndex((x) => x.startsWith('Faecalibacterium'));
  const j = pm.samples.map((s) => L.samples.indexOf(s));
  console.log('multi-omics example', L.features.length, 'metabolites; Faecalibacterium ~ butyrate', corTest(pm.clr[fae], j.map((k) => Math.log10(butyrate[k])), 'spearman'));
  const { sparcc } = await import('../lib/methods/sparcc');
  const S = sparcc(pm.counts.slice(0, 12), { iter: 5 });
  console.log('SparCC 12 taxa, diag', S[0][0], 'range', Math.min(...S.flat()).toFixed(2), Math.max(...S.flat().filter((v) => v < 1)).toFixed(2));
}
