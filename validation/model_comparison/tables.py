# Summaries for the three reports. python -I model_comparison/tables.py OUTDIR
import glob, sys
import numpy as np, pandas as pd
out = sys.argv[1]
read = lambda name: pd.concat([pd.read_csv(f, sep='\t') for f in sorted(glob.glob(f'{out}/{name}'))], ignore_index=True)
def part(title, f):
    print(f'\n== {title}')
    try: f()
    except (ValueError, KeyError) as e: print('missing:', e)
def spread(d, cols): return pd.DataFrame({c: dict(runs=len(d), mean=d[c].mean(), se=d[c].std(ddof=1) / np.sqrt(len(d)), sd=d[c].std(ddof=1), lowest=d[c].min(), highest=d[c].max()) for c in cols}).T.round(3)
def null():
    d = read('null_*.tsv'); cols = list(d.columns[1:10]); print(spread(d, cols).to_string()); print('intervals of single runs that leave out 0.5, of', len(d)); print(d[[c for c in d if 'excludes' in c]].sum().to_string()); print('differences between two models whose interval leaves out 0:', d['clear differences of 21'].sum(), 'of', 21 * len(d))
part('labels moved within cohorts, 5-fold, two cohorts', null)
part('repeated samples, group of a person drawn at random', lambda: [print(k + '\n' + spread(g, list(g.columns[2:])).to_string()) for k, g in read('subjects_*.tsv').groupby('samples of a person')])
part('one sample left out at a time, nothing to find', lambda: [print(k + '\n' + spread(g, list(g.columns[2:])).to_string()) for k, g in read('single_*.tsv').groupby('scheme')])
part('ten of 400 taxa without signal', lambda: [print(k + '\n' + spread(g, list(g.columns[2:])).to_string()) for k, g in read('panel_*.tsv').groupby('taxa chosen')])
part('reference of cross_cohort', lambda: print(read('reference_*.tsv').round(4).to_string(index=False)))
def own():
    d = read('own_*.tsv')
    for s, g in d.groupby('scheme'):
        t = g.assign(x=[f'{v:.3f} [{a:.3f}, {b:.3f}]' if m != 'seconds' else f'{v:.0f}' for v, a, b, m in zip(g.value, g.lo, g.hi, g.metric)]).pivot(index='model', columns='metric', values='x'); print(s); print(t[['auroc', 'ap', 'balanced', 'sensitivity', 'specificity', 'brier', 'seconds']].to_string())
part('five cohorts', own)
def sk():
    d = pd.concat([pd.read_csv(f, sep='\t', header=None) for f in sorted(glob.glob(f'{out}/sk_*.tsv'))]); d.columns = ['scheme', 'model', 'splits', 'MADAME', 'sklearn', 'mean diff', 'sd diff', 'max |diff|', 'rank corr', 'mean |dp|', 'pooled M', 'pooled sk', 'brier sk', 'brier M']; print(d.round(3).to_string(index=False))
part('scikit-learn on the same folds', sk)
def meta():
    d = read('meta_sim_*.tsv')
    for (w, m), g in d.groupby(['world', 'model'], sort=False):
        line = [f'{w:26s} {m:7s} runs {len(g)}', 'AUROC ' + ' '.join(f'{g[c].mean():.3f}' for c in ('metadata', 'microbiome', 'both'))]
        for x in ('auroc', 'ap', 'brier'): line.append(f'{x} {g[x].mean():+.3f} (above 0 in {(g[x + "_lo"] > 0).sum()}, below 0 in {(g[x + "_hi"] < 0).sum()})')
        print(' | '.join(line))
part('metadata, simulated: both minus metadata', meta)
def crc():
    d = read('meta_crc_*_*.tsv'); d = d[d.metric.isin(['auroc', 'ap', 'brier', 'calibration intercept', 'calibration slope'])]
    d['x'] = [f'{v:+.3f} [{a:+.3f}, {b:+.3f}]' for v, a, b in zip(d.value, d.lo, d.hi)]; print(d.pivot(index=['scheme', 'model', 'what'], columns='metric', values='x').to_string()); print(pd.read_csv(f'{out}/meta_crc_samples.tsv', sep='\t').to_string(index=False))
part('metadata, five cohorts', crc)
