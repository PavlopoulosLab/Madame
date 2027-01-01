// A comparison of models repeated with the usual packages: R (glmnet, randomForest, e1071, pROC) or Python (scikit-learn). The scripts
// read the same table and the same training, inner and test samples from files, so what is left to differ are the programs themselves.
// No page code in here, so the tests can run them.
import { METRIC_NAME, METRICS } from '../ml/metrics';
import { DEFAULT_OPTIONS, type EvaluateOptions } from '../ml/evaluate';
import { BOOST, DEPTHS, ENET_ALPHA, LINEAR_C, PENALTIES, RADIAL_C, RADIAL_GAMMA, searchText, stopsOf, TREES, TUNE_BY, valuesOf } from '../ml/params';
import type { Design, Evaluation, ModelId } from '../ml/types';
import { SHEET_MARK, toTsv } from './export';

export const ML_FILES = { table: 'madame_ml_table.tsv', samples: 'madame_ml_samples.tsv', splits: 'madame_ml_splits.tsv', results: 'madame_ml_results.tsv' };

/** What the scripts read. Each row of the splits is one sample in one training set: "test", or the number of its inner fold. */
export function mlScriptTables(design: Design, e: Evaluation, groups: [string, string]) {
  return {
    [ML_FILES.table]: toTsv(['feature', ...e.samples], design.names.map((f, j) => [f, ...design.rows.map((r) => r[j])])),
    [ML_FILES.samples]: toTsv(['sample', 'group', 'y'], e.samples.map((s, i) => [s, groups[e.y[i]], e.y[i]])),
    [ML_FILES.splits]: toTsv(['repeat', 'split', 'sample', 'role'], e.plan.repeats.flatMap((splits, r) => splits.flatMap((s, k) => [
      ...s.test.map((i) => [r + 1, k + 1, e.samples[i], 'test']), ...s.inner.flatMap((f, q) => f.test.map((i) => [r + 1, k + 1, e.samples[s.train[i]], `inner${q + 1}`])),
    ]))),
    [ML_FILES.results]: toTsv(['model', 'measure', 'madame'], e.runs.filter((r) => !r.error).flatMap((r) => METRICS.map((m) => [r.id, METRIC_NAME[m], e.metrics[r.id][m].value]))),
  };
}

const MARK = JSON.stringify(SHEET_MARK.source);
const SAME = (what: string) => `# The samples of every training set, inner fold and test set are the ones that MADAME used. The programs are not: they
# draw other random numbers (forest, boosting), stop at another precision, or break ties in another way.
# Expect results that are CLOSE to those of MADAME, not identical. The last table shows both side by side.
# Research and exploratory use. Not a validated clinical diagnostic system.
# Needs: ${what}
`;
export interface ScriptChoice { models: ModelId[]; options: Pick<EvaluateOptions, 'prep' | 'classWeight' | 'threshold'> & Partial<Pick<EvaluateOptions, 'params' | 'calibration' | 'tuneBy'>>; seed: number }

