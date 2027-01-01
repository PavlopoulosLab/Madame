// MADAME db-RDA / RPCA / DMM vs vegan, gemelli and DirichletMultinomial. Source tracking: sources_check.ts.
import { readFileSync } from 'node:fs';
import { dbrda, dbrdaResidualEigen, rpca } from '../../app/src/lib/stats/ordination';
import { dmmFit } from '../../app/src/lib/methods/dmm';
import { protest } from '../../app/src/lib/methods/integration';
const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const readM = (f: string) => { const L = readFileSync(f, 'utf8').trimEnd().split('\n'); return { cols: L[0].split('\t').slice(1), rows: L.slice(1).map((l) => l.split('\t')) }; };
// ---- db-RDA ----
const D = readM('dune_bray.tsv').rows.map((r) => r.slice(1).map(Number));
const X = readM('dune_X.tsv').rows.map((r) => r.slice(1).map(Number));
const r = dbrda(D, X, 999);
const R = ref.dbrda;
const md = (a: number[], b: number[]) => Math.max(...b.map((v, i) => Math.abs(v - (a[i] ?? NaN))));
console.log(`db-RDA (dune ~ A1 + Management): total ${r.total.toFixed(6)} vs ${R.total.toFixed(6)}; constrained ${r.constrained.toFixed(6)} vs ${R.constrained.toFixed(6)}; F ${r.F.toFixed(5)} vs ${R.F.toFixed(5)}; p ${r.p.toFixed(3)} vs ${R.p.toFixed(3)}`);
console.log(`  constrained eigenvalues max |Δ| ${md(r.eigCon, R.eigCon).toExponential(2)}; unconstrained (incl. negative) max |Δ| ${md(dbrdaResidualEigen(D, X), R.eigUnc).toExponential(2)} over ${R.eigUnc.length}`);
// ---- DMM ----
const T = readM('twins_counts.tsv');
const Xs = T.cols.map((_, j) => T.rows.map((row) => Number(row[j + 1]))); // samples × taxa
const ari = (a: number[], b: number[]) => {
  const n = a.length, c2 = (x: number) => (x * (x - 1)) / 2, tab = new Map<string, number>(), ra = new Map<number, number>(), rb = new Map<number, number>();
  a.forEach((x, i) => { tab.set(`${x},${b[i]}`, (tab.get(`${x},${b[i]}`) ?? 0) + 1); ra.set(x, (ra.get(x) ?? 0) + 1); rb.set(b[i], (rb.get(b[i]) ?? 0) + 1); });
  const s = [...tab.values()].reduce((t, v) => t + c2(v), 0), sa = [...ra.values()].reduce((t, v) => t + c2(v), 0), sb = [...rb.values()].reduce((t, v) => t + c2(v), 0);
  const e = (sa * sb) / c2(n); return (s - e) / ((sa + sb) / 2 - e);
};
const t0 = Date.now();
const fits = [1, 2, 3, 4, 5].map((k) => dmmFit(Xs, k, 1));
console.log(`DMM (Twins, ${Xs.length} samples × ${Xs[0].length} taxa, seed 1), K = 1…5 in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
fits.forEach((f, i) => console.log(`  K=${f.k}: Laplace ${f.laplace.toFixed(2)} vs dmn ${ref.dmm.laplace[i].toFixed(2)}; BIC ${f.bic.toFixed(2)} vs ${ref.dmm.bic[i].toFixed(2)}; AIC ${f.aic.toFixed(2)} vs ${ref.dmm.aic[i].toFixed(2)}${ref.dmm['assign' + f.k] ? `; ARI of assignments ${ari(f.assignment, ref.dmm['assign' + f.k]).toFixed(3)}` : ''}`));
console.log(`  best K by Laplace: ${fits.map((f) => f.laplace).indexOf(Math.min(...fits.map((f) => f.laplace))) + 1} vs dmn ${ref.dmm.laplace.indexOf(Math.min(...ref.dmm.laplace)) + 1}`);
// ---- RPCA vs gemelli ----
const G = JSON.parse(readFileSync('gemelli_ref.json', 'utf8'));
const counts = T.rows.map((row) => row.slice(1).map(Number)); // taxa × samples
const rp = rpca(counts, 3);
const maxD = Math.max(...rp.distance.flatMap((r, i) => r.map((v, j) => Math.abs(v - G.dist[i][j]))));
const pr = protest(rp.samples, G.samples, 99);
console.log(`RPCA (Twins, rank 3) vs gemelli 0.0.x: max |Δ distance| ${maxD.toExponential(2)}; Procrustes r of sample scores ${pr.r.toFixed(6)}; proportion explained ${rp.explained.map((v) => v.toFixed(4)).join('/')} vs ${G.prop.map((v: number) => v.toFixed(4)).join('/')}`);
