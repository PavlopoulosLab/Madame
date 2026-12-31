// Does the coordinate-descent solver reach the optimum on real data? Largest violation of the optimality (KKT) conditions
// at each of the 30 penalties, relative to the largest gradient of the empty model. A fit fails above 0.001.
// The last five sets use the unfiltered table (484 species): nearly separable, where full Newton steps overshoot.
// node solver_check.mjs OUTDIR   (from validation/)
import { enetLogistic, lambdaPath, predictProb, trainingFeatures, type ENFit } from '../../app/src/lib/methods/ml';
import { others, panel, unfiltered } from './data';

const { data } = panel('Species'), raw = unfiltered(process.argv[2]);
const sets = [...data.map((d) => ['only ' + d.name, [d]] as const), ...data.map((d, b) => ['without ' + d.name, others(data, b)] as const), ...raw.map((d, b) => ['raw without ' + d.name, others(raw, b)] as const)];
let fits = 0, failed = 0; const t0 = Date.now();
for (const [name, set] of sets) {
  const rel = set.flatMap((d) => d.rel), y = set.flatMap((d) => d.y), n = y.length, cols = trainingFeatures(rel);
  const L = rel.map((r) => cols.map((c) => Math.log10(r[c] + 1e-5)));
  const m = cols.map((_, c) => L.reduce((s, r) => s + r[c], 0) / n), sd = cols.map((_, c) => Math.sqrt(L.reduce((s, r) => s + (r[c] - m[c]) ** 2, 0) / (n - 1)));
  const q = [...sd].sort((a, b) => a - b)[Math.floor(0.1 * (sd.length - 1))];
  const X = L.map((r) => Float64Array.from(r, (v, c) => (v - m[c]) / (sd[c] + q)));
  const line = [1, 0.5, 0].map((alpha) => {
    const lams = lambdaPath(X, y, alpha, 30), top = lams[0] * Math.max(alpha, 1e-3);
    let fit: ENFit | undefined, worst = 0, bad = 0, first = 0;
    lams.forEach((l, k) => {
      fit = enetLogistic(X, y, l, alpha, fit);
      const e = X.map((x, i) => y[i] - predictProb(fit!, x));
      let gap = 0;
      for (let c = 0; c < cols.length; c++) {
        const b = fit.beta[c], g = X.reduce((s, x, i) => s + x[c] * e[i], 0) / n - l * (1 - alpha) * b;
        gap = Math.max(gap, (b ? Math.abs(g - l * alpha * Math.sign(b)) : Math.max(0, Math.abs(g) - l * alpha)) / top);
      }
      fits++; if (!(gap < 1e-3)) { bad++; failed++; first ||= k + 1; }
      worst = Math.max(worst, gap);
    });
    return `alpha ${alpha}: ${bad} of 30 fail${bad ? ` (first at ${first})` : ''}, worst ${worst.toExponential(1)}`;
  });
  console.log(name.padEnd(28), `n ${n}, p ${cols.length};`, line.join('; '));
}
console.log(`${failed} of ${fits} fits fail, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
