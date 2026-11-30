// Simulated IBD virome: ~110 vOTUs on the 50 samples of the bacterial example, annotated as geNomad (ICTV taxonomy),
// CheckV (quality), iPHoP (host) and BACPHLIP (lifestyle) would. Phage abundance follows the abundance of its host,
// with IBD patterns from the literature built in (more temperate phages and Caudoviricetes, fewer Microviridae:
// Norman et al. 2015, Clooney et al. 2019). The bacterial genera are attached as a second table for virus–host coupling.
// Taxon names are real ICTV / GTDB-style names; the data are not measurements.
import type { Dataset, OmicsLayer } from '../lib/core/types';
import { VIRAL_RANKS, type CheckVQuality, type ViromeAnnotation } from '../lib/core/virome';
import { mulberry32, randNormal } from '../lib/stats/stats';
import { exampleDataset } from './example';

const CAUDO = ['Duplodnaviria', 'Heunggongvirae', 'Uroviricota', 'Caudoviricetes'];
const T: Record<string, string[]> = {
  caudo: [...CAUDO, '', ''],
  crass1: [...CAUDO, 'Crassvirales', 'Intestiviridae'],
  crass2: [...CAUDO, 'Crassvirales', 'Steigviridae'],
  crass3: [...CAUDO, 'Crassvirales', 'Suoliviridae'],
  strabo: [...CAUDO, '', 'Straboviridae'],
  drexler: [...CAUDO, '', 'Drexlerviridae'],
  autographi: [...CAUDO, '', 'Autographiviridae'],
  herelle: [...CAUDO, '', 'Herelleviridae'],
  micro: ['Monodnaviria', 'Sangervirae', 'Phixviricota', 'Malgrandaviricetes', 'Petitvirales', 'Microviridae'],
  ino: ['Monodnaviria', 'Loebvirae', 'Hofneiviricota', 'Faserviricetes', 'Tubulavirales', 'Inoviridae'],
  virga: ['Riboviria', 'Orthornavirae', 'Kitrinoviricota', 'Alsuviricetes', 'Martellivirales', 'Virgaviridae'],
  none: ['', '', '', '', '', ''],
};
// host genus, taxonomy key, number of vOTUs, P(temperate) (NaN = no lifestyle call), typical length (kb)
const GROUPS: [string | null, keyof typeof T, number, number, number][] = [
  ['Bacteroides', 'crass1', 4, 0.05, 97], ['Bacteroides', 'crass2', 3, 0.05, 95], ['Bacteroides', 'crass3', 2, 0.1, 100], ['Bacteroides', 'caudo', 6, 0.7, 45],
  ['Bacteroides', 'micro', 4, NaN, 5.5], ['Parabacteroides', 'micro', 2, NaN, 5.4], ['Alistipes', 'micro', 2, NaN, 5.6], ['Prevotella', 'crass1', 2, 0.1, 93],
  ['Faecalibacterium', 'caudo', 6, 0.85, 40], ['Roseburia', 'caudo', 4, 0.7, 38], ['Agathobacter', 'caudo', 3, 0.7, 42], ['Coprococcus', 'caudo', 3, 0.6, 37],
  ['Blautia', 'caudo', 4, 0.65, 39], ['Ruminococcus', 'caudo', 3, 0.6, 44], ['Bifidobacterium', 'caudo', 3, 0.8, 36], ['Akkermansia', 'caudo', 2, 0.5, 41],
  ['Escherichia-Shigella', 'strabo', 3, 0.02, 166], ['Escherichia-Shigella', 'drexler', 3, 0.1, 50], ['Escherichia-Shigella', 'micro', 3, NaN, 5.4], ['Escherichia-Shigella', 'ino', 2, NaN, 6.9],
  ['Klebsiella', 'autographi', 3, 0.02, 40], ['Enterococcus', 'herelle', 3, 0.05, 140], ['Lactobacillus', 'caudo', 2, 0.8, 39], ['Streptococcus', 'caudo', 3, 0.75, 35],
  ['Veillonella', 'caudo', 2, 0.6, 33], [null, 'caudo', 14, 0.5, 42], [null, 'none', 16, NaN, 12], [null, 'virga', 2, NaN, 6.4],
];

// related hosts (same family or order): broad-host-range phages also infect these, generalists all of them
const RELATED: Record<string, string[]> = {
  Bacteroides: ['Parabacteroides', 'Prevotella', 'Alistipes'], Parabacteroides: ['Bacteroides'], Alistipes: ['Bacteroides', 'Parabacteroides'], Prevotella: ['Bacteroides'],
  Faecalibacterium: ['Ruminococcus'], Ruminococcus: ['Faecalibacterium'], Roseburia: ['Agathobacter', 'Coprococcus', 'Blautia'], Agathobacter: ['Roseburia', 'Coprococcus'],
  Coprococcus: ['Roseburia', 'Blautia'], Blautia: ['Coprococcus', 'Dorea'], 'Escherichia-Shigella': ['Klebsiella'], Klebsiella: ['Escherichia-Shigella'],
  Enterococcus: ['Streptococcus', 'Lactobacillus'], Streptococcus: ['Lactobacillus'], Lactobacillus: ['Streptococcus'],
};

