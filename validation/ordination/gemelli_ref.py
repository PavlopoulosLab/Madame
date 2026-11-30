# gemelli RPCA reference on the Twins counts (taxa x samples), default parameters (rank 3).
import json, numpy as np, pandas as pd
from biom import Table
from gemelli.rpca import rpca
df = pd.read_csv('twins_counts.tsv', sep='\t', index_col=0)
tab = Table(df.values.astype(float), list(df.index), list(df.columns))
ord_res, dist = rpca(tab, n_components=3, min_sample_count=0, min_feature_count=0, min_feature_frequency=0)
samples = ord_res.samples.loc[list(df.columns)].values
json.dump({'samples': samples.tolist(), 'prop': ord_res.proportion_explained.values.tolist(), 'dist': dist.filter(list(df.columns)).data.tolist(), 'ids': list(df.columns)}, open('gemelli_ref.json', 'w'))
print('gemelli done', samples.shape)
