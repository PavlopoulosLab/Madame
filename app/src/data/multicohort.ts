// Built-in meta-analysis example: four simulated IBD case–control cohorts (not real data).
// Cohorts differ in size, sequencing depth and baseline composition (a "study" effect), the disease signal is
// consistent for most taxa but heterogeneous for a few (absent in one cohort, reversed in another), and two cohorts
// use different names for the same genera, so cross-study harmonisation is exercised.
import { mulberry32, randNormal, randPoisson } from '../lib/stats/stats';
import { parseAbundanceTable, parseMetadata } from '../lib/core/parse';
import { EXAMPLE_GENERA } from './example';
import type { Dataset } from '../lib/core/types';

const COHORTS = [
  { id: 'Cohort A (Greece)', nCtrl: 30, nCase: 28, depth: [15000, 40000], studyShift: 0.0, seed: 101, rename: {} as Record<string, string> },
  { id: 'Cohort B (Germany)', nCtrl: 22, nCase: 25, depth: [8000, 20000], studyShift: 0.6, seed: 202, rename: { 'Escherichia-Shigella': 'Escherichia', 'Clostridium sensu stricto 1': 'Clostridium' } },
  { id: 'Cohort C (Netherlands)', nCtrl: 40, nCase: 35, depth: [20000, 60000], studyShift: 0.9, seed: 303, rename: {} },
  { id: 'Cohort D (Spain)', nCtrl: 15, nCase: 18, depth: [5000, 12000], studyShift: 1.2, seed: 404, rename: { 'Escherichia-Shigella': 'Escherichia', 'Lachnoclostridium': 'Clostridium XlVa' } },
];
// heterogeneous taxa: per-cohort multiplier of the disease shift (1 = as in EXAMPLE_GENERA)
const HETERO: Record<string, number[]> = {
  Bifidobacterium: [1.5, -1.0, 0.8, 1.2], // reversed in cohort B
  Prevotella: [0, 0, 1.5, -1.5],
  Akkermansia: [1, 0, 1, 1], // absent effect in cohort B
  Veillonella: [1, 1, 0, 1],
};

export function makeCohort(k: number): { table: string; metadata: string } {
  const c = COHORTS[k];
  const rng = mulberry32(c.seed);
  const G = EXAMPLE_GENERA;
  // study effect: a cohort-specific random shift of every genus' baseline (diet, geography, kit)
  const studyBase = G.map(() => c.studyShift * randNormal(rng));
  const samples: string[] = [];
  const counts: number[][] = G.map(() => []);
  const meta = ['sample_id\tdiagnosis\tsex\tage\tcohort'];
  const pref = ['d__', 'p__', 'c__', 'o__', 'f__', 'g__'];
  for (let s = 0; s < c.nCtrl + c.nCase; s++) {
    const ibd = s >= c.nCtrl;
    const id = `${c.id.slice(7, 8)}_${ibd ? 'IBD' : 'HC'}${String(ibd ? s - c.nCtrl + 1 : s + 1).padStart(2, '0')}`;
    samples.push(id);
    const sev = ibd ? 0.6 + 0.6 * rng() : 0;
    const logs = G.map((g, i) => {
      const het = HETERO[g[4]]?.[k] ?? 1;
      let v = g[5] + studyBase[i] + 0.8 * randNormal(rng) + (ibd ? g[6] * sev * het : 0);
      if (g[5] < 1.1 && rng() < (ibd ? 0.35 : 0.2)) v = -Infinity;
      return v;
    });
    const ex = logs.map((v) => (isFinite(v) ? Math.exp(v) : 0));
    const tot = ex.reduce((a, b) => a + b, 0);
    const depth = Math.round(c.depth[0] + rng() * (c.depth[1] - c.depth[0]));
    G.forEach((_, i) => counts[i].push(randPoisson((ex[i] / tot) * depth, rng)));
    meta.push([id, ibd ? 'IBD' : 'Control', rng() < 0.5 ? 'F' : 'M', Math.round(20 + rng() * 45), c.id].join('\t'));
  }
  const lineage = (g: (typeof G)[number]) => {
    const genus = g[4] ? c.rename[g[4]] ?? g[4] : '';
    return ['Bacteria', g[0], g[1], g[2], g[3], genus].map((x, i) => (i === 0 && g[0] === 'Euryarchaeota' ? 'd__Archaea' : `${pref[i]}${x}`)).filter((x) => !/__$/.test(x)).join('; ');
  };
  const table = [['#OTU ID', ...samples, 'taxonomy'].join('\t'), ...G.map((g, i) => [`ASV${String(i + 1).padStart(3, '0')}`, ...counts[i], lineage(g)].join('\t'))];
  return { table: table.join('\n'), metadata: meta.join('\n') };
}

export function cohortDataset(k: number): Dataset {
  const ex = makeCohort(k);
  const ds = parseAbundanceTable(ex.table, `${COHORTS[k].id} (simulated)`);
  const md = parseMetadata(ex.metadata);
  ds.metadata = md.metadata;
  ds.metaFields = md.fields;
  ds.source = `example-cohort-${k}`;
  ds.notes = [`Simulated IBD cohort ${k + 1} of 4 for the meta-analysis example. Not real data.`];
  return ds;
}
export const COHORT_COUNT = COHORTS.length;
