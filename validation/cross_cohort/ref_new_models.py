"""Section 9 of REPORT.md against scikit-learn. python cross_cohort/ref_new_models.py OUTDIR (from validation/, after new_models.mjs tables)
The metrics of new_metrics.tsv; the support vector machines refitted with libsvm at the same C and gamma; boosting of scikit-learn at the
same depth and number of trees (its trees differ: another split rule, another random generator)."""
import glob
import json
import sys
import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.metrics import average_precision_score, balanced_accuracy_score, brier_score_loss, recall_score, roc_auc_score
from sklearn.svm import SVC

out = sys.argv[1]
names = ["model", "seed", "scheme", "train", "cohort", "features", "repeat", "sample", "y", "score", "p"]
pred = pd.concat([pd.read_csv(f, sep="\t", header=None, names=names) for f in glob.glob(f"{out}/npred_*.tsv")])
mine, gap = pd.read_csv("cross_cohort/new_metrics.tsv", sep="\t").set_index(["model", "cohort"]), {}
for k, d in pred[pred.seed == 1].groupby(["model", "cohort"]):
    c = (d.p >= 0.5).astype(int)
    for name, v in dict(auroc=roc_auc_score(d.y, d.p), ap=average_precision_score(d.y, d.p), sensitivity=recall_score(d.y, c), specificity=recall_score(d.y, c, pos_label=0), balanced=balanced_accuracy_score(d.y, c), brier=brier_score_loss(d.y, d.p)).items():
        gap[name] = max(gap.get(name, 0), abs(v - mine.loc[k, name]))
print("largest difference of a metric to scikit-learn:", ", ".join(f"{k} {v:.1e}" for k, v in gap.items()))

u = pd.read_csv(f"{out}/unfiltered.tsv", sep="\t", index_col=0).T
u = u.div(u.sum(axis=1), axis=0)
fits = pd.concat([pd.read_csv(f, sep="\t", header=None, names=["model", "seed", "cohort", "features", "tuned", "fit", "predict"], quoting=3) for f in glob.glob(f"{out}/nfit_*.tsv")])
fits = fits[fits.model.isin(["svm_linear", "svm_rbf", "boosting"])]
rows, worst = [], {}
for _, f in fits.iterrows():
    d = pred[(pred.model == f.model) & (pred.seed == f.seed)].set_index("sample")
    X, te, s = u.loc[d.index].to_numpy(), (d.cohort == f.cohort).to_numpy(), json.loads(f.tuned)
    keep = (X[~te] > 0).mean(0) >= 0.1
    assert keep.sum() == f.features
    keep &= X[~te].max(0) >= 0.001
    L = np.log10(X[:, keep] + 1e-5)
    sd = L[~te].std(0, ddof=1)
    L = (L - L[~te].mean(0)) / (sd + np.sort(sd)[int(0.1 * (len(sd) - 1))])
    y = d.y.to_numpy()
    if f.model == "boosting":
        ref = GradientBoostingClassifier(learning_rate=s["rate"], n_estimators=s["rounds"], max_depth=s["depth"], min_samples_leaf=s["minLeaf"], subsample=s["rowShare"], max_features=s["columnShare"], random_state=f.seed)
    else:
        ref = SVC(C=s["C"], kernel="linear" if f.model == "svm_linear" else "rbf", gamma=s.get("gamma", "scale"), tol=1e-5)
    score = ref.fit(L[~te], y[~te]).decision_function(L[te])
    if f.model != "boosting":
        worst[f.model] = max(worst.get(f.model, 0), np.abs(score - d.score[te].to_numpy()).max())
    rows.append((f.model, f.cohort, f.seed, roc_auc_score(y[te], d.score[te]), roc_auc_score(y[te], score)))
print("largest difference of a decision value to libsvm:", ", ".join(f"{k} {v:.1e}" for k, v in worst.items()))
r = pd.DataFrame(rows, columns=["model", "cohort", "seed", "madame", "scikit_learn"])
r.round(6).to_csv("cross_cohort/ref_new_models.tsv", sep="\t", index=False)
print("AUROC, mean of five seeds"); print(r.groupby(["model", "cohort"])[["madame", "scikit_learn"]].mean().round(3)); print(r.groupby("model")[["madame", "scikit_learn"]].mean().round(4))
