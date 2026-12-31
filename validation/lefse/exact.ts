// Deterministic part on identical input: the table with noise and the 30 draws of R seed 1 go through the app's LDA step
// (ldaEffect) and through the former one (ridgeEffect); both are compared with MASS::lda. Usage: node exact.mjs <dir> <out.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { ldaEffect } from '../../app/src/lib/methods/lefse';
import { ridgeEffect } from './old_step';

const [dir, out] = process.argv.slice(2);
const table = (f: string) => readFileSync(`${dir}/${f}.tsv`, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
const lines = [['data', 'clades', 'draw_size', 'max_rel_diff_per_round', 'max_score_diff', 'median_score_diff', 'old_max_score_diff', 'old_median_score_diff'].join('\t')];
for (const nm of ['crc_zeller', 'smokers', 'dietswap', 'dietswap_5v5', 'sim_known', 'sim_constant']) {
  const cls = readFileSync(`${dir}/${nm}.tsv`, 'utf8').split('\n', 1)[0].split('\t').slice(1);
  const X = table(`${nm}_X`).map((r) => Float64Array.from(r.slice(1), Number)), E = table(`${nm}_E`).map((r) => r.map(Number));
  const draws = table(`${nm}_draws`).map((r) => r.map(Number));
  const run = (f: typeof ldaEffect) => draws.map((s) => f(X, s.filter((j) => cls[j] === cls[0]), s.filter((j) => cls[j] !== cls[0])));
  const score = (e: (u: number, b: number) => number) => X.map((_, u) => Math.log10(1 + draws.reduce((s, _d, b) => s + e(u, b), 0) / draws.length));
  const diffs = (F: number[][]) => { const a = score((u, b) => F[b][u]), r = score((u, b) => E[u][b]); return a.map((v, u) => Math.abs(v - r[u])).sort((x, y) => x - y); };
  const now = run(ldaEffect), d = diffs(now), o = diffs(run(ridgeEffect));
  let rel = 0; now.forEach((f, b) => f.forEach((v, u) => { rel = Math.max(rel, Math.abs(v - E[u][b]) / Math.max(1e-300, E[u][b])); }));
  lines.push([nm, X.length, draws[0].length, ...[rel, d.at(-1)!, d[d.length >> 1], o.at(-1)!, o[o.length >> 1]].map((v) => v.toPrecision(2))].join('\t'));
}
writeFileSync(out, lines.join('\n') + '\n'); console.log(lines.join('\n'));
