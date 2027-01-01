# Validation of the model comparison

Generated 2027-01-01. Code: `app/src/lib/ml/{plan,evaluate,metrics,calibrate}.ts`. References: scikit-learn 1.9, pROC, PRROC, R's glm. The solvers and trees of the single models have their own reports (`../ml`, `../random_forest`, `../svm`, `../gradient_boosting`). Run everything: `sh model_comparison/run_all.sh` from `validation/`. Unit tests: `app/src/test/bugs_ml_engine.ts`.

Negative results are kept. The two that matter most: **the 95% intervals are too narrow** (section 3), and **leaving out one sample at a time gives an AUROC far below 0.5 when there is nothing to find** (section 5).

## 1. Metrics, calibration, Platt scaling

300 random sets of predictions (20 to 200 samples, 10 to 90% cases, with ties), each also with repeated samples as in a bootstrap.

| Quantity | Reference | Largest difference |
|---|---|---|
| AUROC | scikit-learn, pROC | 2e-16, 1e-15 |
| Average precision | scikit-learn | 9e-16 |
| Sensitivity, specificity, accuracy, balanced accuracy, precision, F1, MCC | scikit-learn | 0 |
| Brier score | scikit-learn | 3e-16 |
| Calibration intercept (slope held at 1), calibration slope | glm | 1e-14, 1e-13 |
| Probabilities after Platt scaling | BFGS on the same loss, scikit-learn | 1e-8, 9e-8 |

- Average precision is the step-wise area. PRROC's interpolated area is another definition: it differs by 0.009 on average, up to 0.14 in small sets.
- Four sets have no calibration slope because the predictions separate the classes completely or almost; glm stops at an arbitrary large number there, MADAME says "not defined".
- Where nobody is called a case, precision and MCC are "not defined" in MADAME and 0 in scikit-learn. None of these sets had that case; it is in the unit tests.
- In 18 sets the fitted Platt slope is negative. MADAME then uses a slope of practically zero, so that the order of the scores is kept. This differs from scikit-learn on purpose.

## 2. Same analysis in scikit-learn

Five colorectal cancer cohorts, 551 samples, 232 species. Same samples, outer folds and inner folds, same preparation and search; the solvers, trees and random draws are those of scikit-learn. Mean AUROC over the test sets (5 cohorts left out, or 2 × 5 folds).

| Model | Cohort left out: MADAME | scikit-learn | largest difference in one test set | 5-fold: MADAME | scikit-learn | largest difference |
|---|---|---|---|---|---|---|
| LASSO | 0.787 | 0.786 | 0.001 | 0.811 | 0.811 | 0.001 |
| Elastic net | 0.785 | 0.785 | 0.001 | 0.813 | 0.812 | 0.002 |
| Ridge | 0.791 | 0.791 | 0.001 | 0.826 | 0.826 | 0.005 |
| Random forest | 0.778 | 0.784 | 0.021 | 0.828 | 0.827 | 0.016 |
| Linear SVM | 0.780 | 0.780 | 0.000 | 0.820 | 0.820 | 0.000 |
| RBF SVM | 0.767 | 0.770 | 0.014 | 0.814 | 0.814 | 0.000 |
| Gradient boosting | 0.785 | 0.777 | 0.033 | 0.837 | 0.833 | 0.021 |

The forest and boosting draw random numbers, so single test sets differ. Boosting here has an L2 penalty on its leaves that scikit-learn's version does not have; probabilities differ by 0.08 to 0.10 on average, so this is agreement in performance, not the same model. The RBF SVM chose another setting in one of the five cohorts.

The leave-one-study-out result of `../cross_cohort` (panel of each training set, seed 1) comes out of this engine cohort by cohort to all printed digits: mean AUROC LASSO 0.787, elastic net 0.784, ridge 0.789, forest 0.788 (`reference.tsv`).

## 3. Nothing to find: labels moved within each cohort

Two cohorts (211 samples), 5-fold, 40 permutations.

| | LASSO | Elastic net | Ridge | Forest | Linear SVM | RBF SVM | Boosting | Chosen in the training folds | Best row of the table |
|---|---|---|---|---|---|---|---|---|---|
| Mean AUROC | 0.497 | 0.501 | 0.501 | 0.482 | 0.494 | 0.489 | 0.492 | 0.496 | **0.538** |
| Standard error | 0.008 | 0.008 | 0.007 | 0.006 | 0.009 | 0.007 | 0.007 | 0.007 | 0.006 |

