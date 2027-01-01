"""Step 2 of the SVM validation: scikit-learn (LIBSVM) against MADAME. Reads work/, writes results.json. Run after svm_run and svm_reference.R."""
import json
import numpy as np
from sklearn.metrics import roc_auc_score
from sklearn.svm import SVC

load = lambda f: json.load(open(f"work/{f}.json"))
tables, fits = load("tables"), load("fits")
ref = {}
for line in open("work/e1071.tsv"):
    i, where, *v = line.split("\t")
    ref.setdefault(int(i), {})[where] = np.array(v, float)


def quality(K, s, cap, coef, b):
    """objectives of the dual and of the primal problem, in double precision; at the optimum they add up to 0"""
    a, f = coef * s, K @ coef + b
    dual = 0.5 * coef @ K @ coef - a.sum()
    primal = 0.5 * coef @ K @ coef + (cap * np.maximum(0, 1 - s * f)).sum()
    return dual, primal


rows = []
for i, m in enumerate(fits):
    t = tables[m["table"]]
    X, y, Xt = np.array(t["X"]), np.array(t["y"]), np.array(t["Xt"])
    s, n = 2 * y - 1, len(y)
    kind = dict(kernel="rbf", gamma=m["gamma"]) if m["gamma"] else dict(kernel="linear")
    sk = SVC(C=m["C"], class_weight={0: m["w0"], 1: m["w1"]}, tol=m["tolerance"], cache_size=500, **kind).fit(X, y)
    K = X @ X.T if not m["gamma"] else np.exp(-m["gamma"] * ((X[:, None] - X[None]) ** 2).sum(2)) if n * n * X.shape[1] < 2e7 else np.exp(-m["gamma"] * np.maximum(0, (X**2).sum(1)[:, None] + (X**2).sum(1) - 2 * X @ X.T))
    cap = m["C"] * np.where(y == 1, m["w1"], m["w0"])
    coef = np.zeros(n); coef[sk.support_] = sk.dual_coef_[0]
    mine = np.array(m["coef"])
    d1, p1 = quality(K, s, cap, mine, m["b"])
    d2, p2 = quality(K, s, cap, coef, sk.intercept_[0])
    f, ft = np.array(m["train"]), np.array(m["test"])
    g, gt = sk.decision_function(X), sk.decision_function(Xt)
    size = max(1, np.abs(g).max())
    # where no sample lies between its bounds every intercept of an interval is optimal
    free = bool(((mine * s > 1e-9 * cap) & (mine * s < cap * (1 - 1e-9))).any())
    row = dict(table=t["name"], n=n, kernel="radial" if m["gamma"] else "linear", C=m["C"], mode=m["mode"], tolerance=m["tolerance"], free=free,
               dual=d1, dual_sklearn=d2, objective=(d1 - d2) / max(1, abs(d2)), stated=abs(m["objective"] - d1) / max(1, abs(d1)), gap=(p1 + d1) / max(1, abs(p1)), gap_sklearn=(p2 + d2) / max(1, abs(p2)),
               train=np.abs(f - g).max() / size, test=np.abs(ft - gt).max() / size, slope=np.abs((ft - ft.mean()) - (gt - gt.mean())).max() / size,
               support=int((mine != 0).sum()), support_sklearn=len(sk.support_), support_differs=int(((mine != 0) != (coef != 0)).sum()),
               classes=int(((ft > 0) != (gt > 0)).sum()), steps=m["steps"], steps_sklearn=int(sk.n_iter_[0]))
    if i in ref:
        r = ref[i]
        e = r["coef"]
        row |= dict(e1071_train=np.abs(f - r["train"]).max() / size, e1071_test=np.abs(ft - r["test"]).max() / size, e1071_objective=(d1 - quality(K, s, cap, e, r["b"][0])[0]) / max(1, abs(d1)),
                    e1071_support=int(((mine != 0) != (e != 0)).sum()), e1071_classes=int(((ft > 0) != (r["test"] > 0)).sum()))
    rows.append(row)

