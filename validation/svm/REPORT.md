# Validation of the support vector machines

Generated 2027-01-01. Code: `app/src/lib/ml/learners/svm.ts`. References: scikit-learn 1.9.1 (`SVC`) and e1071 1.7.17 in R 4.6.2 (`svm`). Both contain LIBSVM, so they are two interfaces to one solver and not two independent ones. The duality gap in point 1 is a check that needs no other program.

**Question.** Does MADAME find the same classifier as LIBSVM, for the linear and the radial kernel, and does the whole procedure (screen, scale, search on inner folds, last fit) give the same predictions as the same procedure written in Python?

**Method.** MADAME solves the dual problem of the C-SVC by sequential minimal optimisation with the second-order choice of the working pair (Fan, Chen & Lin 2005), as LIBSVM does. Two things differ: there is no shrinking, and kernels are kept in double precision (LIBSVM keeps them in single precision). The stopping rule is the same, with the same default tolerance of 0.001.

**Tolerance.** The solution of a convex problem is unique in its objective and in its decision values (the intercept can be free, see below), so both programs must agree up to the stopping rule. With a strict rule (1e-8) what remains is the single precision of LIBSVM's kernels, about 6e-8 per entry, enlarged by C and by the number of samples. We ask for 1e-9 in the relative objective, 1e-4 of the largest decision value, no sample in another class, and the same support vectors unless samples are repeated. With the default rule (1e-3) decision values may differ by a few thousandths.

## 1. One fit

Nine tables: separable; overlapping; 1 case to 9 controls; 60 samples with 300 features; pure noise; 50 samples three times each with 8 of the copies labelled the other way; circles; XOR; and the species of four colorectal cancer cohorts, standardised as in the app. Settings: linear and radial kernel with three values of gamma (1/4, 1 and 4 times scikit-learn's default), C of 0.01, 1 and 30, without and with balanced class weights. That makes 216 fits per tolerance. Each model also predicts 100 new samples (for the cancer table, the fifth cohort).

| Strict rule, 216 fits | scikit-learn | e1071 |
|---|---|---|
| largest relative difference of the objective | 2.2e-11 | 2.2e-11 |
| largest difference of a decision value for new samples, relative to the largest decision value | 6.3e-5 | 6.3e-5 |
| new samples put in another class | 0 of 21,600 | 0 of 21,600 |
| samples that are a support vector in one program only, eight tables without repeated samples | 0 of 24,999 | 0 of 24,999 |

- The sum of the dual and the primal objective is at most 1.7e-6 of the primal one in MADAME, and 1.1e-4 in scikit-learn. At the exact optimum it is 0. So the solutions are right by themselves and not only equal to the reference.
- In 54 of the 216 fits every support vector is at its bound. Then every intercept in an interval is optimal. Both programs take the middle of the interval, and the results agree there too (5.8e-8).
- With repeated samples the weight can be shared between identical samples in many ways. 644 of 2,388 support vectors differ there, while objective, decision values and classes agree. This is a property of the problem. A list of support vectors is therefore not shown in the app.

With the default rule (1e-3), against scikit-learn: objective within 2.5e-6, decision values within 0.003, 0 of 21,600 new samples in another class, 14 of 24,974 support vectors different. The duality gap is then up to 18% of the objective in MADAME and 15% in scikit-learn (60 samples, 300 features, C = 30); the rule looks at the margins and not at the gap.

All fits converged. The longest needed 729,415 steps (linear kernel, overlapping classes, C = 30, strict rule). The linear kernel with a large C is the slow case, which is why the search of the app stops at C = 1.

## 2. The whole procedure

Each of the five colorectal cancer cohorts is predicted by models trained on the other four (species found in all five cohorts), with the same five inner folds in both programs: abundance screen and standardisation on each training part, 9 values of C for the linear kernel and 30 pairs of C and gamma for the radial kernel, mean AUROC over the inner folds, the first of equal settings, last fit. Without and with class weights: 20 analyses.

- In 19 of 20 both programs choose the same setting. Decision values then agree within 0.0016, and the AUROC within 0.0004.
- In one (YuJ_2015 left out, radial kernel, no weights) two settings are almost equal in the inner folds: the mean AUROC differs by 0.0002 in scikit-learn, and the small differences of the stopping rule turn the order. MADAME takes C = 1 with gamma 0.0033 and gives an AUROC of 0.8760 in the left-out cohort; scikit-learn takes the other setting and gives 0.8782. Single decision values differ by up to 0.38. The chosen setting of a flat search is not a finding, with either program.

These AUROCs compare programs. Performance in cohorts that the model has not seen is the subject of `validation/cross_cohort`.

## 3. Nothing to learn

100 tables of pure noise (60 samples, 30 features), a full fit on each, 200 new samples:

| Kernel | AUROC in new samples (SE) | AUROC of the inner scores at the chosen setting (SE) |
|---|---|---|
| Linear | 0.501 (0.004) | 0.531 (0.010) |
| Radial | 0.506 (0.004) | 0.551 (0.009) |

New samples are predicted at chance. The inner scores are too good, more so with 30 settings than with 9, because the setting was chosen on them. They are used for the calibration of probabilities and for a threshold, never as a result, and a calibration fitted on them will be slightly too confident.

## 4. Time

Processor time of a complete fit (search on five inner folds and the last fit) in Node on an Apple laptop that was running other work; expect differences of a factor of two.

| Table | Linear | Radial |
|---|---|---|
| 551 samples x 200 features | 0.8 s | 0.6 s |
| 150 samples x 80 features | 0.04 s | 0.06 s |
| 1,500 samples x 100 features | 3.8 s | 3.1 s |

All pairs of training samples are held in memory: 2.4 MB per kernel for 551 samples, 200 MB for 5,000. Above 5,000 training samples the app refuses with a message.

## What this does not show

Two classes only. C up to 30, gamma up to four times the default in point 1. No other solver than LIBSVM was compared. Decision values are distances without a unit; the probabilities that the app derives from them (Platt scaling) are not tested here. That both programs agree says nothing about how useful the classifier is.

## Files

`results.json` holds all comparisons. To repeat, from `validation/svm/`:

```bash
../../app/node_modules/.bin/esbuild svm_run.ts --bundle --platform=node --format=esm --outfile=work/svm_run.mjs && node work/svm_run.mjs
R_LIBS=../Rlib Rscript svm_reference.R
../pyenv/bin/python svm_reference.py
```