- No model is above 0.5. The forest is a little below (2.8 standard errors). Cross-validation is known to lean this way: a test set with more cases leaves a training set with fewer.
- The model chosen inside the training folds has no optimism. The best of seven rows, picked afterwards, looks 0.04 better than it is.
- **Intervals are too narrow.** The 95% interval of a single run leaves out 0.5 in 32 of 280 cases (11%; 5% expected), and the interval of the difference between two models leaves out 0 in 86 of 840 (10%). The bootstrap resamples the test subjects and takes the fitted models as given; it does not know that another sample would have given other models. An interval that just misses 0.5 or 0 is weak evidence.

## 4. Leakage

- For all seven models on real data: reversing the labels of the left-out cohort changes neither the model nor its predictions; replacing its abundances by noise leaves the model, its threshold and its calibration as they were; a test sample scored alone gets the same score. The same changes do alter the model that trains on these samples, so the probe is able to fail.
- Ten of 400 taxa without any signal (60 samples, 20 runs): chosen again in every training set, the AUROC is 0.51 (ridge), 0.51 (forest), 0.50 (linear SVM). Chosen once with all samples, it is 0.82, 0.81 and 0.85. MADAME does the first.
- 40 people with 4 samples each, group of a person drawn at random (20 runs): kept together, the models reach 0.45 to 0.48. Not kept together, they reach 0.73 (LASSO) to 0.90 (forest) by recognising people. MADAME warns about this.

## 5. One sample left out at a time

40 samples, nothing to find, 20 runs: mean AUROC 0.39 (LASSO), 0.32 (ridge), 0.22 (linear SVM), single runs down to 0. Five-fold on the same data: 0.51, 0.51, 0.48. Without the left-out sample its own group is slightly rarer in training, so every prediction leans the wrong way. The page says so when this scheme is chosen.

## 6. The five cohorts

Pooled over all samples, 95% bootstrap interval (`five_cohorts.tsv` has all metrics). "5-fold" is the mean of two repeats.

| Model | AUROC, cohort left out | Brier | AUROC, 5-fold | Brier |
|---|---|---|---|---|
| LASSO | 0.795 [0.755, 0.831] | 0.182 | 0.809 [0.772, 0.840] | 0.178 |
| Elastic net | 0.793 [0.752, 0.829] | 0.184 | 0.810 [0.773, 0.843] | 0.180 |
| Ridge | 0.792 [0.752, 0.830] | 0.188 | 0.825 [0.789, 0.857] | 0.176 |
| Random forest | 0.791 [0.749, 0.826] | 0.187 | 0.829 [0.792, 0.861] | 0.167 |
| Linear SVM | 0.782 [0.741, 0.819] | 0.191 | 0.818 [0.782, 0.852] | 0.174 |
| RBF SVM | 0.765 [0.723, 0.804] | 0.199 | 0.814 [0.777, 0.847] | 0.176 |
| Gradient boosting | 0.794 [0.755, 0.830] | 0.190 | 0.829 [0.793, 0.860] | 0.167 |

The more complex models do not predict an unseen cohort better than the LASSO.

## 7. In the browser

200 samples × 200 taxa, seven models, 5-fold, three shuffles per taxon, in a Web Worker of Chrome: the page was never blocked for more than 17 ms, progress only rises, and cancelling ends the worker at once. The same run on all 551 samples in Node.js used at most 189 MB.

## Limits

- The tables of sections 3 to 5 were renewed after the solver of the LASSO and the elastic net was replaced (`../ml`). Where the strongest penalty keeps no taxon, all samples now get exactly the same probability and count as ties. Values of the linear SVM in sections 4 and 5 changed too: they came from an earlier version of that model.
- One seed for the real data. The permutations use two cohorts and one repeat.
- Inner scores of a forest are out-of-bag votes, those of the other models come from inner folds at the best setting. The choice in the training folds compares the two as they are.
- Permutation importance shuffles one taxon at a time. The shares of a sample then no longer add up to 1, and two taxa that say the same hide each other.
