// Which classifiers the figures of a page show. The name under which a figure is saved does not say it, and its references depend on it.
import type { ModelRun } from '../ml/types';
import type { RefKey } from '../references';

const LINEAR: RefKey[] = ['glmnet'], SVM: RefKey[] = ['svm', 'smo'];
/** boosting: 'xgboost' is the paper with the formula of the gain that the trees use, not the program */
const PAPERS: Record<ModelRun['id'], RefKey[]> = { lasso: LINEAR, enet: LINEAR, ridge: LINEAR, forest: ['breiman'], svm_linear: SVM, svm_rbf: SVM, boosting: ['boosting', 'boostingsub', 'xgboost'] };
const ALL: RefKey[] = ['glmnet', 'breiman', 'svm', 'smo', 'platt', 'boosting', 'boostingsub', 'xgboost'];

type Page = 'compare' | 'sources' | 'cross';
const shown = new Map<Page, Set<RefKey>>();
export const noteModels = (page: Page, runs: Pick<ModelRun, 'id' | 'calibrated'>[]) => { shown.set(page, new Set(runs.flatMap((r) => [...PAPERS[r.id], ...(r.calibrated === 'platt' ? ['platt' as const] : [])]))); };
/** The methods of the models in a figure, or of all models while nothing is known about it. */
export const modelRefs = (figure: string): RefKey[] => { const own = shown.get(/^ml_(sources|cross)/.exec(figure)?.[1] as Page ?? 'compare'); return own ? ALL.filter((k) => own.has(k)) : ALL; };
