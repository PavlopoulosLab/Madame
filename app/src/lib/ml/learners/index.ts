// The seven classifiers, from simple to complex.
import type { Learner, ModelId } from '../types';
import { boosting } from './boosting';
import { forest } from './forest';
import { enet, lasso, ridge } from './penalised';
import { svmLinear, svmRadial } from './svm';

export const LEARNERS: Record<ModelId, Learner> = { lasso, enet, ridge, forest, svm_linear: svmLinear, svm_rbf: svmRadial, boosting };
