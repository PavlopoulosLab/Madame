# Step 8: scikit-learn on the same sets of 12 genera (writes results_mixed_leaves.json).
import json
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import roc_auc_score
d = json.load(open('work/smokers_genus.json')); X, y = np.array(d['X'], dtype=np.float32), np.array(d['y'])
M, a, b, ea, eb, mixed_sk = json.load(open('work/mixed.json')), [], [], [], [], []
for s in M:
    p, q = [], []
    for k, r in enumerate(s['runs']):
        rf = RandomForestClassifier(500, max_features=r['mtry'], oob_score=True, random_state=k + 1, n_jobs=2).fit(X[:, s['cols']], y)
        p.append(r['votes']); q.append(rf.oob_decision_function_[:, 1])
        mixed_sk.append(np.mean(np.concatenate([e.tree_.impurity[e.tree_.children_left < 0] > 1e-12 for e in rf.estimators_])))
    a.append(np.mean([roc_auc_score(y, v) for v in p])); b.append(np.mean([roc_auc_score(y, v) for v in q]))
    ea.append(np.mean([((np.array(v) > .5) != y).mean() for v in p])); eb.append(np.mean([((v > .5) != y).mean() for v in q]))
se = lambda v: float(np.std(v, ddof=1) / len(v) ** .5)
diff, ed = np.subtract(a, b), np.subtract(ea, eb)
mix = [r['mixed'] for s in M for r in s['runs']]
out = dict(sets=len(M), mixed_leaves_madame=[float(np.mean(mix)), float(np.min(mix)), float(np.max(mix))], mixed_leaves_sklearn=float(np.mean(mixed_sk)),
           oob_auroc=[float(np.mean(a)), float(np.mean(b))], difference=float(diff.mean()), se=se(diff), largest=float(np.abs(diff).max()), oob_error=[float(np.mean(ea)), float(np.mean(eb))], error_difference=float(ed.mean()), error_se=se(ed))
json.dump(out, open('results_mixed_leaves.json', 'w'), indent=1); print(json.dumps(out, indent=1))
