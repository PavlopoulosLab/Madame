# Neutral community model: MADAME vs R (fitting procedure of Burns et al. 2016)
MADAME code: app/src/lib/methods/neutral.ts (neutralRun, neutralModel, rarefyTo, rhyper). The worker task `neutral` calls neutralRun.

The reference is neutral_ref.R. It follows the description of Burns et al. 2016 (minpack.lm 1.2.4 nlsLM, start m = 0.1; Hmisc binconf wilson) on R 4.6.2. Both sides fit the same table: the runner writes in_<id>.tsv, the exact taxa × samples matrix it fitted.

Reproduce (from validation/): `../app/node_modules/.bin/esbuild --bundle --platform=node --format=esm neutral_model/neutral_run.ts --outfile=build/neutral_run.mjs && node build/neutral_run.mjs && Rscript neutral_model/neutral_ref.R`

The reference runs twice: as published (default tolerances, m_Burns_default) and converged (ftol = ptol = 1e-15, m_R). Default nlsLM stops up to 7e-5 (relative) short of the optimum, so MADAME is compared with the converged fit. Full numbers are in comparison.tsv.

| data | m (R) | m rel diff | vs Burns default | R² (R) | R² diff | max diff pred/lwr/upr | classes |
|---|---|---|---|---|---|---|---|
| smokers all 73×200 | 0.04869722 | 7.5e-8 | 6.9e-5 | 0.577128 | 1.1e-13 | 2.0e-8/2.1e-8/1.8e-8 | 200/200 (92/66/42) |
| smokers rarefied 73×181 (depth 78) | 0.4175671 | 3.3e-8 | 1.0e-5 | 0.810366 | 4.0e-14 | 6.7e-9/7.4e-9/5.8e-9 | 181/181 (24/151/6) |
| ibd_sim 50×61 | 0.002202287 | 2.4e-8 | 3.3e-6 | 0.448209 | 2.5e-14 | 7.5e-9/7.7e-9/6.6e-9 | 61/61 (35/15/11) |
| selex 14×1600 | 0.002155540 | 4.7e-7 | 2.5e-5 | −0.848563 | 1.4e-12 | 1.5e-7/1.4e-7/1.1e-7 | 1600/1600 (280/1135/185) |

- p and freq agree to 2.2e-16. SSE at both m values agrees to 13–15 digits. SE(m) agrees to 1e-6.
- pbeta/Wilson at the same m: 1.5e-13, 5.0e-14, 4.1e-14 and 1.3e-12 for the predictions; 4e-14 to 1.5e-12 for the bounds.
- The remaining 2e-8 to 5e-7 difference in m is the resolution of the fit (flat SSE, pbeta accurate to about 1e-13). R's own default fit is 50–900× further from the optimum.
- Classification on both sides: above if freq > upr + 1e-9, below if freq < lwr − 1e-9. A strict rule calls freq = 1 ties "above" in R (above_R_strict: selex 290, ibd_sim 38).
- Degenerate fits (dietswap all and AFR; boundary 'high'): SSE falls without bound as m grows.
  - nlsLM "converges" at m = 8.3e7 and 1.1e8, with SE 1.9e11 and 4.8e11. MADAME stops at m = 1000.
  - R² is 0.665 vs 0.669 and 0.543 vs 0.546. Classes agree 109/113 and 107/111.
  - This is a different point on a flat ridge, not a computational difference. The card says so and shows m as "≥ 1000".

## Rarefaction sampler
The card rarefies with rarefyTo: each sample is a multivariate hypergeometric draw to the smallest sample total, built as a chain of univariate draws (rhyper). rhyper is numpy's Generator sampler: direct simulation for fewer than 10 draws from either end, HRUA ratio-of-uniforms otherwise.

Univariate check: 2e5 draws in each setting, chi-square against dhyper (bins pooled to expected ≥ 5).

| good/bad/sample | p | mean z | var ratio |
|---|---|---|---|
| 5/20/7 | 0.38 | 0.18 | 1.000 |
| 30/70/50 | 0.84 | −0.96 | 0.998 |
| 400/600/300 | 0.62 | −0.74 | 0.997 |
| 3/997/990 | 0.93 | 0.99 | 0.988 |
| 9e5/1e5/1000 | 0.95 | −0.11 | 0.997 |
| 12000/88000/20000 | 0.28 | 1.18 | 1.001 |
| 50/1e6/20000 | 0.47 | 0.97 | 1.000 |
| 2e5/8e5/999990 | 0.15 | 1.95 | 0.996 |

(rhyper_check.tsv)

Multivariate check: 5000 rarefactions of 3 smokers samples to depth 1531.
- Per-taxon z of the mean against the hypergeometric mean: mean 0.036, mean z² 0.970, KS p = 0.874 vs N(0, 1). Sample variance / hypergeometric variance: median 1.001 (0.953–1.066).
- The smallest sample is returned unchanged in all 5000 draws (77 cells, variance 0).

Speed on 2000 taxa × 1000 samples:
- rarefyTo: 476, 516 and 481 ms at about 2e4, 1e5 and 1e6 reads per sample.
- The pool rarefy in lib/core/process: 257 and 1538 ms, too slow to run at 1e6.

The neutral fit takes 1–16 ms on these tables and 64 ms on 5000 × 200. Both run in a worker.

## Edge cases
- When every taxon is in every sample (SST = 0), R² is NaN, shown as '—' with a note.
- Rarefied with a sample that has no reads gives a specific message instead of a fit.
