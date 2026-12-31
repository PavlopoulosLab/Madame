// Which former deviation caused which difference: mean score over 40 seeds minus the mean over the R seeds, for the old step
// and for the corrected step (ldaEffect) with the old or the original way of drawing samples, with and without the noise.
// Usage: node causes.mjs <dir> <out.tsv>
import { readFileSync, writeFileSync } from 'node:fs';
import { cladeTable, ldaEffect } from '../../app/src/lib/methods/lefse';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
import { ridgeEffect } from './old_step';

const [dir, out] = process.argv.slice(2), med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const lines = [['data', 'step', 'draws', 'noise', 'median_diff', 'max_abs_diff'].join('\t')];
for (const nm of ['crc_zeller', 'smokers', 'dietswap', 'dietswap_5v5', 'sim_known', 'sim_constant']) {
  const [head, ...body] = readFileSync(`${dir}/${nm}.tsv`, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
  const isA = head.slice(1).map((c) => c === head[1]), n = isA.length, nA = isA.filter(Boolean).length;
  const ref = new Map(readFileSync(`${dir}/${nm}_ref.tsv`, 'utf8').trimEnd().split('\n').slice(1).map((l) => l.split('\t')).filter((r) => r[3] === 'TRUE').map((r) => [r[0], r.slice(5).reduce((s, v) => s + +v, 0) / (r.length - 5)]));
  const X0 = cladeTable(body.map((r) => r[0].split('|')), body.map((r) => r.slice(1).map(Number))).filter((c) => ref.has(c.clade)), R = X0.map((c) => ref.get(c.clade)!);
  for (const [step, draws, noise] of [['ridge', 'two thirds of each class', 'no'], ['MASS', 'two thirds of each class', 'no'], ['MASS', 'pooled with replacement', 'no'], ['ridge', 'pooled with replacement', 'yes'], ['MASS', 'pooled with replacement', 'yes']]) {
    const m = new Float64Array(X0.length);
    for (let seed = 1; seed <= 40; seed++) {
      const rng = mulberry32(seed), sum = new Float64Array(X0.length);
      const X = X0.map((c) => { const x = c.row.map((v) => v * 1e6); if (noise === 'yes') for (const a of [true, false]) { const ix = x.map((_, j) => j).filter((j) => isA[j] === a); if (new Set(ix.map((j) => x[j])).size <= Math.max(ix.length / 2, 4)) for (const j of ix) x[j] = Math.abs(x[j] + randNormal(rng) * Math.max(0.05 * x[j], 0.01)); } return x; });
      for (let b = 0; b < 30; b++) {
        let A: number[] = [], B: number[] = [];
        if (draws[0] === 't') { const sub = (k: boolean) => isA.map((a, j) => (a === k ? j : -1)).filter((j) => j >= 0).map((j) => [rng(), j]).sort((x, y) => x[0] - y[0]).map((x) => x[1]); A = sub(true).slice(0, Math.max(2, Math.round((nA * 2) / 3))); B = sub(false).slice(0, Math.max(2, Math.round(((n - nA) * 2) / 3))); }
        else while (new Set(A).size < 2 || new Set(B).size < 2) { A = []; B = []; for (let k = 0; k < Math.floor(n * 0.67); k++) { const j = Math.floor(rng() * n); (isA[j] ? A : B).push(j); } }
        (step === 'ridge' ? ridgeEffect : ldaEffect)(X, A, B).forEach((v, u) => (sum[u] += v));
      }
      sum.forEach((v, u) => (m[u] += Math.log10(1 + v / 30) / 40));
    }
    const d = R.map((r, u) => m[u] - r);
    lines.push([nm, step, draws, noise, med(d).toFixed(3), Math.max(...d.map(Math.abs)).toFixed(3)].join('\t'));
  }
}
writeFileSync(out, lines.join('\n') + '\n'); console.log(lines.join('\n'));
