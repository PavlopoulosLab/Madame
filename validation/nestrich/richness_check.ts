// Richness estimators (lib/stats/richnessRatios.ts) against the saved output of the R package, published values and
// simulated communities of known richness. Only numbers of the R package are used (reference.json, betta_sim.json).
// Run in this folder:
//   ../../app/node_modules/.bin/esbuild richness_check.ts --bundle --platform=node --format=esm --outfile=/tmp/richness_check.mjs
//   node /tmp/richness_check.mjs > richness_check.out
import { readFileSync } from 'node:fs';
import { betta, breakaway, ESTIMATORS, frequencies } from '../../app/src/lib/stats/richnessRatios';
import { median, mulberry32, randGamma, randNormal, randPoisson } from '../../app/src/lib/stats/stats';

const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const lines = readFileSync('gp_otu_counts.tsv', 'utf8').trimEnd().split('\n');
const samples = lines[0].split('\t').slice(1);
const M = lines.slice(1).map((l) => l.split('\t').slice(1).map(Number));
const col = (s: string) => { const j = samples.indexOf(s); return M.map((r) => r[j]); };
const n0 = (x: number) => x.toFixed(0), L = (s: string, w: number) => s.padEnd(w), R = (s: string, w: number) => s.padStart(w);
const table = (counts: number[]) => { const f = new Map<number, number>(); for (const x of counts) if (x > 0) f.set(x, (f.get(x) ?? 0) + 1); return frequencies(f); };
const [, lineU, lineT, chaoBunge, , chao1] = ESTIMATORS;
const rel = (a: number, b: number) => Math.abs(a / b - 1).toExponential(1);

console.log('1. GlobalPatterns, 26 samples. Chao1 is a lower bound for every mixed Poisson model.\n');
console.log(L('sample', 10) + R('seen', 6) + R('Chao1', 7) + '   ' + L('here', 14) + R('estimate', 9) + R('SE', 9) + R('95% interval', 17) + '   ' + L('R', 18) + R('estimate', 9) + R('SE', 8) + '  below Chao1');
let same = 0, low = 0, lowR = 0;
for (const r of ref.rich) {
  const x = col(r.sample), m = breakaway(x), c1 = chao1(table(x))!.C, rm = r.model === 'Kemp' ? 'Kemp ' + r.kemp.replace('model_', '').replace('_', '/') : r.model;
  if (Math.abs(m.estimate / r.estimate - 1) < 1e-3) same++;
  if (m.estimate < c1) low++;
  if (r.estimate < c1) lowR++;
  console.log(L(r.sample, 10) + R(n0(m.observed), 6) + R(n0(c1), 7) + '   ' + L(m.model, 14) + R(n0(m.estimate), 9) + R(n0(m.se), 9) + R(`${n0(m.lower)}-${n0(m.upper)}`, 17) + '   ' + L(rm, 18) + R(n0(r.estimate), 9) + R(n0(r.error), 8) + '  ' + [m.estimate < c1 && 'here', r.estimate < c1 && 'R'].filter(Boolean).join(', '));
}
console.log(`\nSame estimate (0.1%): ${same} of ${ref.rich.length}. Below the Chao1 lower bound: ${low} here, ${lowR} in R.`);

console.log('\n2. Single estimators, estimate here / in R\n');
for (const r of ref.ind) {
  const s = table(col(r.sample)), c1 = chao1(s)!;
  const show = (e: { C: number } | null, v: number | null, why: string) => R(e ? e.C.toFixed(1) : why, 11) + ' / ' + L(v === null ? 'none' : v.toFixed(1), 8);
  console.log(L(r.sample, 9) + 'straight line' + show(lineU(s), r.wlrm_u, 'none') + ' log line' + show(lineT(s), r.wlrm_t, '< Chao1') + ' Chao-Bunge' + show(chaoBunge(s), r.chao_bunge, 'refused') + ' Chao1' + show(c1, r.chao1, '') + ` SE ${Math.sqrt(c1.variance).toFixed(2)} / ${r.chao1_se.toFixed(2)}`);
}
console.log('"< Chao1": a log line below the lower bound is refused here. "refused": error larger than the estimate.');

console.log('\n3. Published values: log line (Rocchetti et al. 2011, Tables 7 and 10), Chao-Bunge (the same; Wang 2011)\n');
// Taxa above the listed frequencies only add to the number seen, so they are entered at one arbitrary higher frequency.
const fr = (v: number[], rest: [number, number][]) => frequencies(new Map([...v.map((n, i) => [i + 1, n] as [number, number]).filter(([, n]) => n), ...rest]));
for (const [name, s, line, cb] of [
  ['methamphetamine', fr([3114, 163, 23, 20, 9, 3, 3, 3, 4, 3], []), '61133 (17089)', 'fails'],
  ['polyps, low dose', fr([145, 66, 39, 17, 8, 8, 7, 3, 1], [[11, 5]]), '495 (37.2)', '668 (141.4)'],
  ['scrapie', fr([84, 15, 7, 5, 2, 1, 2, 2], []), '459 (112.0)', '-'],
  ['butterflies', fr([118, 74, 44, 24, 29, 22, 20, 19, 20, 15], [[100, 235]]), '-', '757 (32.4)'],
] as const) {
  const f = (e: { C: number; variance: number } | null) => (e ? `${n0(e.C)} (${Math.sqrt(e.variance).toFixed(1)})` : 'none');
  console.log(L(name, 18) + 'log line ' + L(line === '-' ? '-' : f(lineT(s)), 17) + 'published ' + L(line, 16) + 'Chao-Bunge ' + L(cb === '-' ? '-' : f(chaoBunge(s)), 14) + 'published ' + cb);
}

