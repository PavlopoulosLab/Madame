# The stability table and the index of Nogueira et al. (2018) written again with numpy and pandas from the fits alone. python -I reference.py OUTDIR
import glob, sys
import numpy as np, pandas as pd
out = sys.argv[1]
F = pd.read_csv(f'{out}/stability_fits.tsv', sep='\t'); R = pd.read_csv(f'{out}/stability_rows.tsv', sep='\t')
S = pd.concat(pd.read_csv(f, sep='\t') for f in sorted(glob.glob(f'{out}/stability_sim_*.tsv')))
def index(Z):  # rows: sets, columns: all 150 features; the definition: mean sample variance over its value for random sets
    k = Z.sum(1).mean(); d = Z.shape[1]
    return np.nan if k in (0, d) else 1 - Z.var(0, ddof=1).mean() / (k / d * (1 - k / d))
worst = 0; checked = 0
for (effect, model), f in F.groupby(['effect', 'model']):
    V = f.pivot(index='fold', columns='feature', values='value'); U = f.pivot(index='fold', columns='feature', values='used')
    K = V.abs().rank(axis=1, ascending=False, method='average'); own = R[(R.effect == effect) & (R.model == model)].set_index('feature').loc[V.columns]
    up, down = (V > 0).sum(), (V < 0).sum()
    ref = dict(selected=U.mean(), median_rank=K.median(), q1=K.quantile(.25), q3=K.quantile(.75), median=V.median(), in_top=((K <= 20) & (V != 0)).mean())
    if model in ('lasso', 'ridge'): ref['direction'] = np.maximum(up, down) / (up + down).replace(0, np.nan)
    for c, v in ref.items():
        assert (own[c].isna() == v.isna()).all(); worst = max(worst, (own[c] - v).abs().max()); checked += len(v)
    pad = lambda Z: np.hstack([Z, np.zeros((len(Z), 150 - Z.shape[1]))]); s = S[(S.seed == 1) & (S.effect == effect) & (S.model == model)].iloc[0]
    for c, v in (('agreement_used', index(pad(U.values))), ('agreement_top', index(pad(((K <= 20) & (V != 0)).values.astype(float))))):
        assert np.isnan(s[c]) == np.isnan(v), (c, s[c], v); worst = max(worst, 0 if np.isnan(v) else abs(s[c] - v)); checked += 1
print(f'{checked} values of the table and of the index; largest difference {worst:.1e}\n')
print(S.groupby(['effect', 'model'])[['auroc', 'agreement_used', 'agreement_top', 'top10', 'top10_true', 'often', 'often_true']].mean().round(2).to_string()); print('\nruns per cell:', S.seed.nunique())
