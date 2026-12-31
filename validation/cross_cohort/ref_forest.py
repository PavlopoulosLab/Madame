"""Leave-one-study-out with scikit-learn's random forest. python cross_cohort/ref_forest.py OUTDIR (from validation/, after run_main)"""
import sys
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import roc_auc_score

out, rows = sys.argv[1], []
for rank in ("Species", "Genus"):
    d = pd.read_csv(f"{out}/panel_{rank}.tsv", sep="\t")
    X, y = d.iloc[:, 3:].to_numpy(), d["y"].to_numpy()
    for cohort in d["cohort"].unique():
        te = (d["cohort"] == cohort).to_numpy()
        keep = X[~te].max(0) >= 0.001
        for seed in range(1, 6):
            rf = RandomForestClassifier(500, max_features="sqrt", random_state=seed, n_jobs=1).fit(X[~te][:, keep], y[~te])
            rows.append((rank, cohort, seed, round(roc_auc_score(y[te], rf.predict_proba(X[te][:, keep])[:, 1]), 4)))
pd.DataFrame(rows, columns=["rank", "cohort", "seed", "auc"]).to_csv(f"{out}/ref_forest.tsv", sep="\t", index=False)
