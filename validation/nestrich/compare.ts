// MADAME breakaway / betta / NODF / modularity vs R (breakaway 4.8, vegan, bipartite).
import { readFileSync } from 'node:fs';
import { betta, breakaway } from '../../app/src/lib/stats/richness';
import { modules, nodf, nullTest } from '../../app/src/lib/stats/bipartiteNet';
const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const lines = readFileSync('gp_otu_counts.tsv', 'utf8').trimEnd().split('\n');
const samples = lines[0].split('\t').slice(1);
const M = lines.slice(1).map((l) => l.split('\t').slice(1).map(Number));
const col = (j: number) => M.map((r) => r[j]);
let worstRel = 0, sameModel = 0, worstSe = 0;
const mine = samples.map((s, j) => breakaway(col(j)));
ref.rich.forEach((r: any, j: number) => {
  const m = mine[j];
  const rel = Math.abs(m.estimate - r.estimate) / r.estimate, relSe = Math.abs(m.se - r.error) / r.error;
  worstRel = Math.max(worstRel, rel); worstSe = Math.max(worstSe, relSe);
  const map: Record<string, string> = { 'Negative Binomial': 'WLRM (untransformed)', Poisson: 'Poisson' };
  const rModel = r.model === 'Kemp' ? `Kemp ${String(r.kemp).replace('model_', '').replace('_', '/')}` : map[r.model] ?? r.model;
  if (m.model === rModel || (r.model === 'Negative Binomial' && m.model === 'Chao–Bunge' && false)) sameModel++;
  else console.log(`  ${r.sample}: model ${m.model} vs R ${rModel}; estimate ${m.estimate.toFixed(1)} vs ${r.estimate.toFixed(1)}`);
  if (j < 6) console.log(`  ${r.sample.padEnd(10)} ${m.model.padEnd(12)} ${m.estimate.toFixed(2)} ± ${m.se.toFixed(2)}   R: ${rModel.padEnd(12)} ${r.estimate.toFixed(2)} ± ${r.error.toFixed(2)}`);
});
console.log(`breakaway on ${samples.length} GlobalPatterns samples: same model ${sameModel}/${samples.length}; max relative |Δ| estimate ${worstRel.toExponential(2)}, SE ${worstSe.toExponential(2)}`);
const b = betta(ref.rich.map((r: any) => r.estimate), ref.rich.map((r: any) => r.error), ref.human.map((h: number) => [1, h]));
console.log(`betta: beta ${b.beta.map((v) => v.toFixed(3))} vs R ${ref.betta.beta.map((v: number) => v.toFixed(3))}; se ${b.se.map((v) => v.toFixed(3))} vs ${ref.betta.se.map((v: number) => v.toFixed(3))}; ssq_u ${b.ssqU.toExponential(4)} vs ${ref.betta.ssq_u.toExponential(4)}; global p ${b.globalP.toExponential(3)} vs ${Number(ref.betta.global[1]).toExponential(3)}`);
for (const n of ref.nets) {
  const N = nodf(n.M);
  const mod = modules(n.M, 30);
  const t = nullTest(n.M, (A) => nodf(A).nodf, 'curveball', 499, 3);
  console.log(`${n.web.padEnd(20)} ${n.M.length}x${n.M[0].length}  NODF ${N.nodf.toFixed(6)} vs vegan ${n.nodf.toFixed(6)} (rows ${N.rows.toFixed(4)}/${n.nrows.toFixed(4)}, cols ${N.cols.toFixed(4)}/${n.ncols.toFixed(4)});  curveball null mean ${t.nullMean.toFixed(2)} vs ${n.null_mean.toFixed(2)}, p ${t.p.toFixed(3)} vs ${n.null_p.toFixed(3)};  Q ${mod.Q.toFixed(4)} vs bipartite ${n.Q.toFixed(4)} (${mod.n} modules)`);
}
