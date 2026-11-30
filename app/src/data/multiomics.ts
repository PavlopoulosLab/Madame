// Simulated multi-omics example: the IBD example plus a stool metabolome on the same 50 samples. Metabolite levels are
// driven by the CLR abundance of producing genera (e.g. butyrate by butyrate producers, secondary bile acids by
// bile-acid transformers) plus a disease effect and noise. Names are real metabolites; values are not measurements.
import type { Dataset, OmicsLayer } from '../lib/core/types';
import { mulberry32, randNormal } from '../lib/stats/stats';
import { exampleDataset } from './example';

const METABOLITES: [string, [string, number][], number][] = [
  // name, [genus, weight] drivers, IBD shift (log10)
  ['butyrate', [['Faecalibacterium', 0.5], ['Roseburia', 0.4], ['Agathobacter', 0.3], ['Coprococcus', 0.2]], -0.2],
  ['propionate', [['Bacteroides', 0.3], ['Phascolarctobacterium', 0.3], ['Veillonella', 0.2], ['Akkermansia', 0.2]], -0.1],
  ['acetate', [['Bifidobacterium', 0.3], ['Blautia', 0.3], ['Bacteroides', 0.2]], 0],
  ['succinate', [['Escherichia-Shigella', 0.4], ['Klebsiella', 0.3], ['Phascolarctobacterium', -0.3]], 0.25],
  ['lactate', [['Lactobacillus', 0.4], ['Streptococcus', 0.4], ['Veillonella', -0.3]], 0.2],
  ['cholate', [['Faecalibacterium', -0.2], ['Blautia', -0.2]], 0.35],
  ['chenodeoxycholate', [['Faecalibacterium', -0.2], ['Roseburia', -0.2]], 0.3],
  ['deoxycholate', [['Blautia', 0.4], ['Dorea', 0.3], ['Faecalibacterium', 0.2]], -0.3],
  ['lithocholate', [['Blautia', 0.3], ['Dorea', 0.3], ['Coprococcus', 0.2]], -0.3],
  ['taurocholate', [['Bilophila', -0.2]], 0.3],
  ['tryptophan', [['Bacteroides', -0.1]], 0.05],
  ['indole-3-propionate', [['Faecalibacterium', 0.3], ['Coprococcus', 0.3], ['Roseburia', 0.2]], -0.35],
  ['indole-3-acetate', [['Bacteroides', 0.3], ['Bifidobacterium', 0.2]], -0.1],
  ['kynurenine', [], 0.3],
  ['urobilin', [['Faecalibacterium', 0.2], ['Ruminococcus', 0.3]], -0.25],
  ['p-cresol sulfate', [['Coprococcus', 0.3], ['Blautia', 0.2]], -0.1],
  ['trimethylamine', [['Escherichia-Shigella', 0.3], ['Klebsiella', 0.3]], 0.15],
  ['hydrogen sulfide proxy (thiosulfate)', [['Desulfovibrio', 0.4], ['Bilophila', 0.4]], 0.2],
  ['taurine', [['Bilophila', -0.4]], 0.2],
  ['nicotinate', [['Bacteroides', 0.2], ['Prevotella', 0.2]], 0],
  ['urolithin A', [['Eggerthella', 0.4], ['Collinsella', 0.2]], -0.2],
  ['equol', [['Eggerthella', 0.4], ['Adlercreutzia', 0.3]], -0.1],
  ['sphingomyelin (d18:1/16:0)', [], 0.25],
  ['glutamine', [], -0.05],
  ['cadaverine', [['Escherichia-Shigella', 0.3], ['Enterococcus', 0.2]], 0.2],
];

export function multiOmicsExample(): Dataset {
  const ds = exampleDataset();
  const rng = mulberry32(77);
  const n = ds.samples.length;
  const depth = ds.samples.map((_, j) => ds.counts.reduce((s, r) => s + r[j], 0) || 1);
  const genus = new Map<string, number[]>();
  ds.features.forEach((f, i) => {
    const g = ds.taxonomy[f]?.[5] || 'unclassified';
    const v = genus.get(g) ?? new Array(n).fill(0);
    ds.counts[i].forEach((c, j) => (v[j] += c));
    genus.set(g, v);
  });
  // CLR at genus level (pseudocount 0.5)
  const genera = [...genus.keys()];
  const clr = new Map<string, number[]>();
  const logs = genera.map((g) => genus.get(g)!.map((c) => Math.log(c + 0.5)));
  const gm = Array.from({ length: n }, (_, j) => logs.reduce((s, r) => s + r[j], 0) / genera.length);
  genera.forEach((g, k) => clr.set(g, logs[k].map((v, j) => v - gm[j])));
  const field = ds.metaFields.find((f) => /diagnos/i.test(f)) ?? ds.metaFields[0];
  const ibd = ds.samples.map((s) => (/control|healthy/i.test(ds.metadata[s]?.[field] ?? '') ? 0 : 1));
  const values = METABOLITES.map(([, drivers, shift]) => ds.samples.map((_, j) => {
    const z = drivers.reduce((s, [g, w]) => s + w * (clr.get(g)?.[j] ?? 0), 0) * 0.35 + shift * ibd[j] + 0.18 * randNormal(rng);
    const v = Math.pow(10, 2 + z) * (1 + 0.05 * randNormal(rng));
    return rng() < 0.02 ? NaN : +Math.max(0.01, v).toFixed(3); // a few missing values, as in real metabolomics
  }));
  const layer: OmicsLayer = { name: 'Stool metabolome (simulated)', features: METABOLITES.map((m) => m[0]), samples: [...ds.samples], values };
  return {
    ...ds, name: 'Example: IBD vs control, 16S + metabolome (simulated)', omics: [layer],
    notes: [...ds.notes, `Simulated stool metabolome: ${METABOLITES.length} metabolites driven by producing genera and disease; values are not measurements.`],
    ref: { kind: 'example', example: 'multiomics' },
  };
}
