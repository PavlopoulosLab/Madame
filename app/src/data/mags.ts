// Simulated genome-resolved metagenomics example on the IBD samples: one or two MAGs per genus with CheckM2 quality,
// GTDB-style lineages (some putative novel species), dRep clusters, DRAM-style metabolic modules, CoPTR-style growth
// rates, CoverM read counts with breadth of coverage (including spurious low-breadth hits that the detection filter
// removes), samtools mapping rates and QUAST assembly statistics. Names are real; the data are not measurements.
import type { Dataset } from '../lib/core/types';
import { magLineage, mimag, type MagAnnotation } from '../lib/core/mags';
import { mulberry32, randNormal } from '../lib/stats/stats';
import { exampleDataset } from './example';

// metabolic modules and the genera that carry them (complete = 1, partial = 0.5 when listed with "~")
const MODULES: [string, string[]][] = [
  ['Butyrate production (but/buk)', ['Faecalibacterium', 'Roseburia', 'Agathobacter', 'Coprococcus', 'Anaerostipes', '~Ruminococcus']],
  ['Propionate production (succinate pathway)', ['Bacteroides', 'Parabacteroides', 'Phascolarctobacterium', 'Veillonella', 'Dialister', 'Akkermansia']],
  ['Acetate production (Wood–Ljungdahl)', ['Blautia', '~Ruminococcus', '~Coprococcus']],
  ['Cobalamin (B12) biosynthesis', ['Bacteroides', 'Parabacteroides', 'Alistipes', '~Blautia', 'Escherichia-Shigella', 'Klebsiella']],
  ['Bile salt hydrolase (bsh)', ['Bacteroides', 'Bifidobacterium', 'Lactobacillus', 'Enterococcus', 'Blautia', 'Clostridium sensu stricto 1']],
  ['7α-dehydroxylation (bai operon)', ['~Clostridium sensu stricto 1', 'Dorea']],
  ['Mucin degradation (GH33/GH29/GH95)', ['Akkermansia', 'Bacteroides', 'Ruminococcus', '~Bifidobacterium']],
  ['Lipopolysaccharide biosynthesis', ['Escherichia-Shigella', 'Klebsiella', 'Bacteroides', 'Parabacteroides', 'Alistipes', 'Prevotella', 'Bilophila', 'Desulfovibrio', 'Sutterella']],
  ['Dissimilatory sulfite reduction (dsrAB)', ['Desulfovibrio', 'Bilophila']],
  ['Taurine utilisation (tauABCD)', ['Bilophila', 'Escherichia-Shigella']],
  ['Flagellar assembly', ['Roseburia', 'Agathobacter', 'Escherichia-Shigella', '~Clostridium sensu stricto 1']],
  ['Urease (ureABC)', ['Klebsiella', 'Streptococcus', '~Bifidobacterium']],
  ['Nitrate respiration (narGHI)', ['Escherichia-Shigella', 'Klebsiella']],
  ['Enterobactin siderophore', ['Escherichia-Shigella', 'Klebsiella']],
  ['Starch degradation (GH13)', ['Bifidobacterium', 'Bacteroides', 'Ruminococcus', 'Prevotella', 'Agathobacter']],
  ['Inulin / fructan utilisation', ['Bifidobacterium', 'Roseburia', 'Bacteroides', 'Anaerostipes']],
  ['Tryptophan → indole-3-propionate (fldH)', ['Clostridium sensu stricto 1', '~Faecalibacterium']],
  ['Methanogenesis (mcrA)', ['Methanobrevibacter']],
  ['Lactate production (ldh)', ['Lactobacillus', 'Streptococcus', 'Enterococcus', 'Bifidobacterium']],
  ['Glycolysis (EMP)', ['*']],
];
const SIZES: Record<string, number> = { Bacteroides: 6.2, Parabacteroides: 5.0, Alistipes: 3.4, Prevotella: 3.3, Faecalibacterium: 2.9, Roseburia: 4.1, Agathobacter: 3.4, Blautia: 5.3, Ruminococcus: 3.0, Bifidobacterium: 2.3, Akkermansia: 2.7, 'Escherichia-Shigella': 5.0, Klebsiella: 5.5, Enterococcus: 2.9, Lactobacillus: 2.0, Streptococcus: 2.0, Veillonella: 2.1, Methanobrevibacter: 1.8, Desulfovibrio: 3.2, Bilophila: 4.1 };

