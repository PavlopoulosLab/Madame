"""Step 2b: scikit-learn at the same values. pyenv/bin/python -I model_parameters/reference.py OUTDIR   (from validation/)"""
import json, sys
import numpy as np
from scipy.special import expit
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier, DecisionTreeRegressor

load = lambda f: json.load(open(f"{sys.argv[1]}/{f}.json"))
tables = {k: {a: np.array(b) for a, b in t.items() if a != "folds"} for k, t in load("tables").items()}
worst, auroc = {}, {}
for s in load("fixed"):
    t, p, mine = tables[s["table"]], {k: v[0] for k, v in s["params"].items()}, np.array(s["score"])
    X, y, Xt = t["X"], t["y"], t["Xt"]
    if s["id"] == "boosting":
        m = HistGradientBoostingClassifier(max_iter=p["rounds"], learning_rate=p.get("rate", 0.1), max_depth=p["depth"], max_leaf_nodes=None, min_samples_leaf=p.get("minLeaf", 5), l2_regularization=p.get("l2", 1), max_bins=255, early_stopping=False).fit(t["raw"], y)
        ref = m.predict_proba(t["rawt"])[:, 1]
        auroc.setdefault("depth 1" if p["depth"] == 1 else "depth 5", []).append(roc_auc_score(t["yt"], mine) - roc_auc_score(t["yt"], ref))
        key = f"boosting, {'one split' if p['depth'] == 1 else 'five levels'} per tree"
        d = np.abs(ref - mine).max()
    elif s["id"].startswith("svm"):
        gamma = p["gamma"] if "gamma" in p else p.get("gammaScale", 1) / (X.shape[1] * X.var())
        ref = SVC(kernel="linear" if s["id"] == "svm_linear" else "rbf", C=p["C"], gamma=gamma, tol=1e-6).fit(X, y).decision_function(Xt)
        key, d = s["id"], np.abs(ref - mine).max() / np.abs(ref).max()
    elif s["id"] != "ridge": continue  # LASSO and elastic net against glmnet only: the solver of scikit-learn for them does not settle at weak penalties
    else:
        ref = LogisticRegression(C=1 / (len(y) * p["lambda"]), tol=1e-9, max_iter=200000, solver="newton-cg", l1_ratio=0).fit(X, y).predict_proba(Xt)[:, 1]
        key, d = s["id"], np.abs(ref - mine).max()
    worst.setdefault(key, []).append(d)
print("one value of each parameter: largest difference for 1,000 new samples")
for k, v in worst.items(): print(f"  {k:36s} {len(v):2d} fits  largest {max(v):.1e}, middle {np.median(v):.1e}")
print("  boosting, AUROC minus scikit-learn:", {k: f"{min(v):+.4f} to {max(v):+.4f}" for k, v in auroc.items()})


def best_gain(X, g, h, o):
    """the largest gain of all splits of these samples, by trying every feature and every cut"""
    at = np.argsort(X, 0, kind="stable"); v = np.take_along_axis(X, at, 0); gl, hl = np.cumsum(g[at], 0)[:-1], np.cumsum(h[at], 0)[:-1]; n = len(g); k = np.arange(1, n)[:, None]; G, H = g.sum(), h.sum()
    return np.where((v[1:] > v[:-1]) & (k >= o["minLeaf"]) & (n - k >= o["minLeaf"]) & (hl >= 1e-3) & (H - hl >= 1e-3), gl**2 / (hl + o["l2"]) + (G - gl) ** 2 / (H - hl + o["l2"]) - G**2 / (H + o["l2"]), 0).max(initial=0)


