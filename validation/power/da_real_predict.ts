// Step 3: predictions from real pilots (controls only, split into two arbitrary halves), for da_real_reference.R.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { bhLevel, bhLevels, changedSpread, daPower, pooledSD, qnorm } from '../../app/src/lib/methods/power';
import { median, normCdf } from '../../app/src/lib/stats/stats';
import { groupsOf, processDataset } from '../../app/src/lib/core/process';
import { defaultSettings } from '../../app/src/lib/core/defaults';
mkdirSync('work', { recursive: true });
const smallest = (t: number[][]) => t.reduce((m, r) => r.reduce((a, v) => (v > 0 && v < a ? v : a), m), Infinity);
/** changedSpread as the page calls it */
const spread = (ds: { isRelative: boolean }, p: { clr: number[][]; counts: number[][] }, a: number[], b: number[], fc: number) => changedSpread(p.clr, p.counts, ds.isRelative ? smallest(p.counts) / 2 : 0.5, a, b, fc);
const rows: (string | number)[][] = [['pool', 'fc', 'n', 'taxon', 'found', 'before', 'level_only', 'after']];
for (const [pool, id, rank, field, level, sizes] of [
  ['CRC France, controls, genera', 'crc_zeller', 'Genus', 'Group', 'Control', [10, 20, 44]],
  ['CRC five cohorts, controls, species', 'crc_multistudy', 'Species', 'study_condition', 'control', [20, 40, 80]],
  ['American Gut, counts, OTUs', 'americangut', 'Species', '', '', [20, 40, 80]],
  ['Smokers, counts, genera', 'smokers', 'Genus', '', '', [15, 34]],
  ['Twins, counts, genera', 'twins', 'Genus', '', '', [20, 50, 100]],
] as const) {
  const ds = JSON.parse(readFileSync(`../../app/public/examples/${id}.json`, 'utf8'));
  const keep = ds.samples.flatMap((s: string, j: number) => (!field || ds.metadata[s][field] === level ? [j] : []));
  ds.samples = keep.map((j: number) => ds.samples[j]); ds.counts = ds.counts.map((r: number[]) => keep.map((j: number) => r[j]));
  const p = processDataset(ds, { ...defaultSettings(ds), rank });
  const all = p.samples.map((_, j) => j), A = all.filter((j) => j % 2 === 0), B = all.filter((j) => j % 2 === 1), sd = pooledSD(p.clr, A, B);
  const found = p.counts.map((r) => r.filter((v) => v > 0).length / r.length);
  writeFileSync(`work/${id}_table.tsv`, p.counts.map((r) => r.join('\t')).join('\n') + '\n');
  writeFileSync(`work/${id}_clr.tsv`, p.clr.map((r) => r.join('\t')).join('\n') + '\n');
  for (const fc of [2, 4]) for (const n of sizes) {
    const [up, down] = spread(ds, p, A, B, fc), a = bhLevel(sd, fc, n, 0.05, 0.1), b = bhLevel([...up, ...down], fc, n, 0.05, 0.1);
    sd.forEach((s, i) => rows.push([pool, fc, n, i + 1, found[i], normCdf(Math.log(fc) / (s * Math.sqrt(2 / n)) - qnorm(1 - 0.005 / 2)), daPower(s, fc, n, a), (daPower(up[i], fc, n, b) + daPower(down[i], fc, n, b)) / 2]));
  }
}
writeFileSync('work/real_predictions.tsv', rows.map((r) => r.join('\t')).join('\n') + '\n');

// the headline of the page (n per group for 80% power of the median taxon, 10% changed) for the public examples as they open
const NS = [3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200, 250, 300];
const head = ['example\tfold_change\tbefore\tafter'];
for (const id of ['crc_zeller', 'crc_multistudy', 'smokers', 'dietswap', 'twins']) {
  const ds = JSON.parse(readFileSync(`../../app/public/examples/${id}.json`, 'utf8')), st = defaultSettings(ds), p = processDataset(ds, st);
  const g = groupsOf(ds, p.samples, st.groupField), a = g.get(st.groupA)!, b = g.get(st.groupB)!;
  const sd = pooledSD(p.clr, a, b);
  for (const fc of [2, 4]) {
    const [up, down] = spread(ds, p, a, b, fc), level = bhLevels([...up, ...down], fc, NS, 0.05, 0.1), first = (f: (n: number) => number) => NS.find((n) => f(n) >= 0.8) ?? '>300';
    head.push([id, fc, first((n) => median(sd.map((s) => normCdf(Math.log(fc) / (s * Math.sqrt(2 / n)) - qnorm(1 - 0.005 / 2))))), first((n) => median(up.map((s, i) => (daPower(s, fc, n, level(n)) + daPower(down[i], fc, n, level(n))) / 2)))].join('\t'));
  }
}
writeFileSync('examples.tsv', head.join('\n') + '\n');