print("table | kernel | fits | objective | decision values, test | support vectors differ | classes differ | e1071: decision values, test | support | classes")
for tol in (1e-8, 1e-3):
    print("tolerance", tol)
    for t in dict.fromkeys(r["table"] for r in rows):
        for k in ("linear", "radial"):
            q = [r for r in rows if r["table"] == t and r["kernel"] == k and r["tolerance"] == tol]
            mx = lambda key, q=q: max((abs(r[key]) for r in q if key in r), default=float("nan"))
            sm = lambda key, q=q: sum(r.get(key, 0) for r in q)
            fr = [r for r in q if r["free"]]
            print(f"{t} | {k} | {len(q)} ({len(q) - len(fr)}) | {mx('objective'):.1e} | {mx('test', fr):.1e}, slope {mx('slope'):.1e} | {sm('support_differs')} of {sm('support')} | {sm('classes')} | {mx('e1071_test', fr):.1e} | {sm('e1071_support')} | {sm('e1071_classes')} | gap {mx('gap'):.1e} sk {mx('gap_sklearn'):.1e} | stated {mx('stated'):.0e}")

# the whole procedure, written again in Python
w = load("whole")
data = [(np.array(d["rel"]), np.array(d["y"])) for d in w["data"]]


def scaler(X):
    kept = (X >= 0.001).any(0)
    L = np.log10(X[:, kept] + 1e-5)
    sd = L.std(0, ddof=1)
    sd = sd + np.sort(sd)[int(0.1 * (len(sd) - 1))]
    return lambda Z: (np.log10(Z[:, kept] + 1e-5) - L.mean(0)) / sd


def grid(X, kernel):
    if kernel == "svm_linear":
        return [dict(kernel="linear", C=float(f"{10 ** (-4 + k / 2):.3g}")) for k in range(9)]
    g = 1 / (X.shape[1] * X.var())
    return [dict(kernel="rbf", C=C, gamma=g * q) for C in (0.1, 0.3, 1, 3, 10, 30) for q in (1 / 16, 1 / 4, 1, 4, 16)]


whole = []
for r in w["results"]:
    c = r["c"]
    X, y = (np.concatenate([d[k] for i, d in enumerate(data) if i != c]) for k in (0, 1))
    Xt, yt = data[c]
    weight = "balanced" if r["mode"] == "balanced" else None
    mean, scores = 0, []
    for f in w["inner"][c]:
        tr, te = np.array(f["train"]), np.array(f["test"])
        s = scaler(X[tr]); A, B = s(X[tr]), s(X[te])
        d = np.array([SVC(class_weight=weight, **g).fit(A, y[tr]).decision_function(B) for g in grid(A, r["model"])])
        mean = mean + np.array([roc_auc_score(y[te], v) for v in d]) / 5
        scores.append((te, d))
    best = 0
    for k, v in enumerate(mean):
        if v > mean[best] + 1e-12: best = k
    s = scaler(X); A, B = s(X), s(Xt); g = grid(A, r["model"])[best]
    m = SVC(class_weight=weight, **g).fit(A, y); d = m.decision_function(B)
    innerdiff = max(np.abs(np.array(r["innerScore"])[te] - q[best]).max() for te, q in scores)
    auc = roc_auc_score(yt, d)
    chosen = [k for k, v in enumerate(grid(A, r["model"])) if abs(v["C"] - r["tuned"]["C"]) < 1e-12 and abs(v.get("gamma", 0) - r["tuned"].get("gamma", 0)) < 1e-12][0]
    row = dict(margin=float(mean[best] - mean[chosen]), cohort=r["cohort"], model=r["model"], mode=r["mode"], tuned=r["tuned"], same=chosen == best, auc=r["auc"], auc_sklearn=auc, decision=float(np.abs(d - r["score"]).max()), inner=float(innerdiff))
    whole.append(row); print(row)
null = np.array([[[v["test"], v["inner"]] for v in r] for r in load("null")])
for k, name in enumerate(("linear", "radial")):
    print("null", name, "test", null[:, k, 0].mean().round(4), "SE", (null[:, k, 0].std(ddof=1) / 10).round(4), "inner", null[:, k, 1].mean().round(4), "SE", (null[:, k, 1].std(ddof=1) / 10).round(4))
json.dump(dict(fits=rows, whole=whole, null={n: dict(test=null[:, k, 0].tolist(), inner=null[:, k, 1].tolist()) for k, n in enumerate(("linear", "radial"))}), open("results.json", "w"), indent=0, default=float)
