# The metrics of MADAME on 300 random sets of predictions against scikit-learn. python -I ref_metrics.py OUTDIR
import sys, warnings
import numpy as np, pandas as pd
from scipy.optimize import minimize
from sklearn import metrics as m
from sklearn.calibration import _SigmoidCalibration
warnings.filterwarnings('ignore')
out = sys.argv[1]
D = pd.read_csv(f'{out}/metrics_in.tsv', sep='\t'); M = pd.read_csv(f'{out}/metrics_madame.tsv', sep='\t')
gap = {}
def note(k, a, b):
    assert np.isnan(a) == np.isnan(b), (k, a, b)
    gap.setdefault(k, []).append(0 if np.isnan(a) else abs(a - b))
nan = {}
for (k, q), own in M.set_index(['set', 'weighted']).iterrows():
    d = D[D.set == k]; w = d.w.values if q else np.ones(len(d)); y, p, c = d.y.values, d.p.values, d.call.values
    u = lambda v, z: v if z else float('nan')   # scikit-learn gives 0 for 0/0
    n1, n0, c1, c0 = w[y == 1].sum(), w[y == 0].sum(), w[c == 1].sum(), w[c == 0].sum()
    ref = dict(auroc=m.roc_auc_score(y, p, sample_weight=w), ap=m.average_precision_score(y, p, sample_weight=w), sensitivity=m.recall_score(y, c, sample_weight=w), specificity=m.recall_score(y, c, pos_label=0, sample_weight=w),
               accuracy=m.accuracy_score(y, c, sample_weight=w), balanced=m.balanced_accuracy_score(y, c, sample_weight=w), precision=u(m.precision_score(y, c, sample_weight=w), c1), f1=m.f1_score(y, c, sample_weight=w),
               mcc=u(m.matthews_corrcoef(y, c, sample_weight=w), c1 * c0), brier=m.brier_score_loss(y, p, sample_weight=w))
    for key, v in ref.items(): note(key, own[key], v)
    for key in ('precision', 'mcc'): nan[key] = nan.get(key, 0) + int(np.isnan(own[key]))
    if not q:
        # Platt: the loss of Lin et al. (2007) minimised by BFGS, and the function that scikit-learn uses
        s = d.score.values; t = np.where(y == 1, (n1 + 1) / (n1 + 2), 1 / (n0 + 2)); f = lambda v: np.sum(np.logaddexp(0, v[0] * s + v[1]) - t * (v[0] * s + v[1]))
        r = minimize(f, [0, 0], jac=lambda v: (lambda e: np.array([np.sum(e * s), np.sum(e)]))(1 / (1 + np.exp(-(v[0] * s + v[1]))) - t), method='BFGS', options=dict(gtol=1e-10))
        if r.x[0] > 1e-5: note('platt_bfgs', np.max(np.abs(d.platt.values - 1 / (1 + np.exp(-(r.x[0] * s + r.x[1]))))), 0); note('platt_sklearn', np.max(np.abs(d.platt.values - _SigmoidCalibration().fit(s, y).predict(s))), 0)
        else: nan['platt_reversed'] = nan.get('platt_reversed', 0) + 1
print(f'{M.set.nunique()} sets, each also with repeated samples; largest difference to scikit-learn:')
for k, v in gap.items(): print(f'  {k:14s} {max(v):.1e}  ({len(v)} values)')
print('not defined in MADAME, 0 in scikit-learn:', {k: v for k, v in nan.items() if k != 'platt_reversed'}, '| sets whose fitted Platt slope is negative:', nan.get('platt_reversed', 0))
