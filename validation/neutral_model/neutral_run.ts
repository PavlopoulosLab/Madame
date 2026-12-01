// Runs MADAME's neutral-model fit (app/src/lib/methods/neutral.ts) on real tables; neutral_ref.R fits the same
// inputs with Burns et al. 2016 sncm.fit (minpack.lm::nlsLM + Hmisc::binconf) and compares.
import { readFileSync, writeFileSync } from 'node:fs';
import { neutralModel, neutralRun, rarefyTo, rhyper } from '../../app/src/lib/methods/neutral';
import { rarefy } from '../../app/src/lib/core/process';
import { mulberry32 } from '../../app/src/lib/stats/stats';

const D = '/Users/gpavlopoulos/Documents/GitHub/Madame/validation/data/', O = '/Users/gpavlopoulos/Documents/GitHub/Madame/validation/neutral_model/';
function read(name: string) {
  const L = readFileSync(D + name + '_counts.tsv', 'utf8').trim().split('\n').map((l) => l.split('\t'));
  const samples = L[0].slice(1), taxa = L.slice(1).map((r) => r[0]), counts = L.slice(1).map((r) => r.slice(1).map(Number));
  const g = new Map(readFileSync(D + name + '_groups.tsv', 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t') as [string, string]));
  return { samples, taxa, counts, group: samples.map((s) => g.get(s) ?? '') };
}
const checks: { id: string; data: string; level: string; counts?: number[][] }[] = [
  { id: 'dietswap_all', data: 'dietswap', level: '' },
  { id: 'dietswap_AFR', data: 'dietswap', level: 'AFR' },
  { id: 'smokers_all', data: 'smokers', level: '' },
  { id: 'smokers_rarefied', data: 'smokers', level: '' },
  { id: 'ibd_sim_all', data: 'ibd_sim', level: '' },
  { id: 'selex_all', data: 'selex', level: '' },
];
const summary = ['id\tsamples\ttaxa\tN\tm\tmSE\tNm\trsq\trmse\tabove\twithin\tbelow\tboundary\tms'];
for (const c of checks) {
  const t = read(c.data);
  const cols = t.samples.map((_, j) => j).filter((j) => !c.level || t.group[j] === c.level);
  let X = t.counts.map((r) => cols.map((j) => r[j]));
  // the card's path: neutralRun rarefies with the multivariate-hypergeometric sampler (seed 42)
  if (c.id.endsWith('rarefied')) X = rarefyTo(X, 42).counts;
  // the exact input matrix (samples used), so R fits the same table
  writeFileSync(`${O}in_${c.id}.tsv`, ['feature\t' + cols.map((j) => t.samples[j]).join('\t'), ...X.map((r, i) => t.taxa[i] + '\t' + r.join('\t'))].join('\n') + '\n');
  const t0 = performance.now();
  const f = neutralModel(X, t.taxa)!;
  const ms = performance.now() - t0;
  const run = neutralRun(t.counts.map((r) => cols.map((j) => r[j])), t.taxa, { rarefy: c.id.endsWith('rarefied'), seed: 42 });
  if (run.fit!.m !== f.m) throw new Error('neutralRun differs from neutralModel on ' + c.id);
  summary.push([c.id, cols.length, f.taxa.length, f.N, f.m, f.mSE, f.Nm, f.rsq, f.rmse, f.counts.above, f.counts.within, f.counts.below, f.boundary ?? 'none', ms.toFixed(1)].join('\t'));
  writeFileSync(`${O}madame_${c.id}.tsv`, ['taxon\tp\tfreq\tpred\tlwr\tupr\tclass', ...f.taxa.map((x) => [x.taxon, x.p, x.freq, x.pred, x.lwr, x.upr, x.cls].join('\t'))].join('\n') + '\n');
}
// timing on a large synthetic table (5000 taxa × 200 samples) to decide main thread vs worker
{
  let s = 7; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const big = Array.from({ length: 5000 }, (_, i) => { const lam = 2000 / (i + 1); return Array.from({ length: 200 }, () => (rnd() < Math.min(1, 0.05 + lam / 20) ? Math.round(lam * (0.5 + rnd()) * 5) : 0)); });
  const t0 = performance.now();
  const f = neutralModel(big, big.map((_, i) => 't' + i))!;
  console.log(`synthetic 5000 x 200: ${f.taxa.length} taxa fitted in ${(performance.now() - t0).toFixed(0)} ms (m = ${f.m})`);
}
// univariate sampler: 200,000 draws per setting, tested against dhyper in neutral_ref.R (chi-square)
{
  const rng = mulberry32(1), settings = [[5, 20, 7], [30, 70, 50], [3, 997, 990], [400, 600, 300], [12000, 88000, 20000], [900000, 100000, 1000], [50, 1e6, 20000], [2e5, 8e5, 999990]];
  const rows = ['good\tbad\tsample\tvalue\tn'];
  for (const [g, b, n] of settings) {
    const tab = new Map<number, number>();
    for (let k = 0; k < 200000; k++) { const x = rhyper(g, b, n, rng); tab.set(x, (tab.get(x) ?? 0) + 1); }
    for (const [v, c] of [...tab].sort((a, b) => a[0] - b[0])) rows.push([g, b, n, v, c].join('\t'));
  }
  writeFileSync(O + 'rhyper_draws.tsv', rows.join('\n') + '\n');
}
// multivariate: rarefy the smokers table 5000 times; per-taxon mean and variance vs the hypergeometric moments in R
{
  const t = read('smokers'), cols = [0, 1, 2], X = t.counts.map((r) => cols.map((j) => r[j]));
  const reps = 5000, S1 = X.map((r) => r.map(() => 0)), S2 = X.map((r) => r.map(() => 0));
  let depth = 0;
  for (let k = 0; k < reps; k++) {
    const R = rarefyTo(X, 1000 + k); depth = R.depth;
    R.counts.forEach((r, i) => r.forEach((v, j) => { S1[i][j] += v; S2[i][j] += v * v; }));
  }
  const rows = ['taxon\tsample\tcount\ttotal\tdepth\tmean\tvar'];
  X.forEach((r, i) => r.forEach((c, j) => { if (c > 0) { const mu = S1[i][j] / reps; rows.push([t.taxa[i], j, c, X.reduce((s, q) => s + q[j], 0), depth, mu, (S2[i][j] - reps * mu * mu) / (reps - 1)].join('\t')); } }));
  writeFileSync(O + 'rarefy_moments.tsv', rows.join('\n') + '\n');
}
// rarefaction speed: the old pool rarefy (lib/core/process) vs rarefyTo, 2000 taxa × 1000 samples
for (const perSample of [2e4, 1e5, 1e6]) {
  let s = 11; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const w = Array.from({ length: 2000 }, (_, i) => 1 / (i + 1) ** 1.1), W = w.reduce((a, b) => a + b, 0);
  const X = w.map((v) => Array.from({ length: 1000 }, () => (rnd() < 0.6 ? Math.round(perSample * v / W * 2 * rnd() / 0.6) : 0)));
  const t0 = performance.now(), R = rarefyTo(X, 42), t1 = performance.now();
  const old = perSample <= 1e5 ? (() => { const a = performance.now(); rarefy(X, R.depth, 42); return (performance.now() - a).toFixed(0) + ' ms'; })() : 'not run';
  console.log(`rarefy 2000 x 1000, ~${perSample} reads/sample to ${R.depth}: rarefyTo ${(t1 - t0).toFixed(0)} ms, pool rarefy ${old}`);
}
// degenerate input: every taxon in every sample (SST = 0)
{
  const f = neutralModel(Array.from({ length: 10 }, (_, i) => Array.from({ length: 6 }, () => 10 + i)), Array.from({ length: 10 }, (_, i) => 't' + i))!;
  console.log(`all taxa everywhere: rsq ${f.rsq}, boundary ${f.boundary}, m ${f.m}`);
  const e = neutralRun([[0, 3, 4], [0, 5, 1], [0, 2, 2]], ['a', 'b', 'c'], { rarefy: true });
  console.log(`empty sample + rarefy: ${e.problem}`);
}
writeFileSync(O + 'madame_summary.tsv', summary.join('\n') + '\n');
console.log(summary.join('\n'));
