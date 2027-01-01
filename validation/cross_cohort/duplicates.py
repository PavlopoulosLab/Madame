"""Duplicate and near-duplicate samples in crc_multistudy.json. Run from validation/: python cross_cohort/duplicates.py"""
import json
import sys
import numpy as np
from scipy.spatial.distance import pdist, squareform
from scipy.stats import rankdata

sys.path.insert(0, ".")
from examples import example_path

d = json.load(open(example_path("crc_multistudy")))
X = np.array(d["counts"]).T
X = X / X.sum(1, keepdims=True)
study = [d["metadata"][s]["study"] for s in d["samples"]]
label = [d["metadata"][s]["study_condition"] for s in d["samples"]]
print("samples", len(X), "distinct IDs", len({s.split(":")[1] for s in d["samples"]}), "distinct profiles", len(np.unique(X.round(9), axis=0)))
bray = squareform(pdist(X, "braycurtis"))
rho = 1 - squareform(pdist(np.apply_along_axis(rankdata, 1, X), "correlation"))
i, j = np.triu_indices(len(X), 1)
cross = np.array([study[a] != study[b] for a, b in zip(i, j)])
for name, keep in (("same cohort", ~cross), ("different cohorts", cross)):
    a, b = i[keep], j[keep]
    print(f"{name}: {keep.sum()} pairs, highest Spearman {rho[a, b].max():.3f}, median {np.median(rho[a, b]):.3f}, lowest Bray-Curtis {bray[a, b].min():.3f}")
    for k in np.argsort(-rho[a, b])[:5]:
        p, q = a[k], b[k]
        print(f"  rho {rho[p, q]:.3f}  BC {bray[p, q]:.3f}  {study[p]} {d['samples'][p].split(':')[1]} ({label[p]})  {study[q]} {d['samples'][q].split(':')[1]} ({label[q]})")
