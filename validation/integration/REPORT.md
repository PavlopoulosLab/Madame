# Multi-omics integration: validation

`app/src/lib/methods/integration.ts` links the microbiome to a second table measured on the same samples.

## Data

`mixOmics::nutrimouse`: 40 mice, 120 hepatic genes (X) and 21 hepatic lipids (Y).

## References and results

| Statistic | R reference | Result |
|---|---|---|
| Spearman r and p (315 gene × lipid pairs) | `cor.test(method = "spearman", exact = FALSE)` | r identical (6.7e-16); p identical (relative difference 5.8e-12) |
| Pearson r and p | `cor.test(method = "pearson")` | r identical; p identical (relative difference 5.9e-12) |
| Mantel statistic, Pearson and Spearman | `vegan::mantel` on `dist(scale(X))`, `dist(scale(Y))` | 0.191950 / 0.175962, identical; permutation p 0.007 vs 0.004 and 0.011 vs 0.007 (random permutations) |
| Procrustes (PROTEST, symmetric, 3 PCA axes) | `vegan::protest` | r 0.512004 and m12² 0.737852, identical; p 0.001 vs 0.001 |
| sparse PLS, canonical (ncomp 2, keepX 25, keepY 5) | `mixOmics::spls(mode = "canonical")` | loadings identical (≤ 7.2e-16, same 25 + 5 variables selected per component); variates identical (≤ 6.2e-15) |

```
spearman cor.test, 315 pairs: max |Δr| 6.66e-16, max |Δp| 1.56e-12, max relative Δp 5.75e-12
pearson  cor.test, 315 pairs: max |Δr| 6.66e-16, max |Δp| 5.92e-13, max relative Δp 5.94e-12
Mantel Pearson  r 0.191950 vs vegan 0.191950; p 0.007 vs 0.004 (permutation)
Mantel Spearman r 0.175962 vs vegan 0.175962; p 0.011 vs 0.007
PROTEST r 0.512004 vs vegan 0.512004; m12² 0.737852 vs 0.737852; p 0.001 vs 0.001
  spls loadings X comp 1: max |Δ| 6.66e-16; nonzero 25 vs 25
  spls loadings X comp 2: max |Δ| 5.13e-16; nonzero 25 vs 25
  spls loadings Y comp 1: max |Δ| 7.22e-16; nonzero 5 vs 5
  spls loadings Y comp 2: max |Δ| 7.22e-16; nonzero 5 vs 5
  spls variates X comp 1: max |Δ| 5.77e-15; nonzero 40 vs 40
  spls variates X comp 2: max |Δ| 5.77e-15; nonzero 40 vs 40
  spls variates Y comp 1: max |Δ| 5.33e-15; nonzero 40 vs 40
  spls variates Y comp 2: max |Δ| 6.22e-15; nonzero 40 vs 40
  iterations 5, 7
```

## Notes

- **sPLS.** The port follows `mixOmics:::sparse.mint.block_iteration` for two blocks with the Horst scheme: SVD initialisation, alternating `X'·t_Y` and `Y'·t_X` updates, `soft_thresholding_L1` (keep the `keepX` largest |loadings| and shrink them by the largest dropped one), l2 normalisation, convergence when the change in loadings is below 1e-6, then canonical deflation. Loadings are compared up to sign, since the sign of a singular vector is arbitrary.
- **Spearman p-values.** Current R (≥ 4.x) computes them with `exact = FALSE` as the t approximation on r. Earlier R versions applied a `q − 1` step for negative correlations.
- **Permutation p-values** (Mantel, PROTEST) differ from vegan only by the random permutations drawn.

## Reproduce

```
Rscript reference.R
npx --prefix ../../app esbuild compare.ts --bundle --platform=node --format=esm --outfile=../build/integ_compare.mjs && node ../build/integ_compare.mjs
```
