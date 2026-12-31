# Step 2: scikit-learn on the same tables and the same outer folds, then the comparison (writes results.json).
# Run from validation/random_forest: ../pyenv/bin/python rf_reference.py
import json, sys
import numpy as np
from concurrent.futures import ProcessPoolExecutor
from scipy.stats import spearmanr
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import roc_auc_score

SEEDS = 20
SETS = ['zeller_species', 'zeller_genus', 'yu_species', 'smokers_genus', 'smokers_species', 'sim_signal']
load = lambda f: json.load(open(f'work/{f}.json'))


def forest(X, y, seed, trees, oob=True):
    return RandomForestClassifier(n_estimators=trees, max_features='sqrt', min_samples_leaf=1, min_samples_split=2,
                                  bootstrap=True, oob_score=oob, random_state=seed).fit(X, y)


def oob_masks(rf, n):
    return [~np.isin(np.arange(n), s) for s in rf.estimators_samples_]


def summed_gini(rf):
    """MADAME's (and Breiman's) definition: decreases summed over all trees, then scaled to 1."""
    tot = 0
    for e in rf.estimators_:
        t = e.tree_
        s = t.children_left >= 0
        l, r, w, i = t.children_left[s], t.children_right[s], t.weighted_n_node_samples, t.impurity
        tot = tot + np.bincount(t.feature[s], w[s] * i[s] - w[l] * i[l] - w[r] * i[r], minlength=rf.n_features_in_)
    return tot / tot.sum()


def one(job):
    name, seed, top = job
    d = load(name)
    X, y, fold = np.array(d['X'], dtype=np.float32), np.array(d['y']), np.array(d['fold'])
    rf = forest(X, y, seed, d['trees'])
    assert rf.estimators_[0].max_features_ == d['mtry']
    out = dict(oob=rf.oob_decision_function_[:, 1].tolist(), gini=summed_gini(rf).tolist(), gini_sk=rf.feature_importances_.tolist())
    oof = np.zeros(len(y))
    for k in np.unique(fold):
        oof[fold == k] = forest(X[fold != k], y[fold != k], 1000 * seed + int(k), d['trees'], False).predict_proba(X[fold == k])[:, 1]
    out['oof'] = oof.tolist()
    if top:  # mean decrease in out-of-bag accuracy per tree, not scaled
        rng, drop = np.random.default_rng(seed), np.zeros(len(top))
        for e, m in zip(rf.estimators_, oob_masks(rf, len(y))):
            Z, yo = X[m], y[m]
            acc = (e.tree_.predict(Z).argmax(1) == yo).mean()
            for q, f in enumerate(top):
                P = Z.copy(); P[:, f] = rng.permutation(P[:, f])
                drop[q] += acc - (e.tree_.predict(P).argmax(1) == yo).mean()
        out['mda'] = (drop / len(rf.estimators_)).tolist()
    return out


def noise_one(job):
    X, y, seed = job
    return forest(np.array(X, dtype=np.float32), np.array(y), seed, 500).oob_decision_function_[:, 1].tolist()


ms = lambda v: (float(np.mean(v)), float(np.std(v, ddof=1)))


