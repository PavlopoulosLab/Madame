// Step 5: the number in the page's headline (samples per group at which the median taxon has 80% power, 10% changed) for nine
// tables without a group difference, for headline_reference.R. Rules: "before" (until 2026-12-31), "presence" (first
// correction, spread divided by the share of samples with the taxon) and "after" (changedSpread, the present code).
import { mkdirSync, writeFileSync } from 'node:fs';
import { bhLevels, changedSpread, daPower, pooledSD } from '../../app/src/lib/methods/power';
import { qnorm } from './qnorm';
import { median, normCdf } from '../../app/src/lib/stats/stats';
import { processDataset } from '../../app/src/lib/core/process';
import { defaultSettings } from '../../app/src/lib/core/defaults';
import { example } from '../../app/src/test/examples';
mkdirSync('work', { recursive: true });
const NS = [3, 5, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 125, 150, 200, 250, 300];
const rows: (string | number)[][] = [['pool', 'counts', 'fc', 'rule', 'n', 'predicted']];
for (const [id, rank, field, level] of [
  ['crc_zeller', 'Genus', 'Group', 'Control'], ['crc_multistudy', 'Species', 'study_condition', 'control'], ['americangut', 'Species', '', ''], ['smokers', 'Genus', '', ''], ['twins', 'Genus', '', ''],
  ['crc_zeller', 'Species', 'Group', 'Control'], ['americangut', 'Family', '', ''], ['smokers', 'Species', '', ''], ['dietswap', 'Genus', '', ''],
] as const) {
  const ds = example(id);
  const keep = ds.samples.flatMap((s: string, j: number) => (!field || ds.metadata[s][field] === level ? [j] : []));
  ds.samples = keep.map((j: number) => ds.samples[j]); ds.counts = ds.counts.map((r: number[]) => keep.map((j: number) => r[j]));
  const p = processDataset(ds, { ...defaultSettings(ds), rank }), pool = `${id}_${rank}`, all = p.samples.map((_, j) => j);
  writeFileSync(`work/${pool}.tsv`, p.counts.map((r) => r.join('\t')).join('\n') + '\n');
  const A = all.filter((j) => j % 2 === 0), B = all.filter((j) => j % 2 === 1), sd = pooledSD(p.clr, A, B);
  const found = sd.map((s, i) => s / (p.counts[i].filter((v) => v > 0).length / all.length));
  const min = p.counts.reduce((m, r) => r.reduce((a, v) => (v > 0 && v < a ? v : a), m), Infinity);
  for (const fc of [2, 3, 4]) {
    const [up, down] = changedSpread(p.clr, p.counts, ds.isRelative ? min / 2 : 0.5, A, B, fc);
    const l1 = bhLevels(found, fc, NS, 0.05, 0.1), l2 = bhLevels([...up, ...down], fc, NS, 0.05, 0.1);
    const rules: Record<string, (n: number) => number> = {
      before: (n) => median(sd.map((s) => normCdf(Math.log(fc) / (s * Math.sqrt(2 / n)) - qnorm(1 - 0.005 / 2)))),
      presence: (n) => median(found.map((s) => daPower(s, fc, n, l1(n)))),
      after: (n) => median(up.map((s, i) => (daPower(s, fc, n, l2(n)) + daPower(down[i], fc, n, l2(n))) / 2)),
    };
    for (const [rule, f] of Object.entries(rules)) { const n = NS.find((k) => f(k) >= 0.8); if (n) rows.push([pool, ds.isRelative ? 0 : 1, fc, rule, n, f(n)]); else console.log(`${pool}, fold change ${fc}, ${rule}: more than 300`); }
  }
}
writeFileSync('work/headline.tsv', rows.map((r) => r.join('\t')).join('\n') + '\n');
