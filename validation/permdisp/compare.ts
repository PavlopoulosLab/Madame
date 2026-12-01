// MADAME PERMDISP (lib/stats/permdisp.ts) vs vegan::betadisper(type = "centroid") + anova + permutest.
// Bray–Curtis is recomputed here with MADAME's distanceMatrix from the same counts (relative abundances).
import { readFileSync } from 'node:fs';
import { distanceMatrix } from '../../app/src/lib/stats/diversity';
import { betadisper, permdisp } from '../../app/src/lib/stats/permdisp';
const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const files: Record<string, string> = { dietswap: 'dietswap', ibd_sim: 'ibd_sim', ibd_subtype: 'ibd_sim', smokers: 'smokers' };
const maxAbs = (a: number[], b: number[]) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const rel = (a: number, b: number) => Math.abs(a - b) / Math.max(Math.abs(b), 1e-300);
for (const nm of Object.keys(ref)) {
  const R = ref[nm];
  const L = readFileSync(`../data/${files[nm]}_counts.tsv`, 'utf8').trimEnd().split('\n').map((l) => l.split('\t'));
  const samples = L[0].slice(1);
  const counts = L.slice(1).map((r) => r.slice(1).map(Number));
  const tot = samples.map((_, j) => counts.reduce((s, r) => s + r[j], 0));
  const proc = { samples, rel: counts.map((r) => r.map((v, j) => v / tot[j])), clr: [] } as any;
  const D = distanceMatrix(proc, 'Bray–Curtis');
  const dD = D.reduce((m, r, i) => Math.max(m, maxAbs(r, R.D[i])), 0);
  const t0 = Date.now();
  const res = permdisp(D, R.group, 999, 1, { groups: R.levels, method: 'eigen' });
  const ms = Date.now() - t0;
  const big = permdisp(D, R.group, 99999, 2, { groups: R.levels, method: 'eigen' });
  const dir = betadisper(D, R.group, { groups: R.levels, method: 'direct' });
  const nNeg = res.eig.filter((v) => v < 0).length;
  const se = (p: number, B: number) => Math.sqrt((p * (1 - p)) / B);
  console.log(`== ${nm}: n = ${samples.length}, groups ${R.levels.join('/')} (${res.n.join('/')}); Bray–Curtis max |Δ| vs vegdist ${dD.toExponential(2)}; ${ms} ms`);
  console.log(`  eigenvalues kept ${res.eig.length} vs ${R.eig.length} (negative ${nNeg} vs ${R.n_neg}), max |Δλ| ${maxAbs(res.eig, R.eig).toExponential(2)}; zeroed ${res.zeroed}`);
  console.log(`  distances to centroid max |Δ| eigen ${maxAbs(res.distances, R.distances).toExponential(2)}, direct O(n²) ${maxAbs(dir.distances, R.distances).toExponential(2)}`);
  console.log(`  group mean distances ${res.groupMean.map((v) => v.toFixed(6)).join(', ')} vs ${R.group_distances.map((v: number) => v.toFixed(6)).join(', ')} (max |Δ| ${maxAbs(res.groupMean, R.group_distances).toExponential(2)})`);
  console.log(`  F ${res.F.toFixed(8)} vs ${R.F.toFixed(8)} (rel Δ ${rel(res.F, R.F).toExponential(2)}), df ${res.df1},${res.df2} vs ${R.df1},${R.df2}; parametric p ${res.pParam.toPrecision(8)} vs ${R.p_param.toPrecision(8)} (rel Δ ${rel(res.pParam, R.p_param).toExponential(2)})`);
  console.log(`  permutation p (999) ${res.pPerm.toFixed(4)} vs ${R.p_perm.toFixed(4)}; (99,999) ${big.pPerm.toFixed(5)} vs ${R.p_perm_99999.toFixed(5)} (|Δ| ${Math.abs(big.pPerm - R.p_perm_99999).toFixed(5)}, MC SE of the difference ${(Math.SQRT2 * se(R.p_perm_99999, 1e5)).toFixed(5)})`);
  if (Array.isArray(R.pair_names)) res.pairwise.forEach((p, q) => console.log(`  pair ${p.a}-${p.b}: t ${p.t.toFixed(6)} vs ${R.pair_t[q].toFixed(6)} (${R.pair_names[q]}), p_obs ${p.pParam.toPrecision(6)} vs ${R.pair_p_obs[q].toPrecision(6)}, p_perm ${p.pPerm.toFixed(3)} vs ${R.pair_p_perm[q].toFixed(3)}`));
}
