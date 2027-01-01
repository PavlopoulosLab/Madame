"""Step 2 of the validation of the gradient boosted trees: scikit-learn against MADAME. Reads work/, writes results.json."""
import json
import numpy as np
from scipy.special import expit
from sklearn.ensemble import GradientBoostingClassifier, HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score
from sklearn.tree import DecisionTreeRegressor

load = lambda f: json.load(open(f"work/{f}.json"))
tables = load("tables")
for t in tables:
    for k in ("X", "y", "Xt", "yt"): t[k] = np.array(t[k])


def hist(o, **more):
    return HistGradientBoostingClassifier(max_iter=o["rounds"], learning_rate=o["rate"], max_depth=o["depth"], max_leaf_nodes=None, min_samples_leaf=o["minLeaf"], l2_regularization=o["l2"], max_bins=255, early_stopping=False, **more)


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


def by_hand(t, o, w):
    """Boosting written again around scikit-learn's exact regression tree: with target g/h and weight h its squared error gives
    the split with the largest sum of g^2/h and its leaves hold sum(g)/sum(h). Same random subsets as MADAME. Needs l2 = 0."""
    X, y = t["X"], t["y"]; A = np.vstack([X, t["Xt"]]); rng = mulberry32(o["seed"]); rows, cols = list(range(len(y))), list(range(X.shape[1]))
    F = np.full(len(A), np.log((w * y).sum() / (w * (1 - y)).sum()))
    for _ in range(o["rounds"]):
        p = expit(F[: len(y)]); g, h = w * (y - p), w * p * (1 - p)
        r, c = drawn(rows, o["rowShare"], 1, rng), sorted(drawn(cols, o["columnShare"], 10, rng))
        tree = DecisionTreeRegressor(max_depth=o["depth"], min_samples_leaf=o["minLeaf"], random_state=0).fit(X[np.ix_(r, c)], (g / h)[r], sample_weight=h[r])
        F += o["rate"] * tree.predict(A[:, c])
    return expit(F)


def best_split(X, g, h, o):
    """the largest gain of all splits of these samples, by trying every feature and every cut, and how many partitions reach it"""
    at = np.argsort(X, 0, kind="stable"); v = np.take_along_axis(X, at, 0); gl, hl = np.cumsum(g[at], 0)[:-1], np.cumsum(h[at], 0)[:-1]; n = len(g); k = np.arange(1, n)[:, None]; G, H = g.sum(), h.sum()
    gain = np.where((v[1:] > v[:-1]) & (k >= o["minLeaf"]) & (n - k >= o["minLeaf"]) & (hl >= 1e-3) & (H - hl >= 1e-3), gl**2 / (hl + o["l2"]) + (G - gl) ** 2 / (H - hl + o["l2"]) - G**2 / (H + o["l2"]), -np.inf)
    top = gain.max()
    return top, len({tuple(sorted(at[: i + 1, j])) for i, j in zip(*np.where(gain >= top - 1e-9 * max(1, abs(top))))}) if top > 1e-12 else 0


def check_nodes(t, o, w, seen):
    """every split and every leaf of a whole ensemble of MADAME against the definition"""
    X, y = t["X"], t["y"]; rng = mulberry32(o["seed"]); rows, cols = list(range(len(y))), list(range(X.shape[1])); F = np.full(len(y), np.log((w * y).sum() / (w * (1 - y)).sum()))
    for tree in o["trees"]:
        p = expit(F); g, h = w * (y - p), w * p * (1 - p); r, c = np.sort(drawn(rows, o["rowShare"], 1, rng)), np.array(drawn(cols, o["columnShare"], 10, rng)); new = np.zeros(len(y))
        def walk(k, inside, everyone, level):
            f = tree["feature"][k]; G, H = g[inside].sum(), h[inside].sum()
            top, ties = best_split(X[np.ix_(inside, c)], g[inside], h[inside], o) if level < o["depth"] and len(inside) > 1 else (0, 0)
            if f < 0:
                seen["leaves"] += 1; seen["leaf"] = max(seen["leaf"], abs(tree["cut"][k] - o["rate"] * G / (H + o["l2"]))); seen["unsplit"] += top > 1e-9; new[everyone] = tree["cut"][k]; return
            side = X[inside, f] <= tree["cut"][k]; a, b = inside[side], inside[~side]; s = g[a].sum() ** 2 / (h[a].sum() + o["l2"]) + g[b].sum() ** 2 / (h[b].sum() + o["l2"]) - G**2 / (H + o["l2"])
            seen["splits"] += 1; seen["gain"] = max(seen["gain"], abs(top - s) / max(1, top)); seen["ties"] += ties > 1; seen["few"] += min(len(a), len(b)) < o["minLeaf"] or f not in c
            e = X[everyone, f] <= tree["cut"][k]; walk(tree["left"][k], a, everyone[e], level + 1); walk(tree["left"][k] + 1, b, everyone[~e], level + 1)
        walk(0, r, np.arange(len(y)), 0); F += new
    return F


