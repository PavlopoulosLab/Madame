// Built-in example: a simulated 16S genus table (SILVA 138 names), IBD vs healthy controls.
// Simulated, not real data: effect directions follow the IBD literature so every view has something to show.
import { mulberry32, randNormal, randPoisson } from '../lib/stats/stats';
import { parseAbundanceTable, parseMetadata } from '../lib/core/parse';
import type { Dataset } from '../lib/core/types';

// [phylum, class, order, family, genus, baseline log-abundance, IBD log-fold shift]
export const EXAMPLE_GENERA: [string, string, string, string, string, number, number][] = [
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Ruminococcaceae', 'Faecalibacterium', 4.2, -1.8],
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Ruminococcaceae', 'Subdoligranulum', 3.0, -1.2],
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Ruminococcaceae', 'Ruminococcus', 2.8, -1.4],
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Ruminococcaceae', 'Ruminococcaceae UCG-002', 2.0, -1.6],
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Ruminococcaceae', 'Fournierella', 0.6, -0.6],
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Oscillospiraceae', 'Oscillibacter', 1.8, -1.3],
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Oscillospiraceae', 'UCG-005', 1.5, -1.5],
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Oscillospiraceae', 'Flavonifractor', 0.9, 0.9],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Roseburia', 3.0, -1.6],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Blautia', 3.4, 0.0],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Coprococcus', 2.2, -1.5],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Lachnospira', 2.1, -1.2],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Dorea', 2.0, 0.2],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Anaerostipes', 2.1, -0.5],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Agathobacter', 2.9, -1.0],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', '[Ruminococcus] gnavus group', 1.6, 2.0],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', '[Ruminococcus] torques group', 2.0, 0.6],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Fusicatenibacter', 2.2, -0.8],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Lachnoclostridium', 1.7, 1.0],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', 'Hungatella', 0.6, 1.1],
  ['Firmicutes', 'Clostridia', 'Christensenellales', 'Christensenellaceae', 'Christensenellaceae R-7 group', 2.0, -2.0],
  ['Firmicutes', 'Clostridia', 'Peptostreptococcales-Tissierellales', 'Peptostreptococcaceae', 'Romboutsia', 1.8, -0.4],
  ['Firmicutes', 'Clostridia', 'Peptostreptococcales-Tissierellales', 'Peptostreptococcaceae', 'Intestinibacter', 1.2, 0.3],
  ['Firmicutes', 'Clostridia', 'Clostridiales', 'Clostridiaceae', 'Clostridium sensu stricto 1', 1.6, 0.1],
  ['Firmicutes', 'Bacilli', 'Lactobacillales', 'Streptococcaceae', 'Streptococcus', 1.8, 1.6],
  ['Firmicutes', 'Bacilli', 'Lactobacillales', 'Enterococcaceae', 'Enterococcus', 0.4, 2.2],
  ['Firmicutes', 'Bacilli', 'Lactobacillales', 'Lactobacillaceae', 'Lactobacillus', 0.8, 1.2],
  ['Firmicutes', 'Bacilli', 'Erysipelotrichales', 'Erysipelotrichaceae', 'Holdemanella', 1.0, -0.4],
  ['Firmicutes', 'Bacilli', 'Erysipelotrichales', 'Erysipelotrichaceae', 'Turicibacter', 0.9, -0.3],
  ['Firmicutes', 'Bacilli', 'Erysipelotrichales', 'Erysipelotrichaceae', 'Erysipelatoclostridium', 1.0, 1.1],
  ['Firmicutes', 'Negativicutes', 'Veillonellales-Selenomonadales', 'Veillonellaceae', 'Veillonella', 1.0, 1.8],
  ['Firmicutes', 'Negativicutes', 'Veillonellales-Selenomonadales', 'Veillonellaceae', 'Dialister', 1.7, -0.9],
  ['Firmicutes', 'Negativicutes', 'Acidaminococcales', 'Acidaminococcaceae', 'Phascolarctobacterium', 2.0, -0.7],
  ['Firmicutes', 'Negativicutes', 'Veillonellales-Selenomonadales', 'Selenomonadaceae', 'Megamonas', 1.0, 0.0],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Bacteroidaceae', 'Bacteroides', 4.4, 0.4],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Prevotellaceae', 'Prevotella', 2.6, -0.8],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Prevotellaceae', 'Paraprevotella', 1.2, -0.5],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Rikenellaceae', 'Alistipes', 2.8, -1.3],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Tannerellaceae', 'Parabacteroides', 2.3, 0.0],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Barnesiellaceae', 'Barnesiella', 1.5, -1.0],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Marinifilaceae', 'Odoribacter', 1.5, -1.1],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', 'Muribaculaceae', 'Muribaculaceae', 1.4, -0.8],
  ['Proteobacteria', 'Gammaproteobacteria', 'Enterobacterales', 'Enterobacteriaceae', 'Escherichia-Shigella', 1.6, 2.4],
  ['Proteobacteria', 'Gammaproteobacteria', 'Enterobacterales', 'Enterobacteriaceae', 'Klebsiella', 0.5, 1.8],
  ['Proteobacteria', 'Gammaproteobacteria', 'Pasteurellales', 'Pasteurellaceae', 'Haemophilus', 0.9, 1.6],
  ['Proteobacteria', 'Gammaproteobacteria', 'Burkholderiales', 'Sutterellaceae', 'Sutterella', 1.4, 0.2],
  ['Proteobacteria', 'Gammaproteobacteria', 'Burkholderiales', 'Sutterellaceae', 'Parasutterella', 1.0, -0.2],
  ['Desulfobacterota', 'Desulfovibrionia', 'Desulfovibrionales', 'Desulfovibrionaceae', 'Bilophila', 1.0, -0.6],
  ['Desulfobacterota', 'Desulfovibrionia', 'Desulfovibrionales', 'Desulfovibrionaceae', 'Desulfovibrio', 0.9, -0.8],
  ['Actinobacteriota', 'Actinobacteria', 'Bifidobacteriales', 'Bifidobacteriaceae', 'Bifidobacterium', 2.4, 0.5],
  ['Actinobacteriota', 'Coriobacteriia', 'Coriobacteriales', 'Coriobacteriaceae', 'Collinsella', 1.8, -0.6],
  ['Actinobacteriota', 'Coriobacteriia', 'Coriobacteriales', 'Eggerthellaceae', 'Eggerthella', 0.7, 1.4],
  ['Actinobacteriota', 'Actinobacteria', 'Actinomycetales', 'Actinomycetaceae', 'Actinomyces', 0.5, 1.3],
  ['Verrucomicrobiota', 'Verrucomicrobiae', 'Verrucomicrobiales', 'Akkermansiaceae', 'Akkermansia', 2.0, -1.1],
  ['Fusobacteriota', 'Fusobacteriia', 'Fusobacteriales', 'Fusobacteriaceae', 'Fusobacterium', 0.2, 2.0],
  ['Euryarchaeota', 'Methanobacteria', 'Methanobacteriales', 'Methanobacteriaceae', 'Methanobrevibacter', 1.0, -1.8],
  ['Synergistota', 'Synergistia', 'Synergistales', 'Synergistaceae', 'Cloacibacillus', 0.3, -0.5],
  ['Firmicutes', 'Clostridia', 'Oscillospirales', 'Ruminococcaceae', '', 1.8, -0.9],
  ['Firmicutes', 'Clostridia', 'Lachnospirales', 'Lachnospiraceae', '', 2.4, 0.0],
  ['Firmicutes', 'Clostridia', 'Clostridia UCG-014', '', '', 1.2, -1.2],
  ['Bacteroidota', 'Bacteroidia', 'Bacteroidales', '', '', 0.6, 0.0],
];
const G = EXAMPLE_GENERA;

