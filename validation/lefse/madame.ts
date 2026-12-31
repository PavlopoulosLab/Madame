// Run the app's lefse() on the exported tables, with the default seed first and then further seeds.
// Usage: node madame.mjs <dir> <number of seeds> <suffix> [tables, comma-separated]
import { readFileSync, writeFileSync } from 'node:fs';
import { cladeTable, lefse } from '../../app/src/lib/methods/lefse';

const [dir, nSeed, suffix, tables = 'crc_zeller,smokers,dietswap,dietswap_5v5,sim_known,sim_constant'] = process.argv.slice(2);
for (const nm of tables.split(',')) {
  const [head, ...body] = readFileSync(`${dir}/${nm}.tsv`, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
  const cls = head.slice(1), A = cls.map((c, j) => (c === cls[0] ? j : -1)).filter((j) => j >= 0), B = cls.map((c, j) => (c !== cls[0] ? j : -1)).filter((j) => j >= 0);
  const paths = body.map((r) => r[0].split('|')), rel = body.map((r) => r.slice(1).map(Number));
  const t0 = performance.now();
  const runs = Array.from({ length: +nSeed }, (_, s) => new Map(lefse(paths, rel, A, B, s ? { seed: s } : {}).map((r) => [r.clade, r])));
  const ms = (performance.now() - t0) / +nSeed;
  // alpha above 1 returns every clade, so all p-values below come from the app
  const all = new Map(lefse(paths, rel, A, B, { alpha: 2, boots: 1 }).map((r) => [r.clade, r]));
  const rows = cladeTable(paths, rel).map((c) => {
    const r = runs[0].get(c.clade);
    return [c.clade, all.get(c.clade)?.p ?? 'NA', !!r, r?.higher ?? '', ...runs.map((m) => m.get(c.clade)?.lda ?? 'NA')].join('\t');
  });
  writeFileSync(`${dir}/${nm}_${suffix}.tsv`, [['clade', 'p_kw', 'pass', 'higher', ...runs.map((_, s) => `s${s + 1}`)].join('\t'), ...rows].join('\n') + '\n');
  console.log(`${nm}: ${runs[0].size} significant clades, ${ms.toFixed(0)} ms per run`);
}
