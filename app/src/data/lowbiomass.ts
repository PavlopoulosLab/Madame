// Built-in contamination QC example: a simulated low-biomass 16S study (not real data).
// 36 samples (two groups) + 8 extraction blanks + 4 ZymoBIOMICS mock communities, with DNA concentrations and two
// extraction batches. Reagent contaminants ("kitome", Salter et al. 2014 BMC Biol) contribute a roughly constant
// amount of DNA per extraction, so their relative abundance falls as sample DNA concentration rises (the signal
// decontam's frequency method uses) and they are prevalent in blanks (the prevalence method).
import { mulberry32, randNormal, randPoisson } from '../lib/stats/stats';
import { parseAbundanceTable, parseMetadata } from '../lib/core/parse';
import { EXAMPLE_GENERA } from './example';
import type { Dataset } from '../lib/core/types';

// [phylum, class, order, family, genus, kit-profile weight]
const KITOME: [string, string, string, string, string, number][] = [
  ['Proteobacteria', 'Gammaproteobacteria', 'Burkholderiales', 'Burkholderiaceae', 'Ralstonia', 3.0],
  ['Proteobacteria', 'Alphaproteobacteria', 'Rhizobiales', 'Xanthobacteraceae', 'Bradyrhizobium', 2.2],
  ['Proteobacteria', 'Alphaproteobacteria', 'Sphingomonadales', 'Sphingomonadaceae', 'Sphingomonas', 1.8],
  ['Proteobacteria', 'Alphaproteobacteria', 'Rhizobiales', 'Beijerinckiaceae', 'Methylobacterium-Methylorubrum', 1.6],
  ['Proteobacteria', 'Gammaproteobacteria', 'Burkholderiales', 'Comamonadaceae', 'Delftia', 1.2],
  ['Proteobacteria', 'Gammaproteobacteria', 'Pseudomonadales', 'Moraxellaceae', 'Acinetobacter', 1.0],
  ['Proteobacteria', 'Gammaproteobacteria', 'Xanthomonadales', 'Xanthomonadaceae', 'Stenotrophomonas', 0.8],
  ['Proteobacteria', 'Alphaproteobacteria', 'Rhizobiales', 'Beijerinckiaceae', 'Bosea', 0.6],
  ['Actinobacteriota', 'Actinobacteria', 'Propionibacteriales', 'Propionibacteriaceae', 'Cutibacterium', 0.9],
];
// ZymoBIOMICS Microbial Community Standard (D6300), theoretical 16S composition of the 8 bacteria
export const ZYMO_D6300: Record<string, number> = {
  Bacillus: 0.174, Enterococcus: 0.099, 'Escherichia-Shigella': 0.101, Lactobacillus: 0.184, Listeria: 0.141, Pseudomonas: 0.042, Salmonella: 0.104, Staphylococcus: 0.155,
};
const MOCK_LINEAGE: Record<string, string[]> = {
  Bacillus: ['Firmicutes', 'Bacilli', 'Bacillales', 'Bacillaceae'], Enterococcus: ['Firmicutes', 'Bacilli', 'Lactobacillales', 'Enterococcaceae'],
  'Escherichia-Shigella': ['Proteobacteria', 'Gammaproteobacteria', 'Enterobacterales', 'Enterobacteriaceae'], Lactobacillus: ['Firmicutes', 'Bacilli', 'Lactobacillales', 'Lactobacillaceae'],
  Listeria: ['Firmicutes', 'Bacilli', 'Bacillales', 'Listeriaceae'], Pseudomonas: ['Proteobacteria', 'Gammaproteobacteria', 'Pseudomonadales', 'Pseudomonadaceae'],
  Salmonella: ['Proteobacteria', 'Gammaproteobacteria', 'Enterobacterales', 'Enterobacteriaceae'], Staphylococcus: ['Firmicutes', 'Bacilli', 'Staphylococcales', 'Staphylococcaceae'],
};

