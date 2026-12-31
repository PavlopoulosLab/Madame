// From this folder: node permute.mjs OUT_DIR PART PARTS   null without a simulator: random group labels on the real tables.
import { appendFileSync, readFileSync } from 'node:fs';
import { processDataset } from '../../app/src/lib/core/process';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { consensusCall, runDA, TWO_GROUP_METHODS } from '../../app/src/lib/methods/da';
import { mulberry32 } from '../../app/src/lib/stats/stats';

const [out, part, parts] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const RUNS = 500;
const cases = [
  { id: 'smokers_otu', file: 'smokers', otu: true, size: [36, 37] }, // group sizes in the study, before the depth filter
  { id: 'smokers_genus', file: 'smokers', otu: false, size: [36, 37] },
  { id: 'americangut_otu', file: 'americangut', otu: true, size: [130, 131] },
  { id: 'americangut_otu_25', file: 'americangut', otu: true, size: [25, 25] },
  { id: 'americangut_genus', file: 'americangut', otu: false, size: [130, 131] },
];
cases.forEach((c, k) => {
  const ds = JSON.parse(readFileSync(`../../app/public/examples/${c.file}.json`, 'utf8'));
  const st = { ...defaultSettings(ds), minDepth: 1000 };
  if (c.otu) ds.taxonomy = {};
  const p = processDataset(ds, st), n = p.samples.length;
  const nA = Math.min(c.size[0], Math.floor((n * c.size[0]) / (c.size[0] + c.size[1]))), nB = Math.min(c.size[1], n - nA);
  if (part === 0) console.log(c.id, p.taxa.length, 'taxa', n, 'samples', nA, nB);
  for (let run = part; run < RUNS; run += parts) {
    const rng = mulberry32(100000 * (k + 1) + run), o = Array.from({ length: n }, (_, j) => j);
    for (let i = n - 1; i > 0; i--) { const r = Math.floor(rng() * (i + 1)); [o[i], o[r]] = [o[r], o[i]]; }
    const rows = runDA(p, o.slice(0, nA), o.slice(nA, nA + nB), 0.05);
    const res: Record<string, number> = {};
    for (const m of TWO_GROUP_METHODS) res[m.id] = rows.filter((r) => r.methods[m.id].q < 0.05).length;
    for (const v of [2, 3, 4]) res['v' + v] = rows.filter((r) => consensusCall(r.votes, r.consensusEffect, v) !== 'ns').length;
    appendFileSync(`${out}/perm${part}.jsonl`, JSON.stringify({ id: c.id, run, tested: p.taxa.length, nA, nB, res }) + '\n');
  }
});
