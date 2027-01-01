// The comparison of models as a paragraph for a paper, following the DOME recommendations (Walsh et al. 2021).
import type { Ctx } from '../../../app/context';
import type { Evaluation, ModelId } from '../../../lib/ml/types';
import { rowsName } from '../wording';
import { TUNE_BY } from '../../../lib/ml/params';
import { parametersText } from './choices';
import { modelInfo } from './models';
import { listed, num, range, schemeText, times } from './sentences';
import type { Base, Comparison } from './setup';

const METHOD: Record<ModelId, string> = {
  lasso: 'logistic regression with a LASSO penalty', enet: 'logistic regression with an elastic net penalty', ridge: 'logistic regression with a ridge penalty',
  forest: 'a random forest', svm_linear: 'a support vector machine with a linear kernel', svm_rbf: 'a support vector machine with a radial kernel', boosting: 'gradient boosted trees',
};
export function reportText(ctx: Ctx, base: Base, { setup, check, options, tried }: Comparison, e: Evaluation): string {
  const { a, b } = ctx.contrast, n1 = e.y.filter(Boolean).length, ok = e.runs.filter((r) => !r.error), scaled = ok.filter((r) => r.calibrated === 'platt');
  const filter = `a maximum of at least ${+(100 * e.prep.minMax).toFixed(4)}%${e.prep.minPrevalence ? ` and a prevalence of at least ${+(100 * e.prep.minPrevalence).toFixed(4)}%` : ''}${e.prep.top ? `, and of these the ${e.prep.top} with the smallest Wilcoxon p-values,` : ''}`;
  return [
    `We predicted ${b} (n = ${n1}) against ${a} (n = ${e.y.length - n1}) from the relative abundances of ${e.taxa} ${rowsName(ctx.ds, base.proc)} with ${listed(ok.map((r) => METHOD[r.id]))}.`,
    `All models used the same samples and were tested by ${schemeText(e.plan, e.plan.scheme === 'study' ? check.study : base.block)}, with the same training and test samples (seed ${setup.seed})${base.block ? `; samples with the same ${base.block} stayed together` : ''}.`,
    `In every training set, taxa with ${filter} were kept, and abundances were ${e.prep.norm === 'log.std' ? 'log10-transformed (pseudocount 1e-5)' : 'CLR-transformed'} and standardised for all models except those made of trees. Where a model has several settings, they were compared by the ${TUNE_BY[setup.tuneBy]} in ${setup.innerFolds} inner folds of the training set, and of equal ones the simpler was taken.`,
    `Parameters of the models: ${parametersText(ok.map((r) => r.id), options.params)}.`,
    setup.classWeight === 'balanced' ? 'Both groups had the same total weight in training.' : '',
    scaled.length ? `The scores of ${listed(scaled.map((r) => modelInfo(r.id)!.name))} were turned into probabilities by Platt scaling on scores of left-out training samples.` : '',
    `A sample was called ${b} ${setup.threshold === 'balanced' ? 'at the cut with the best balanced accuracy on the inner folds' : `from a probability of ${setup.threshold === 'half' ? 0.5 : `${setup.cut}, fixed beforehand`}`}. No test sample took part in any of these steps.`,
    `The AUROC was ${listed(ok.map((r) => `${num(e.metrics[r.id].auroc.value)} (95% interval ${range(e.metrics[r.id].auroc.ci)}) for ${modelInfo(r.id)!.name}`))}${e.plan.repeats.length > 1 ? `, as means over ${times(e.plan.repeats.length, 'repeat')}` : ''}.`,
    `Intervals are percentiles of ${setup.draws.toLocaleString('en')} bootstrap draws of ${base.block ? 'subjects' : 'samples'} within the groups; they take the fitted models as given.`,
    tried > 1 ? `${tried} different choices of settings were evaluated on these samples; this is one of them, so its result may be too favourable.` : '',
    `Calculated with MADAME ${__APP_VERSION__} (${__REVISION__}).`,
  ].filter(Boolean).join(' ');
}
