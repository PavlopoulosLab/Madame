// Simulated functional example (HUMAnN-like pathway abundances with per-genus contributions), derived from the IBD
// example: pathway values are the sum of contributing genera's abundances × a copy number, with noise. Pathway IDs and
// names are MetaCyc's; the numbers are not real measurements.
import type { Dataset } from '../lib/core/types';
import { FUNCTION_RANKS, functionLineage } from '../lib/core/functional';
import { mulberry32, randNormal } from '../lib/stats/stats';
import { exampleDataset } from './example';

const BUTYRATE = ['Faecalibacterium', 'Roseburia', 'Agathobacter', 'Coprococcus', 'Anaerostipes'];
const ENTERO = ['Escherichia-Shigella', 'Klebsiella'];
const LACTIC = ['Lactobacillus', 'Streptococcus', 'Enterococcus', 'Bifidobacterium'];
const ALL = '*';
const PATHWAYS: [string, string, (string | typeof ALL)[], number][] = [
  ['CENTFERM-PWY', 'pyruvate fermentation to butanoate', BUTYRATE, 1],
  ['PWY-5676', 'acetyl-CoA fermentation to butanoate II', BUTYRATE, 1],
  ['P162-PWY', 'L-glutamate degradation V (via hydroxyglutarate)', ['Faecalibacterium', 'Coprococcus', 'Fusobacterium', 'Acidaminococcus'], 0.8],
  ['PWY-5677', 'succinate fermentation to butanoate', ['Clostridium sensu stricto 1', 'Faecalibacterium'], 0.5],
  ['P108-PWY', 'pyruvate fermentation to propanoate I', ['Veillonella', 'Dialister', 'Phascolarctobacterium', 'Akkermansia'], 1],
  ['PWY-5100', 'pyruvate fermentation to acetate and lactate II', LACTIC, 1],
  ['ANAEROFRUCAT-PWY', 'homolactic fermentation', LACTIC, 1.2],
  ['LPSSYN-PWY', 'superpathway of lipopolysaccharide biosynthesis', [...ENTERO, 'Bilophila', 'Desulfovibrio'], 1],
  ['KDO-NAGLIPASYN-PWY', 'superpathway of (Kdo)2-lipid A biosynthesis', [...ENTERO, 'Bilophila'], 1],
  ['ENTBACSYN-PWY', 'enterobactin biosynthesis', ENTERO, 1],
  ['PWY0-1338', 'polymyxin resistance', ENTERO, 0.7],
  ['SO4ASSIM-PWY', 'assimilatory sulfate reduction I', [...ENTERO, 'Bilophila', 'Desulfovibrio'], 1],
  ['METHANOGENESIS-PWY', 'methanogenesis from H2 and CO2', ['Methanobrevibacter'], 1],
  ['PWY-6737', 'starch degradation V', ['Bacteroides', 'Bifidobacterium', 'Ruminococcus', 'Prevotella'], 1],
  ['PWY-6527', 'stachyose degradation', ['Bifidobacterium', 'Lactobacillus', 'Streptococcus'], 1],
  ['FUCCAT-PWY', 'fucose degradation', ['Bacteroides', 'Akkermansia', 'Ruminococcus'], 0.8],
  ['PWY-7377', 'cob(II)yrinate a,c-diamide biosynthesis I (early cobalt insertion)', ['Bacteroides', 'Parabacteroides', 'Alistipes', 'Blautia'], 0.6],
  ['BIOTIN-BIOSYNTHESIS-PWY', 'biotin biosynthesis I', [...ENTERO, 'Bacteroides', 'Prevotella'], 0.8],
  ['PWY-6588', 'pyruvate fermentation to acetone', ['Clostridium sensu stricto 1'], 1],
  ['GLYCOGENSYNTH-PWY', 'glycogen biosynthesis I (from ADP-D-Glucose)', [...ENTERO, 'Bacteroides', 'Bifidobacterium'], 0.6],
  ['PWY-6305', 'putrescine biosynthesis IV', [...ENTERO, 'Enterococcus'], 0.6],
  ['PWY-1042', 'glycolysis IV', [ALL], 1],
  ['PWY-7219', 'adenosine ribonucleotides de novo biosynthesis', [ALL], 1],
  ['PWY-6122', '5-aminoimidazole ribonucleotide biosynthesis II', [ALL], 1],
  ['PWY-5097', 'L-lysine biosynthesis VI', [ALL], 0.8],
  ['PWY-5104', 'L-isoleucine biosynthesis IV', [ALL], 0.6],
  ['PWY-6151', 'S-adenosyl-L-methionine salvage I', [ALL], 0.9],
  ['HSERMETANA-PWY', 'L-methionine biosynthesis III', [ALL], 0.7],
  ['PWY-6609', 'adenine and adenosine salvage III', [ALL], 0.9],
  ['PWY-7111', 'pyruvate fermentation to isobutanol (engineered)', [ALL], 0.7],
];

export function functionsDataset(): Dataset {
  const tx = exampleDataset();
  const rng = mulberry32(2024);
  const n = tx.samples.length;
  const depth = tx.samples.map((_, j) => tx.counts.reduce((s, r) => s + r[j], 0) || 1);
  // genus relative abundances
  const genus = new Map<string, number[]>();
  tx.features.forEach((f, i) => {
    const g = tx.taxonomy[f]?.[5] || 'unclassified';
    const v = genus.get(g) ?? new Array(n).fill(0);
    tx.counts[i].forEach((c, j) => (v[j] += c / depth[j]));
    genus.set(g, v);
  });
  const genera = [...genus.keys()];
  const copy = new Map(genera.map((g) => [g, 0.5 + rng()]));
  const ds: Dataset = {
    name: 'Example: IBD vs control (simulated pathways)', source: 'example', kind: 'functions', rankNames: FUNCTION_RANKS,
    samples: [...tx.samples], features: [], counts: [], taxonomy: {}, metadata: tx.metadata, metaFields: tx.metaFields, isRelative: true,
    notes: ['Simulated HUMAnN-style MetaCyc pathway abundances (copies per million) with per-genus contributions, derived from the IBD example. Pathway names are real; values are not measurements.'],
    ref: { kind: 'example', example: 'functions' },
  };
  const taxa: string[] = [];
  const tIdx = (g: string) => { let k = taxa.indexOf(g); if (k < 0) { k = taxa.length; taxa.push(g); } return k; };
  const rows: NonNullable<Dataset['contrib']>['rows'] = {};
  for (const [id, name, who, w] of PATHWAYS) {
    const contributors = who.includes(ALL) ? genera : (who as string[]).filter((g) => genus.has(g));
    const total = new Array(n).fill(0);
    rows[id] = contributors.map((g) => {
      const c = (who.includes(ALL) ? copy.get(g)! : 1) * w;
      const v = genus.get(g)!.map((a) => Math.max(0, a * c * 1e6 * Math.exp(0.15 * randNormal(rng))));
      v.forEach((x, j) => (total[j] += x));
      return { t: tIdx(g), v };
    }).filter((r) => r.v.some((x) => x > 0));
    ds.features.push(id);
    ds.counts.push(total.map((x) => +x.toFixed(2)));
    ds.taxonomy[id] = functionLineage(id, `${id}: ${name}`);
  }
  ds.contrib = { taxa, samples: [...ds.samples], rows };
  return ds;
}
