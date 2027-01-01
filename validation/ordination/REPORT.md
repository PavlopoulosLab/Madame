# db-RDA, robust Aitchison PCA, community types and source tracking: validation

## db-RDA (`app/src/lib/stats/ordination.ts`, `dbrda`)

Compared with `vegan::dbrda(vegdist(dune) ~ A1 + Management, data = dune.env)` and `anova(…, permutations = 999)`.

```
total 4.299022 vs 4.299022; constrained 1.909481 vs 1.909481; F 2.99662 vs 2.99662; p 0.001 vs 0.002
constrained eigenvalues max |Δ| 2.66e-15; unconstrained (incl. negative) max |Δ| 8.05e-16 over 15
```

Inertia, F and all constrained and unconstrained eigenvalues (including the negative ones that Bray–Curtis produces) are identical. The permutation p-values differ only by the random permutations. The app does not show the unconstrained eigenvalues; `dbrdaResidualEigen` computes them for this comparison.

## Robust Aitchison PCA (`rpca`)

This is a port of gemelli's `rpca` (DEICODE): `matrix_rclr`, then OptSpace with gemelli's exact procedure:
- rescaling and the rank-k SVD start;
- Grassmann-manifold gradient descent with Armijo line search, 5 iterations;
- least-squares singular values;
- re-centring and SVD of the completed matrix.

The distances are Euclidean between the OptSpace sample loadings, as in gemelli. Compared with gemelli (Python) on the Twins counts (278 samples × 130 genera, rank 3):

```
max |Δ distance| 3.11e-14; Procrustes r of sample scores 1.000000; proportion explained 0.4900/0.3855/0.1246 vs 0.4900/0.3855/0.1246
```

The two are identical.

## Dirichlet-multinomial mixtures (`app/src/lib/methods/dmm.ts`)

This is a port of DirichletMultinomial's `dmn` C code (`dirichlet_fit_main.c`):
- the GSL MT19937 generator and `gsl_rng_uniform_int`, so the same seed gives the same start;
- soft k-means (β = 50) initialisation;
- EM with BFGS on λ = log α under Gamma(0.1, 0.1) priors;
- the full Hessian for the Laplace approximation;
- the package's own NLE, LogDet, Laplace, BIC and AIC definitions.

Speed: within an optimisation, sums over samples are grouped by each taxon's distinct count values, and each type's BFGS curvature is warm-started across EM iterations. This takes K = 1…5 from hours to 3.6 s without changing the optimum.

```
K=1: Laplace 39227.38 vs dmn 39227.36; BIC 39527.91 vs 39527.91; AIC 39292.11 vs 39292.11
K=2: Laplace 38872.44 vs dmn 38872.47; BIC 39588.93 vs 39588.93; AIC 39115.53 vs 39115.53; ARI of assignments 1.000
K=3: Laplace 38854.27 vs dmn 38854.27; BIC 40001.15 vs 40001.15; AIC 39290.14 vs 39290.14; ARI of assignments 1.000
K=4: Laplace 38838.42 vs dmn 38838.44; BIC 40425.31 vs 40425.31; AIC 39476.69 vs 39476.69; ARI of assignments 1.000
K=5: Laplace 38968.28 vs dmn 38968.29; BIC 41000.85 vs 41000.85; AIC 39814.62 vs 39814.62
best K by Laplace: 4 vs dmn 4
```

BIC and AIC are identical. The Laplace values agree within 0.03, the size of BFGS's gradient tolerance. With the same seed, the community assignments are identical (adjusted Rand index 1). Both choose four community types, the number Holmes et al. (2012) report for these data.

## Source tracking (`app/src/lib/methods/sourceTracking.ts`)

Since January 2027 MADAME has its own version of the FEAST model. It was written from the article and its supplement (Shenhav et al. 2019), without the source code of the R package. The article does not say how the unknown source starts, so MADAME has its own rule: the unknown source may hold only taxa that no source has, or that the sink has clearly more of (2.5 standard errors) than the sources explain. Nothing is random, so a result can be repeated exactly.

Test with 10 sinks mixed from known shares of 4 Twins samples and an unseen fifth sample (`sources_check.out`):

| | r with the truth | mean absolute error |
|---|---|---|
| MADAME | 0.913 | 0.050 |
| FEAST R package | 0.846 | 0.064 |

MADAME and the package agree with r = 0.948. MADAME is closer to the truth in 6 of 10 sinks. **This is no proof that it is better**: most of the gain comes from one sink (without it 0.915 and 0.900), and the difference is not significant (P = 0.22).

The unknown share is a cautious estimate. In this test its mean is 0.046 and the truth is 0.169. In simulations with sources that are clearly different it is right (0.49 for a true 0.50), with real gut samples it is too low (0.36), and with very similar sources much too low (0.17).

## Reproduce

```
Rscript reference.R                    # vegan, DirichletMultinomial, FEAST (saved output)
../pyenv/bin/python gemelli_ref.py     # gemelli (pip install gemelli into ../pyenv; iow needs --no-build-isolation)
npx --prefix ../../app esbuild compare.ts --bundle --platform=node --format=esm --outfile=../build/ord_compare.mjs && node ../build/ord_compare.mjs
npx --prefix ../../app esbuild sources_check.ts --bundle --platform=node --format=esm --outfile=../build/sources_check.mjs && node ../build/sources_check.mjs > sources_check.out
```
