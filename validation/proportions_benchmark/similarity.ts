// node similarity.mjs OUT   compares simulated tables without a difference (100 genus, 30 species) with the real table it comes from.
import { median, quantile } from '../../app/src/lib/stats/stats';
import { loadTemplate, SCENARIOS, simulate } from './simulator';
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0), mean = (a: number[]) => sum(a) / a.length;
const cor = (x: number[], y: number[]) => { const a = mean(x), b = mean(y); let p = 0, q = 0, r = 0; x.forEach((v, i) => { p += (v - a) * (y[i] - b); q += (v - a) ** 2; r += (y[i] - b) ** 2; }); return p / Math.sqrt(q * r); };
const ranks = (x: number[]) => { const o = x.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), r = new Array<number>(x.length); for (let i = 0; i < o.length;) { let j = i; while (j < o.length && o[j][0] === o[i][0]) j++; for (let k = i; k < j; k++) r[o[k][1]] = (i + j + 1) / 2; i = j; } return r; };
const variance = (r: number[]) => { const m = mean(r); return sum(r.map((x) => (x - m) ** 2)) / (r.length - 1); };

function describe(table: number[][], real?: number[][]) {
  const n = table[0].length, total = table[0].map((_, j) => sum(table.map((r) => r[j])));
  const rel = table.map((r) => r.map((v, j) => v / total[j]));
  const m = rel.map(mean), v = rel.map(variance), prev = rel.map((r) => r.filter((x) => x > 0).length / n);
  const ok = m.map((_, i) => i).filter((i) => m[i] > 0 && prev[i] >= 0.1), lm = ok.map((i) => Math.log10(m[i])), lv = ok.map((i) => Math.log10(v[i]));
  const slope = (cor(lm, lv) * Math.sqrt(variance(lv))) / Math.sqrt(variance(lm));
  const idx = ok.filter((i) => prev[i] >= 0.25), rk = idx.map((i) => ranks(rel[i])), rho: number[] = [];
  idx.forEach((_, a) => { for (let b = a + 1; b < idx.length; b++) rho.push(cor(rk[a], rk[b])); });
  const bc: number[] = [];
  for (let j = 0; j < n; j += 2) for (let k = j + 1; k < n; k += 3) bc.push(1 - sum(rel.map((r) => Math.min(r[j], r[k]))));
  const logs = ok.map((i) => rel[i].filter((x) => x > 0).map(Math.log2)).filter((x) => x.length > 5);
  const out: Record<string, number> = {
    'zeros, all taxa, %': 100 * mean(prev.map((x) => 1 - x)),
    'zeros, taxa in at least 10% of samples, %': 100 * mean(ok.map((i) => 1 - prev[i])),
    'median taxa per sample': median(total.map((_, j) => rel.filter((r) => r[j] > 0).length)),
    'median share of the largest taxon, %': 100 * median(total.map((_, j) => Math.max(...rel.map((r) => r[j])))),
    'median Bray-Curtis dissimilarity': median(bc),
    'slope of log variance on log mean': slope,
    'log10 variance at a mean of 0.1%': mean(lv) + slope * (-3 - mean(lm)),
    'median SD of positive values, log2': median(logs.map((x) => Math.sqrt(variance(x)))),
    'SD of Spearman correlations between taxa': Math.sqrt(variance(rho)),
    '5% quantile of these correlations': quantile(rho, 0.05), '95% quantile of these correlations': quantile(rho, 0.95), '99% quantile of these correlations': quantile(rho, 0.99),
  };
  if (real) {
    const log = (x: number) => Math.log10(x + 1e-8);
    out['correlation with real prevalence, by taxon'] = cor(prev, real.map((r) => r.filter((x) => x > 0).length / r.length));
    out['correlation with real log10 mean, by taxon'] = cor(m.map(log), real.map((r) => log(mean(r))));
    out['correlation with real log10 variance, by taxon'] = cor(v.map((x) => Math.log10(x + 1e-14)), real.map((r) => Math.log10(variance(r) + 1e-14)));
  }
  return out;
}
console.log('template\tmeasure\treal\tsimulated_mean\tsimulated_2.5%\tsimulated_97.5%');
for (const name of ['genus', 'species'] as const) {
  const t = loadTemplate(process.argv[2], name), N = t.lod.length, nA = Math.floor(N / 2), s = { ...SCENARIOS.find((x) => x.id === name + '_null')!, nA, nB: N - nA };
  const real = describe(t.rel), sims = Array.from({ length: name === 'genus' ? 100 : 30 }, (_, k) => describe(simulate(t, s, 5000 + k).rel, t.rel));
  for (const key of Object.keys(sims[0])) { const x = sims.map((d) => d[key]); console.log([name, key, key in real ? real[key].toPrecision(4) : 'NA', mean(x).toPrecision(4), quantile(x, 0.025).toPrecision(4), quantile(x, 0.975).toPrecision(4)].join('\t')); }
}
