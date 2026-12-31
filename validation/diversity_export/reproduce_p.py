"""Recomputes the PERMANOVA p-values from the analysis ZIP alone, as its manifest describes them, in independent code.
../pyenv/bin/python -I reproduce_p.py OUTDIR   (needs numpy)"""
import csv, glob, io, json, os, sys, zipfile
import numpy as np

MISSING = ('', 'na', 'nan', 'n/a', 'null', 'unknown', 'missing', '-', 'not applicable', 'not provided', 'not collected', 'unspecified')


def mulberry32(a):
    mul = lambda x, y: (x * y) & 0xffffffff
    while True:
        a = (a + 0x6d2b79f5) & 0xffffffff
        t = mul(a ^ (a >> 15), a | 1)
        t ^= (t + mul(t ^ (t >> 7), t | 61)) & 0xffffffff
        yield ((t ^ (t >> 14)) & 0xffffffff) / 4294967296


def table(z, name): return list(csv.reader(io.StringIO(z.read(name).decode()), delimiter='\t', quoting=csv.QUOTE_NONE))


def number(v):
    try: return float(v)
    except ValueError: return None


def recompute(path):
    z = zipfile.ZipFile(path)
    said = json.loads(z.read('manifest.json'))['diversity']
    M, T = table(z, 'madame_distance_matrix.tsv'), table(z, 'madame_metadata.tsv')
    names, D = M[0][1:], np.array([[float(x) for x in r[1:]] for r in M[1:]])
    column, row = {h: k for k, h in enumerate(T[0])}, {r[0]: r for r in T[1:]}
    values = lambda f: [row[s][column[f]].strip() for s in names]
    for test, saved in (('permanova', 'groups'), ('permanovaDesign', 'design')):
        q = said[test]
        if not q: continue
        terms = [q['grouping']] if test == 'permanova' else q['formula'][2:].split(' + ')
        V = {t: values(t) for t in terms}
        block = values(q['strata']) if q['strata'] else None
        there = lambda v: v.lower() not in MISSING
        # covariates with numbers only are measured; the variable of interest is a grouping here
        measured = {t: t != terms[-1] and all(number(v) is not None for v in V[t] if there(v)) for t in terms}
        ok = [i for i in range(len(names)) if all(there(V[t][i]) for t in terms) and (block is None or there(block[i]))]
        n = len(ok)
        assert n == q['samples'], (path, test, n, q['samples'])
        A = -0.5 * D[np.ix_(ok, ok)] ** 2
        G = A - A.mean(0) - A.mean(1)[:, None] + A.mean()
        X, H, df = [np.ones(n)], [np.full((n, n), 1 / n)], []
        for t in terms:
            v = [V[t][i] for i in ok]
            new = [np.array(v, float)] if measured[t] else [np.array([x == level for x in v], float) for level in sorted(set(v))[1:]]
            X += new
            df.append(len(new))
            Q = np.linalg.qr(np.array(X).T)[0]
            H.append(Q @ Q.T)
        rest, steps = n - 1 - sum(df), [b - a for a, b in zip(H, H[1:])]

        def F_of(order):
            g = G[np.ix_(order, order)]
            residual = (np.trace(G) - (g * H[-1]).sum()) / rest
            return [(g * h).sum() / d / residual for h, d in zip(steps, df)]

        F, u, reach, order = F_of(np.arange(n)), mulberry32(q['seed']), [0] * len(terms), list(range(n))
        b = [block[i] for i in ok] if block else [0] * n
        blocks = [[i for i in range(n) if b[i] == x] for x in dict.fromkeys(b)]
        for _ in range(q['permutations']):
            if test == 'permanovaDesign': order = list(range(n))  # each time from the original order
            for g in blocks:
                for k in range(len(g) - 1, 0, -1):
                    j = int(next(u) * (k + 1))
                    order[g[k]], order[g[j]] = order[g[j]], order[g[k]]
            # comparison of the groups: the labels move; design: the samples move
            for k, f in enumerate(F_of(np.array(order) if test == 'permanovaDesign' else np.argsort(order))): reach[k] += f >= F[k] - 1e-8 * max(1, F[k])
        with open(f'{path[:-4]}_{saved}.tsv') as f: app = {r[0]: r for r in csv.reader(f, delimiter='\t')}
        at = app['term'].index('p')
        for k, t in enumerate(terms): yield test, t, n, q['permutations'], (reach[k] + 1) / (q['permutations'] + 1), float(app[t][at])


wrong = done = 0
for path in sorted(glob.glob(os.path.join(sys.argv[1], '*.zip'))):
    for test, term, n, m, p, app in recompute(path):
        done += 1
        wrong += p != app
        print(f"{os.path.basename(path)[:-4]}, {test}, {term}: {n} samples, {m} permutations, p {p:.6g}, MADAME {app:.6g}, {'equal' if p == app else 'DIFFERENT'}")
print(f'{done - wrong} of {done} p-values are exactly equal')
sys.exit(1 if wrong or not done else 0)
