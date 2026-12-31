/** Two errors of the penalised models that the comparison with glmnet revealed (validation/cross_cohort): Newton steps that
 * diverged on nearly separable data, and inner folds whose penalties covered another range than the final path. */
import assert from 'node:assert/strict';
import { enetLogistic, lambdaPath, makeFolds, predictProb, aucDeLong, trainModel, type ENFit } from '../lib/methods/ml';
import { mulberry32 } from '../lib/stats/stats';

/** correlated, skewed columns; the class follows the first five with little noise */
function table(n: number, p: number, seed: number, noise: number, skew = 0.9) {
  const u = mulberry32(seed), normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  const X = Array.from({ length: n }, () => { const f = normal(); return Float64Array.from({ length: p }, () => Math.expm1(skew * (0.6 * f + normal()))); });
  const s = X.map((r) => r[0] + r[1] + r[2] - r[3] - r[4] + noise * normal()), mid = [...s].sort((a, b) => a - b)[n >> 1];
  const m = X[0].map((_, c) => X.reduce((a, r) => a + r[c], 0) / n), sd = m.map((v, c) => Math.sqrt(X.reduce((a, r) => a + (r[c] - v) ** 2, 0) / (n - 1)));
  return { X: X.map((r) => r.map((v, c) => (v - m[c]) / sd[c])), y: s.map((v) => Number(v > mid)) };
}

// every fit of the path meets the optimality conditions; full Newton steps diverged on tables 6 and 19
for (const seed of [6, 19]) for (const alpha of [1, 0.5]) {
  const { X, y } = table(60, 90, seed, 0.3, 3), lams = lambdaPath(X, y, alpha, 30, 1e-4);
  let fit: ENFit | undefined;
  lams.forEach((l, k) => {
    fit = enetLogistic(X, y, l, alpha, fit);
    const e = X.map((x, i) => y[i] - predictProb(fit!, x));
    X[0].forEach((_, c) => {
      const b = fit!.beta[c], g = X.reduce((a, x, i) => a + x[c] * e[i], 0) / X.length - l * (1 - alpha) * b;
      const gap = b ? Math.abs(g - l * alpha * Math.sign(b)) : Math.abs(g) - l * alpha;
      assert.ok(gap < 1e-3 * lams[0] * alpha, `seed ${seed}, alpha ${alpha}, penalty ${k + 1}, column ${c + 1}: ${gap}`);
    });
  });
}

// the penalty is chosen by its position in the path, so inner folds must span the range of the final path (n > p > n of a fold)
const rel = (seed: number) => {
  const { X, y } = table(66, 60, seed, 3);
  return { y, rows: X.map((r) => { const v = r.map((x) => Math.exp(x)), s = v.reduce((a, b) => a + b, 0); return v.map((x) => x / s); }) };
};
const o = { alpha: 1, folds: 5, repeats: 1, innerFolds: 5, nLambda: 20, norm: 'clr.std' as const, seed: 1 };
/** the same choice written out: centred log-ratios, scaling as in the app, and a range for the inner folds */
function chosen(rows: Float64Array[], y: number[], seed: number, sameRange: boolean) {
  const clr = rows.map((r) => { const v = r.map((x) => Math.log(x + 1e-5)), m = v.reduce((a, b) => a + b, 0) / v.length; return v.map((x) => x - m); });
  const scaler = (R: Float64Array[]) => {
    const m = R[0].map((_, c) => R.reduce((a, r) => a + r[c], 0) / R.length), sd = m.map((v, c) => Math.sqrt(R.reduce((a, r) => a + (r[c] - v) ** 2, 0) / (R.length - 1)));
    const q = [...sd].sort((a, b) => a - b)[Math.floor(0.1 * (sd.length - 1))];
    return (Z: Float64Array[]) => Z.map((r) => r.map((v, c) => (v - m[c]) / (sd[c] + q)));
  };
  const lams = lambdaPath(scaler(clr)(clr), y, o.alpha, o.nLambda), fold = makeFolds(y, o.innerFolds, mulberry32(seed)), score = lams.map(() => 0);
  for (let f = 0; f < o.innerFolds; f++) {
    const tr = clr.filter((_, i) => fold[i] !== f), te = clr.filter((_, i) => fold[i] === f), ytr = y.filter((_, i) => fold[i] !== f), yte = y.filter((_, i) => fold[i] === f);
    const s = scaler(tr), Xi = s(tr), Xt = s(te);
    let fit: ENFit | undefined;
    (sameRange ? lambdaPath(Xi, ytr, o.alpha, o.nLambda, lams[lams.length - 1] / lams[0]) : lambdaPath(Xi, ytr, o.alpha, o.nLambda))
      .forEach((l, k) => { fit = enetLogistic(Xi, ytr, l, o.alpha, fit); score[k] += aucDeLong(Xt.map((x) => predictProb(fit!, x)), yte).auc; });
  }
  return lams[score.reduce((b, v, k) => (v > score[b] + 1e-12 ? k : b), 0)];
}
let differ = 0;
for (let seed = 1; seed <= 12; seed++) {
  const { rows, y } = rel(seed), lambda = trainModel(rows, y, o, mulberry32(seed)).lambda, right = chosen(rows, y, seed, true);
  assert.ok(Math.abs(lambda / right - 1) < 1e-9, `seed ${seed}: ${lambda} instead of ${right}`);
  if (Math.abs(chosen(rows, y, seed, false) / right - 1) > 1e-6) differ++;
}
assert.ok(differ > 0, 'the tables must tell the two ranges apart');

console.log('Penalised models: optimality and an equal penalty range verified.');
