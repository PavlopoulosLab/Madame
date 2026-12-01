# Validation of the log-ratio signatures (balances)

Generated 2026-12-01 (revised after review). MADAME `codaGlmnet` (app/src/lib/methods/balances.ts) against coda4microbiome 0.2.4 `coda_glmnet` (glmnet 5.2, pROC), with R packages from validation/Rlib.

Reproduce (from validation/):
```
../app/node_modules/.bin/esbuild logratio_balances/bal_run.ts --bundle --platform=node --format=esm --outfile=build/bal_run.mjs
node build/bal_run.mjs inputs                 # 60 most prevalent taxa + outcome per case
Rscript logratio_balances/bal_ref.R ref       # coda_glmnet + cv.glmnet (same folds), also with thresh = 1e-14
THRESH=1e-14 node build/bal_run.mjs run && Rscript logratio_balances/bal_ref.R compare agreement_thresh1e-14.md
node build/bal_run.mjs run                    # MADAME with R's fold ids, default thresh 1e-10
Rscript logratio_balances/bal_ref.R compare   # -> agreement.md
```

## Data
| case | outcome | n | taxa (log-ratios) | folds | cv.glmnet measure |
|---|---|---|---|---|---|
| dietswap | AFR vs AAM (binomial) | 38 | 60 (1770) | 10 | binomial deviance |
| smokers | smoker vs nonsmoker (binomial) | 73 | 60 (1770) | 10 | binomial deviance |
| ibd_auc | IBD vs Control (binomial) | 50 | 60 (1770) | 5 | AUC |
| ibd_gauss | log(calprotectin) (gaussian) | 50 | 60 (1770) | 10 | MSE |

Taxa are the 60 most prevalent features. They are written by `bal_run.ts inputs` and read by R, so both sides use identical matrices.

coda_glmnet draws its folds at random inside cv.glmnet. The R script reproduces them with `set.seed` + `sample(rep(seq(nfolds), length = N))`, then calls `coda_glmnet` with the same seed. It asserts that coda_glmnet's selected taxa and normalised coefficients equal those of the explicit cv.glmnet call, and exports the fold ids to MADAME.

## Agreement
MADAME runs at its default threshold of 1e-10; the full text is in agreement.md (and in agreement_thresh1e-14.md with MADAME at 1e-14). "tight" means glmnet rerun with thresh = 1e-14.

