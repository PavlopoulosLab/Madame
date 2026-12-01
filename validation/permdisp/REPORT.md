# PERMDISP: MADAME vs vegan::betadisper + permutest

MADAME `lib/stats/permdisp.ts` (`permdisp`, `betadisper`) against vegan 2.7.8
`betadisper(d, group, type = "centroid")`, `anova(bd)` and `permutest(bd, permutations = 999)` (pairwise = TRUE for 3 groups),
plus `permutest(bd, permutations = 99999)` to pin down the permutation p-value. Distances: Bray–Curtis on relative
abundances; MADAME recomputes them with its own `distanceMatrix` (max |Δ| vs `vegdist` ≤ 5.6e-16).

Note: vegan's default is `type = "median"` (spatial median). MADAME implements `type = "centroid"` (Anderson 2006's
original), so compare with `betadisper(..., type = "centroid")`.

## Results (`compare.out`)

| data (groups) | n | negative eigenvalues | dist. to centroid max abs Δ | F (MADAME / vegan) | parametric p | perm p, 999 (MADAME / vegan) | perm p, 99,999 (MADAME / vegan) |
|---|---|---|---|---|---|---|---|
| dietswap AAM/AFR | 38 | 12 / 12 | 1.9e-15 | 24.18804450 / 24.18804450 | 1.9289647e-05 / same (rel Δ 6e-13) | 0.001 / 0.001 | 0.00001 / 0.00001 |
| ibd_sim Control/IBD | 50 | 15 / 15 | 2.6e-15 | 3.47536273 / 3.47536273 | 0.068410774 / same (rel Δ 8e-13) | 0.063 / 0.063 | 0.06830 / 0.06693 (Δ 1.2 SE) |
| ibd_sim CD/Control/UC | 50 | 15 / 15 | 2.9e-15 | 2.95096488 / 2.95096488 | 0.062046755 / same (rel Δ 2e-12) | 0.046 / 0.070 | 0.06167 / 0.06172 (Δ 0.05 SE) |
| smokers | 73 | 21 / 21 | 2.8e-15 | 0.18249152 / 0.18249152 | 0.67053349 / same (rel Δ 4e-13) | 0.687 / 0.675 | 0.66994 / 0.67140 (Δ 0.7 SE) |

- PCoA eigenvalues (positive and negative, same √ε tolerance as vegan): same number kept, max |Δλ| ≤ 1e-14.
- Group mean distances to centroid (`bd$group.distances`) agree to ≤ 2e-15.
- Pairwise (3 groups): pooled t identical to 6 decimals (CD–Control −0.427156, CD–UC −2.069741, Control–UC −1.937554);
  t-test p identical (0.671810, 0.0494047, 0.0610202); permutation p 0.670/0.042/0.055 vs 0.658/0.046/0.062 (999 perms each,
  within Monte-Carlo error).
- The O(n²) "direct" route (‖xᵢ − c_g‖² = mean_k∈g dᵢₖ² − ½ mean_k,l∈g dₖₗ², used automatically for n > 600) matches vegan to
  ≤ 1.4e-15 on all four datasets, and the eigen route to ≤ 3e-14 on simulated data with n = 300, 800, 1500.

Statistics (distances, F, parametric p) agree to floating-point precision; the parametric p differs only in the
13th significant digit (MADAME's incomplete-beta / log-gamma vs R's `pf`). Permutation p-values use different random
streams (mulberry32 vs R's Mersenne Twister) and agree within Monte-Carlo error. The one visible 999-permutation gap
(ibd_sim 3 groups: 0.046 vs 0.070, true p ≈ 0.0617 from both 99,999 runs) is 2.1 SE for MADAME's run and 1.0 SE for
vegan's run in the opposite direction; with 99,999 permutations the two agree to 0.00005.

The permutation scheme is vegan's: residuals of `lm(distances ~ group)` are permuted and F recomputed
(`F* ≥ F − √ε` counted, p = (count + 1)/(B + 1)); pairwise t-tests permute the raw distances.

Timing (Node, eigen route + 999 permutations): n = 38–73 in < 20 ms; n = 300 0.2 s; n = 800 2 s (eigen); above 600
samples MADAME switches to the direct route (n = 1500: 0.13 s).

## Reproduce

```
cd validation/permdisp
Rscript reference.R                       # writes reference.json (≈ 10 s)
../../app/node_modules/.bin/esbuild compare.ts --bundle --platform=node --format=esm --outfile=../build/permdisp_compare.mjs && node ../build/permdisp_compare.mjs
```