// co-abundance guilds (literature-inspired): butyrate producers, oral-type taxa, Proteobacteria bloom, Christensenellaceae–methanogen
const GUILDS = [
  ['Faecalibacterium', 'Roseburia', 'Coprococcus', 'Agathobacter', 'Lachnospira', 'Subdoligranulum', 'Anaerostipes', 'Fusicatenibacter'],
  ['Streptococcus', 'Veillonella', 'Haemophilus', 'Actinomyces', 'Fusobacterium'],
  ['Escherichia-Shigella', 'Klebsiella', 'Enterococcus', 'Erysipelatoclostridium', 'Hungatella'],
  ['Christensenellaceae R-7 group', 'Methanobrevibacter', 'Oscillibacter', 'UCG-005', 'Ruminococcaceae UCG-002', 'Alistipes', 'Odoribacter'],
];

export function makeExample(): { table: string; metadata: string; taxonomy: string } {
  const rng = mulberry32(20261124);
  const nCtrl = 24, nCD = 14, nUC = 12;
  const samples: { id: string; dx: string; sub: string }[] = [];
  for (let i = 0; i < nCtrl; i++) samples.push({ id: `HC${String(i + 1).padStart(2, '0')}`, dx: 'Control', sub: 'Control' });
  for (let i = 0; i < nCD; i++) samples.push({ id: `CD${String(i + 1).padStart(2, '0')}`, dx: 'IBD', sub: 'CD' });
  for (let i = 0; i < nUC; i++) samples.push({ id: `UC${String(i + 1).padStart(2, '0')}`, dx: 'IBD', sub: 'UC' });

  const counts: number[][] = G.map(() => []);
  const meta: string[] = ['sample_id\tdiagnosis\tsubtype\tsex\tage\tbmi\tantibiotics_6m\tcalprotectin\tcountry'];
  const countries = ['Greece', 'Germany', 'Netherlands', 'Spain'];
  samples.forEach((s, j) => {
    const ibd = s.dx === 'IBD';
    const severity = ibd ? 0.6 + 0.6 * rng() : 0;
    const enterotype = rng() < 0.25 ? 1 : 0; // Prevotella-rich individuals
    // per-sample latent factors for co-abundant guilds (gives realistic within-group co-occurrence)
    const guildF = GUILDS.map(() => randNormal(rng));
    const logs = G.map((g, i) => {
      const gi = GUILDS.findIndex((gl) => gl.includes(g[4]));
      let v = g[5] + (gi >= 0 ? 0.45 * randNormal(rng) + 0.65 * guildF[gi] : 0.75 * randNormal(rng)) + (ibd ? g[6] * severity : 0);
      if (g[4] === 'Prevotella') v += enterotype ? 2.5 : -1.2;
      if (g[4] === 'Bacteroides') v += enterotype ? -1.2 : 0;
      if (s.sub === 'CD' && g[4] === 'Escherichia-Shigella') v += 0.7;
      // rare taxa drop out, more often in IBD (lower richness)
      if (g[5] < 1.2 && rng() < (ibd ? 0.4 : 0.2)) v = -Infinity;
      return v;
    });
    const ex = logs.map((v) => (isFinite(v) ? Math.exp(v) : 0));
    const tot = ex.reduce((a, b) => a + b, 0);
    const depth = Math.round(12000 + rng() * 38000);
    G.forEach((_, i) => counts[i].push(randPoisson((ex[i] / tot) * depth, rng)));
    const age = Math.round(ibd ? 25 + rng() * 35 : 22 + rng() * 45);
    const calpro = Math.round(ibd ? 150 + rng() * 900 : 10 + rng() * 60);
    meta.push([s.id, s.dx, s.sub, rng() < 0.5 ? 'F' : 'M', age, (20 + rng() * 10).toFixed(1), ibd && rng() < 0.3 ? 'yes' : 'no', calpro, countries[j % 4]].join('\t'));
  });

  const pref = ['d__', 'p__', 'c__', 'o__', 'f__', 'g__'];
  const lineage = (g: (typeof G)[number]) => ['Bacteria', ...g.slice(0, 5)].map((x, i) => (i === 0 && g[0] === 'Euryarchaeota' ? 'd__Archaea' : `${pref[i]}${x}`)).filter((x) => !/__$/.test(x)).join('; ');
  const rows = G.map((g, i) => [`ASV${String(i + 1).padStart(3, '0')}`, ...counts[i], lineage(g)].join('\t'));
  const table = ['# Simulated example (not real data): IBD vs control, SILVA 138 genera', ['#OTU ID', ...samples.map((s) => s.id), 'taxonomy'].join('\t'), ...rows].join('\n');
  const taxonomy = ['Feature ID\tTaxon\tConfidence', ...G.map((g, i) => `ASV${String(i + 1).padStart(3, '0')}\t${lineage(g)}\t0.99`)].join('\n');
  return { table, metadata: meta.join('\n'), taxonomy };
}

export function exampleDataset(): Dataset {
  const ex = makeExample();
  const ds = parseAbundanceTable(ex.table, 'Example: IBD vs control (simulated 16S)');
  const md = parseMetadata(ex.metadata);
  ds.metadata = md.metadata;
  ds.metaFields = md.fields;
  ds.source = 'example';
  ds.notes = ['Simulated 16S genus table (50 stool samples, 61 ASVs, SILVA 138 names). Effect directions follow the IBD literature; it is not real data.'];
  return ds;
}