export function makeLowBiomass(): { table: string; metadata: string; truth: Record<string, 'contaminant' | 'true'> } {
  const rng = mulberry32(90210);
  // taxa: gut genera (true signal) + kitome + mock members not already present
  const taxa: { name: string; lineage: string[]; kit: number; base: number; shift: number }[] = [];
  EXAMPLE_GENERA.forEach((g) => { if (g[4]) taxa.push({ name: g[4], lineage: g.slice(0, 5) as string[], kit: 0, base: g[5], shift: g[6] * 0.6 }); });
  KITOME.forEach((k) => taxa.push({ name: k[4], lineage: k.slice(0, 5) as string[], kit: k[5], base: -Infinity, shift: 0 }));
  Object.keys(ZYMO_D6300).forEach((m) => { if (!taxa.some((t) => t.name === m)) taxa.push({ name: m, lineage: [...MOCK_LINEAGE[m], m], kit: 0, base: -Infinity, shift: 0 }); });
  const kitTot = KITOME.reduce((a, k) => a + Math.exp(k[5]), 0);
  const mockBias = Object.fromEntries(Object.keys(ZYMO_D6300).map((m) => [m, Math.exp(0.35 * randNormal(rng))])); // consistent extraction/PCR bias

  const samples: string[] = [];
  const counts: number[][] = taxa.map(() => []);
  const meta = ['sample_id\tsample_type\tgroup\tdna_conc_ng_ul\textraction_batch'];
  const add = (id: string, type: string, group: string, conc: number, batch: string, trueMix: number[] | null) => {
    samples.push(id);
    const kitDNA = 0.08 * Math.exp(0.4 * randNormal(rng)) * (batch === 'B2' ? 1.6 : 1); // ng of reagent DNA per extraction
    const trueDNA = Math.max(conc - kitDNA, 0);
    const mix = taxa.map((t, i) => {
      const kitPart = t.kit ? (Math.exp(t.kit) / kitTot) * kitDNA : 0;
      const truePart = trueMix ? trueMix[i] * trueDNA : 0;
      return kitPart + truePart;
    });
    const tot = mix.reduce((a, b) => a + b, 0);
    const depth = Math.round((type === 'blank' ? 1500 : 12000) + rng() * (type === 'blank' ? 4000 : 28000));
    taxa.forEach((_, i) => counts[i].push(randPoisson((mix[i] / tot) * depth, rng)));
    meta.push([id, type, group, conc.toFixed(3), batch].join('\t'));
  };
  // true samples
  for (let k = 0; k < 36; k++) {
    const group = k < 18 ? 'control' : 'case';
    const logs = taxa.map((t) => (isFinite(t.base) ? t.base + 0.8 * randNormal(rng) + (group === 'case' ? t.shift : 0) : -Infinity));
    const ex = logs.map((v) => (isFinite(v) ? Math.exp(v) : 0));
    const s = ex.reduce((a, b) => a + b, 0);
    const conc = Math.exp(Math.log(0.3) + rng() * Math.log(60)); // 0.3–18 ng/µL: low to moderate biomass
    add(`S${String(k + 1).padStart(2, '0')}`, 'sample', group, conc, k % 2 ? 'B2' : 'B1', ex.map((v) => v / s));
  }
  for (let k = 0; k < 8; k++) add(`BLANK${k + 1}`, 'blank', 'NA', 0.06 + rng() * 0.08, k % 2 ? 'B2' : 'B1', null);
  for (let k = 0; k < 4; k++) {
    const mix = taxa.map((t) => (ZYMO_D6300[t.name] ?? 0) * (mockBias[t.name] ?? 0));
    const s = mix.reduce((a, b) => a + b, 0);
    add(`MOCK${k + 1}`, 'mock', 'NA', 18 + rng() * 6, k % 2 ? 'B2' : 'B1', mix.map((v) => v / s));
  }
  const pref = ['d__', 'p__', 'c__', 'o__', 'f__', 'g__'];
  const lin = (l: string[]) => ['Bacteria', ...l].map((x, i) => `${pref[i]}${x}`).join('; ');
  const table = [['#OTU ID', ...samples, 'taxonomy'].join('\t'), ...taxa.map((t, i) => [`ASV${String(i + 1).padStart(3, '0')}`, ...counts[i], lin(t.lineage)].join('\t'))];
  const truth = Object.fromEntries(taxa.map((t) => [t.name, t.kit ? 'contaminant' : 'true'])) as Record<string, 'contaminant' | 'true'>;
  return { table: table.join('\n'), metadata: meta.join('\n'), truth };
}

export function lowBiomassDataset(): Dataset {
  const ex = makeLowBiomass();
  const ds = parseAbundanceTable(ex.table, 'Example: low-biomass study with controls (simulated 16S)');
  const md = parseMetadata(ex.metadata);
  ds.metadata = md.metadata;
  ds.metaFields = md.fields;
  ds.source = 'example-lowbiomass';
  ds.notes = ['Simulated low-biomass 16S study: 36 samples (18 case, 18 control) with DNA concentrations 0.3–18 ng/µL, 8 extraction blanks and 4 ZymoBIOMICS D6300 mock communities in two extraction batches. Nine reagent-contaminant genera ("kitome") are spiked in at a roughly constant DNA amount per extraction. Not real data.'];
  return ds;
}
