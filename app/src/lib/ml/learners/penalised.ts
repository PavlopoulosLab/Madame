// Penalised logistic regression as a learner: the solver of ml.ts (see logistic.ts) and its path of 30 penalties. With the same
// training samples and inner folds it gives the predictions of trainModel: the penalty is tuned by its place on the path in the same way.
import { enetPath, lambdaPath, predictProb, type ENFit } from '../../methods/ml';
import { combine, demandParams, ENET_ALPHA, PARAMS, PENALTIES, searchText, valuesOf } from '../params';
import { classWeights, fitScaler, prevalent, tune } from '../prep';
import type { Learner, ModelId } from '../types';
import { logistic } from './logistic';

/** The path of ml.ts. With balanced weights every correlation with the outcome, and so the largest useful penalty, grows by n²/(4·n₁·n₀). */
function penalties(X: Float64Array[], y: number[], alpha: number, count: number, classWeight: 'none' | 'balanced', ratio?: number): number[] {
  const n1 = y.reduce((a, b) => a + b, 0), grow = classWeight === 'balanced' ? y.length ** 2 / (4 * n1 * (y.length - n1)) : 1;
  return lambdaPath(X, y, alpha, count, ratio).map((l) => l * grow);
}

const penalised = (id: ModelId, name: string, mix: number): Learner => ({
  id, name, sparse: mix > 0, params: PARAMS[id], search: (params) => searchText(id, params),
  fit(rows, y, taxa, { inner, prep, classWeight, params, tuneBy }) {
    demandParams(id, params);
    const count = params?.penalties?.[0] ?? PENALTIES, scaler = fitScaler(rows, y, taxa, prep), X = scaler.apply(rows);
    const weights = (labels: number[]) => (classWeight === 'balanced' ? classWeights(labels, classWeight) : undefined);
    // from simple to complex: few taxa before many, strong penalties before weak ones
    const alphas = valuesOf(params, 'alpha', [mix]).reverse(), asked = params?.lambda && valuesOf(params, 'lambda', []).reverse();
    const auto = alphas.map((alpha) => penalties(X, y, alpha, count, classWeight)), ratio = auto[0][count - 1] / auto[0][0];
    /** The fits at the penalties asked for. They start from the automatic path, as glmnet advises, so a value of that path gives its model again. */
    const at = (Z: Float64Array[], labels: number[], alpha: number, lambdas: number[], path: number[]): ENFit[] => {
      const w = weights(labels), solve = logistic(Z, labels, alpha, w);
      let fit = enetPath(path.filter((l) => l > lambdas[0]), solve, Z, labels, w).pop();
      return lambdas.map((l) => (fit = solve(l, fit)));
    };
    const settings = combine([alphas.map((_, a) => a), (asked ?? auto[0]).map((_, k) => k)]);
    const among = prevalent(rows, taxa, prep), { best, innerScore } = tune(rows.length, y, inner, settings.length, (f) => {
      const training = f.train.map((i) => rows[i]), labels = f.train.map((i) => y[i]), s = fitScaler(training, labels, taxa, prep, among);
      const Xi = s.apply(training), Xt = s.apply(f.test.map((i) => rows[i])), w = weights(labels);
      return alphas.flatMap((alpha) => {
        const path = penalties(Xi, labels, alpha, count, classWeight, ratio), fits = asked ? at(Xi, labels, alpha, asked, path) : enetPath(path, logistic(Xi, labels, alpha, w), Xi, labels, w);
        const scores = fits.map((fit) => Xt.map((x) => predictProb(fit, x)));
        return (asked ?? path).map((_, k) => scores[Math.min(k, scores.length - 1)]);
      });
    }, tuneBy);
    const [a, k] = settings[best], alpha = alphas[a], w = weights(y);
    const fits = asked ? at(X, y, alpha, [asked[k]], auto[a]) : enetPath(auto[a].slice(0, k + 1), logistic(X, y, alpha, w), X, y, w), fit = fits[fits.length - 1];
    return {
      score: (x) => scaler.apply(x).map((r) => predictProb(fit, r)), scale: 'probability', innerScore,
      columns: scaler.columns, weights: Array.from(fit.beta), tuned: { lambda: asked ? asked[k] : auto[a][fits.length - 1], alpha }, tried: settings.length,
      searched: { ...(asked?.length === 1 ? {} : { lambda: asked ?? auto[a] }), ...(alphas.length > 1 ? { alpha: alphas } : {}) },
    };
  },
});

export const lasso = penalised('lasso', 'LASSO', 1);
export const enet = penalised('enet', 'Elastic net', ENET_ALPHA);
export const ridge = penalised('ridge', 'Ridge', 0);
