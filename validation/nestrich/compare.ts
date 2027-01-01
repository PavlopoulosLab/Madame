// MADAME NODF / modularity vs R (vegan, bipartite). Richness: richness_check.ts.
import { readFileSync } from 'node:fs';
import { modules, nodf, nullTest } from '../../app/src/lib/stats/bipartiteNet';
const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
for (const n of ref.nets) {
  const N = nodf(n.M);
  const mod = modules(n.M, 30);
  const t = nullTest(n.M, (A) => nodf(A).nodf, 'curveball', 499, 3);
  console.log(`${n.web.padEnd(20)} ${n.M.length}x${n.M[0].length}  NODF ${N.nodf.toFixed(6)} vs vegan ${n.nodf.toFixed(6)} (rows ${N.rows.toFixed(4)}/${n.nrows.toFixed(4)}, cols ${N.cols.toFixed(4)}/${n.ncols.toFixed(4)});  curveball null mean ${t.nullMean.toFixed(2)} vs ${n.null_mean.toFixed(2)}, p ${t.p.toFixed(3)} vs ${n.null_p.toFixed(3)};  Q ${mod.Q.toFixed(4)} vs bipartite ${n.Q.toFixed(4)} (${mod.n} modules)`);
}
