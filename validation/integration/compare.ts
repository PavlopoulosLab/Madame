// MADAME multi-omics statistics vs R (cor.test, vegan::mantel, vegan::protest, mixOmics::spls) on nutrimouse.
import { readFileSync } from 'node:fs';
import { corTest, euclideanSamples, mantel, protest, scaleColumns, spls } from '../../app/src/lib/methods/integration';
const ref = JSON.parse(readFileSync('reference.json', 'utf8'));
const read = (f: string) => readFileSync(f, 'utf8').trim().split('\n').slice(1).map((l) => l.split('\t').slice(1).map(Number)); // samples × vars
const X = read('gene.tsv'), Y = read('lipid.tsv');
const col = (M: number[][], c: number) => M.map((r) => r[c]);
for (const m of ['spearman', 'pearson'] as const) {
  let dr = 0, dp = 0, rel = 0;
  for (const [i, k, r, p] of ref[m]) { const c = corTest(col(X, i), col(Y, k), m); dr = Math.max(dr, Math.abs(c.r - r)); dp = Math.max(dp, Math.abs(c.p - p)); rel = Math.max(rel, Math.abs(c.p - p) / Math.max(p, 1e-300)); }
  console.log(`${m.padEnd(8)} cor.test, ${ref[m].length} pairs: max |Δr| ${dr.toExponential(2)}, max |Δp| ${dp.toExponential(2)}, max relative Δp ${rel.toExponential(2)}`);
}
// samples × vars → vars × samples for euclideanSamples
const t = (M: number[][]) => M[0].map((_, c) => M.map((r) => r[c]));
const D1 = euclideanSamples(t(scaleColumns(X))), D2 = euclideanSamples(t(scaleColumns(Y)));
const mp = mantel(D1, D2, 'pearson'), ms = mantel(D1, D2, 'spearman');
console.log(`Mantel Pearson  r ${mp.r.toFixed(6)} vs vegan ${ref.mantel_pearson[0].toFixed(6)}; p ${mp.p.toFixed(3)} vs ${ref.mantel_pearson[1].toFixed(3)} (permutation)`);
console.log(`Mantel Spearman r ${ms.r.toFixed(6)} vs vegan ${ref.mantel_spearman[0].toFixed(6)}; p ${ms.p.toFixed(3)} vs ${ref.mantel_spearman[1].toFixed(3)}`);
const pr = protest(ref.PX, ref.PY);
console.log(`PROTEST r ${pr.r.toFixed(6)} vs vegan ${ref.protest[0].toFixed(6)}; m12² ${pr.ss.toFixed(6)} vs ${ref.protest[1].toFixed(6)}; p ${pr.p.toFixed(3)} vs ${ref.protest[2].toFixed(3)}`);
const s = spls(X, Y, 2, [25, 25], [5, 5]);
const cmp = (mine: number[][], theirs: number[][], label: string) => {
  // theirs: rows × comps (row-major); mine: comps × rows. Compare up to sign per component.
  for (let h = 0; h < mine.length; h++) {
    const a = mine[h], b = theirs.map((r) => r[h]);
    const sgn = Math.sign(a.reduce((s2, v, i) => s2 + v * b[i], 0)) || 1;
    console.log(`  spls ${label} comp ${h + 1}: max |Δ| ${Math.max(...a.map((v, i) => Math.abs(sgn * v - b[i]))).toExponential(2)}; nonzero ${a.filter((v) => v !== 0).length} vs ${b.filter((v) => v !== 0).length}`);
  }
};
cmp(s.loadingsX, ref.spls_lx, 'loadings X'); cmp(s.loadingsY, ref.spls_ly, 'loadings Y'); cmp(s.variatesX, ref.spls_vx, 'variates X'); cmp(s.variatesY, ref.spls_vy, 'variates Y');
console.log('  iterations', s.iterations.join(', '));
