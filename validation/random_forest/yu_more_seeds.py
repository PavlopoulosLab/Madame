# scikit-learn with 100 new seeds, on the proportions and on the proportions x 10,000. scikit-learn treats values closer than
# 1e-7 as ties, so the scale of the table can matter there; it cannot in MADAME.
import json
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import roc_auc_score
d = json.load(open('work/yu_species.json')); X, y, f = np.array(d['X']), np.array(d['y']), np.array(d['fold'])

def one(job):
    seed, scale = job; o, Z = np.zeros(len(y)), (X * scale).astype(np.float32)
    for k in range(5):
        o[f == k] = RandomForestClassifier(500, max_features='sqrt', random_state=1000 * seed + k).fit(Z[f != k], y[f != k]).predict_proba(Z[f == k])[:, 1]
    return roc_auc_score(y, o)

if __name__ == '__main__':
    ms = lambda a: [float(np.mean(a)), float(np.std(a, ddof=1) / len(a) ** .5)]
    out = {'madame': ms([roc_auc_score(y, o) for o in json.load(open('work/yu_more_seeds.json'))])}
    with ProcessPoolExecutor(2) as ex:
        for name, scale in (('sklearn', 1), ('sklearn_x10000', 1e4)):
            out[name] = ms(list(ex.map(one, [(s, scale) for s in range(101, 201)])))
    print(out); json.dump(out, open('results_yu_more_seeds.json', 'w'), indent=1)