console.log('\n4. betta\n');
/** Restricted log-likelihood for two groups, written out by group so that it shares no code with the module. */
function logLik(u: number, y: number[], se: number[], g: number[]) {
  let l = 0;
  for (const k of [0, 1]) {
    let sw = 0, sy = 0;
    y.forEach((v, i) => { if (g[i] === k) { const w = 1 / (u + se[i] ** 2); sw += w; sy += w * v; l += Math.log(w) / 2; } });
    y.forEach((v, i) => { if (g[i] === k) l -= (v - sy / sw) ** 2 / (u + se[i] ** 2) / 2; });
    l -= Math.log(sw) / 2;
  }
  return l;
}
const gridBest = (y: number[], se: number[], g: number[], from: number, to: number) => { let best = logLik(0, y, se, g); for (let e = from; e <= to; e += 0.01) best = Math.max(best, logLik(10 ** e, y, se, g)); return best; };
{
  const y = ref.rich.map((r: any) => r.estimate), se = ref.rich.map((r: any) => r.error), g: number[] = ref.human, b = betta(y, se, g.map((h) => [1, h])), q = ref.betta;
  const v = (a: number[]) => a.map((x) => x.toFixed(1)).join(', ');
  console.log('R estimates and errors of the 26 samples, human against other:');
  console.log(`  here  coefficients ${v(b.beta)}  SE ${v(b.se)}  between-sample variance ${b.ssqU.toExponential(3)}  log-likelihood ${logLik(b.ssqU, y, se, g).toFixed(3)}  global p ${b.globalP.toFixed(4)}`);
  console.log(`  R     coefficients ${v(q.beta)}  SE ${v(q.se)}  between-sample variance ${q.ssq_u.toExponential(3)}  log-likelihood ${logLik(q.ssq_u, y, se, g).toFixed(3)}  global p ${q.global[1].toFixed(4)}`);
  console.log(`  best log-likelihood on a fine grid ${gridBest(y, se, g, 0, 12).toFixed(3)}`);
  const own = ref.rich.map((r: any) => breakaway(col(r.sample))), o = betta(own.map((e: any) => e.estimate), own.map((e: any) => e.se), g.map((h) => [1, h]));
  console.log(`  with the estimates of this module: coefficients ${v(o.beta)}  SE ${v(o.se)}  p ${o.p[1].toExponential(1)}`);
  const c = betta([120, 135, 150, 110, 170, 190, 160, 205], [10, 12, 8, 15, 9, 14, 11, 13], [0, 0, 0, 0, 1, 1, 1, 1].map((h) => [1, h]));
  console.log(`8 samples: difference ${c.beta[1].toFixed(4)} (R 49.0418), SE ${c.se.map((x) => x.toFixed(5)).join(', ')} (R 9.33159, 13.31508)`);
}
for (const s of JSON.parse(readFileSync('betta_sim.json', 'utf8'))) {
  const b = betta(s.chats, s.ses, s.X), worst = (a: number[], r: number[]) => Math.max(...a.map((x, i) => +rel(x, r[i]))).toExponential(1);
  console.log(`30 samples: largest relative difference from R: coefficients ${worst(b.beta, s.beta)}, SE ${worst(b.se, s.se)}; variance ${b.ssqU.toFixed(3)} (R ${s.ssq_u.toFixed(3)}); homogeneity p ${b.homogeneityP.toFixed(4)} (R ${Number(s.hom_p).toFixed(4)})`);
}

