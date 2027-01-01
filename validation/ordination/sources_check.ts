// Source tracking (app/src/lib/methods/sourceTracking.ts) against known truth and against the output of the FEAST R package.
// Run in this folder:
//   ../../app/node_modules/.bin/esbuild sources_check.ts --bundle --platform=node --format=esm --outfile=/tmp/sources_check.mjs && node /tmp/sources_check.mjs > sources_check.out
// Part 1 reads reference.json (true shares, shares from R) and feast_counts.tsv (4 sources, 10 sinks; written by reference.R).
// Part 2 is a seeded simulation. The R package is not run there.
import { readFileSync } from 'node:fs';
import { feast } from '../../app/src/lib/methods/sourceTracking';
import { mulberry32 } from '../../app/src/lib/stats/stats';

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const mae = (a: number[], b: number[]) => mean(a.map((v, i) => Math.abs(v - b[i])));
const corr = (a: number[], b: number[]) => {
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  a.forEach((v, i) => { ab += (v - ma) * (b[i] - mb); aa += (v - ma) ** 2; bb += (b[i] - mb) ** 2; });
  return ab / Math.sqrt(aa * bb);
};
const columns = (file: string) => {
  const rows = readFileSync(file, 'utf8').trimEnd().split('\n').slice(1).map((l) => l.split('\t').slice(1).map(Number));
  return rows[0].map((_, j) => rows.map((r) => r[j]));
};
const toTable = (samples: number[][]) => samples[0].map((_, j) => samples.map((s) => s[j]));   // taxa × samples
const last = (rows: number[][]) => rows.map((r) => r[r.length - 1]);
const known = (rows: number[][]) => rows.flatMap((r) => r.slice(0, -1));

// ---- 1. Reference data: real gut samples as sources, a fifth sample is the source that no method sees ----
const { truth, props }: { truth: number[][]; props: number[][] } = JSON.parse(readFileSync('reference.json', 'utf8')).feast;
const samples = columns('feast_counts.tsv');
const mine = feast(toTable(samples), [0, 1, 2, 3], truth.map((_, i) => i + 4));
const f = (v: number[]) => v.map((x) => x.toFixed(3)).join(' ');
const line = (name: string, a: number[][], t = truth) => console.log(`  ${name.padEnd(9)} all shares: r ${corr(a.flat(), t.flat()).toFixed(3)}, MAE ${mae(a.flat(), t.flat()).toFixed(3)}; known sources: r ${corr(known(a), known(t)).toFixed(3)}, MAE ${mae(known(a), known(t)).toFixed(3)}; unknown: r ${corr(last(a), last(t)).toFixed(3)}, MAE ${mae(last(a), last(t)).toFixed(3)}, mean ${mean(last(a)).toFixed(3)} (truth ${mean(last(t)).toFixed(3)})`);
console.log('1. Reference data: 10 sinks, 4 sources and one unseen source (MAE = mean absolute error of a share)');
line('MADAME', mine); line('FEAST R', props);
console.log(`  MADAME against FEAST R: r ${corr(mine.flat(), props.flat()).toFixed(3)}, MAE ${mae(mine.flat(), props.flat()).toFixed(3)}`);
const eM = mine.map((r, i) => mae(r, truth[i])), eR = props.map((r, i) => mae(r, truth[i]));
console.log(`  MADAME is closer to the truth in ${eM.filter((e, i) => e < eR[i]).length} of ${eM.length} sinks. Without the sink with the largest gain:`);
const top = eM.map((e, i) => eR[i] - e).reduce((b, d, i, v) => (d > v[b] ? i : b), 0), rest = (a: number[][]) => a.filter((_, i) => i !== top);
line('MADAME', rest(mine), rest(truth)); line('FEAST R', rest(props), rest(truth));
console.log('  sink  source 1-4 and unknown: truth | MADAME (MAE) | FEAST R (MAE)');
truth.forEach((t, i) => console.log(`  ${String(i + 1).padStart(4)}  ${f(t)} | ${f(mine[i])} (${eM[i].toFixed(3)}) | ${f(props[i])} (${eR[i].toFixed(3)})`));