rows, nodes = [], {t["name"]: dict(splits=0, leaves=0, ties=0, gain=0, leaf=0, unsplit=0, few=0, probability=0) for t in tables}
for m in load("fits"):
    t = tables[m["table"]]; X, y = t["X"], t["y"]; A = np.vstack([X, t["Xt"]]); n = len(y)
    w = len(y) / (2 * np.bincount(y))[y] if m["mode"] == "balanced" else np.ones(n)
    out = {}
    if m["rowShare"] == 1:
        out["hist"] = hist(m).fit(X, y, sample_weight=w).predict_proba(A)[:, 1]
        if m["rounds"] == 1: out["gbc"] = GradientBoostingClassifier(n_estimators=1, learning_rate=1, max_depth=m["depth"], min_samples_leaf=m["minLeaf"], random_state=0).fit(X, y, sample_weight=w).predict_proba(A)[:, 1] if m["mode"] == "none" else None
    if m["l2"] == 0: out["tree"] = by_hand(t, m, w)
    p = np.array(m["prob"])
    if m["trees"]: seen = nodes[t["name"]]; seen["probability"] = max(seen["probability"], float(np.abs(expit(check_nodes(t, m, w, seen)) - p[:n]).max()))
    for k, q in out.items():
        if q is None: continue
        rows.append(dict(table=t["name"], reference=k, mode=m["mode"], rounds=m["rounds"], depth=m["depth"], minLeaf=m["minLeaf"], l2=m["l2"], subsets=m["rowShare"] < 1,
                         train=float(np.abs(p - q)[:n].max()), test=float(np.abs(p - q)[n:].max()), auc=float(roc_auc_score(t["yt"], p[n:])), auc_reference=float(roc_auc_score(t["yt"], q[n:])),
                         loss=float(-np.mean(np.where(y == 1, np.log(p[:n]), np.log1p(-p[:n])))), loss_reference=float(-np.mean(np.where(y == 1, np.log(q[:n]), np.log1p(-q[:n]))))))
for k, v in nodes.items(): print(k, v)
print("table | case | fits | identical (1e-4) in training / in new samples | largest difference, training / new | AUROC difference, mean (largest)")
for t in dict.fromkeys(r["table"] for r in rows):
    for name, f in (("one tree, GBC", lambda r: r["reference"] == "gbc"), ("one tree, hist", lambda r: r["reference"] == "hist" and r["rounds"] == 1), ("one tree, tree", lambda r: r["reference"] == "tree" and r["rounds"] == 1),
                    ("100 trees, hist", lambda r: r["reference"] == "hist" and r["rounds"] > 1), ("100 trees, tree", lambda r: r["reference"] == "tree" and r["rounds"] > 1 and not r["subsets"]), ("100 trees, subsets, tree", lambda r: r["subsets"])):
        q = [r for r in rows if r["table"] == t and f(r)]; d = np.array([r["auc"] - r["auc_reference"] for r in q])
        print(f"{t} | {name} | {len(q)} | {sum(r['train'] < 1e-4 for r in q)} / {sum(r['test'] < 1e-4 for r in q)} | {max(r['train'] for r in q):.1e} / {max(r['test'] for r in q):.1e} | {d.mean():+.5f} ({np.abs(d).max():.4f})")

