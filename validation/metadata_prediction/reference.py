# The metadata-only model of the five cohorts (age, BMI, sex; LASSO) beside plain logistic regression in scikit-learn on the same outer folds.
# python -I metadata_prediction/reference.py OUTDIR
import sys, warnings
import numpy as np, pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
warnings.filterwarnings('ignore')
d = pd.read_csv(f'{sys.argv[1]}/meta_crc_in.tsv', sep='\t'); cols = list(d.columns[2:-4]); rows = []
for r, g in d.groupby('repeat'):
    p = pd.Series(index=g.index, dtype=float)
    for k in g.split.unique():
        tr, te = g[g.split != k], g[g.split == k]; mu, sd = tr[cols].mean(), tr[cols].std()
        p[te.index] = LogisticRegression(C=1e6, max_iter=1000).fit((tr[cols] - mu) / sd, tr.y).predict_proba((te[cols] - mu) / sd)[:, 1]
    rows.append((roc_auc_score(g.y, g.p), roc_auc_score(g.y, p), np.corrcoef(g.p, p)[0, 1]))
m = np.array(rows); print(cols, f'{d.i.nunique()} samples; AUROC per repeat, MADAME LASSO {m[:, 0].round(3)}, logistic regression without penalty {m[:, 1].round(3)}; correlation of the predictions {m[:, 2].round(3)}')
