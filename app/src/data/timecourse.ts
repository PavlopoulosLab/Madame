// Built-in longitudinal example: simulated antibiotic perturbation and recovery (not real data).
// 16 subjects (8 antibiotic, 8 placebo) × 6 time points; strong subject individuality, a crash of anaerobes and a
// bloom of facultative anaerobes during treatment, and incomplete recovery of slow-growing taxa (as reported for
// broad-spectrum antibiotics, e.g. Dethlefsen & Relman 2011, Palleja et al. 2018).
import { mulberry32, randNormal, randPoisson } from '../lib/stats/stats';
import { parseAbundanceTable, parseMetadata } from '../lib/core/parse';
import { EXAMPLE_GENERA } from './example';
import type { Dataset } from '../lib/core/types';

export const TIMECOURSE_DAYS = [0, 3, 7, 14, 28, 56];
// antibiotic response per genus: [log-shift at the trough, fraction recovered by day 56]
const RESPONSE: Record<string, [number, number]> = {
  Faecalibacterium: [-2.5, 0.8], Roseburia: [-2.8, 0.7], Coprococcus: [-2.4, 0.6], Agathobacter: [-2.6, 0.75], Lachnospira: [-2.2, 0.7],
  Subdoligranulum: [-2.0, 0.8], Ruminococcus: [-2.3, 0.6], Bacteroides: [-1.2, 1.0], Alistipes: [-2.0, 0.5], Akkermansia: [-1.8, 0.9],
  'Christensenellaceae R-7 group': [-3.0, 0.2], Methanobrevibacter: [-2.8, 0.15], Oscillibacter: [-2.2, 0.4], 'UCG-005': [-2.5, 0.3],
  'Ruminococcaceae UCG-002': [-2.4, 0.35], Bifidobacterium: [-2.0, 0.9], Blautia: [-0.8, 1.0],
  'Escherichia-Shigella': [3.0, 1.0], Klebsiella: [2.6, 1.0], Enterococcus: [3.2, 1.0], Lactobacillus: [1.8, 1.0], Veillonella: [1.5, 1.0],
  Streptococcus: [1.6, 1.0], Erysipelatoclostridium: [2.0, 1.0], Hungatella: [1.8, 1.0], '[Ruminococcus] gnavus group': [1.4, 1.0],
};
// shape of the perturbation over time: 0 before, peak at day 3–7, then exponential recovery
const PULSE: Record<number, number> = { 0: 0, 3: 0.85, 7: 1, 14: 0.55, 28: 0.3, 56: 0.15 };

export function makeTimecourse(): { table: string; metadata: string } {
  const rng = mulberry32(5622);
  const G = EXAMPLE_GENERA;
  const names = G.map((g) => g[4] || `unclassified ${[...g.slice(0, 4)].reverse().find((x) => x)}`);
  const subjects = Array.from({ length: 16 }, (_, k) => ({ id: `S${String(k + 1).padStart(2, '0')}`, group: k < 8 ? 'antibiotic' : 'placebo', sex: rng() < 0.5 ? 'F' : 'M', age: Math.round(22 + rng() * 40) }));
  const sampleIds: string[] = [];
  const counts: number[][] = G.map(() => []);
  const meta = ['sample_id\tsubject\tgroup\tday\tphase\tsex\tage'];
  for (const s of subjects) {
    // subject-specific baseline (individuality dominates between-subject variation) and a few absent taxa
    const base = G.map((g) => g[5] + 1.0 * randNormal(rng));
    const absent = G.map((g) => g[5] < 1.2 && rng() < 0.3);
    for (const day of TIMECOURSE_DAYS) {
      const id = `${s.id}_d${String(day).padStart(2, '0')}`;
      sampleIds.push(id);
      const logs = G.map((g, i) => {
        if (absent[i]) return -Infinity;
        let v = base[i] + 0.35 * randNormal(rng);
        const r = RESPONSE[names[i]];
        if (s.group === 'antibiotic' && r) {
          const [shift, rec] = r;
          // recovery term: by day 56 the remaining effect is (1 − rec) of the trough
          const pulse = day <= 7 ? PULSE[day] : Math.max(PULSE[day], 1 - rec);
          v += shift * (shift < 0 ? pulse : PULSE[day]);
          if (shift < -2.6 && day >= 3 && day <= 14 && rng() < 0.5) return -Infinity; // transient loss below detection
        }
        return v;
      });
      const ex = logs.map((v) => (isFinite(v) ? Math.exp(v) : 0));
      const tot = ex.reduce((a, b) => a + b, 0);
      const depth = Math.round(15000 + rng() * 25000);
      G.forEach((_, i) => counts[i].push(randPoisson((ex[i] / tot) * depth, rng)));
      const phase = day === 0 ? 'baseline' : day <= 7 ? 'treatment' : 'recovery';
      meta.push([id, s.id, s.group, day, phase, s.sex, s.age].join('\t'));
    }
  }
  const table = [['feature', ...sampleIds].join('\t'), ...names.map((n, i) => [n, ...counts[i]].join('\t'))];
  // keep the SILVA lineage so the taxonomy-aware views work
  const pref = ['d__', 'p__', 'c__', 'o__', 'f__', 'g__'];
  const lineage = (g: (typeof G)[number]) => ['Bacteria', ...g.slice(0, 5)].map((x, i) => (i === 0 && g[0] === 'Euryarchaeota' ? 'd__Archaea' : `${pref[i]}${x}`)).filter((x) => !/__$/.test(x)).join('; ');
  const withTax = [['#OTU ID', ...sampleIds, 'taxonomy'].join('\t'), ...G.map((g, i) => [`ASV${String(i + 1).padStart(3, '0')}`, ...counts[i], lineage(g)].join('\t'))];
  void table;
  return { table: withTax.join('\n'), metadata: meta.join('\n') };
}

export function timecourseDataset(): Dataset {
  const ex = makeTimecourse();
  const ds = parseAbundanceTable(ex.table, 'Example: antibiotic time course (simulated 16S)');
  const md = parseMetadata(ex.metadata);
  ds.metadata = md.metadata;
  ds.metaFields = md.fields;
  ds.source = 'example-timecourse';
  ds.notes = ['Simulated longitudinal 16S genus table: 16 subjects (8 antibiotic, 8 placebo) sampled on days 0, 3, 7, 14, 28 and 56 (96 samples). Anaerobes crash and facultative anaerobes bloom during treatment; slow-growing taxa (Christensenellaceae, Methanobrevibacter) recover incompletely. Not real data.'];
  return ds;
}
