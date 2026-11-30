import { writeFileSync } from 'node:fs';
import { makeLowBiomass, lowBiomassDataset } from '../../app/src/data/lowbiomass';
import { processDataset } from '../../app/src/lib/core/process';
import { decontam, detectControls, type DecontamMethod } from '../../app/src/lib/methods/contamination';
const ex = makeLowBiomass();
writeFileSync('decontam/counts.tsv', ex.table.split('\n').map((l) => l.split('\t').slice(0, -1).join('\t')).join('\n').replace(/^#OTU ID/, 'feature'));
writeFileSync('decontam/meta.tsv', ex.metadata.replace(/^sample_id/, 'sample'));
writeFileSync('decontam/truth.tsv', ['taxon\ttruth', ...Object.entries(ex.truth).map(([k, v]) => `${k}\t${v}`)].join('\n'));
const ds = lowBiomassDataset();
const det = detectControls(ds);
console.log('detected', JSON.stringify(det));
const p = processDataset(ds, { rank: 'Genus', minPrevalence: 0, minRelAbundance: 0, minDepth: 0, normalisation: 'relative' } as any);
const neg = p.samples.map((s) => det.negValues.includes(ds.metadata[s][det.field]));
const isMock = p.samples.map((s) => det.mockValues.includes(ds.metadata[s][det.field]));
// as recommended: mocks are excluded from decontam's input
const keepIdx = p.samples.map((_, j) => j).filter((j) => !isMock[j]);
const sub = { ...p, samples: keepIdx.map((j) => p.samples[j]), counts: p.counts.map((r) => keepIdx.map((j) => r[j])), rel: p.rel.map((r) => keepIdx.map((j) => r[j])) };
const conc = keepIdx.map((j) => Number(ds.metadata[p.samples[j]][det.concField]));
const batch = keepIdx.map((j) => ds.metadata[p.samples[j]][det.batchField]);
const out: string[] = ['method\tbatch\ttaxon\tp_freq\tp_prev\tp\tcontaminant'];
for (const method of ['prevalence', 'frequency', 'combined'] as DecontamMethod[]) for (const useBatch of [false, true]) {
  const r = decontam(sub as any, { neg: keepIdx.map((j) => neg[j]), conc, method, threshold: 0.1, batch: useBatch ? batch : undefined });
  r.forEach((x) => out.push([method, useBatch ? 'batch' : 'none', x.taxon, x.pFreq ?? 'NA', x.pPrev ?? 'NA', x.p ?? 'NA', x.contaminant].join('\t')));
}
writeFileSync('decontam/madame.tsv', out.join('\n'));
writeFileSync('decontam/taxa_order.tsv', p.taxa.join('\n') + '\n');
console.log(`${keepIdx.length} samples (${neg.filter(Boolean).length} blanks), ${p.taxa.length} taxa`);
