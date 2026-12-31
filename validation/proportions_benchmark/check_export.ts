// From this folder: node check_export.mjs OUT   writes tables of every condition (own seeds) and real tables with the calls of the app, for the recomputation in R (check.R).
import { readFileSync, writeFileSync } from 'node:fs';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { processDataset } from '../../app/src/lib/core/process';
import { runDA, type DARow } from '../../app/src/lib/methods/da';
import { mulberry32 } from '../../app/src/lib/stats/stats';
import * as counts16 from '../consensus_benchmark/simulator';
import { analyse, score } from './analyse';
import { loadTemplate, resparse, SCENARIOS, shuffled, simulate } from './simulator';

const out = process.argv[2], tables: object[] = [];
const result = (rows: DARow[]) => ({ call: rows.map((r) => r.call), methods: Object.fromEntries(Object.keys(rows[0].methods).map((m) => [m, { p: rows.map((r) => r.methods[m].p), q: rows.map((r) => r.methods[m].q) }])) });
const seed = () => 987650000 + tables.length * 101;

for (const s of SCENARIOS) for (let k = 0; k < (s.nA > 200 ? 1 : s.template === 'genus' ? 3 : 2); k++) {
  const x = simulate(resparse(loadTemplate(out, s.template), s.zeroPower), s, seed()), batch = s.route === 'design-batch' ? x.batch : undefined, a = analyse(x.rel, x.group, s.minPrevalence, batch);
  tables.push({ id: s.id, minPrevalence: s.minPrevalence, ...x, batch, taxa: a.rows.map((r) => Number(r.taxon.slice(1)) + 1), ...result(a.rows), res: JSON.parse(score(s.id, k, a, x.lfc, x.loadShift)).res });
}
const shared = counts16.SCENARIOS.filter((s) => !s.subject && ['two-group', 'design-batch'].includes(s.route));
for (const s of shared) {
  const x = counts16.simulate(counts16.loadTemplate(out, s.template), s, seed()), total = x.group.map((_, j) => x.counts.reduce((a, r) => a + r[j], 0));
  const rel = x.counts.map((r) => r.map((v, j) => v / total[j])), batch = s.route === 'design-batch' ? x.batch : undefined, a = analyse(rel, x.group, 0.1, batch);
  tables.push({ id: '16s_' + s.id, minPrevalence: 0.1, rel, group: x.group, lfc: x.lfc, loadShift: x.loadShift, batch, taxa: a.rows.map((r) => Number(r.taxon.slice(1)) + 1), ...result(a.rows), res: JSON.parse(score(s.id, 0, a, x.lfc, x.loadShift)).res });
}
// the two example tables: the real labels, then nine permutations
for (const [file, field] of [['crc_zeller', 'Group'], ['crc_multistudy', 'study_condition']]) for (const rank of ['Genus', 'Species']) {
  const ds = JSON.parse(readFileSync(`../../app/public/examples/${file}.json`, 'utf8')), p = processDataset(ds, { ...defaultSettings(ds), rank } as never);
  const real: number[] = ds.samples.map((s: string) => (ds.metadata[s][field] === 'CRC' ? 1 : 0));
  for (let k = 0; k < 10; k++) {
    const group = k ? shuffled(real.length, mulberry32(seed())).map((i) => real[i]) : real;
    const rows = runDA(p, group.flatMap((g, j) => (g ? [] : [j])), group.flatMap((g, j) => (g ? [j] : [])), 0.05);
    tables.push({ id: `${file} ${rank} ${k}`, file, rank, minPrevalence: 0.1, group, ...result(rows) });
  }
}
writeFileSync(`${out}/check.json`, JSON.stringify(tables));
writeFileSync(`${out}/scenarios.json`, JSON.stringify({ metagenomic: SCENARIOS, shared })); // for replicate.R