seeds = []
for t, (plain, l2) in zip(tables, load("seeds")):
    p = t["X"].shape[1]; share = min(1.0, max(10, p // 2) / p); f = lambda v: f"{np.mean(v):.4f} ({np.std(v, ddof=1):.4f})"; d = lambda a, b: f"{np.mean(a) - np.mean(b):+.4f} ({np.sqrt(np.var(a, ddof=1) / 20 + np.var(b, ddof=1) / 20):.4f})"
    g = [roc_auc_score(t["yt"], GradientBoostingClassifier(n_estimators=100, learning_rate=0.1, max_depth=2, min_samples_leaf=5, subsample=0.8, max_features=share, random_state=s).fit(t["X"], t["y"]).predict_proba(t["Xt"])[:, 1]) for s in range(20)]
    h = [roc_auc_score(t["yt"], hist(dict(rounds=100, rate=0.1, depth=2, minLeaf=5, l2=1), max_features=share, random_state=s).fit(t["X"], t["y"]).predict_proba(t["Xt"])[:, 1]) for s in range(20)]
    seeds.append(dict(table=t["name"], madame=plain, gbc=g, madame_l2=l2, hist=h)); print(t["name"], "|", f(plain), "|", f(g), "|", d(plain, g), "||", f(l2), "|", f(h), "|", d(l2, h), flush=True)

w = load("whole"); data = [(np.array(d["rel"]), np.array(d["y"])) for d in w["data"]]; stops = [10, 20, 30, 50, 75, 100, 150, 200, 250, 300]; whole = []
for c, (Xt, yt) in enumerate(data):
    X, y = (np.concatenate([d[k] for i, d in enumerate(data) if i != c]) for k in (0, 1))
    for seed in range(1, 6):
        fit = lambda A, b, depth, rounds: hist(dict(rounds=rounds, rate=0.1, depth=depth, minLeaf=5, l2=1), max_features=0.5, random_state=seed).fit(A, b)
        mean = np.zeros(30)
        for f in w["inner"][c]:
            tr, te = np.array(f["train"]), np.array(f["test"]); kept = (X[tr] >= 0.001).any(0)
            for k, depth in enumerate((1, 2, 3)):
                stage = list(fit(X[tr][:, kept], y[tr], depth, 300).staged_predict_proba(X[te][:, kept]))
                mean[k * 10 : k * 10 + 10] += [roc_auc_score(y[te], stage[s - 1][:, 1]) / 5 for s in stops]
        best = 0
        for k, v in enumerate(mean):
            if v > mean[best] + 1e-12: best = k
        kept = (X >= 0.001).any(0); q = fit(X[:, kept], y, best // 10 + 1, stops[best % 10]).predict_proba(Xt[:, kept])[:, 1]
        mine = next(r for r in w["results"] if r["c"] == c and r["seed"] == seed)
        whole.append(dict(cohort=mine["cohort"], seed=seed, auc=mine["auc"], tuned=mine["tuned"], auc_sklearn=float(roc_auc_score(yt, q)), depth_sklearn=best // 10 + 1, rounds_sklearn=stops[best % 10], correlation=float(np.corrcoef(np.argsort(np.argsort(mine["score"])), np.argsort(np.argsort(q)))[0, 1])))
    q = whole[-5:]; print(q[0]["cohort"], "|", *(f"{np.mean([r[k] for r in q]):.3f} ({np.std([r[k] for r in q], ddof=1):.3f}) |" for k in ("auc", "auc_sklearn", "correlation")), [(r["tuned"]["depth"], r["tuned"]["rounds"]) for r in q], [(r["depth_sklearn"], r["rounds_sklearn"]) for r in q], flush=True)
null = load("null")
for k in ("test", "inner"):
    v = np.array([r[k] for r in null]); print("null", k, v.mean().round(4), "SE", (v.std(ddof=1) / 10).round(4))
json.dump(dict(nodes=nodes, fits=rows, seeds=seeds, whole=whole, null=null), open("results.json", "w"), indent=0, default=float)
