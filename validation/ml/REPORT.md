# Validation of the machine-learning module

Generated 2026-11-30. R 4.5, glmnet 5.2, pROC 1.19.1, PRROC, SIAMCAT (local library in `validation/Rlib`).

1. **Elastic-net logistic regression vs `glmnet`.** Simulated data (n = 80, p = 30, 5 true signals), 12 fits (alpha 1 / 0.5 / 0.1 × lambda 0.2 / 0.08 / 0.03 / 0.01), `standardize = FALSE`, `thresh = 1e-14`. Maximum absolute coefficient difference 2.5e-7 over all fits (per fit 1e-9 to 2.5e-7): the same solution up to the convergence tolerance.
2. **AUROC and DeLong 95% CI vs `pROC`.** AUC 0.783208 vs 0.783208; DeLong CI [0.680476, 0.885940] in both: identical.
3. **Area under the precision-recall curve vs `PRROC`.** MADAME reports average precision (the step-wise sum used by scikit-learn) 0.7368; PRROC gives 0.7372 (integral) and 0.7377 (Davis-Goadrich interpolation). The small gap is the expected difference between the step-wise and interpolated definitions.
4. **Whole cross-validation pipeline vs `SIAMCAT`** (abundance filter 0.001, `log.std` normalisation with `log.n0 = 1e-5` and `sd.min.q = 0.1`, LASSO, 5-fold CV × 5 repeats, three seeds):

   | Dataset | n | SIAMCAT AUROC (3 seeds) | MADAME AUROC (3 seeds) |
   |---|---|---|---|
   | smokers (upper airway, Charlson 2010) | 73 | 0.797, 0.792, 0.802 (mean 0.797) | 0.802, 0.794, 0.796 (mean 0.797) |
   | dietswap (AFR vs AAM, O'Keefe 2015) | 38 | 0.908, 0.933, 0.922 (mean 0.921) | 0.944, 0.947, 0.938 (mean 0.943) |

   The two tools agree on the larger dataset. On the small one MADAME is slightly higher because it picks lambda by inner-CV AUROC, while SIAMCAT picks the lambda with the best training accuracy that keeps at least 5 features. On easy simulated data this makes SIAMCAT stop earlier along the path (0.94 vs 1.00).

Reproduce (from `validation/`):

```bash
npx esbuild ml/core_check.ts --bundle --platform=node --outfile=build/ml_core.mjs && node build/ml_core.mjs
Rscript ml/core_ref.R
npx esbuild ml/cv_real.ts --bundle --platform=node --outfile=build/ml_cv_real.mjs && node build/ml_cv_real.mjs
Rscript ml/cv_real_siamcat.R
```
