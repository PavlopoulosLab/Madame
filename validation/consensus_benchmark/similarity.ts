// node similarity.mjs TEMPLATE_DIR   compares 100 simulated null tables per template with the real table they come from.
import { median, quantile } from '../../app/src/lib/stats/stats';
import { loadTemplate, simulate } from './simulator';
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0), mean = (a: number[]) => sum(a) / a.length;
const ranks = (x: number[]) => { const o = x.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]); const r = new Array(x.length); for (let i = 0; i < o.length;) { let j = i; while (j < o.length && o[j][0] === o[i][0]) j++; for (let k = i; k < j; k++) r[o[k][1]] = (i + j + 1) / 2; i = j; } return r as number[]; };
const cor = (x: number[], y: number[]) => { const a = mean(x), b = mean(y); let p = 0, q = 0, r = 0; x.forEach((v, i) => { p += (v - a) * (y[i] - b); q += (v - a) ** 2; r += (y[i] - b) ** 2; }); return p / Math.sqrt(q * r); };
const slope = (x: number[], y: number[]) => { const a = mean(x), b = mean(y); return sum(x.map((v, i) => (v - a) * (y[i] - b))) / sum(x.map((v) => (v - a) ** 2)); };

function describe(counts: number[][], real?: number[][]) {
  const n = counts[0].length, depth = counts[0].map((_, j) => sum(counts.map((r) => r[j])));
  const rel = counts.map((r) => r.map((v, j) => v / depth[j]));
  const m = counts.map(mean), v = counts.map((r, i) => sum(r.map((x) => (x - m[i]) ** 2)) / (n - 1));
  const prev = counts.map((r) => r.filter((x) => x > 0).length / n);
  const ok = m.map((_, i) => i).filter((i) => m[i] > 0 && v[i] > 0), lm = ok.map((i) => Math.log10(m[i])), lv = ok.map((i) => Math.log10(v[i]));
  const b = slope(lm, lv);
  const rk = counts.map((r, i) => ranks(rel[i])), idx = ok.filter((i) => prev[i] >= 0.25), rho: number[] = [];
  idx.forEach((i, a) => { for (let k = a + 1; k < idx.length; k++) rho.push(cor(rk[i], rk[idx[k]])); });
  const bc: number[] = [];
  for (let j = 0; j < n; j += 2) for (let k = j + 1; k < n; k += 3) bc.push(1 - sum(rel.map((r) => Math.min(r[j], r[k]))));
  const out: Record<string, number> = {
    'zeros, %': 100 * mean(prev.map((x) => 1 - x)),
    'median reads per sample': median(depth),
    'median features per sample': median(depth.map((_, j) => counts.filter((r) => r[j] > 0).length)),
    'median share of the largest feature, %': 100 * median(depth.map((_, j) => Math.max(...rel.map((r) => r[j])))),
    'median Bray-Curtis dissimilarity': median(bc),
    'slope of log variance on log mean': b,
    'log10 variance at a mean of 10 reads': mean(lv) + b * (1 - mean(lm)),
    'SD of Spearman correlations between features': Math.sqrt(mean(rho.map((x) => x * x)) - mean(rho) ** 2),
    '5% quantile of these correlations': quantile(rho, 0.05), '95% quantile of these correlations': quantile(rho, 0.95), '99% quantile of these correlations': quantile(rho, 0.99),
  };
  if (real) {
    const N = real[0].length;
    out['correlation with real prevalence, by feature'] = cor(prev, real.map((r) => r.filter((x) => x > 0).length / N));
    out['correlation with real log10 mean count, by feature'] = cor(m.map((x) => Math.log10(x + 0.01)), real.map((r) => Math.log10(mean(r) + 0.01)));
    out['correlation with real log10 variance, by feature'] = cor(v.map((x) => Math.log10(x + 0.01)), real.map((r) => { const a = mean(r); return Math.log10(sum(r.map((x) => (x - a) ** 2)) / (N - 1) + 0.01); }));
  }
  return out;
}
console.log('template\tmeasure\treal\tsimulated_mean\tsimulated_2.5%\tsimulated_97.5%');
for (const name of ['smokers', 'americangut']) {
  const t = loadTemplate(process.argv[2], name), n = t.counts[0].length;
  const real = describe(t.counts), sims = Array.from({ length: 100 }, (_, k) => describe(simulate(t, { n: n / 2, effect: 0, share: 0, direction: 'balanced', depthRatio: 1 }, 5000 + k).counts, t.counts));
  for (const key of Object.keys(sims[0])) { const x = sims.map((s) => s[key]); console.log([name, key, key in real ? real[key].toPrecision(4) : 'NA', mean(x).toPrecision(4), quantile(x, 0.025).toPrecision(4), quantile(x, 0.975).toPrecision(4)].join('\t')); }
}