export function viromeExample(): Dataset {
  const tx = exampleDataset();
  const rng = mulberry32(31);
  const n = tx.samples.length;
  const depth = tx.samples.map((_, j) => tx.counts.reduce((s, r) => s + r[j], 0) || 1);
  const genus = new Map<string, { rel: number[]; lineage: string[] }>();
  tx.features.forEach((f, i) => {
    const lin = tx.taxonomy[f] ?? [];
    const g = lin[5] || 'unclassified';
    const e = genus.get(g) ?? { rel: new Array(n).fill(0), lineage: lin.slice(0, 6) };
    tx.counts[i].forEach((c, j) => (e.rel[j] += c / depth[j]));
    genus.set(g, e);
  });
  const field = tx.metaFields.find((f) => /diagnos/i.test(f)) ?? tx.metaFields[0];
  const ibd = tx.samples.map((s) => !/control|healthy/i.test(tx.metadata[s]?.[field] ?? ''));
  const features: string[] = [], counts: number[][] = [], taxonomy: Record<string, string[]> = {};
  const virome: ViromeAnnotation = {};
  const qualities: CheckVQuality[] = ['Complete', 'High-quality', 'Medium-quality', 'Low-quality', 'Not-determined'];
  let k = 0, vc = 0;
  for (const [host, tkey, count, pTemp, kb] of GROUPS) {
    vc++;
    for (let c = 0; c < count; c++) {
      const id = `vOTU_${String(++k).padStart(4, '0')}`;
      const temperate = Number.isFinite(pTemp) ? rng() < pTemp : null;
      // phages without a known host (and unclassified viral contigs) make up a large share of real viromes
      const hostRel = host ? genus.get(host)?.rel ?? new Array(n).fill(0.001) : new Array(n).fill(tkey === 'none' ? 0.12 : 0.05);
      const factor = Math.exp(0.9 * randNormal(rng));
      const row = hostRel.map((h, j) => {
        let mult = 1;
        if (ibd[j] && temperate) mult *= 3;        // prophage induction in inflamed gut
        if (ibd[j] && tkey === 'micro') mult *= 0.45; // Microviridae down in IBD
        if (ibd[j] && tkey !== 'micro' && T[tkey][3] === 'Caudoviricetes') mult *= 1.25;
        const lambda = 60000 * (h + 0.0005) * factor * mult * Math.exp(0.5 * randNormal(rng));
        return rng() < 0.25 ? 0 : Math.max(0, Math.round(lambda));
      });
      const q = rng();
      const quality = qualities[q < 0.1 ? 0 : q < 0.3 ? 1 : q < 0.62 ? 2 : q < 0.92 ? 3 : 4];
      const completeness = quality === 'Complete' ? 100 : quality === 'High-quality' ? 90 + rng() * 10 : quality === 'Medium-quality' ? 50 + rng() * 40 : quality === 'Low-quality' ? 5 + rng() * 45 : undefined;
      const length = Math.round(kb * 1000 * (completeness ?? 30) / 100 * (0.9 + 0.2 * rng()));
      features.push(id);
      counts.push(row);
      taxonomy[id] = [...T[tkey], id];
      virome[id] = {
        taxonomy: T[tkey], length, quality, completeness: completeness === undefined ? undefined : +completeness.toFixed(1), contamination: +(rng() * 2).toFixed(2),
        provirus: !!temperate && rng() < 0.3, cluster: `VC_${vc}_0`,
        ...(host ? (() => {
          const lin = (g: string) => [...(genus.get(g)?.lineage ?? ['Bacteria', '', '', '', '', g]), ''];
          const conf = +(90 + rng() * 9.5).toFixed(1);
          const rel = (RELATED[host] ?? []).filter((g) => genus.has(g));
          const u = rng();
          const extra = u < 0.15 ? rel : u < 0.45 ? rel.slice(0, 1) : [];
          return { host: lin(host), hostConfidence: conf, hostMethod: rng() < 0.5 ? 'blast;CRISPR' : 'iPHoP-RF;RaFAH', hosts: [{ lineage: lin(host), confidence: conf }, ...extra.map((g) => ({ lineage: lin(g), confidence: +(80 + rng() * 10).toFixed(1) }))] };
        })() : {}),
        ...(temperate === null ? {} : { lifestyle: temperate ? 'temperate' : 'virulent', lifestyleScore: +(0.7 + rng() * 0.3).toFixed(2) }),
      };
      if (tkey === 'none') virome[id].taxonomy = T.none;
    }
  }
  // the bacterial genera as a second table (relative abundance, %), for virus–host coupling
  const gen = [...genus.keys()].filter((g) => g !== 'unclassified');
  const bacteria: OmicsLayer = { name: 'Bacteriome (16S genera, %)', features: gen, samples: [...tx.samples], values: gen.map((g) => genus.get(g)!.rel.map((v) => +(v * 100).toFixed(4))) };
  return {
    name: 'Example: IBD vs control virome (simulated vOTUs)', source: 'example', kind: 'virome', rankNames: VIRAL_RANKS,
    samples: [...tx.samples], features, counts, taxonomy, metadata: tx.metadata, metaFields: tx.metaFields, isRelative: false,
    virome, omics: [bacteria], ref: { kind: 'example', example: 'virome' },
    notes: [`Simulated virome: ${features.length} vOTUs with geNomad-style ICTV taxonomy, CheckV quality, iPHoP hosts and BACPHLIP lifestyles; the 16S genera of the same samples are attached for virus–host coupling. Not real data.`],
  };
}
