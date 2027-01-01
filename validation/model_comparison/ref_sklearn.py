# The same analysis written with scikit-learn: same samples, outer folds and inner folds, same search; solvers, trees and random draws are those of
# scikit-learn. python -I ref_sklearn.py OUTDIR SCHEME MODEL      (SCHEME kfold|study)
import sys, warnings
import numpy as np, pandas as pd
from scipy.stats import spearmanr
from sklearn.calibration import _SigmoidCalibration
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.svm import SVC
warnings.filterwarnings('ignore')
out, scheme, model = sys.argv[1:]
T = pd.read_csv(f'{out}/table.tsv', sep='\t'); y = T.y.values; X = T.iloc[:, 3:].values
S = pd.read_csv(f'{out}/splits_{scheme}.tsv', sep='\t'); M = pd.read_csv(f'{out}/pred_{scheme}_{model}.tsv', sep='\t')

def scaler(A):  # screen, log10, standardise with the 10% quantile of the spreads added; fitted on A alone
    keep = A.max(0) >= 0.001; L = np.log10(A[:, keep] + 1e-5); mu = L.mean(0); sd = L.std(0, ddof=1); sd = sd + np.sort(sd)[int(0.1 * (len(sd) - 1))]
    return lambda B: (np.log10(B[:, keep] + 1e-5) - mu) / sd
ALPHA = dict(lasso=1, enet=0.5, ridge=0)
def penalties(Z, t, ratio=None):
    a = ALPHA[model]; top = np.max(np.abs(Z.T @ (t - t.mean()))) / len(t) / max(a, 1e-3); ratio = ratio or (1e-4 if Z.shape[0] > Z.shape[1] else 1e-2)
    return top * ratio ** (np.arange(30) / 29), ratio
def linear(lam, n):
    C = 1 / (n * lam)
    return LogisticRegression(C=C, penalty='l2', solver='lbfgs', max_iter=5000) if model == 'ridge' else LogisticRegression(C=C, penalty='elasticnet', l1_ratio=ALPHA[model], solver='saga', max_iter=600, tol=1e-3)
def fits(A, t, B, ratio=None):
    """scores of B for every setting, simple to complex, and how to refit one of them"""
    if model in ALPHA:
        f = scaler(A); Z, W = f(A), f(B); lams, ratio = penalties(Z, t, ratio); res = []; warm = None
        for lam in lams:
            m = linear(lam, len(t)); m.warm_start = True
            if warm is not None: m.coef_, m.intercept_ = warm
            m.fit(Z, t); warm = (m.coef_.copy(), m.intercept_.copy()); res.append(m.predict_proba(W)[:, 1])
        return res
    if model == 'svm_linear':
        f = scaler(A); Z, W = f(A), f(B); return [SVC(C=c, kernel='linear').fit(Z, t).decision_function(W) for c in LINEAR_C]
    if model == 'svm_rbf':
        f = scaler(A); Z, W = f(A), f(B); g = 1 / (Z.shape[1] * Z.var()); return [SVC(C=c, gamma=g * k).fit(Z, t).decision_function(W) for c in (.1, .3, 1, 3, 10, 30) for k in (1 / 16, 1 / 4, 1, 4, 16)]
    keep = A.max(0) >= 0.001
    res = []
    for d in (1, 2, 3):
        m = GradientBoostingClassifier(learning_rate=.1, n_estimators=300, max_depth=d, min_samples_leaf=5, subsample=.8, max_features=.5, random_state=1).fit(A[:, keep], t)
        st = list(m.staged_predict_proba(B[:, keep])); res += [st[k - 1][:, 1] for k in (10, 20, 30, 50, 75, 100, 150, 200, 250, 300)]
    return res
LINEAR_C = [float(f'{10 ** (-4 + k / 2):.3g}') for k in range(9)]
res = []
for (r, k), s in S.groupby(['repeat', 'split']):
    te = s[s.inner < 0].i.values; tr = np.setdiff1d(np.arange(len(y)), te); own = M[M['repeat'] == r].set_index('i')
    if model == 'forest':
        keep = X[tr].max(0) >= 0.001; m = RandomForestClassifier(500, max_features='sqrt', random_state=1).fit(X[tr][:, keep], y[tr])
        score = np.mean([t.predict(X[te][:, keep]) for t in m.estimators_], 0); votes = np.zeros(len(tr)); seen = np.zeros(len(tr))
        for t, bag in zip(m.estimators_, m.estimators_samples_): o = np.setdiff1d(np.arange(len(tr)), bag); votes[o] += t.predict(X[tr][o][:, keep]); seen[o] += 1
        inner = votes / seen
    else:
        ratio = None
        if model in ALPHA: ratio = penalties(scaler(X[tr])(X[tr]), y[tr])[1]
        folds = [f.i.values for q, f in s[s.inner >= 0].groupby('inner')]; auc = 0; sc = []
        for f in folds:
            t = np.setdiff1d(tr, f); p = fits(X[t], y[t], X[f], ratio); sc.append(p); auc = auc + np.array([roc_auc_score(y[f], v) for v in p]) / len(folds)
        best = int(np.argmax(auc > auc.max() - 1e-12)); score = fits(X[tr], y[tr], X[te], ratio)[best]
        inner = np.full(len(y), np.nan)
        for f, p in zip(folds, sc): inner[f] = p[best]
        inner = inner[tr]
    p = _SigmoidCalibration().fit(inner, y[tr]).predict(score) if model in ('forest', 'svm_linear', 'svm_rbf') else score
    a = own.loc[te]
    res.append(dict(repeat=r, split=k, sk=roc_auc_score(y[te], score), madame=roc_auc_score(y[te], a.score), rho=spearmanr(score, a.score)[0], dp=np.mean(np.abs(p - a.prob)), i=te, p=p))
P = {r: np.full(len(y), np.nan) for r in S.repeat.unique()}
for q in res: P[q['repeat']][q['i']] = q['p']
pooled = np.mean([roc_auc_score(y, v) for v in P.values()]); mine = np.mean([roc_auc_score(y, M[M['repeat'] == r].sort_values('i').prob.values) for r in P])
d = np.array([q['madame'] - q['sk'] for q in res])
line = [scheme, model, len(res), np.mean([q['madame'] for q in res]), np.mean([q['sk'] for q in res]), d.mean(), d.std(ddof=1), np.abs(d).max(), np.mean([q['rho'] for q in res]), np.mean([q['dp'] for q in res]), mine, pooled, np.mean([np.mean((v - y) ** 2) for v in P.values()]), np.mean((M.prob.values - y[M.i.values]) ** 2)]
print('\t'.join(str(v) if isinstance(v, (str, int)) else f'{v:.4f}' for v in line)); open(f'{out}/sk_{scheme}_{model}.tsv', 'w').write('\t'.join(map(str, line)) + '\n')
