# Step 4: checks the single trees node by node and the block bootstrap against scikit-learn trees (writes results_trees_blocks.json).
import json
import numpy as np
from sklearn.metrics import roc_auc_score
from sklearn.tree import DecisionTreeClassifier

gini = lambda c: 1 - ((c / c.sum(-1, keepdims=True)) ** 2).sum(-1)
out = {'trees': {}}
for s in json.load(open('work/trees.json')):
    X, cls = np.array(s['X']), sorted(set(s['y']))
    y = np.array([cls.index(v) for v in s['y']])
    # ranks instead of values: the same splits, and safe from scikit-learn's 32-bit floats and its 1e-7 tie rule
    R = np.column_stack([np.unique(c, return_inverse=True)[1] for c in X.T]).astype(np.float32)
    full = DecisionTreeClassifier(random_state=0).fit(R, y)
    r = dict(nodes=0, best_gain_equal=0, unique_best=0, unique_same_partition=0, leaves=0, impure_leaves=0, max_gain_diff=0.0)
    stack = [(0, np.arange(len(y)))]
    while stack:
        k, idx = stack.pop()
        q, c = s['tree'][k], np.bincount(y[idx], minlength=len(cls))
        if q['f'] < 0:
            r['leaves'] += 1; r['impure_leaves'] += int((c > 0).sum() > 1); assert q['cls'] == c.argmax(); continue
        r['nodes'] += 1
        left = X[idx, q['f']] <= q['t']
        gain = lambda L: gini(c) - (L.sum() * gini(np.bincount(y[idx][L], minlength=len(cls))) + (~L).sum() * gini(np.bincount(y[idx][~L], minlength=len(cls)))) / len(idx)
        g = gain(left)
        t = DecisionTreeClassifier(max_depth=1, random_state=k).fit(R[idx], y[idx]).tree_
        ref = gain(R[idx, t.feature[0]] <= t.threshold[0])
        r['max_gain_diff'] = max(r['max_gain_diff'], abs(g - ref)); r['best_gain_equal'] += int(abs(g - ref) < 1e-12)
        # all distinct partitions that reach the best gain
        best = set()
        for f in range(X.shape[1]):
            o = np.argsort(R[idx, f], kind='stable'); v = R[idx, f][o]
            cut = np.nonzero(np.diff(v))[0]
            if not len(cut): continue
            cum = np.cumsum(np.eye(len(cls))[y[idx][o]], 0)[cut]; nl = cut + 1
            gg = gini(c) - (nl * gini(cum) + (len(idx) - nl) * gini(c - cum)) / len(idx)
            for j in np.nonzero(gg > ref - 1e-12)[0]:
                L = R[idx, f] <= v[cut[j]]; best.add(min(L.tobytes(), (~L).tobytes()))
        if len(best) == 1:
            r['unique_best'] += 1; r['unique_same_partition'] += int(min(left.tobytes(), (~left).tobytes()) in best and ((R[idx, t.feature[0]] <= t.threshold[0]) == left).all() or ((R[idx, t.feature[0]] > t.threshold[0]) == left).all())
        stack += [(q['l'], idx[left]), (q['r'], idx[~left])]
    r.update(sklearn_leaves=int(full.get_n_leaves()), sklearn_accuracy=float(full.score(R, y)))
    out['trees'][s['name']] = r
    print(s['name'], r)

def forest(X, y, block, trees, seed):
    """Bagged scikit-learn trees; block = None: samples are drawn, otherwise whole subjects."""
    rng, n = np.random.default_rng(seed), len(y)
    unit = [np.array([i]) for i in range(n)] if block is None else [np.nonzero(block == b)[0] for b in np.unique(block)]
    v, m = np.zeros(n), np.zeros(n)
    for _ in range(trees):
        bag = np.concatenate([unit[i] for i in rng.integers(len(unit), size=len(unit))])
        o = np.setdiff1d(np.arange(n), bag)
        v[o] += DecisionTreeClassifier(max_features='sqrt', random_state=int(rng.integers(2**31))).fit(X[bag], y[bag]).predict(X[o]); m[o] += 1
    return v / m

d = json.load(open('work/blocks.json')); A = {k: [] for k in ('madame_block', 'madame_none', 'sklearn_block', 'sklearn_none')}
for r, s in enumerate(d['sims']):
    X, y, b = np.array(s['X']), np.array([v == 'c1' for v in s['y']]).astype(int), np.array(s['block'])
    A['madame_block'].append(roc_auc_score(y, s['madame']['withBlock']['votes'])); A['madame_none'].append(roc_auc_score(y, s['madame']['without']['votes']))
    A['sklearn_block'].append(roc_auc_score(y, forest(X, y, b, 300, r))); A['sklearn_none'].append(roc_auc_score(y, forest(X, y, None, 300, r)))
out['blocks_simulated'] = {k: dict(mean_auroc=float(np.mean(v)), se=float(np.std(v, ddof=1) / len(v) ** .5)) for k, v in A.items()}
for k in ('withBlock', 'without'):
    out['blocks_simulated'][k + '_trees_with_a_split_subject'] = sum(s['madame'][k]['treesWithASplitSubject'] for s in d['sims'])
t = d['diet']; X, cls, b = np.array(t['X']), sorted(set(t['y'])), np.array(t['block']); y = np.array([cls.index(v) for v in t['y']])
out['dietswap'] = dict(samples=len(y), subjects=len(set(b)), madame_oob_error_block=float(np.mean(t['oobErrorBlock'])), madame_oob_error_none=float(np.mean(t['oobErrorNoBlock'])),
                       sklearn_oob_error_block=float(np.mean([((forest(X, y, b, 500, s) > .5) != y).mean() for s in range(5)])), sklearn_oob_error_none=float(np.mean([((forest(X, y, None, 500, s) > .5) != y).mean() for s in range(5)])),
                       trees_with_a_split_subject_block=t['madame']['withBlock']['treesWithASplitSubject'], trees_with_a_split_subject_none=t['madame']['without']['treesWithASplitSubject'])
print(json.dumps({k: out[k] for k in ('blocks_simulated', 'dietswap')}, indent=1))
json.dump(out, open('results_trees_blocks.json', 'w'), indent=1)
