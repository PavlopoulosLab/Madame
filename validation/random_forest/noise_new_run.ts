// Step 5: the same 200 noise tables as rf_run.ts; the forest also classifies 60 NEW samples of the same kind.
// Out-of-bag AUROC on noise lies below 0.5 (a held-out sample's class is always the rarer one in the bag); new samples must give 0.5.
import { readFileSync, writeFileSync } from 'node:fs';
import { forestVotes, growForest } from '../../app/src/lib/methods/rf';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';
const auc = (s: number[], y: number[]) => { let a = 0, n = 0; y.forEach((u, i) => u && y.forEach((v, j) => { if (!v) { n++; a += s[i] > s[j] ? 1 : s[i] === s[j] ? 0.5 : 0; } })); return a / n; };
const sets = JSON.parse(readFileSync('work/noise.json', 'utf8')) as { X: number[][]; y: number[] }[];
const res = sets.map((d, r) => {
  const f = growForest(d.X, d.y.map((v) => (v ? 'c1' : 'c0')), { trees: 500, seed: r + 1 });
  // new samples: rows of other noise tables would have other feature means, so each new row recombines the table's own columns
  const rng = mulberry32(70000 + r), Xn = d.X.map(() => d.X[0].map((_, k) => d.X[Math.floor(rng() * d.X.length)][k] * Math.exp(0.1 * randNormal(rng))));
  return { oob: auc(f.votes.map((v) => v[1] / (v[0] + v[1])), d.y), fresh: auc(forestVotes(f, Xn).map((v) => v[1]), d.y) };
});
const ms = (v: number[]) => { const m = v.reduce((a, b) => a + b, 0) / v.length; return [m, Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1) / v.length)]; };
const out = { tables: res.length, oob: ms(res.map((r) => r.oob)), fresh: ms(res.map((r) => r.fresh)) };
writeFileSync('results_noise_new.json', JSON.stringify(out, null, 1) + '\n');
console.log(out);