export function mlScripts({ models, options, seed }: ScriptChoice): { R: string; Python: string } {
  const { prep, classWeight, threshold, calibration, tuneBy, params } = { ...DEFAULT_OPTIONS, ...options };
  const list = (v: readonly (string | number)[]) => v.map((x) => JSON.stringify(x)).join(', '), balanced = classWeight === 'balanced', inR = models.filter((m) => m !== 'boosting');
  const PACKAGE: Partial<Record<ModelId, string>> = { lasso: 'glmnet', enet: 'glmnet', ridge: 'glmnet', forest: 'randomForest', svm_linear: 'e1071', svm_rbf: 'e1071' }, need = ['pROC', ...new Set(inR.map((m) => PACKAGE[m]!))];
  // the values that the learners compare, in their order: from the simplest setting to the most complex
  const down = (v: number[]) => [...v].reverse(), grid = (id: ModelId, p: string, auto: number[]) => valuesOf(params?.[id], p, auto), count = (id: ModelId) => params?.[id]?.penalties?.[0] ?? PENALTIES, gamma = params?.svm_rbf?.gamma;
  const own = models.map((m) => `#   ${m}: ${searchText(m, params?.[m])}`).join('\n'), cut = threshold === 'half' ? 0.5 : threshold, scaled = (calibration === 'platt' ? [...models] : models.filter((m) => m.startsWith('svm') || (calibration === 'auto' && (balanced || m === 'forest'))));
  const penalty = (id: 'lasso' | 'enet' | 'ridge') => ({ alphas: id === 'enet' ? down(grid(id, 'alpha', [ENET_ALPHA])) : [id === 'lasso' ? 1 : 0], lambdas: down(grid(id, 'lambda', [])), count: count(id) });
  const shapes = ['rate', 'minLeaf', 'rowShare', 'columnShare'] as const, R = `# MADAME: compare classifiers on the same samples and splits
${SAME(`R with ${need.join(', ').replace(/, ([^,]+)$/, ' and $1')}. Put the files of the ZIP in the working directory.`)}# Parameters of the models, chosen by the ${TUNE_BY[tuneBy]} of the inner folds where there are several settings:
${own}
library(pROC)
set.seed(${seed})
models <- c(${list(inR)})${models.includes('boosting') ? '  # gradient boosting: see the Python script' : ''}
package <- c(${inR.map((m) => `${m} = "${PACKAGE[m]}"`).join(', ')})
for (p in unique(package)) if (!suppressWarnings(require(p, character.only = TRUE, quietly = TRUE))) {
  message("The package ", p, " is not installed. Left out: ", paste(models[package[models] == p], collapse = ", ")); models <- models[package[models] != p] }
if (!length(models)) stop("There is no model left that R can train.")
min_max <- ${prep.minMax}; min_prevalence <- ${prep.minPrevalence}; top <- ${prep.top}; clr <- ${prep.norm === 'clr.std' ? 'TRUE' : 'FALSE'}
balanced <- ${balanced ? 'TRUE' : 'FALSE'}; best_cut <- ${threshold === 'balanced' ? 'TRUE' : 'FALSE'}; fixed_cut <- ${cut === 'balanced' ? 0.5 : cut}; rescaled <- c(${list(scaled)})

# names that a spreadsheet would run as a formula start with an apostrophe in the files: remove it
plain <- function(x) sub(${MARK}, "", x, perl = TRUE)
read <- function(f) read.delim(f, check.names = FALSE, quote = "", comment.char = "", colClasses = "character", na.strings = character(0))  # a taxon may be called NA
tab <- read("${ML_FILES.table}"); info <- read("${ML_FILES.samples}"); splits <- read("${ML_FILES.splits}")
X <- matrix(as.numeric(unlist(tab[, -1])), ncol(tab) - 1, byrow = TRUE); rownames(X) <- plain(names(tab)[-1]); colnames(X) <- plain(tab[[1]])
y <- as.integer(info$y); names(y) <- plain(info$sample); splits$sample <- plain(splits$sample); X <- X[names(y), , drop = FALSE]

# ---------- fitted on training samples only ----------
screen <- function(x, y) {
  keep <- apply(x, 2, max) >= min_max
  if (top > 0 && sum(keep) > top) {
    p <- apply(x[, keep], 2, function(v) suppressWarnings(wilcox.test(v[y == 0], v[y == 1], exact = FALSE)$p.value)); p[is.na(p)] <- 1
    keep <- colnames(x) %in% names(sort(p))[seq_len(top)]
  }
  which(keep)
}
scaler <- function(x, y) {
  keep <- screen(x, y)
  log_scale <- function(x) { x <- x[, keep, drop = FALSE]; if (clr) { l <- log(x + 1e-5); l - rowMeans(l) } else log10(x + 1e-5) }
  z <- log_scale(x); m <- colMeans(z); s <- apply(z, 2, sd); q <- sort(s)[floor(0.1 * (length(s) - 1)) + 1]; if (q == 0) q <- 1e-6
  function(new) sweep(sweep(log_scale(new), 2, m), 2, s + q, "/")
}
class_weight <- function(y) if (balanced) ifelse(y == 1, length(y) / (2 * sum(y)), length(y) / (2 * sum(1 - y))) else rep(1, length(y))
auroc <- function(s, y) as.numeric(auc(roc(y, s, levels = c(0, 1), direction = "<", quiet = TRUE)))
average_precision <- function(s, y) { at <- sort(unique(s), decreasing = TRUE); hit <- sapply(at, function(v) sum(y[s >= v])); all <- sapply(at, function(v) sum(s >= v)); sum(diff(c(0, hit)) / sum(y) * hit / all) }
tune_by <- ${tuneBy === 'ap' ? 'average_precision' : 'auroc'}
platt <- function(s, y) {  # Platt scaling with the targets of Lin et al. (2007)
  ok <- is.finite(s); n1 <- sum(y[ok]); n0 <- sum(1 - y[ok]); target <- ifelse(y[ok] == 1, (n1 + 1) / (n1 + 2), 1 / (n0 + 2))
  fit <- suppressWarnings(glm(target ~ v, family = quasibinomial, data = data.frame(v = s[ok])))
  if (is.na(coef(fit)[2]) || coef(fit)[2] * sd(s[ok]) <= 1e-6) return(function(new) plogis(qlogis(mean(target)) + 1e-6 * (new - mean(s[ok])) / sd(s[ok])))  # never turn the order round
  function(new) as.numeric(predict(fit, data.frame(v = new), type = "response"))
}

# each returns a matrix with the scores of new samples (rows) for every setting (columns), from the simplest to the most complex
two <- function(z) if (ncol(z) > 1) z else cbind(z, 0)  # glmnet does not take a single column
penalised <- function(alphas, lambda, count) {
  path <- function(z, y, ratio, alpha) { l <- max(abs(crossprod(z, class_weight(y) * (y - weighted.mean(y, class_weight(y)))))) / length(y) / max(alpha, 1e-3); l * ratio^(seq(0, 1, length.out = count)) }
  function(x, y, new, n_all) { f <- scaler(x, y); z <- two(f(x))
    do.call(cbind, lapply(alphas, function(alpha) { auto <- path(z, y, if (n_all[1] > n_all[2]) 1e-4 else 1e-2, alpha); l <- if (is.null(lambda)) auto else lambda
      # the fit starts from the automatic path, and a penalty beyond the end of the path gets the last model
      fit <- glmnet(z, y, family = "binomial", alpha = alpha, lambda = sort(unique(c(auto[auto > max(l)], l)), decreasing = TRUE), standardize = FALSE, weights = class_weight(y), thresh = 1e-9, maxit = 1e6)
      if (is.null(lambda)) l <- pmax(l, fit$lambda[max(min(5, count), match(TRUE, fit$dev.ratio > 0.999, nomatch = length(fit$lambda)))])
      predict(fit, two(f(new)), s = l, type = "response") })) }
}
machine <- function(kernel) function(x, y, new, n_all) { f <- scaler(x, y); z <- f(x); g <- 1 / (ncol(z) * mean((z - mean(z))^2))
  grid <- if (kernel == "linear") expand.grid(gamma = 1, cost = c(${list(grid('svm_linear', 'C', LINEAR_C))})) else expand.grid(gamma = ${gamma ? '' : 'g * '}c(${list(gamma ? grid('svm_rbf', 'gamma', []) : grid('svm_rbf', 'gammaScale', RADIAL_GAMMA))}), cost = c(${list(grid('svm_rbf', 'C', RADIAL_C))}))
  w <- if (balanced) c("0" = length(y) / (2 * sum(1 - y)), "1" = length(y) / (2 * sum(y))) else NULL
  matrix(sapply(seq_len(nrow(grid)), function(k) { m <- svm(z, factor(y, 0:1), scale = FALSE, kernel = kernel, cost = grid$cost[k], gamma = grid$gamma[k], class.weights = w)
    d <- attr(predict(m, f(new), decision.values = TRUE), "decision.values"); as.numeric(d) * ifelse(colnames(d) == "1/0", 1, -1) }), nrow(new)) }
grow <- function(x, y, set, k = screen(x, y)) { n <- table(y)
  list(k = k, rf = randomForest(x[, k, drop = FALSE], factor(y, 0:1), ntree = set$trees, mtry = if (set$mtry) min(set$mtry, length(k)) else floor(sqrt(length(k))), nodesize = set$leaf, sampsize = if (balanced) rep(min(n), 2) else nrow(x))) }
forests <- expand.grid(trees = c(${list(grid('forest', 'trees', [TREES]))}), mtry = c(${list(grid('forest', 'mtry', [0]))}), leaf = c(${list(down(grid('forest', 'minLeaf', [1])))}))  # mtry 0: the square root of the number of taxa
forest <- function(x, y, new, n_all) matrix(sapply(seq_len(nrow(forests)), function(i) { g <- grow(x, y, forests[i, ]); predict(g$rf, new[, g$k, drop = FALSE], type = "vote")[, "1"] }), nrow(new))
scores <- list(${(['lasso', 'enet', 'ridge'] as const).map((id) => { const p = penalty(id); return `${id} = penalised(c(${list(p.alphas)}), ${p.lambdas.length ? `c(${list(p.lambdas)})` : 'NULL'}, ${p.count})`; }).join(', ')},
  svm_linear = machine("linear"), svm_rbf = machine("radial"), forest = forest)

# scores of the test samples and, for the calibration, of the training samples while they were left out
fit_split <- function(id, train, test, fold) {
  common <- colSums(X[train, , drop = FALSE] > 0) / length(train) >= min_prevalence  # once per training set, as in MADAME
  x <- X[train, common, drop = FALSE]; yt <- y[train]; new <- X[test, common, drop = FALSE]
  size <- c(nrow(x), length(screen(x, yt))); inner <- NULL; mean_auc <- 0; folds <- sort(unique(fold))
  if (id != "forest" || nrow(forests) > 1) for (f in folds) { s <- scores[[id]](x[fold != f, , drop = FALSE], yt[fold != f], x[fold == f, , drop = FALSE], size)
    if (is.null(inner)) inner <- matrix(NA, nrow(x), ncol(s)); inner[fold == f, ] <- s; mean_auc <- mean_auc + apply(s, 2, tune_by, yt[fold == f]) / length(folds) }
  best <- which(mean_auc >= max(mean_auc) - 1e-12)[1]
  if (id == "forest") { g <- grow(x, yt, forests[best, ]); return(list(test = predict(g$rf, new[, g$k, drop = FALSE], type = "vote")[, "1"], inner = g$rf$votes[, "1"])) }  # votes of left-out trees
  list(test = scores[[id]](x, yt, new, size)[, best], inner = inner[, best])
}
cut_of <- function(p, y) { ok <- is.finite(p); p <- p[ok]; y <- y[ok]; v <- sort(unique(p)); cuts <- c(0.5, (head(v, -1) + tail(v, -1)) / 2)
  b <- sapply(cuts, function(c) mean(p[y == 1] >= c) + mean(p[y == 0] < c)); best <- cuts[b >= max(b) - 1e-12]; best[which.min(abs(best - 0.5))] }

measures <- function(p, call, y) {
  n <- function(x) as.numeric(sum(x))  # whole numbers of R overflow in the products below, from about 400 samples
  tp <- n(call & y == 1); fn <- n(!call & y == 1); tn <- n(!call & y == 0); fp <- n(call & y == 0); se <- tp / (tp + fn); sp <- tn / (tn + fp)
  c("AUROC" = auroc(p, y), "Average precision" = average_precision(p, y), "Sensitivity" = se, "Specificity" = sp, "Accuracy" = mean(call == (y == 1)), "Balanced accuracy" = (se + sp) / 2,
    "Precision" = tp / (tp + fp), "F1 score" = 2 * tp / (2 * tp + fp + fn), "Matthews correlation" = (tp * tn - fp * fn) / sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn)), "Brier score" = mean((p - y)^2))
}

# ---------- every model on every split ----------
results <- do.call(rbind, lapply(models, function(id) {
  per_repeat <- sapply(unique(splits$\`repeat\`), function(r) { p <- call <- setNames(rep(NA, length(y)), names(y))
    for (k in unique(splits$split[splits$\`repeat\` == r])) { now <- splits[splits$\`repeat\` == r & splits$split == k, ]; test <- now$sample[now$role == "test"]; rest <- now[now$role != "test", ]
      rest <- rest[order(match(rest$sample, names(y))), ]; s <- fit_split(id, rest$sample, test, rest$role); yt <- y[rest$sample]
      if (id %in% rescaled) { f <- platt(s$inner, yt); s$test <- f(s$test); i <- s$inner; i[is.finite(i)] <- f(i[is.finite(i)]); s$inner <- i }
      p[test] <- s$test; call[test] <- s$test >= (if (best_cut) cut_of(s$inner, yt) else fixed_cut) - 1e-12 }
    measures(p, call, y) })
  data.frame(model = id, measure = rownames(per_repeat), this_script = rowMeans(per_repeat))
}))
madame <- read("${ML_FILES.results}"); madame$madame <- suppressWarnings(as.numeric(madame$madame))
out <- merge(results, madame, sort = FALSE); out$difference <- out$this_script - out$madame
print(out, digits = 3, row.names = FALSE)
write.table(out, "models_in_R.tsv", sep = "\\t", quote = FALSE, row.names = FALSE)
`;

  const Python = `# MADAME: compare classifiers on the same samples and splits
${SAME('Python with numpy, pandas, scipy and scikit-learn (tested with version 1.9). Put the files of the ZIP in the working directory.')}# Parameters of the models, chosen by the ${TUNE_BY[tuneBy]} of the inner folds where there are several settings:
${own}
import warnings
from itertools import product
import numpy as np
import pandas as pd
import sklearn
from scipy.optimize import minimize
from scipy.stats import mannwhitneyu
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.svm import SVC

warnings.filterwarnings("ignore")
SEED = ${seed}
MODELS = [${list(models)}]
MIN_MAX, MIN_PREVALENCE, TOP, CLR = ${prep.minMax}, ${prep.minPrevalence}, ${prep.top}, ${prep.norm === 'clr.std' ? 'True' : 'False'}
BALANCED, BEST_CUT, FIXED_CUT = ${balanced ? 'True' : 'False'}, ${threshold === 'balanced' ? 'True' : 'False'}, ${cut === 'balanced' ? 0.5 : cut}
RESCALED = [${list(scaled)}]  # scores that Platt scaling turns into probabilities
# before version 1.8, scikit-learn takes no notice of l1_ratio without this word
MIXED = dict(penalty="elasticnet") if tuple(int(v) for v in sklearn.__version__.split(".")[:2]) < (1, 8) else {}
tune_by = ${tuneBy === 'ap' ? 'average_precision_score' : 'roc_auc_score'}

# names that a spreadsheet would run as a formula start with an apostrophe in the files: remove it
def read(file):
    return pd.read_csv(file, sep="\\t", quoting=3, dtype=str, keep_default_na=False).replace(${MARK}, "", regex=True)

samples, splits, table = read("${ML_FILES.samples}"), read("${ML_FILES.splits}"), read("${ML_FILES.table}")
X = table.iloc[:, 1:].astype(float).to_numpy().T  # samples in the order of the samples file
y = samples["y"].astype(int).to_numpy()
place = {s: i for i, s in enumerate(samples["sample"])}

# ---------- fitted on training samples only ----------
def screen(x, y):
    at = np.flatnonzero(x.max(0) >= MIN_MAX)
    if TOP and len(at) > TOP:
        p = np.nan_to_num([mannwhitneyu(x[y == 0, j], x[y == 1, j], method="asymptotic").pvalue for j in at], nan=1)
        at = np.sort(at[np.argsort(p, kind="stable")[:TOP]])
    return at

def scaler(x, y):
    keep = screen(x, y)
    def log_scale(x):
        x = x[:, keep]
        if not CLR:
            return np.log10(x + 1e-5)
        z = np.log(x + 1e-5)
        return z - z.mean(1, keepdims=True)
    z = log_scale(x)
    m, s = z.mean(0), z.std(0, ddof=1)
    s = s + (np.sort(s)[int(0.1 * (len(s) - 1))] or 1e-6)
    return lambda new: (log_scale(new) - m) / s

def class_weight(y):
    return np.where(y == 1, len(y) / (2 * y.sum()), len(y) / (2 * (1 - y).sum())) if BALANCED else np.ones(len(y))

def platt(s, y):  # Platt scaling with the targets of Lin et al. (2007)
    ok = np.isfinite(s)
    s, y = s[ok], y[ok]
    n1, n0 = y.sum(), (1 - y).sum()
    t, m, d = np.where(y == 1, (n1 + 1) / (n1 + 2), 1 / (n0 + 2)), s.mean(), s.std() or 1
    loss = lambda v: np.sum(np.logaddexp(0, v[0] * (s - m) / d + v[1]) - t * (v[0] * (s - m) / d + v[1]))
    a, b = minimize(loss, [0, np.log((n1 + 1) / (n0 + 1))], method="BFGS").x
    if a <= 1e-6:  # never turn the order round
        a, b = 1e-6, np.log(t.mean() / (1 - t.mean()))
    return lambda new: 1 / (1 + np.exp(-(a * (new - m) / d + b)))

# each returns the scores of new samples for every setting, from the simplest to the most complex
def penalised(alphas, lambdas, count):
    def scores(x, y, new, size):
        f, w, n = scaler(x, y), class_weight(y), len(y)
        z, zn = f(x), f(new)
        out, empty = [], np.average(y, weights=w)
        empty = -w.sum() * (empty * np.log(empty) + (1 - empty) * np.log(1 - empty))
        for alpha in alphas:
            first = np.abs(z.T @ (w * (y - np.average(y, weights=w)))).max() / n / max(alpha, 1e-3)
            path = lambdas or first * (1e-4 if size[0] > size[1] else 1e-2) ** (np.arange(count) / (count - 1))
            options = dict(solver="lbfgs", l1_ratio=0) if alpha == 0 else dict(MIXED, solver="saga", l1_ratio=alpha, warm_start=True, random_state=SEED)
            model, ended = LogisticRegression(max_iter=3000, tol=1e-4, **options), False
            for k, l in enumerate(path):
                if not ended:
                    model.set_params(C=1 / (n * l)).fit(z, y, sample_weight=w)
                out.append(model.predict_proba(zn)[:, 1])
                # the automatic path ends where the model explains 99.9% of the deviance; the last model stands for the rest
                ended = ended or (not lambdas and k >= 4 and -(w * model.predict_log_proba(z)[np.arange(n), y]).sum() < 0.001 * empty)
        return np.array(out).T
    return scores

def machine(kernel):
    def scores(x, y, new, size):
        f = scaler(x, y)
        z, zn = f(x), f(new)
        gammas = [1.0] if kernel == "linear" else np.array([${list(gamma ? grid('svm_rbf', 'gamma', []) : grid('svm_rbf', 'gammaScale', RADIAL_GAMMA))}])${gamma ? '' : ' / (z.shape[1] * z.var())'}
        costs = [${list(grid('svm_linear', 'C', LINEAR_C))}] if kernel == "linear" else [${list(grid('svm_rbf', 'C', RADIAL_C))}]
        return np.array([SVC(kernel=kernel, C=c, gamma=g, class_weight="balanced" if BALANCED else None).fit(z, y).decision_function(zn) for c in costs for g in gammas]).T
    return scores

def grow(x, y, trees, mtry, leaf):  # mtry 0: the square root of the number of taxa
    return RandomForestClassifier(trees, max_features=min(mtry, x.shape[1]) or "sqrt", min_samples_split=leaf + 1, oob_score=True, random_state=SEED, class_weight="balanced" if BALANCED else None, n_jobs=-1).fit(x, y)

FORESTS = [(trees, mtry, leaf) for leaf, mtry, trees in product([${list(down(grid('forest', 'minLeaf', [1])))}], [${list(grid('forest', 'mtry', [0]))}], [${list(grid('forest', 'trees', [TREES]))}])]
def forest(x, y, new, size):
    keep = screen(x, y)
    return np.array([grow(x[:, keep], y, *setting).predict_proba(new[:, keep])[:, 1] for setting in FORESTS]).T

def boosting(x, y, new, size):  # another boosting program: gains without second derivatives, no L2 penalty
    keep, out, stops = screen(x, y), [], [${list(stopsOf(params?.boosting))}]
    for depth, rate, leaf, rows, columns in product([${list(grid('boosting', 'depth', DEPTHS))}], ${shapes.map((p) => `[${list(p === 'minLeaf' ? down(grid('boosting', p, [BOOST[p]])) : grid('boosting', p, [BOOST[p]]))}]`).join(', ')}):
        model = GradientBoostingClassifier(n_estimators=stops[-1], learning_rate=rate, max_depth=depth, min_samples_leaf=leaf, subsample=rows, max_features=float(columns), random_state=SEED).fit(x[:, keep], y, sample_weight=class_weight(y))
        stages = list(model.staged_predict_proba(new[:, keep]))
        out += [stages[k - 1][:, 1] for k in stops]
    return np.array(out).T

SCORES = dict(${(['lasso', 'enet', 'ridge'] as const).map((id) => { const p = penalty(id); return `${id}=penalised([${list(p.alphas)}], [${list(p.lambdas)}], ${p.count})`; }).join(', ')},
              svm_linear=machine("linear"), svm_rbf=machine("rbf"), forest=forest, boosting=boosting)

# scores of the test samples and, for the calibration, of the training samples while they were left out
def fit_split(name, train, test, fold):
    common = (X[train] > 0).sum(0) / len(train) >= MIN_PREVALENCE  # once per training set, as in MADAME
    x, yt, new = X[np.ix_(train, common)], y[train], X[np.ix_(test, common)]
    size, inner, mean = (len(x), len(screen(x, yt))), None, np.zeros(1)
    for f in np.unique(fold) if name != "forest" or len(FORESTS) > 1 else []:
        s = SCORES[name](x[fold != f], yt[fold != f], x[fold == f], size)
        inner = np.full((len(x), s.shape[1]), np.nan) if inner is None else inner
        inner[fold == f] = s
        mean = mean + np.array([tune_by(yt[fold == f], v) for v in s.T]) / len(np.unique(fold))
    best = np.flatnonzero(mean >= mean.max() - 1e-12)[0]
    if name == "forest":  # the votes of trees that had not seen a sample take the place of inner scores
        keep = screen(x, yt)
        model = grow(x[:, keep], yt, *FORESTS[best])
        return model.predict_proba(new[:, keep])[:, 1], model.oob_decision_function_[:, 1]
    return SCORES[name](x, yt, new, size)[:, best], inner[:, best]

def cut_of(p, y):
    ok = np.isfinite(p)
    p, y = p[ok], y[ok]
    v = np.unique(p)
    cuts = np.r_[0.5, (v[:-1] + v[1:]) / 2]
    b = np.array([(p[y == 1] >= c).mean() + (p[y == 0] < c).mean() for c in cuts])
    best = cuts[b >= b.max() - 1e-12]
    return best[np.argmin(np.abs(best - 0.5))]

def measures(p, call, y):
    tp, fn, tn, fp = [float(np.sum(v)) for v in (call & (y == 1), ~call & (y == 1), ~call & (y == 0), call & (y == 0))]
    se, sp, root = tp / (tp + fn), tn / (tn + fp), np.sqrt((tp + fp) * (tp + fn) * (tn + fp) * (tn + fn))
    return {"AUROC": roc_auc_score(y, p), "Average precision": average_precision_score(y, p), "Sensitivity": se, "Specificity": sp, "Accuracy": (tp + tn) / len(y), "Balanced accuracy": (se + sp) / 2,
            "Precision": tp / (tp + fp) if tp + fp else np.nan, "F1 score": 2 * tp / (2 * tp + fp + fn), "Matthews correlation": (tp * tn - fp * fn) / root if root else np.nan, "Brier score": np.mean((p - y) ** 2)}

# ---------- every model on every split ----------
rows = []
for name in MODELS:
    repeats = []
    for _, one in splits.groupby("repeat", sort=False):
        p, call = np.full(len(y), np.nan), np.zeros(len(y), bool)
        for _, now in one.groupby("split", sort=False):
            at, role = now["sample"].map(place).to_numpy(), now["role"].to_numpy()
            order = np.argsort(at)
            at, role = at[order], role[order]
            test, train = at[role == "test"], at[role != "test"]
            s, inner = fit_split(name, train, test, role[role != "test"])
            if name in RESCALED:
                f = platt(inner, y[train])
                s, inner = f(s), f(inner)
            p[test], call[test] = s, s >= (cut_of(inner, y[train]) if BEST_CUT else FIXED_CUT) - 1e-12
        repeats.append(measures(p, call, y))
    rows += [dict(model=name, measure=k, this_script=np.mean([r[k] for r in repeats])) for k in repeats[0]]
madame = read("${ML_FILES.results}")
madame["madame"] = pd.to_numeric(madame["madame"], errors="coerce")
out = pd.DataFrame(rows).merge(madame, how="left")
out["difference"] = out["this_script"] - out["madame"]
print(out.round(3).to_string(index=False))
out.to_csv("models_in_python.tsv", sep="\\t", index=False)
`;
  return { R, Python };
}