| check | dietswap | smokers | ibd_auc | ibd_gauss |
|---|---|---|---|---|
| λ path (100 values), max rel. diff | 5.9e-15 | 6.2e-15 | 7.5e-15 | 6.6e-15 |
| cvm max diff vs coda_glmnet (thresh 1e-7) | 2.0e-3 | 7.3e-3 | 3.3e-16 | 6.4e-3 |
| cvm max diff vs tight glmnet (median) | 2.3e-4 (9.5e-6) | 1.5e-4 (7.8e-6) | 3.3e-16 (0) | 5.1e-4 (1.3e-5) |
| same, MADAME also at 1e-14 | 2.1e-6 (1.1e-7) | 3.1e-6 (5.5e-8) | 3.3e-16 | 2.7e-6 (9.3e-8) |
| glmnet 1e-7 vs 1e-14 (R's own tolerance noise) | 1.8e-3 | 7.2e-3 | 0 | 6.5e-3 |
| lambda.min index coda / tight / MADAME | 100/100/100 | 31/31/31 | 2/2/2 | 43/43/43 |
| lambda.1se index coda / tight / MADAME | 45/46/46 | 1/1/1 | 2/2/2 | 35/35/35 |
| signature taxa, same set | 21 = 21 | 0 = 0 | 4 = 4 | 16 = 16 |
| max diff normalised coef vs coda | 5.5e-3 | 0 | 3.8e-4 | 1.4e-3 |
| ... vs tight (MADAME 1e-10 / 1e-14) | 5.9e-5 / 3.5e-7 | 0 / 0 | 2.2e-5 / 3.1e-7 | 2.8e-5 / 1.8e-7 |
| lambda.min signature vs tight | 27 = 27, 1.0e-4 | 24 = 24, 9.2e-6 | 4 = 4, 2.2e-5 | 16 = 16, 2.0e-5 |
| apparent AUC / R² (R / MADAME) | 1 / 1 | 0.5 / 0.5 | 1 / 1 | 0.907499 / 0.907537 |
| out-of-fold AUC / correlation (R / MADAME) | 0.966387 / 0.966387 | 0.328829 / 0.5 (by design, below) | 0.578526 / 0.578526 | 0.901617 / 0.901496 |
| out-of-fold linear predictor, max diff | (different λ) | 1.8e-4 | 2.2e-4 | 3.8e-3 |

Run time per full CV (11 λ paths) in Node: 0.26–1.3 s at 1e-10, 0.9–5.3 s at 1e-14.

## Differences explained
- **glmnet's own tolerance.** Its default threshold (1e-7) leaves errors of up to 7e-3 in cvm at the small-λ end of the path. Against converged glmnet, MADAME agrees to 1e-4 (median 1e-5) at its default threshold, and to about 3e-6 in cvm and 3e-7 in coefficients at 1e-14. The AUC case is exact.
- **dietswap lambda.1se 45 vs 46.** Index 46 sits within glmnet's 1e-7 noise of the one-SE cut-off. Converged glmnet also picks 46, with the same 21 taxa. The out-of-fold AUC is identical.
- **Intercepts and predictions** differ by up to 3.8e-3 when the same λ is chosen, for the same tolerance reason. For dietswap the gap is larger because a different λ is chosen.
- **smokers out-of-fold AUC: 0.329 in R, 0.5 in MADAME (deliberate).** lambda.1se picks the null model (no taxa) on both sides, and the out-of-fold predictions themselves agree to 1.8e-4. With an empty signature, these predictions are just each training fold's intercept. That intercept is anti-correlated with the held-out labels, so the AUC falls below chance: an artefact, not a performance. MADAME reports the no-information value instead (AUC 0.5, or correlation 0 for gaussian, matching the apparent R²). The card shows "— no signature (null model)".

## coda_glmnet / cv.glmnet behaviours reproduced
1. `impute_zeros`: if there is any zero, add +1 to the whole matrix (when the smallest positive value is ≥ 1), otherwise add half the smallest positive value. In the app, relative-abundance inputs are passed as proportions (proc.rel), not as MADAME's rounded ×10⁴ pseudo-counts, so the half-minimum rule applies to them as in coda4microbiome.
2. `type.measure = "auc"` becomes the binomial deviance when there are fewer than 10 samples per fold. coda's reported "mean cv-AUC" is then a deviance. MADAME reports the measure used, and the true out-of-fold AUC.
3. cv.glmnet fits each fold on its own λ path (`lambda = glmnet.object$lambda` is assigned after the fold loop). It predicts at the full-data λ by `lambda.interp` linear interpolation, and uses the null model above the fold's λmax.
4. The first λ of an automatic path is fitted as +∞, i.e. the null model. Without this, rounding at λmax changed one fold's AUC from 0.5 to 1.
5. Gaussian: y is scaled by its 1/n SD and λ by the same factor. Path stopping: R² > 0.999 or a change < 1e-5·R²; binomial: deviance ratio > 0.999 or a change < 1e-5. Neither triggered here (100 λ in every case).
6. The SE for the 1-SE rule is computed per fold when there are ≥ 3 samples per fold, and per sample otherwise.

## Other checks (after review)
- The result carries the signature at both λ min and λ 1-SE (`fits`), so switching the rule in the card no longer reruns the CV. `fits['lambda.min']` from a 1-SE run equals a separate `rule: 'lambda.min'` run exactly (dietswap: 27 and 21 taxa).
- These inputs now give clear errors instead of crashes: NaN or infinite abundances, a non-finite outcome, a binomial outcome with one class, a constant numeric outcome, and a CV with no finite error at any λ.
- Gaussian, n = 10, leave-one-out, noise outcome: an empty signature with cvCor 0 (previously an artefact of about −0.7).

## Not identical by design
- MADAME's default folds are stratified (makeFolds); coda's are unstratified and random. On dietswap with seed 1, MADAME gives 13 taxa and CV AUC 0.950, against 21 taxa with coda's folds. With a small group, fewer folds than requested can be used; the card reports the number actually used.
- Empty-signature out-of-fold AUC / correlation: see above.
- coda_glmnet's `covar` offset adjustment is not implemented.
