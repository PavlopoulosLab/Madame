// The classifiers and the measures of their performance, as the pages name them. No training code in here, so the page stays small.
import type { MetricId, ModelId } from '../../../lib/ml/types';

/** `dash`: in a chart a model is told apart by its line as well as by its colour. `colour`: place in GROUP_COLORS. */
export interface ModelInfo { id: ModelId; name: string; short: string; colour: number; dash: string; what: string }
export const MODELS: ModelInfo[] = [
  { id: 'lasso', name: 'LASSO', short: 'LASSO', colour: 0, dash: '', what: 'Logistic regression that keeps few taxa: most weights are exactly zero.' },
  { id: 'enet', name: 'Elastic net', short: 'Elastic net', colour: 1, dash: '7 3', what: 'Between LASSO and ridge: keeps taxa that go together.' },
  { id: 'ridge', name: 'Ridge', short: 'Ridge', colour: 2, dash: '2 3', what: 'Logistic regression that keeps every taxon with a small weight. It selects nothing.' },
  { id: 'forest', name: 'Random forest', short: 'Forest', colour: 3, dash: '10 3 2 3', what: 'The vote of many decision trees. Finds thresholds and combinations.' },
  { id: 'svm_linear', name: 'Linear SVM', short: 'Linear SVM', colour: 4, dash: '4 2', what: 'Support vector machine: the widest straight border between the groups.' },
  { id: 'svm_rbf', name: 'RBF SVM', short: 'RBF SVM', colour: 5, dash: '12 4', what: 'Support vector machine with a curved border.' },
  { id: 'boosting', name: 'Gradient boosting', short: 'Boosting', colour: 10, dash: '1 3', what: 'Small trees added one after another, each correcting the ones before.' },
];
export const modelInfo = (id: string) => MODELS.find((m) => m.id === id);

export interface Metric {
  id: MetricId; label: string; what: string; /** a smaller value is better */ less?: true;
  /** the value of a prediction without information; p: share of the compared group */ chance?: (p: number) => number; chanceText?: string;
}
export const METRICS: Metric[] = [
  { id: 'auroc', label: 'AUROC', what: 'How often a sample of the compared group gets a higher probability than one of the reference. 0.5 is guessing.', chance: () => 0.5, chanceText: 'guessing' },
  { id: 'ap', label: 'Average precision', what: 'The area under the precision and recall curve. Guessing gives the share of the compared group.', chance: (p) => p, chanceText: 'guessing (the share of the compared group)' },
  { id: 'balanced', label: 'Balanced accuracy', what: 'The mean of sensitivity and specificity, so a large group counts no more than a small one.', chance: () => 0.5, chanceText: 'guessing' },
  { id: 'sensitivity', label: 'Sensitivity', what: 'Share of the compared group that is recognised.' },
  { id: 'specificity', label: 'Specificity', what: 'Share of the reference group that is recognised.' },
  { id: 'accuracy', label: 'Accuracy', what: 'Share of all samples in the right group. Depends on how large the groups are.', chance: (p) => Math.max(p, 1 - p), chanceText: 'always naming the larger group' },
  { id: 'precision', label: 'Precision', what: 'Share of the samples called positive that are.', chance: (p) => p, chanceText: 'guessing (the share of the compared group)' },
  { id: 'f1', label: 'F1 score', what: 'The harmonic mean of precision and sensitivity.' },
  { id: 'mcc', label: 'Matthews correlation', what: 'Correlation of true and predicted groups, from -1 to 1. 0 is guessing.', chance: () => 0, chanceText: 'guessing' },
  { id: 'brier', label: 'Brier score', what: 'Mean squared error of the probabilities. Lower is better.', less: true, chance: (p) => p * (1 - p), chanceText: 'always naming the overall share' },
];
export const metricInfo = (id: MetricId) => METRICS.find((m) => m.id === id)!;
/** models whose weights can be exactly zero, so that "selected" says something */
export const LEARNS_FEW: ModelId[] = ['lasso', 'enet'];
