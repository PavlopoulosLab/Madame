# Validation of the gradient boosted trees

Generated 2027-01-01. Code: `app/src/lib/ml/learners/boosting.ts`. Reference: scikit-learn 1.9.1 (`GradientBoostingClassifier`, `HistGradientBoostingClassifier`, `DecisionTreeRegressor`). XGBoost was not installed and was not compared. MADAME's code is its own and is not called XGBoost.

**Question.** Is every split and every leaf what the definition asks for? Where the settings make MADAME and scikit-learn the same algorithm, are the results the same? Where the algorithms differ, do they predict equally well?

**The algorithm.** Trees are added one by one to the log odds (Friedman 2001). Each tree sees the first and second derivatives g and h of the logistic loss. A split is the one with the largest G²/(H + L2) summed over its two sides, a leaf holds the learning rate times G/(H + L2) (Chen & Guestrin 2016, without the other parts of XGBoost). All cuts between neighbouring values are tried. Each tree can draw a share of the samples, or of the whole subjects (Friedman 2002), and a share of the features. Both sides of a split need the minimum number of samples and a sum of h of at least 0.001, as in scikit-learn.

**Tolerance.** Sums of a few hundred numbers in double precision are exact to about 1e-13, so the splits are checked at 1e-9. scikit-learn keeps g and h in single precision (histogram version) or the target of a tree in double precision but its samples in single precision, and 100 trees add up small errors: two programs count as the same when no probability differs by more than 1e-4. Two things must differ and are not errors. (a) *Ties*: if two features divide the samples equally well, each program takes its own first one. (b) *Cuts below the first split*: the histogram version cuts half way to the next value in the whole training set, MADAME half way to the next value in the node. Training samples fall on the same side; a new sample between the two cuts does not.

**Data.** Eight tables, each with new samples for testing: three of 10 normal features informative (200 samples); 1 case to 9 controls; 80 samples with 200 features; 60% zeros; pure noise; circles and XOR with two noise features added; and a real one, species of the cancer cohort YuJ_2015 (128 samples) to predict ZellerG_2014 (157 samples).

## 1. Every split and every leaf against the definition

An exhaustive search in numpy repeats all trees of 288 ensembles: one tree, and 100 trees of depth 3, with an L2 penalty of 0, 1 or 10, minimum leaf 1, 5 or 20, with and without class weights, with and without random subsets (the random draws are repeated from the seed).

| Checked | Result |
|---|---|
| splits: gain equals the largest gain of all features and cuts | 73,801 of 73,801, largest relative difference 1.1e-13 |
| leaves: value equals rate x G/(H + L2) | 88,345 of 88,345, largest difference 3.4e-13 |
| leaves above the last level that could still have been split | 0 |
| splits that break the minimum leaf or use a feature that was not drawn | 0 |
| final probabilities of the training samples | largest difference 2.2e-15 |
| splits with another equally good partition (ties) | 583, of these 312 in the table with more features than samples |

This is the strongest of the checks. It needs no tolerance for another program's choices.

## 2. Against scikit-learn at equal settings

"Same" means that no probability differs by more than 1e-4.

| Comparison | Fits | Same in training samples | Same in new samples | AUROC in new samples, mean difference (largest) |
|---|---|---|---|---|
| One tree, `GradientBoostingClassifier`, no penalty | 72 | 57 | 55 | +0.0016 (0.056) |
| One tree, histogram version, penalty 0 | 144 | 136 | 82 | +0.0017 (0.058) |
| 100 trees of one split, histogram version, penalties 0, 1, 10 | 96 | 96 | 96 | 0.0000 (0.0000) |
| 100 trees of 1 to 3 levels, histogram version, penalties 0, 1, 10 | 288 | 276 | 102 | +0.0006 (0.018) |
| 100 trees around scikit-learn's exact tree, no penalty | 96 | 76 | 70 | +0.0001 (0.020) |
| The same with MADAME's random subsets | 144 | 91 | 87 | +0.0005 (0.026) |

- With one split per tree there are no cuts below the first split, and all 96 ensembles of 100 trees are the same in both programs.
- With deeper trees the histogram version still gives the same training probabilities in 180 of 192 fits. In new samples most fits differ, for reason (b). The mean AUROC does not favour either program.
- "scikit-learn's exact tree" is boosting written again in Python around `DecisionTreeRegressor` with target g/h and weight h, which gives the same splits as MADAME's formula without a penalty. What differs there are ties. The cancer table is the worst case: many rare species divide the samples alike, and none of its 12 ensembles without subsets is the same in both programs, with AUROC differences of up to 0.020. In such data the feature named in a tree is partly arbitrary. This holds for every program and is a reason to read the importance of single features with care.

## 3. With each program's own random subsets

100 trees of depth 2, learning rate 0.1, minimum leaf 5. AUROC in new samples, mean (SD) over 20 seeds; difference with its standard error over seeds.

