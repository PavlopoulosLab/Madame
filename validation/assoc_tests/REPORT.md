# Validation of ANOSIM and MiRKAT (lib/stats/assoc.ts)

Generated 2026-12-01 against vegan 2.7.8 (`anosim`, and `boxplot(dis.rank ~ class.vec)` as drawn by `plot.anosim`) and MiRKAT 1.2.3 (`MiRKAT(y, X, Ks, out_type, method = "permutation", omnibus = "permutation")`, `D2K`, `getQ`), on `ibd_sim` (50 samples, `ibd_sim_meta.tsv`) and `dietswap` (38 samples, AAM vs AFR). Distances are computed by the app (`distanceMatrix`) and handed to R as TSV, so the comparison isolates the tests.

Reproduce (from this folder):

    ../../app/node_modules/.bin/esbuild assoc_run.ts --bundle --platform=node --format=esm --log-level=warning --outfile=../build/assoc_run.mjs
    node ../build/assoc_run.mjs dist
    Rscript assoc_ref.R
    node ../build/assoc_run.mjs compare   # -> compare.out
    node ../build/assoc_run.mjs speed     # main-thread cost of Run at n = 1000

p-value checks: (1) exact: the app code runs on the very permutations R used (R's `sample(n)` stream after `set.seed(1)`, consumed in the same order as MiRKAT / anosim, 999 permutations); p must be identical. (2) Monte-Carlo: app RNG vs R with seed 2, 9999 permutations each; difference in SE of the difference, sqrt(2p(1-p)/9999).

## Kernels

D2K (negative eigenvalues set to 0): max |K − MiRKAT::D2K| = 8.6e-16 (Bray–Curtis, 15 negative eigenvalues zeroed, 6.1% of Σ|λ|), 8.1e-16 (Jaccard, 29, 23.0%), 6.8e-13 (Aitchison, max |K| 271, none).

## MiRKAT

Kernels Bray–Curtis, Jaccard, Aitchison. Q vs `MiRKAT:::getQ` with MiRKAT's own null model; R² vs `returnR2`.

| case | max rel diff Q | p exact (app = MiRKAT) | omnibus exact | MC p app / MiRKAT (9999) | MC omnibus |
|---|---|---|---|---|---|
| binary IBD vs Control ~ age + sex + country | 9.2e-15 | 0.001, 0.001, 0.001 | 0.001 | 0.0001/0.0001, 0.0001/0.0002 (0.50 SE), 0.0001/0.0001 | 0.0001/0.0001 |
| binary antibiotics_6m | 8.3e-15 | 0.003, 0.049, 0.001 | 0.002 | 0.0027/0.0034 (0.85 SE), 0.0421/0.0439 (0.62), 0.0002/0.0006 (1.15) | 0.0004/0.0014 (1.95 SE) |
| continuous bmi ~ age + sex | 3.9e-15 | 0.501, 0.888, 0.853 | 0.768 | 0.4951/0.4862 (1.26), 0.8861/0.8852 (0.20), 0.8464/0.8469 (0.10) | 0.7410/0.7343 (1.06) |
| continuous age | 5.2e-15 | 0.328, 0.824, 0.817 | 0.555 | 0.3216/0.3187 (0.44), 0.8240/0.8258 (0.34), 0.8060/0.8044 (0.29) | 0.5445/0.5470 (0.34) |

Kernel R² is identical to 8 significant digits in all cases. The largest MC gap (antibiotics omnibus, 1.95 SE) is 4 vs 14 exceedances near p = 0.001, where the normal SE is rough. The exact-permutation omnibus for that case is identical.

## ANOSIM

Compared with `vegan::anosim`. The rank boxes are compared with `boxplot(dis.rank ~ class.vec, plot = FALSE)`: whiskers, Tukey hinges, median and the number of outliers, per class.

| data, distance | R app = vegan | abs diff | p exact | MC p app / vegan | rank boxes (outliers) |
|---|---|---|---|---|---|
| ibd subtype (3 groups), Bray–Curtis | 0.615753376723 | 5.6e-16 | 0.001 = 0.001 | 0.0001/0.0001 | identical (4) |
| ibd diagnosis, Jaccard | 0.165274755749 | 3.6e-16 | 0.001 = 0.001 | 0.0001/0.0001 | identical (8) |
| ibd country (4 groups), Aitchison | 0.00229011028104 | 1.9e-16 | 0.422 = 0.422 | 0.4398/0.4428 (0.43 SE) | identical (0) |
| dietswap AAM vs AFR, Bray–Curtis | 0.406065316300 | 6.1e-16 | 0.001 = 0.001 | 0.0002/0.0001 (0.71 SE) | identical (18) |
| dietswap AAM vs AFR, Jaccard (ties) | 0.331082722106 | 6.1e-16 | 0.001 = 0.001 | 0.0001/0.0001 | identical (0) |

## Worker pipeline

`assocTests` builds the distances in the worker from what the card sends: the rel / CLR columns and, for UniFrac, the tree source and the count columns of the samples used. On ibd_sim, it was run with 6 distances (the 3 basic ones plus Unweighted, Weighted and Generalised UniFrac on a fixed test tree), on 33 of the 50 samples. ANOSIM used a further subset of those samples and MiRKAT used another. R, Q and p were identical (difference 0) to running `anosim` / `mirkat` directly on the app's full n×n matrices restricted to the same samples. The omnibus was 0.005 in both. UniFrac itself is validated in `../phylo`.

## Speed

Measured in Node.

- MiRKAT, 4 kernels, 999 permutations: 0.3 s at n = 200 and 2.0 s at n = 500.
- ANOSIM: 0.08 s at n = 200 and 0.5 s at n = 500, per distance.
- Main-thread cost of pressing Run at n = 1000 samples and 2000 taxa: 58 ms to build the arguments, plus about 93 ms for the structured clone. Before this change, the main thread computed the distance matrices themselves: about 7 s for the three basic distances and up to 14 s for each UniFrac.
- In the worker, the three basic distances take 8.9 s at that size.

## Notes

- **p-value formulas.** MiRKAT's p is 1 − (rank − 1)/(nperm + 1) with average ranks, and the omnibus is rank(minP)[1]/(nperm + 1). The app uses the same formulas, so ties are handled identically. The omnibus is a permutation-calibrated min-p: it accounts for having tried several kernels, at a small cost in power compared with knowing the best kernel in advance.
- **Kernel R².** It ignores covariates, as in MiRKAT. For a binary y, the standardised deviance residuals of glm(y ~ 1) equal the standardised y.
- **Covariates.** buildDesign's treatment coding and `model.matrix(~ ., X)` give the same column space, hence identical residuals. Aliased columns are dropped by Gram–Schmidt, as MiRKAT drops them after a pivoted QR.
- **Residual permutation.** Like MiRKAT, the app permutes the residuals of the covariate model. When the covariates are related to community composition, the permuted residuals are no longer orthogonal to the covariates, so the test is approximate and tends to be conservative. With a binary outcome, the logistic residuals have unequal variances and are not strictly exchangeable.
- **Small n.** For very small n, vegan enumerates all permutations (when fewer than 5040 exist, i.e. n ≤ 6). The app always samples permutations at random, so its p is a valid Monte-Carlo estimate but not vegan's exact value there.
- **Missing group values.** The card leaves out samples with a missing group value ('NA', '', 'unknown' and the like) when ANOSIM tests all groups, and it reports how many were left out.
- **Card rendering.** The card was server-rendered (react-dom/server, with the worker task run synchronously) on ibd_sim, for "CD vs Control" and for "all groups" with 2 samples set to NA. The table, the three SVGs, the "48 samples; 2 without a subtype value left out" note and the cannot-run messages all render.

## Help text

Community association tests ask whether overall community composition is related to an outcome. ANOSIM (Clarke 1993) compares the ranks of distances between and within groups (R ≈ 0: no separation; R → 1: groups fully separated). MiRKAT (Zhao et al. 2015) turns each distance into a kernel and tests a binary or numeric outcome adjusted for covariates; its omnibus p combines the chosen distances and already accounts for trying several. Both use permutation p-values, so the smallest possible p is 1/(permutations + 1), and both can respond to differences in spread (dispersion) as well as in location.
