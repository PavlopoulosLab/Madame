"""metrics.tsv against scikit-learn, and the forest on the training-derived panel. python cross_cohort/ref_metrics.py OUTDIR (from validation/, after metrics)"""
import glob
import sys
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import average_precision_score, balanced_accuracy_score, brier_score_loss, confusion_matrix, matthews_corrcoef, recall_score, roc_auc_score

out = sys.argv[1]
key = ["rank", "panel", "model", "scheme", "train", "cohort"]
pred = pd.concat([pd.read_csv(f, sep="\t", header=None, names=key + ["features", "sample", "y", "p"]) for f in glob.glob(f"{out}/mpred_*.tsv")])
mine = pd.read_csv(f"{out}/metrics.tsv", sep="\t").set_index(key)
gap, boot = {}, []
note = lambda k, a, b: gap.__setitem__(k, max(gap.get(k, 0), abs(a - b)))
for k, d in pred.groupby(key):
    m, y, p = mine.loc[k], d.y.to_numpy(), d.p.to_numpy()
    c = (p >= 0.5).astype(int)
    tn, fp, fn, tp = confusion_matrix(y, c).ravel()
    assert (m.tn, m.fp, m.fn, m.tp, m.n, m.cases) == (tn, fp, fn, tp, len(y), y.sum())
    note("auroc", m.auroc, roc_auc_score(y, p)); note("ap", m.ap, average_precision_score(y, p)); note("ap_chance", m.ap_chance, y.mean())
    note("sensitivity", m.sensitivity, recall_score(y, c)); note("specificity", m.specificity, recall_score(y, c, pos_label=0))
    note("balanced_accuracy", m.balanced_accuracy, balanced_accuracy_score(y, c)); note("brier", m.brier, brier_score_loss(y, p))
    note("brier_constant", m.brier_constant, brier_score_loss(y, np.full(len(y), y.mean()))); note("mean_probability", m.mean_probability, p.mean())
    if np.isnan(m.mcc): assert len(set(c)) == 1  # all samples called alike: MCC is undefined, scikit-learn returns 0
    else: note("mcc", m.mcc, matthews_corrcoef(y, c))
    if k[3] == "loso":
        rng = np.random.default_rng(11)
        a, b = p[y == 1], p[y == 0]
        yb = np.r_[np.ones(len(a)), np.zeros(len(b))]
        v = [average_precision_score(yb, np.r_[rng.choice(a, len(a)), rng.choice(b, len(b))]) for _ in range(2000)]
        lo, hi = np.quantile(v, [0.025, 0.975])
        boot += [abs(lo - m.ap_lo), abs(hi - m.ap_hi)]
print(len(mine), "rows; largest difference to scikit-learn:", ", ".join(f"{k} {v:.1e}" for k, v in gap.items()))
h = mine[(mine.index.get_level_values("scheme") == "loso")]
logit = np.log(h.ap / (1 - h.ap)) - 1.959964 / np.sqrt(h.cases * h.ap * (1 - h.ap))  # Boyd et al. 2013
print("LOSO rows whose lower limit of AP does not exceed chance: bootstrap", int((h.ap_lo <= h.ap_chance).sum()), "| logit interval:")
print(h[1 / (1 + np.exp(-logit)) <= h.ap_chance].index.droplevel(["scheme", "train"]).to_list())
print(f"limits of the bootstrap interval, other generator, {len(boot) // 2} LOSO rows: largest difference {max(boot):.4f}, mean {np.mean(boot):.4f}")

u = pd.read_csv(f"{out}/unfiltered.tsv", sep="\t", index_col=0).T
u = u.div(u.sum(axis=1), axis=0)
one = pred[(pred["rank"] == "Species") & (pred.panel == "training") & (pred.model == "forest") & (pred.scheme == "loso")].set_index("sample")
X, rows = u.loc[one.index].to_numpy(), []
for cohort in one.cohort.unique():
    te = (one.cohort == cohort).to_numpy()
    keep = ((X[~te] > 0).mean(0) >= 0.1) & (X[~te].max(0) >= 0.001)
    for seed in range(1, 6):
        rf = RandomForestClassifier(500, max_features="sqrt", random_state=seed, n_jobs=1).fit(X[~te][:, keep], one.y[~te])
        rows.append(("scikit-learn", "forest", cohort, seed, round(roc_auc_score(one.y[te], rf.predict_proba(X[te][:, keep])[:, 1]), 4)))
pd.DataFrame(rows).to_csv(f"{out}/ref_tforest.tsv", sep="\t", index=False, header=False)