seen = dict(splits=0, leaves=0, gain=0, leaf=0, unsplit=0)
for o in load("trees"):
    t = tables[o["table"]]; X, y = t["raw"], t["y"]; F = np.full(len(y), np.log(y.sum() / (1 - y).sum()))
    for tree in o["trees"]:
        p = expit(F); g, h = y - p, p * (1 - p)
        def walk(k, at, level):
            f = tree["feature"][k]; G, H = g[at].sum(), h[at].sum(); best = best_gain(X[at], g[at], h[at], o) if level < o["depth"] and len(at) > 1 else 0
            if f < 0:
                seen["leaves"] += 1; seen["unsplit"] += best > 1e-9; seen["leaf"] = max(seen["leaf"], abs(tree["cut"][k] - o["rate"] * G / (H + o["l2"]))); F[at] += tree["cut"][k]; return
            left = X[at, f] <= tree["cut"][k]; a, b = at[left], at[~left]; s = g[a].sum() ** 2 / (h[a].sum() + o["l2"]) + g[b].sum() ** 2 / (h[b].sum() + o["l2"]) - G**2 / (H + o["l2"])
            seen["splits"] += 1; seen["gain"] = max(seen["gain"], abs(best - s) / max(1, best)); walk(tree["left"][k], a, level + 1); walk(tree["left"][k] + 1, b, level + 1)
        walk(0, np.arange(len(y)), 0)
print("trees of 5 and 8 levels, every node against all possible splits:", {k: v if isinstance(v, int) else float(f"{v:.1e}") for k, v in seen.items()})


def mulberry32(a):
    while True:
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = ((a ^ (a >> 15)) * (a | 1)) & 0xFFFFFFFF
        t = ((t + (((t ^ (t >> 7)) * (t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF) ^ t
        yield ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296


def drawn(items, share, least, rng):
    take = max(least, int(np.floor(share * len(items) + 0.5)))
    if take >= len(items): return items
    for k in range(take):
        r = k + int(next(rng) * (len(items) - k)); items[k], items[r] = items[r], items[k]
    return items[:take]


d = []
for s in load("shares"):  # boosting written around the regression tree of scikit-learn, with the random parts that MADAME draws
    t, p = tables[s["table"]], {k: v[0] for k, v in s["params"].items()}; X, y = t["raw"], t["y"]; A = np.vstack([X, t["rawt"]]); rng = mulberry32(1); rows, cols = list(range(len(y))), list(range(X.shape[1])); F = np.full(len(A), np.log(y.sum() / (1 - y).sum()))
    for _ in range(p["rounds"]):
        q = expit(F[: len(y)]); g, h = y - q, q * (1 - q); r, c = drawn(rows, p["rowShare"], 1, rng), sorted(drawn(cols, p["columnShare"], 10, rng))
        F += 0.1 * DecisionTreeRegressor(max_depth=1, min_samples_leaf=5, random_state=0).fit(X[np.ix_(r, c)], (g / h)[r], sample_weight=h[r]).predict(A[:, c])
    d.append(np.abs(expit(F[len(y):]) - s["score"]).max())
print(f"shares of samples and features, {len(d)} ensembles of 60 one-split trees: largest difference of a probability {max(d):.1e}, in {sum(v < 1e-9 for v in d)} of them below 1e-9")

print("random forest: mean AUROC of new samples over 20 seeds, MADAME and trees of scikit-learn on samples drawn with replacement")
def votes(t, p, seed):
    # the drawn samples are given as rows: with its own bootstrap scikit-learn counts a sample drawn twice once, and a leaf of 10 would mean something else
    X, y, rng = t["raw"], t["y"], np.random.default_rng(seed); v = np.zeros(len(t["rawt"]))
    for k in range(p["trees"]):
        bag = rng.integers(0, len(y), len(y)); v += DecisionTreeClassifier(max_features=min(p["mtry"], X.shape[1]) if "mtry" in p else "sqrt", min_samples_split=p.get("minLeaf", 1) + 1, random_state=int(rng.integers(2**31))).fit(X[bag], y[bag]).predict(t["rawt"])
    return roc_auc_score(t["yt"], v)
from joblib import Parallel, delayed
for s in load("random"):
    t, p = tables[s["table"]], {k: v[0] for k, v in s["params"].items()}
    a, b = np.array(s["auroc"]), np.array(Parallel(4)(delayed(votes)(t, p, k) for k in range(20)))
    print(f"  {s['table']:8s} {str(p):32s} {a.mean():.4f}  {b.mean():.4f}  difference {a.mean() - b.mean():+.4f} (SE {np.sqrt(a.var(ddof=1) / 20 + b.var(ddof=1) / 20):.4f})")
