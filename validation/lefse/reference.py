"""Second reference for LEfSe (two classes, no subclasses), written by a second reader from lefse.py (SegataLab/lefse, commit
ff93a8b). Uses scipy's Kruskal-Wallis and numpy's SVD; no R, no MASS and none of MADAME's code. The random draws are Python's own.
Compares with the MADAME scores written by madame.ts. Usage: python reference.py <dir> <number of seeds> <out.tsv>"""
import csv, random, re, sys
import numpy as np
from scipy.stats import kruskal

folder, n_seed, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
SETS = ['crc_zeller', 'smokers', 'dietswap', 'dietswap_5v5', 'sim_known', 'sim_constant', 'dietswap_3v3', 'dietswap_21v4', 'crc_88v5']
FRACTION, TOL, BOOTS = 0.67, 1e-10, 30


def read(name):
    with open(f'{folder}/{name}.tsv') as f:
        return [line.rstrip('\n').split('\t') for line in f]


def clades(rows):
    """Sum of the taxa below each clade, per million; unnamed clades are left out, as in the app."""
    parts = {}
    for path, *values in rows:
        names = path.split('|')
        for k, name in enumerate(names, 1):
            if not re.fullmatch(r'(?i)(unassigned|unclassified( .*)?|)', name):
                parts.setdefault('|'.join(names[:k]), []).append(np.array(values, float))
    return {k: np.sum(v, axis=0) * 1e6 for k, v in parts.items()}


def discriminant(X, c):
    """Coefficients and class means of MASS::lda (method "moment")."""
    n = len(c)
    means = np.array([X[c == 0].mean(0), X[c == 1].mean(0)])
    sd = np.std(X - means[c], axis=0, ddof=1)
    _, s, Vt = np.linalg.svd((X - means[c]) / sd / np.sqrt(n - 2), full_matrices=False)
    keep = s > TOL
    S = Vt[keep].T / sd[:, None] / s[keep]
    prior = np.bincount(c) / n
    _, _, V = np.linalg.svd(np.sqrt(n * prior)[:, None] * (means - prior @ means) @ S, full_matrices=False)
    return S @ V[0], means


def scores(X, c, seed):
    rnd, X, n = random.Random(seed), X.copy(), len(c)
    for x in X.T:  # columns are views, so the noise is written into X
        for k in (0, 1):
            ix = np.flatnonzero(c == k)
            if len(set(x[ix])) <= max(len(ix) * 0.5, 4):
                for i in ix:
                    x[i] = abs(x[i] + rnd.normalvariate(0, max(x[i] * 0.05, 0.01)))
    least, size, total = max(int(min(np.bincount(c)) * FRACTION * FRACTION * 0.5), 1), int(n * FRACTION), 0
    for _ in range(BOOTS):
        for _ in range(1000):
            s = np.array([rnd.randint(0, n - 1) for _ in range(size)])
            counts = np.bincount(c[s], minlength=2)
            if counts.min() >= least and all(len(set(x[s[c[s] == k]])) > least for k in (0, 1) for x in X.T):
                break
        w, means = discriminant(X[s], c[s])
        w = w / np.sqrt((w ** 2).sum())
        ld = X[s] @ w
        effect = abs(ld[c[s] == 0].mean() - ld[c[s] == 1].mean())
        total = total + (abs(means[0] - means[1]) + abs(w * effect)) / 2
    return np.log10(1 + total / BOOTS)


lines = [['data', 'clades', 'significant', 'significant_madame', 'shared', 'direction_differs', 'max_p_diff', 'max_diff_of_means', 'max_z', 'sd_ratio', 'LDA2_median', 'LDA2_low', 'LDA2_high', 'LDA2_madame_default']]
for name in SETS:
    head, *body = read(name)
    c = np.array([0 if x == head[1] else 1 for x in head[1:]])
    table = clades(body)
    p = {}
    for k, v in table.items():
        v = np.round(v, 6)  # removes the rounding noise of the sums
        p[k] = 1.0 if np.ptp(v) == 0 else kruskal(v[c == 0], v[c == 1]).pvalue
    chosen = [k for k in table if p[k] < 0.05]
    higher = {k: 'B' if table[k][c == 1].mean() > table[k][c == 0].mean() else 'A' for k in chosen}
    X = np.array([table[k] for k in chosen]).T
    P = np.array([scores(X, c, s) for s in range(1, n_seed + 1)]).T
    with open(f'{folder}/{name}_after.tsv') as f:
        madame = {r['clade']: r for r in csv.DictReader(f, delimiter='\t', quoting=csv.QUOTE_NONE)}
    passed = {k for k, r in madame.items() if r['pass'] == 'true'}
    shared = [k for k in chosen if k in passed]
    seeds = [s for s in next(iter(madame.values())) if re.fullmatch(r's\d+', s)]
    M = np.array([[float(madame[k][s]) for s in seeds] for k in shared])
    P1 = P[[k in passed for k in chosen]]
    tested = [k for k in table if madame[k]['p_kw'] != 'NA']
    assert all(table[k].max() == 0 for k in table if k not in tested)  # the app only leaves out clades absent from every sample
    d = M.mean(1) - P1.mean(1)
    z = d / np.sqrt(M.var(1, ddof=1) / M.shape[1] + P1.var(1, ddof=1) / n_seed)
    above = (P >= 2).sum(0)
    lines.append([name, len(tested), len(chosen), len(passed), len(shared), sum(higher[k] != madame[k]['higher'] for k in shared),
                  f"{max(abs(p[k] - float(madame[k]['p_kw'])) for k in tested):.1e}", f'{abs(d).max():.3f}', f'{abs(z).max():.1f}',
                  f'{np.median(M.std(1, ddof=1) / P1.std(1, ddof=1)):.2f}', *(f'{q:g}' for q in np.quantile(above, [0.5, 0.025, 0.975])), int((M[:, 0] >= 2).sum())])
    print(*lines[-1], sep='\t', flush=True)
with open(out, 'w') as f:
    f.write('\n'.join('\t'.join(map(str, r)) for r in lines) + '\n')