| Table | MADAME, 80% of samples, no penalty | `GradientBoostingClassifier` | Difference (SE) | MADAME, all samples, L2 = 1 | Histogram version | Difference (SE) |
|---|---|---|---|---|---|---|
| 3 of 10 informative | 0.763 (0.005) | 0.762 (0.003) | +0.0013 (0.0013) | 0.756 | 0.756 | +0.0004 |
| 1 to 9 | 0.798 (0.006) | 0.805 (0.007) | -0.0063 (0.0021) | 0.794 | 0.793 | +0.0006 |
| 80 samples, 200 features | 0.883 (0.007) | 0.884 (0.006) | -0.0006 (0.0021) | 0.865 (0.006) | 0.863 (0.006) | +0.0020 (0.0018) |
| Many zeros | 0.708 (0.007) | 0.709 (0.004) | -0.0004 (0.0017) | 0.715 (0.003) | 0.717 (0.003) | -0.0018 (0.0009) |
| Noise | 0.508 (0.010) | 0.504 (0.010) | +0.0044 (0.0032) | 0.520 (0.005) | 0.514 (0.007) | +0.0065 (0.0019) |
| Circles | 0.985 (0.001) | 0.986 (0.001) | -0.0007 (0.0003) | 0.984 | 0.984 | 0.0000 |
| XOR | 0.971 (0.007) | 0.975 (0.003) | -0.0031 (0.0017) | 0.950 | 0.948 | +0.0028 |
| CRC, YuJ_2015 to ZellerG_2014 | 0.808 (0.011) | 0.805 (0.020) | +0.0033 (0.0051) | 0.799 (0.008) | 0.798 (0.008) | +0.0007 (0.0026) |

No SD is given where nothing is drawn at random. The algorithms are not the same here: MADAME draws features once per tree and scikit-learn at every split, and `GradientBoostingClassifier` looks for splits without the second derivatives. The differences are at most 0.007. The one for 1 case to 9 controls is 3 standard errors, to the disadvantage of MADAME, and that for noise 3.4 standard errors. The standard errors cover the seeds only, each on one table of data, so they do not show which program is better in general.

## 4. The whole procedure

Each of the five colorectal cancer cohorts is predicted from the other four (species found in all five): 30 settings (1, 2 or 3 levels; 10 to 300 trees), mean AUROC over the same five inner folds, seeds 1 to 5. The Python version uses the histogram trees with half of the features per split and all samples. Mean AUROC (SD over seeds):

| Left out | MADAME | scikit-learn | Rank correlation of the predictions |
|---|---|---|---|
| FengQ_2015 | 0.863 (0.009) | 0.865 (0.009) | 0.93 |
| HanniganGD_2017 | 0.602 (0.010) | 0.567 (0.017) | 0.92 |
| VogtmannE_2016 | 0.748 (0.009) | 0.743 (0.006) | 0.93 |
| YuJ_2015 | 0.877 (0.012) | 0.874 (0.008) | 0.93 |
| ZellerG_2014 | 0.848 (0.009) | 0.857 (0.008) | 0.95 |
| Mean | 0.788 | 0.781 | |

Neither program is ahead: MADAME is higher in three cohorts and lower in two. The chosen settings change with the seed (1 to 3 levels and 75 to 300 trees in MADAME, 2 or 3 levels and 100 to 300 trees in scikit-learn), so the chosen depth is not a finding about the data. In 7 of the 25 MADAME fits the largest number of trees, 300, was chosen; a longer search could choose more. Performance in unseen cohorts, next to the other models, is the subject of `validation/cross_cohort`.

## 5. Nothing to learn

100 tables of pure noise (60 samples, 30 features), a full fit on each: AUROC 0.507 (SE 0.004) in 200 new samples, chance level. The inner scores at the chosen setting give 0.546 (SE 0.010). They are too good because the setting was chosen on them; they serve for thresholds and calibration only and are never shown as a result.

## 6. Time

Processor time of a complete fit (search on five inner folds and the last fit) in Node on an Apple laptop that was running other work; expect differences of a factor of two.

| Table | Time |
|---|---|
| 551 samples x 200 features | 1.6 s |
| 150 samples x 80 features | 0.2 s |
| 1,500 samples x 100 features | 3.1 s |

## What this does not show

Two classes only. At most 300 trees and 3 levels. No comparison with XGBoost, LightGBM or CatBoost. The learning rate, the minimum leaf, the shares and the penalty are fixed by default and were set before these results, not tuned. A tree draws at least 10 features, or all of a smaller table: this rule was added after the first own test (XOR with two features, one feature per tree) showed that half of two features can never describe how they act together. Whether the probabilities are well calibrated in new data is not tested here.

## Files

`results.json` holds all comparisons. To repeat, from `validation/gradient_boosting/`:

```bash
../../app/node_modules/.bin/esbuild boost_run.ts --bundle --platform=node --format=esm --outfile=work/boost_run.mjs && node work/boost_run.mjs
../pyenv/bin/python boost_reference.py
```