const rng = mulberry32(2027);
{
  let shortfall = 0;
  for (let t = 0; t < 150; t++) {
    const m = 6 + Math.floor(rng() * 20), g = Array.from({ length: m }, (_, i) => i % 2), spread = 3 * rng(), se = g.map(() => 10 * Math.exp(spread * randNormal(rng))), tau = 10 * Math.exp(2 * randNormal(rng));
    const y = g.map((h, i) => 100 + 20 * h + tau * randNormal(rng) + se[i] * randNormal(rng));
    shortfall = Math.max(shortfall, gridBest(y, se, g, -4, 12) - logLik(betta(y, se, g.map((h) => [1, h])).ssqU, y, se, g));
  }
  console.log(`150 random data sets: betta is at most ${shortfall.toExponential(1)} below the best log-likelihood of a fine grid`);
  for (const m of [8, 40]) for (const tau of [0, 20]) {
    let type1 = 0, power = 0; const runs = 1500;
    for (let t = 0; t < runs; t++) {
      const g = Array.from({ length: m }, (_, i) => i % 2), se = g.map(() => 10 * Math.exp(0.5 * randNormal(rng))), y = g.map((_, i) => 100 + tau * randNormal(rng) + se[i] * randNormal(rng)), X = g.map((h) => [1, h]);
      if (betta(y, se, X).p[1] < 0.05) type1++;
      if (betta(y.map((v, i) => v + 20 * g[i]), se, X).p[1] < 0.05) power++;
    }
    console.log(`${R(String(m), 2)} samples in two groups, SE about 10, SD between samples ${R(String(tau), 2)}: false positives ${(type1 / runs).toFixed(3)} (nominal 0.05), power for a difference of 20: ${(power / runs).toFixed(2)}`);
  }
}

console.log('\n5. Simulated communities of known richness, 100 samples each: Poisson reads per taxon, abundances as named\n');
const ABUNDANCE: Record<string, (i: number, C: number) => number> = {
  'equal': () => 1,
  'gamma, shape 1': () => randGamma(1, rng),
  'gamma, shape 0.5': () => 2 * randGamma(0.5, rng),
  'log-normal, SD 1': () => Math.exp(randNormal(rng) - 0.5),
  'log-normal, SD 2': () => Math.exp(2 * randNormal(rng) - 2),
  'log-normal, SD 2.5': () => Math.exp(2.5 * randNormal(rng) - 3.125),
  'geometric series': (i, C) => 10 * Math.exp((-10 * i) / C),
};
console.log(L('abundances', 20) + R('richness', 9) + R('reads', 9) + R('seen', 7) + R('Chao1', 7) + R('estimate', 10) + R('SE', 7) + R('coverage', 10) + '  models');
const by = new Map<string, [number, number]>();
for (const [name, C, depth] of [['equal', 1000, 1], ['equal', 5000, 5], ['gamma, shape 1', 1000, 1], ['gamma, shape 1', 5000, 5], ['gamma, shape 0.5', 1000, 5], ['gamma, shape 0.5', 5000, 0.5], ['log-normal, SD 1', 2000, 2], ['log-normal, SD 2', 2000, 8], ['log-normal, SD 2', 10000, 1], ['log-normal, SD 2', 5000, 40], ['log-normal, SD 2.5', 10000, 5], ['geometric series', 2000, 5], ['geometric series', 5000, 50]] as const) {
  const E: number[] = [], S: number[] = [], seen: number[] = [], c1: number[] = [], models = new Map<string, number>(); let cover = 0;
  for (let r = 0; r < 100; r++) {
    const x = Array.from({ length: C }, (_, i) => randPoisson(depth * ABUNDANCE[name](i, C), rng)), e = breakaway(x), hit = +(e.lower <= C && C <= e.upper);
    E.push(e.estimate); S.push(e.se); seen.push(e.observed); c1.push(chao1(table(x))!.C); cover += hit;
    models.set(e.model, (models.get(e.model) ?? 0) + 1);
    const b = by.get(e.model) ?? [0, 0]; by.set(e.model, [b[0] + hit, b[1] + 1]);
  }
  console.log(L(name, 20) + R(String(C), 9) + R(String(C * depth), 9) + R(n0(median(seen)), 7) + R(n0(median(c1)), 7) + R(n0(median(E)), 10) + R(n0(median(S)), 7) + R((cover / 100).toFixed(2), 10) + '  ' + [...models].sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(', '));
}
console.log('(seen, Chao1, estimate, SE: medians; coverage: share of 95% intervals that hold the true richness)');
console.log('Coverage by model: ' + [...by].sort((a, b) => b[1][1] - a[1][1]).map(([m, [h, n]]) => `${m} ${(h / n).toFixed(2)} of ${n}`).join('; '));
console.log('\n6. Same richness (3000), log-normal SD 2, 10 against 10 samples, 40 repeats: share of p < 0.05\n');
for (const ratio of [1, 3]) {
  let hits = 0;
  for (let t = 0; t < 40; t++) {
    const e = Array.from({ length: 20 }, (_, i) => breakaway(Array.from({ length: 3000 }, () => randPoisson((i % 2 ? ratio : 1) * 10 * ABUNDANCE['log-normal, SD 2'](0, 1), rng))));
    if (betta(e.map((v) => v.estimate), e.map((v) => v.se), e.map((_, i) => [1, i % 2])).p[1] < 0.05) hits++;
  }
  console.log(ratio === 1 ? `equal depth: ${(hits / 40).toFixed(2)}` : `one group sequenced ${ratio} times deeper: ${(hits / 40).toFixed(2)} (groups of unequal depth must be rarefied to the same depth first)`);
}
