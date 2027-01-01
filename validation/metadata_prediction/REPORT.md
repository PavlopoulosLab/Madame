# Validation of "Does the microbiome add predictive information?"

Generated 2027-01-01. Code: `compareSources` in `app/src/lib/ml/evaluate.ts`, `app/src/lib/ml/screen.ts`. Run: `sh model_comparison/run_all.sh` from `validation/`. Metrics, Platt scaling and splits are checked in `../model_comparison`.

One classifier is trained three times on the same samples and splits: with the metadata, with the taxa, with both. Differences come from the same resampled subjects.

## 1. Simulated data with a known answer

200 samples, 80 taxa, two metadata variables (age, sex), 2 × 5 folds, 30 tables per world (`sim.tsv`). "Clear" means that the 95% interval of the difference in AUROC (both minus metadata only) leaves out 0.

| World | Model | Metadata | Microbiome | Both | Difference | Clear gain | Clear loss |
|---|---|---|---|---|---|---|---|
| Metadata carry all | LASSO | 0.825 | 0.490 | 0.813 | -0.011 | 0 of 30 | 11 |
| | Ridge | 0.796 | 0.497 | 0.723 | -0.072 | 0 | 24 |
| | Forest | 0.787 | 0.494 | 0.729 | -0.058 | 0 | 15 |
| Taxa only repeat the metadata | LASSO | 0.825 | 0.684 | 0.812 | -0.013 | 0 | 13 |
| | Ridge | 0.796 | 0.666 | 0.751 | -0.044 | 0 | 14 |
| | Forest | 0.787 | 0.725 | 0.764 | -0.023 | 0 | 3 |
| Taxa carry more | LASSO | 0.682 | 0.669 | 0.762 | +0.080 | 21 | 0 |
| | Ridge | 0.661 | 0.669 | 0.733 | +0.072 | 20 | 0 |
| | Forest | 0.647 | 0.711 | 0.755 | +0.108 | 17 | 0 |
| Nothing | LASSO | 0.485 | 0.491 | 0.491 | +0.006 | 2 | 1 |
| | Ridge | 0.487 | 0.499 | 0.499 | +0.012 | 2 | 3 |
| | Forest | 0.484 | 0.488 | 0.488 | +0.004 | 0 | 2 |

**What this means**

- In the three worlds where the microbiome adds nothing, a clear gain was reported in 4 of 270 tables. Taxa that merely follow age or sex are not mistaken for new information.
- A real addition was seen in 58 of 90 tables. With 200 samples, "no clear difference" does not mean that the microbiome adds nothing.
- **Both can be worse than metadata alone.** Eighty taxa without signal cost ridge 0.07 and the forest 0.06 in AUROC, clearly so in 24 and 15 of 30 tables. The two metadata variables are penalised like every taxon (ridge), or are seldom among those tried at a split (forest). The LASSO loses least (0.01) and is the better choice for this question. A loss says that this model could not use the addition, not that the microbiome is harmful or useless.
- **Ridge gives probabilities that are far too cautious.** Its median calibration slope for "both" is 9.4, 7.6 and 5.1 in the three worlds with a signal (1 is right; LASSO 1.2 to 1.5, forest 1.1). The penalty is chosen by AUROC, which does not change when all probabilities move towards the share of cases. This also makes its Brier score worse: in "taxa carry more" the AUROC of ridge rises by 0.07 and its Brier score does not improve. Compare models by Brier score only together with the calibration slope.
- With nothing to find, the Brier score of "both" is worse than that of the metadata for the LASSO (28 of 30 tables) and ridge (24). Their probabilities follow noise (median slope about 0).

## 2. The five colorectal cancer cohorts

Age, sex and BMI. Complete cases are chosen before the splits: 361 of 551 samples. Two cohorts have no age, sex or BMI and leave completely (HanniganGD_2017, 55 samples; YuJ_2015, 128); VogtmannE_2016 loses 3 and ZellerG_2014 loses 4. The result therefore speaks for three cohorts. AUROC [95% interval] (`five_cohorts.tsv` has all metrics, calibration and differences).

| Splits | Model | Metadata | Microbiome | Both | Both minus metadata | Both minus microbiome |
|---|---|---|---|---|---|---|
| 5 × 5 folds | LASSO | 0.510 [0.465, 0.561] | 0.814 [0.775, 0.852] | 0.807 [0.768, 0.843] | +0.296 [0.236, 0.357] | -0.007 [-0.015, 0.001] |
| | Ridge | 0.531 [0.477, 0.585] | 0.817 [0.773, 0.860] | 0.820 [0.775, 0.863] | +0.289 [0.220, 0.357] | +0.003 [-0.002, 0.008] |
| | Forest | 0.605 [0.552, 0.658] | 0.834 [0.793, 0.874] | 0.834 [0.794, 0.874] | +0.229 [0.170, 0.290] | 0.000 [-0.005, 0.006] |
| Cohort left out | LASSO | 0.416 [0.360, 0.472] | 0.741 [0.690, 0.790] | 0.737 [0.684, 0.789] | +0.320 [0.245, 0.394] | -0.004 [-0.024, 0.016] |
| | Ridge | 0.418 [0.360, 0.470] | 0.737 [0.686, 0.789] | 0.727 [0.671, 0.777] | +0.309 [0.240, 0.385] | -0.010 [-0.031, 0.009] |
| | Forest | 0.535 [0.477, 0.593] | 0.772 [0.724, 0.817] | 0.781 [0.733, 0.829] | +0.246 [0.175, 0.321] | +0.010 [-0.002, 0.021] |

The taxa predict far better than age, sex and BMI, and these three add nothing clear to the taxa. This says nothing about age as a risk factor: it depends on how each study chose its controls. Metadata alone fall below 0.5 when a cohort is left out: what they say in two cohorts does not hold in the third.

Plain logistic regression in scikit-learn on the same outer folds gives 0.51 to 0.55 for metadata only per repeat; MADAME's LASSO gives 0.49 to 0.53. The LASSO drops all three variables in 3 of 25 training sets, which explains part of the gap.

## Limits

- The intervals take the fitted models as given and are somewhat too narrow (`../model_comparison`, section 3).
- A better prediction does not show a cause and is no proof of clinical use.
- Missing values are not filled in. When values are missing for a reason, complete cases are a selected group; the page shows how many samples each cohort and each group loses.