export function magsExample(): Dataset {
  const tx = exampleDataset();
  const rng = mulberry32(57);
  const n = tx.samples.length;
  const depth = tx.samples.map((_, j) => tx.counts.reduce((s, r) => s + r[j], 0) || 1);
  const genus = new Map<string, { rel: number[]; lineage: string[] }>();
  tx.features.forEach((f, i) => {
    const lin = tx.taxonomy[f] ?? [];
    const g = lin[5];
    if (!g) return;
    const e = genus.get(g) ?? { rel: new Array(n).fill(0), lineage: lin.slice(0, 6) };
    tx.counts[i].forEach((c, j) => (e.rel[j] += c / depth[j]));
    genus.set(g, e);
  });
  const field = tx.metaFields.find((f) => /diagnos/i.test(f)) ?? tx.metaFields[0];
  const ibd = tx.samples.map((s) => !/control|healthy/i.test(tx.metadata[s]?.[field] ?? ''));
  const reads = tx.samples.map(() => Math.round(8e6 + 6e6 * rng()));
  const features: string[] = [], counts: number[][] = [], breadth: number[][] = [], lengths: Record<string, number> = {};
  const mags: MagAnnotation = {};
  const fnValues: Record<string, number[]> = {};
  const growth: Record<string, number[]> = {};
  let k = 0;
  for (const [g, info] of [...genus.entries()].sort((a, b) => b[1].rel.reduce((x, y) => x + y, 0) - a[1].rel.reduce((x, y) => x + y, 0)).slice(0, 34)) {
    const copies = info.rel.reduce((a, b) => a + b, 0) / n > 0.03 ? 2 : 1;
    for (let c = 0; c < copies; c++) {
      const id = `MAG_${String(++k).padStart(3, '0')}`;
      const sizeMb = (SIZES[g] ?? 3 + rng()) * (0.92 + 0.16 * rng());
      const completeness = +Math.min(100, 55 + 45 * Math.pow(rng(), 0.4)).toFixed(2);
      const contamination = +(rng() < 0.15 ? 5 + 8 * rng() : 3.5 * rng()).toFixed(2);
      const novel = rng() < 0.25;
      const share = copies === 2 ? (c === 0 ? 0.7 : 0.3) : 1;
      const row: number[] = [], br: number[] = [];
      info.rel.forEach((r, j) => {
        const abundance = r * share * (0.75 + 0.5 * rng());
        // reads ∝ abundance × genome size; mapping rate ~ 70%
        const lambda = abundance * reads[j] * 0.7 * (sizeMb / 4);
        let cnt = Math.round(lambda * Math.exp(0.2 * randNormal(rng)));
        const cov = (cnt * 150) / (sizeMb * 1e6);
        let b = 1 - Math.exp(-cov * (0.8 + 0.4 * rng()));
        // spurious hits: a few reads from conserved regions of absent genomes (high count possible, tiny breadth)
        if (cnt < 50 && rng() < 0.5) { cnt = Math.round(20 + 400 * rng()); b = 0.005 + 0.1 * rng(); }
        row.push(cnt); br.push(+Math.min(1, b).toFixed(4));
      });
      features.push(id); counts.push(row); breadth.push(br); lengths[id] = Math.round(sizeMb * 1e6);
      const lineage = [...info.lineage, novel ? '' : `${g} sp${k}`];
      mags[id] = {
        completeness, contamination, quality: mimag(completeness, contamination), size: Math.round(sizeMb * 1e6),
        gc: +(35 + 25 * rng()).toFixed(1), n50: Math.round(10000 + 90000 * rng()), contigs: Math.round(40 + 300 * rng()),
        lineage, novelty: novel ? 'novel species' : 'known species', cluster: `${k}_1`,
      };
      fnValues[id] = MODULES.map(([, who]) => (who.includes('*') || who.includes(g) ? (completeness > 80 ? 1 : 0.75) : who.includes(`~${g}`) ? 0.5 : 0));
      // growth: log2 PTR ~ 0.3–1; Enterobacteriaceae and oral taxa grow faster in IBD
      const fast = ['Escherichia-Shigella', 'Klebsiella', 'Enterococcus', 'Streptococcus', 'Veillonella'].includes(g);
      growth[id] = tx.samples.map((_, j) => (row[j] > 2000 && br[j] > 0.5 ? +(0.45 + 0.15 * randNormal(rng) + (ibd[j] && fast ? 0.35 : 0) - (ibd[j] && g === 'Faecalibacterium' ? 0.12 : 0)).toFixed(3) : NaN));
    }
  }
  const taxonomy = Object.fromEntries(features.map((f) => [f, magLineage(mags[f].lineage!, f)]));
  const mapping = Object.fromEntries(tx.samples.map((s, j) => { const rate = Math.min(0.95, 0.58 + 0.25 * rng() - (ibd[j] ? 0.06 : 0)); return [s, { total: reads[j], mapped: Math.round(reads[j] * rate), rate }]; }));
  const assembly = Object.fromEntries(tx.samples.map((s, j) => [s, {
    contigs: Math.round(80000 + 120000 * rng()), total_length: Math.round((1.2e8 + 1.5e8 * rng()) * (reads[j] / 1.1e7)), N50: Math.round(2500 + 6000 * rng() - (ibd[j] ? 800 : 0)),
    largest_contig: Math.round(2e5 + 6e5 * rng()), GC: +(43 + 6 * rng()).toFixed(2), L50: Math.round(4000 + 9000 * rng()),
  }]));
  return {
    name: 'Example: IBD vs control MAGs (simulated genome-resolved metagenomics)', source: 'example', kind: 'taxa',
    samples: [...tx.samples], features, counts, taxonomy, metadata: tx.metadata, metaFields: tx.metaFields, isRelative: false,
    coverage: { breadth, lengths, source: 'CoverM (simulated)' }, mapping, assembly, mags,
    magFunctions: { names: MODULES.map((m) => m[0]), values: fnValues, source: 'DRAM-style modules (simulated)' },
    growth: { samples: [...tx.samples], values: growth, source: 'CoPTR-style log2 PTR (simulated)' },
    ref: { kind: 'example', example: 'mags' },
    notes: [`Simulated genome-resolved data: ${features.length} MAGs with CheckM2 quality, GTDB lineages, DRAM-style modules, growth rates, CoverM breadth of coverage (spurious low-breadth hits included), mapping rates and QUAST statistics. Not real data.`],
  };
}
