# Validation of the parameters of the models

Generated 2027-01-01. Code: `app/src/lib/ml/params.ts` and `app/src/lib/ml/learners/`. References: glmnet 5.2 and e1071 1.7.17 in R 4.6.2, scikit-learn 1.9.1 in Python. The full output is in `results.txt`.

**Question.** A user can set each parameter of a model to one value or to a list. Does the model then do what the reference programs do at the same values, and does the search choose the same setting? The automatic values have their own reports (`ml`, `svm`, `gradient_boosting`, `model_comparison`, `cross_cohort`).

**Data.** Three made-up tables of proportions: 200 samples with 40 taxa and overlapping groups; 70 samples with 150 taxa; 240 samples with 30 taxa, 1 case to 4 controls. Each model predicts 1,000 new samples. MADAME is called through the function that the pages use.

## 1. One value of a parameter

| Model | Values | Fits | Largest difference for a new sample | Reference |
|---|---|---|---|---|
| LASSO | penalty 0.15 to 0.005 | 12 | 9.8e-6 in the probability | glmnet |
| Elastic net | alpha 0.05, 0.25, 0.75, 0.95, each with penalty 0.05 and 0.02 | 24 | 5.0e-7 | glmnet |
| Ridge | penalty 30 to 0.01 | 12 | 4.9e-7 (glmnet), 1.2e-9 (scikit-learn) | both |
| Linear SVM | C 0.00002 to 10 | 12 | 1.5% of the largest score | e1071, scikit-learn |
| RBF SVM | C 0.05, 2, 200, each with gamma 0.002 and 0.1, and 0.02 and 3 times the usual gamma | 36 | 0.21% of the largest score | e1071, scikit-learn |
| Boosting, one split per tree | rate, smallest leaf, L2 penalty, number of trees | 21 | 1.2e-8 in the probability | scikit-learn (histogram) |
| Boosting, shares of samples and features | 0.3 to 1 | 12 | 2.2e-15 | trees of scikit-learn with the same random numbers |

- The differences of the SVMs come from the stopping rule (1e-3 here, 1e-6 in the references). With 1e-7 in MADAME they fall to 4.7e-5 and 7.1e-5.
- Boosting with five levels per tree differs by up to 0.43 in single probabilities, and by -0.014 to +0.0002 in the AUROC. In small groups many splits are equally good and each program takes another one. So every node was checked against all possible splits instead: in trees of 5 and 8 levels (7,645 splits, 8,185 leaves) each split has the largest gain (within 1.3e-13), each leaf has the right value (1.3e-14), and no group was left unsplit by mistake.

## 2. Random forest

The programs draw other random numbers, so we compare the mean AUROC over 20 seeds: 50 and 1,000 trees, 1 and 20 features per split, groups of 10 and 40 or fewer samples not split further. The reference is a forest of scikit-learn trees on samples drawn with replacement. In all 18 comparisons the means differ by at most 0.006, and by at most 1.6 standard errors.

"Smallest group that is split" (on the page: "Stop splitting at (samples)") has the meaning of `nodesize` in the R package randomForest: a group of this size or smaller is a leaf. In scikit-learn this is `min_samples_split` minus 1, and not `min_samples_leaf`. Its own bootstrap counts a sample that was drawn twice as one, so the same number gives larger leaves there.

## 3. Searching a list

Seven searches on each table: five penalties; 60 penalties; alpha with penalty; C; C with gamma; C with multiples of gamma. The inner folds were the same.

- In 18 of 21 searches MADAME and the reference choose the same setting.
- In one (overlapping groups, C with multiples of gamma) two settings have the same mean AUROC and another one of the two is taken.
- The other two are SVMs on the table with few cases (C; C with gamma). There the linear SVM of one inner training set has no slope: the scores of its test samples span less than 0.0001, and their order is rounding. scikit-learn itself gives an AUROC between 0.40 and 0.72 for that fold when only its tolerance changes. The mean AUROC of the chosen setting is 0.016 and 0.021 below the best of the reference. With a stopping rule of 1e-7 the search of C with gamma agrees, and the one of C still does not.

## 4. Where the path of penalties ends

The path of the LASSO and the elastic net ends at the first penalty, from the fifth on, that explains more than 99.9% of the deviance. glmnet has the same rule for a path that it makes itself. With 60 penalties the two end at the same place in 8 of 8 paths (for example 49 and 55 of 60 in the wide table).

## Limits

- Made-up data only, and one seed for the inner folds.
- The R package randomForest was not installed, so the forest was compared with scikit-learn only.
- With few cases and a small C the AUROC of an SVM can be rounding. MADAME does not warn about it.

## Run it again

From `validation/`, with any empty folder as OUT:

```
../app/node_modules/.bin/esbuild model_parameters/run.ts --bundle --platform=node --format=esm --outfile=$OUT/run.mjs
node $OUT/run.mjs $OUT
R_LIBS=Rlib Rscript model_parameters/reference.R $OUT
pyenv/bin/python -I model_parameters/reference.py $OUT
```

For the strict stopping rule replace `tolerance = 1e-3` by `tolerance = 1e-7` in `run.mjs`.
