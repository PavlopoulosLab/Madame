// Step 1: MADAME's predictions for the power of single taxa. "before" is the formula used until 2026-12-31
// (normal approximation at the fixed level alpha * share); "after" is the code now in app/src/lib/methods/power.ts.
import { mkdirSync, writeFileSync } from 'node:fs';
import { bhLevel, bhLevels, daPower, daSampleSize, pooledSD } from '../../app/src/lib/methods/power';
import { qnorm } from './qnorm';
import { mulberry32, normCdf, randNormal } from '../../app/src/lib/stats/stats';
import { processDataset } from '../../app/src/lib/core/process';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { example } from '../../app/src/test/examples';
mkdirSync('work', { recursive: true });
const beforePower = (sd: number, fc: number, n: number, a: number) => normCdf(Math.log(fc) / (sd * Math.sqrt(2 / n)) - qnorm(1 - a / 2));
const beforeN = (sd: number, fc: number, a: number, t: number) => Math.max(2, Math.ceil(2 * (((qnorm(1 - a / 2) + qnorm(t)) * sd) / Math.log(fc)) ** 2));
const tsv = (f: string, head: string[], rows: (string | number)[][]) => writeFileSync(`work/${f}.tsv`, [head, ...rows].map((r) => r.join('\t')).join('\n') + '\n');

// a. one taxon at a given level
const g: number[][] = [], s: number[][] = [];
for (const sd of [0.3, 0.5, 1, 1.5, 2, 3]) for (const fc of [1.5, 2, 3, 4]) for (const a of [0.0001, 0.0025, 0.005, 0.01, 0.05]) {
  for (const n of [2, 3, 5, 8, 10, 15, 20, 30, 50, 100, 200, 300]) g.push([sd, fc, a, n, beforePower(sd, fc, n, a), daPower(sd, fc, n, a)]);
  for (const t of [0.8, 0.9]) s.push([sd, fc, a, t, beforeN(sd, fc, a, t), daSampleSize(sd, fc, a, t, 5000)]);
}
tsv('grid_power', ['sd', 'fc', 'alpha', 'n', 'before', 'after'], g);
tsv('grid_n', ['sd', 'fc', 'alpha', 'target', 'before', 'after'], s);

// b. whole tables: spread of the taxa, number of taxa, share changed, fold change
const ds = example('crc_zeller');
const p = processDataset(ds, { ...defaultSettings(ds), rank: 'Genus' }), idx = (g0: string) => p.samples.flatMap((x, j) => (ds.metadata[x].Group === g0 ? [j] : []));
const realSd = pooledSD(p.clr, idx('Control'), idx('CRC'));
const rng = mulberry32(1);
const spread: Record<string, (m: number) => number[]> = {
  'SD 1': (m) => new Array(m).fill(1), 'SD 0.5': (m) => new Array(m).fill(0.5), 'SD 2': (m) => new Array(m).fill(2),
  'SD 0.5 to 4 (log-normal)': (m) => Array.from({ length: m }, () => 1.4 * Math.exp(0.4 * randNormal(rng))),
  'SDs of the CRC genera': () => realSd,
};
const scen: [string, number, number, number][] = [
  ['SD 1', 200, 0.1, 2], ['SD 1', 50, 0.1, 2], ['SD 1', 1000, 0.1, 2], ['SD 1', 200, 0.05, 2], ['SD 1', 200, 0.2, 2], ['SD 1', 200, 0.1, 1.5], ['SD 1', 200, 0.1, 4],
  ['SD 0.5', 200, 0.1, 2], ['SD 2', 200, 0.1, 4], ['SD 0.5 to 4 (log-normal)', 200, 0.1, 2], ['SD 0.5 to 4 (log-normal)', 200, 0.1, 4],
  ['SDs of the CRC genera', realSd.length, 0.1, 2], ['SDs of the CRC genera', realSd.length, 0.1, 4],
];
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const out: (string | number)[][] = [], sds: number[][] = [];
scen.forEach(([name, m, share, fc], k) => {
  const sd = spread[name](m);
  sds.push(sd);
  for (const n of [5, 10, 20, 40, 80]) {
    const a0 = 0.05 * share, a1 = bhLevel(sd, fc, n, 0.05, share);
    out.push([k + 1, name, m, share, fc, n, a0, mean(sd.map((x) => beforePower(x, fc, n, a0))), a1, mean(sd.map((x) => daPower(x, fc, n, a1)))]);
  }
});
tsv('scenarios', ['scenario', 'spread', 'taxa', 'share', 'fc', 'n', 'level_before', 'before', 'level_after', 'after'], out);
writeFileSync('work/sds.tsv', sds.map((v) => v.join('\t')).join('\n') + '\n');

// c. sample size for 80% average power in each scenario, and the time the page needs for its largest tables
const NS = [3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200, 250, 300, 500, 1000, 2000];
const sizes = scen.map(([, , share, fc], k) => {
  const first = (f: (n: number) => number) => { for (let n = 2; n <= 2000; n++) if (f(n) >= 0.8) return n; return Infinity; };
  const level = bhLevels(sds[k], fc, NS, 0.05, share);
  return [k + 1, first((n) => mean(sds[k].map((x) => beforePower(x, fc, n, 0.05 * share)))), first((n) => mean(sds[k].map((x) => daPower(x, fc, n, level(n)))))];
});
tsv('sizes', ['scenario', 'before', 'after'], sizes);
const many = Array.from({ length: 3000 }, () => 1.4 * Math.exp(0.4 * randNormal(rng)));
let t0 = performance.now();
const lv = bhLevels(many, 2, NS, 0.05, 0.1); const t1 = performance.now();
many.forEach((x) => NS.slice(0, 18).forEach((n) => daPower(x, 2, n, lv(n)))); const t2 = performance.now();
many.forEach((x) => daSampleSize(x, 2, lv, 0.8));
console.log(`3000 taxa: levels ${(t1 - t0).toFixed(0)} ms, curve ${(t2 - t1).toFixed(0)} ms, sample sizes ${(performance.now() - t2).toFixed(0)} ms`);
