// REML of rma() against a direct maximisation of the restricted likelihood, on 140,000 random meta-analyses, next to the
// plain Fisher scoring that MADAME used before. The sets where the two differ go to build/reml_hard.tsv for reml_check.R.
import { writeFileSync } from 'node:fs';
import { rma } from '../../app/src/lib/methods/meta';
import { mulberry32, randNormal } from '../../app/src/lib/stats/stats';

const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
function logLik(y: number[], v: number[], t: number) {
  const w = v.map((x) => 1 / (x + t)), sw = sum(w), mu = sum(w.map((wi, i) => wi * y[i])) / sw;
  return -0.5 * (sum(v.map((x) => Math.log(x + t))) + Math.log(sw) + sum(w.map((wi, i) => wi * (y[i] - mu) ** 2)));
}
/** Fisher scoring from the DerSimonian-Laird value, 100 steps at most, no check of convergence. */
function plain(y: number[], v: number[]) {
  let t = rma(y, v, 'DL').tau2;
  for (let it = 0; it < 100; it++) {
    const w = v.map((x) => 1 / (x + t)), sw = sum(w), mu = sum(w.map((wi, i) => wi * y[i])) / sw, w2 = sum(w.map((x) => x * x));
    let step = (sum(w.map((wi, i) => (wi * (y[i] - mu)) ** 2)) - (sw - w2 / sw)) / (w2 - (2 * sum(w.map((x) => x ** 3))) / sw + (w2 / sw) ** 2);
    for (let h = 0; t + step < 0 && h < 60; h++) step /= 2;
    const next = Math.max(0, t + step);
    if (Math.abs(next - t) < 1e-10) return next;
    t = next;
  }
  return t;
}
/** The highest point of the likelihood: a grid, then golden-section steps around its best value. */
function direct(y: number[], v: number[]) {
  let at = 0, best = -Infinity;
  GRID.forEach((t, i) => { const l = logLik(y, v, t); if (l > best) { best = l; at = i; } });
  let lo = GRID[Math.max(0, at - 1)], hi = GRID[Math.min(GRID.length - 1, at + 1)];
  for (let i = 0; i < 90; i++) { const a = lo + 0.382 * (hi - lo), b = lo + 0.618 * (hi - lo); if (logLik(y, v, a) >= logLik(y, v, b)) hi = b; else lo = a; }
  return Math.max(best, logLik(y, v, (lo + hi) / 2));
}
const GRID = [0, ...Array.from({ length: 240 }, (_, i) => 1e-6 * 10 ** (i / 34))];

const N = 20000, rng = mulberry32(99), hard = ['kind\tk\ty\tv\tplain\ttau2\tp'];
for (const k of [2, 3, 4, 5, 10, 20, 40]) {
  let swing = 0, zero = 0, gap = 0, dt = 0;
  for (let r = 0; r < N; r++) {
    const tau = [0, 0.2, 0.5][r % 3], v = Array.from({ length: k }, () => 0.02 + rng() * 0.4);
    const y = v.map((x) => 0.3 + tau * randNormal(rng) + Math.sqrt(x) * randNormal(rng));
    const f = rma(y, v), old = plain(y, v);
    gap = Math.max(gap, direct(y, v) - logLik(y, v, f.tau2));
    if (Math.abs(old - f.tau2) <= 1e-8) continue;
    const kind = f.tau2 === 0 ? 'zero' : 'swing';
    if (kind === 'zero') zero++; else { swing++; dt = Math.max(dt, Math.abs(old - f.tau2)); }
    hard.push([kind, k, y.join(','), v.join(','), old, f.tau2, f.p].join('\t'));
  }
  console.log(`k = ${k}: of ${N} sets, scoring not settled ${swing} (largest error in tau2 ${dt.toFixed(3)}), higher maximum at 0: ${zero}; log-likelihood of rma() below the highest by at most ${gap.toExponential(1)}`);
}
writeFileSync('build/reml_hard.tsv', hard.join('\n') + '\n');
