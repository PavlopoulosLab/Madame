// From this folder: node run.mjs OUT PART PARTS [name filter]   every PARTS-th table of every condition, one JSON line per table.
import { appendFileSync, readFileSync } from 'node:fs';
import { mulberry32 } from '../../app/src/lib/stats/stats';
import * as counts16 from '../consensus_benchmark/simulator';
import { analyse, score } from './analyse';
import { loadTemplate, resparse, SCENARIOS, seedOf, shuffled, simulate } from './simulator';

const [out, part, parts, only] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), new RegExp(process.argv[5] ?? '')];
const file = `${out}/part${part}.jsonl`;
const mine = (runs: number) => Array.from({ length: runs }, (_, i) => i).filter((i) => i % parts === part);

// 1. metagenomic templates
const templates = { genus: loadTemplate(out, 'genus'), species: loadTemplate(out, 'species') };
for (const s of SCENARIOS.filter((x) => only.test(x.id))) {
  const template = resparse(templates[s.template], s.zeroPower);
  for (const run of mine(s.runs)) {
    const t = simulate(template, s, seedOf(s, run));
    appendFileSync(file, score(s.id, run, analyse(t.rel, t.group, s.minPrevalence, s.route === 'design-batch' ? t.batch : undefined), t.lfc, t.loadShift));
  }
}

// 2. the count tables of ../consensus_benchmark as proportions
const t16 = { smokers: counts16.loadTemplate(out, 'smokers'), americangut: counts16.loadTemplate(out, 'americangut') };
for (const s of counts16.SCENARIOS) {
  const id = '16s_' + s.id;
  if (s.subject || !['two-group', 'design-batch'].includes(s.route) || !only.test(id)) continue;
  for (const run of mine(s.runs)) {
    const t = counts16.simulate(t16[s.template], s, counts16.seedOf(s, run));
    const total = t.group.map((_, j) => t.counts.reduce((a, r) => a + r[j], 0));
    appendFileSync(file, score(id, run, analyse(t.counts.map((r) => r.map((v, j) => v / total[j])), t.group, 0.1, s.route === 'design-batch' ? t.batch : undefined), t.lfc, t.loadShift));
  }
}

// 3. changes imposed on real tables with random labels
const yu = JSON.parse(readFileSync('../../app/public/examples/crc_multistudy.json', 'utf8'));
const inYu = yu.samples.flatMap((x: string, j: number) => (yu.metadata[x].study === 'YuJ_2015' ? [j] : []));
const seen = (rel: number[][]) => rel.filter((r) => r.some((v) => v > 0));
const real = [
  { id: 'real_genus', rel: templates.genus.rel, nA: 88, nB: 53 },
  { id: 'real_yu', rel: seen(yu.counts.map((r: number[]) => inYu.map((j: number) => r[j]))), nA: 53, nB: 75 },
  { id: 'real_five', rel: yu.counts as number[][], nA: 260, nB: 291 },
];
real.forEach((d, k) => {
  const p = d.rel.length, n = d.nA + d.nB, col = (rel: number[][], j: number) => rel.reduce((a, r) => a + r[j], 0);
  const lod = Array.from({ length: n }, (_, j) => Math.min(...d.rel.map((r) => r[j]).filter((v) => v > 0)));
  for (const [name, effect, limit] of [['4fold', 2, true], ['8fold', 3, true], ['4fold_zeros_kept', 2, false]] as const) {
    const id = `${d.id}_${name}`;
    if (!only.test(id)) continue;
    for (const run of mine(500)) {
      const rng = mulberry32(1e6 * (k + 1) + run), pick = shuffled(n, rng), order = shuffled(p, rng), lfc = new Array<number>(p).fill(0);
      for (let i = 0; i < Math.round(0.1 * p); i++) lfc[order[i]] = i % 2 ? -effect : effect;
      const group = pick.map((_, j) => (j < d.nA ? 0 : 1)), fold = 2 ** effect;
      const table = d.rel.map((r, i) => pick.map((s, j) => {
        if (!lfc[i]) return r[s];
        if (!limit) return group[j] ? r[s] * 2 ** lfc[i] : r[s];
        if (group[j] === (lfc[i] > 0 ? 1 : 0)) return r[s];
        return r[s] / fold < lod[s] ? 0 : r[s] / fold;
      }));
      let shift = 0; // change of the total, group B relative to A
      pick.forEach((s, j) => { shift += ((group[j] ? 1 : -1) * Math.log2(col(table, j) / col(d.rel, s))) / (group[j] ? d.nB : d.nA); });
      const total = pick.map((_, j) => col(table, j));
      appendFileSync(file, score(id, run, analyse(table.map((r) => r.map((v, j) => v / total[j])), group, 0.1), lfc, shift));
    }
  }
});