def main():
    res = {}
    with ProcessPoolExecutor(3) as ex:
        for name in SETS:
            d, m = load(name), load(name + '_madame')
            y = np.array(d['y'])
            # features whose permutation importance MADAME reports for all five seeds
            top = sorted(set.intersection(*[set(q['f'] for q in r['mda']) for r in m['mda']]))
            py = list(ex.map(one, [(name, s, top if s <= 5 else []) for s in range(1, SEEDS + 1)]))
            A, B = m['runs'], py
            r = dict(n=len(y), positives=int(y.sum()), p=len(d['features']), mtry=d['mtry'])
            for what in ('oof', 'oob'):
                a, b = [roc_auc_score(y, q[what]) for q in A], [roc_auc_score(y, q[what]) for q in B]
                r[what + '_auroc'] = dict(madame=ms(a), sklearn=ms(b), diff=float(np.mean(a) - np.mean(b)),
                                          se=float(np.sqrt(np.var(a, ddof=1) / SEEDS + np.var(b, ddof=1) / SEEDS)))
                a, b = np.array([q[what] for q in A], float), np.array([q[what] for q in B])
                r[what + '_prob'] = dict(r_between=float(np.mean([np.corrcoef(a[i], b[i])[0, 1] for i in range(SEEDS)])),
                                         r_within_madame=float(np.mean([np.corrcoef(a[i], a[i + 1])[0, 1] for i in range(0, SEEDS, 2)])),
                                         r_within_sklearn=float(np.mean([np.corrcoef(b[i], b[i + 1])[0, 1] for i in range(0, SEEDS, 2)])),
                                         mean_abs_diff_of_means=float(np.abs(a.mean(0) - b.mean(0)).mean()),
                                         max_abs_diff_of_means=float(np.abs(a.mean(0) - b.mean(0)).max()),
                                         mean_diff_of_means=float((a.mean(0) - b.mean(0)).mean()))
            ea = [np.mean((np.array(q['oob'], float) > .5) != y) for q in A]
            eb = [np.mean((np.array(q['oob']) > .5) != y) for q in B]
            r['oob_error'] = dict(madame=ms(ea), sklearn=ms(eb), diff=float(np.mean(ea) - np.mean(eb)),
                                  se=float(np.sqrt(np.var(ea, ddof=1) / SEEDS + np.var(eb, ddof=1) / SEEDS)))
            assert all(abs(ea[i] - m['mda'][i]['oobError']) < 1e-12 for i in range(5)) or sys.stderr.write(name + ': vote ties\n')
            ga, gb = np.array([q['gini'] for q in A]), np.array([q['gini'] for q in B])
            t20 = lambda v: set(np.argsort(-v)[:20])
            r['gini'] = dict(spearman_between=float(np.mean([spearmanr(ga[i], gb[i])[0] for i in range(SEEDS)])),
                             spearman_within_sklearn=float(np.mean([spearmanr(gb[i], gb[i + 1])[0] for i in range(0, SEEDS, 2)])),
                             spearman_of_means=float(spearmanr(ga.mean(0), gb.mean(0))[0]), pearson_of_means=float(np.corrcoef(ga.mean(0), gb.mean(0))[0, 1]),
                             top20_shared_means=len(t20(ga.mean(0)) & t20(gb.mean(0))), max_diff_of_means=float(np.abs(ga.mean(0) - gb.mean(0)).max()),
                             per_tree_scaling_spearman=float(np.mean([spearmanr(q['gini'], q['gini_sk'])[0] for q in B])))
            ma = np.array([[next(q['mda'] for q in s['mda'] if q['f'] == f) for f in top] for s in m['mda']])
            mb = np.array([q['mda'] for q in B[:5]])
            r['mda'] = dict(features=len(top), spearman_of_means=float(spearmanr(ma.mean(0), mb.mean(0))[0]), pearson_of_means=float(np.corrcoef(ma.mean(0), mb.mean(0))[0, 1]),
                            spearman_within_sklearn=float(np.mean([spearmanr(mb[i], mb[j])[0] for i in range(5) for j in range(i)])),
                            spearman_between=float(np.mean([spearmanr(ma[i], mb[i])[0] for i in range(5)])),
                            mean_madame=float(ma.mean()), mean_sklearn=float(mb.mean()))
            r['impure_leaves'] = A[0]['impure'] / A[0]['leaves']
            if name == 'sim_signal':
                r['signal_in_top10'] = dict(madame=int(sum(i < 10 for i in np.argsort(-ga.mean(0))[:10])), sklearn=int(sum(i < 10 for i in np.argsort(-gb.mean(0))[:10])))
            res[name] = r
            print(name, json.dumps(r, indent=1), flush=True)
        for name in ('noise', 'shuffled'):
            d, m = load(name), load(name + '_madame')
            X0 = load('smokers_genus')['X'] if name == 'shuffled' else None
            py = list(ex.map(noise_one, [(X0 or q['X'], q['y'], 100 + i) for i, q in enumerate(d)], chunksize=5))
            ys = [np.array(q['y']) for q in d]
            r = dict(tables=len(d))
            aucs = {}
            for tool, P in (('madame', m), ('sklearn', py)):
                P = [np.array(q, float) for q in P]
                a = np.array([roc_auc_score(yy, q) for yy, q in zip(ys, P)])
                aucs[tool] = a
                r[tool] = dict(auroc=ms(a), se=float(a.std(ddof=1) / np.sqrt(len(a))), q=np.quantile(a, [.025, .975]).tolist(),
                               share_called_class1=float(np.mean([np.mean(q > .5) for q in P])), mean_prob=float(np.mean([q.mean() for q in P])),
                               true_share_class1=float(np.mean([yy.mean() for yy in ys])))
            r['r_auroc'] = float(np.corrcoef(aucs['madame'], aucs['sklearn'])[0, 1])
            df = aucs['madame'] - aucs['sklearn']
            r['paired_diff'] = [float(df.mean()), float(df.std(ddof=1) / np.sqrt(len(df)))]
            res[name] = r
            print(name, json.dumps(r, indent=1), flush=True)
    json.dump(res, open('results.json', 'w'), indent=1)


if __name__ == '__main__':
    main()