// ---- 2. Simulation: sources and sinks are random reads from true profiles ----
const u = mulberry32(2024);
const normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
const scale = (v: number[]) => { const s = v.reduce((a, b) => a + b, 0); return v.map((x) => x / s); };
const draw = (p: number[], depth: number) => {
  const cum: number[] = [], out = p.map(() => 0);
  p.reduce((a, x, i) => (cum[i] = a + x), 0);
  for (let d = 0; d < depth; d++) {
    const r = u() * cum[cum.length - 1];
    let a = 0, b = p.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (cum[m] > r) b = m; else a = m + 1; }
    out[a]++;
  }
  return out;
};
const TAXA = 800, UNKNOWN = [0, 0.1, 0.3, 0.5, 0.7, 0.9];
const gut = columns('twins_counts.tsv').filter((c) => c.reduce((a, b) => a + b, 0) >= 1500).map(scale);
const profiles: Record<string, (n: number) => number[][]> = {
  // each source has its own quarter of the taxa
  distinct: (n) => Array.from({ length: n }, () => scale(Array.from({ length: TAXA }, () => (u() < 0.25 ? Math.exp(1.8 * normal()) : 0)))),
  // all sources have the same taxa; abundances differ by log-normal noise (sd 0.6)
  similar: (n) => { const base = Array.from({ length: TAXA }, () => (u() < 0.4 ? Math.exp(1.8 * normal()) : 0)); return Array.from({ length: n }, () => scale(base.map((b) => b * Math.exp(0.6 * normal())))); },
  // real gut samples of different people (Twins data)
  'real gut': (n) => { const pick = new Set<number>(); while (pick.size < n) pick.add(Math.floor(u() * gut.length)); return [...pick].map((i) => gut[i]); },
};
console.log('\n2. Simulation: 1, 2, 4, 10 and 20 sources, 3 data sets each, 6 sinks per data set with an unknown share of ' + UNKNOWN.join(', '));
console.log('  equal depth = 10,000 reads; unequal = 300 to 60,000 reads, for sources and sinks');
let worstSum = 0, worstOrder = 0, repeat = true;
for (const kind of Object.keys(profiles)) for (const equal of [true, false]) {
  const got: number[] = [], want: number[] = [], byU = UNKNOWN.map(() => [] as number[]);
  const depth = () => (equal ? 10000 : Math.round(300 * 200 ** u()));
  for (const K of [1, 2, 4, 10, 20]) for (let rep = 0; rep < 3; rep++) {
    const p = profiles[kind](K + 1), sources = p.slice(0, K).map((q) => draw(q, depth()));
    const shares = UNKNOWN.map((v) => [...scale(Array.from({ length: K }, () => -Math.log(1 - u()))).map((x) => x * (1 - v)), v]);
    const sinks = shares.map((w) => draw(p[0].map((_, j) => w.reduce((s, v, i) => s + v * p[i][j], 0)), depth()));
    const table = toTable([...sources, ...sinks]), S = sources.map((_, i) => i), Q = sinks.map((_, i) => K + i);
    const res = feast(table, S, Q, { seed: 1 }), back = feast(table, [...S].reverse(), Q);
    repeat &&= JSON.stringify(res) === JSON.stringify(feast(table, S, Q, { seed: 1 }));
    res.forEach((r, i) => {
      got.push(...r); want.push(...shares[i]); byU[i].push(r[K]);
      worstSum = Math.max(worstSum, Math.abs(r.reduce((a, b) => a + b, 0) - 1));
      for (let k = 0; k < K; k++) worstOrder = Math.max(worstOrder, Math.abs(r[k] - back[i][K - 1 - k]));
    });
  }
  console.log(`  ${kind.padEnd(8)} ${equal ? 'equal  ' : 'unequal'} depth: r ${corr(got, want).toFixed(3)}, MAE ${mae(got, want).toFixed(3)}; mean unknown for true ${UNKNOWN.join(' / ')}: ${byU.map((v) => mean(v).toFixed(2)).join(' / ')}`);
}
console.log(`  largest |sum of a row - 1|: ${worstSum.toExponential(1)}; largest change when the sources are reversed: ${worstOrder.toExponential(1)}; same seed, same result: ${repeat ? 'yes' : 'NO'}`);
console.log('  The unknown is a cautious estimate: clearly too low when the unseen source resembles the listed ones.');
