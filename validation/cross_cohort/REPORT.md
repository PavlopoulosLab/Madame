# Independent cross-cohort prediction of colorectal cancer

Generated 2026-12-31. R 4.5, glmnet 5.2, pROC 1.19.1; Python 3.12, scikit-learn 1.9.

**Question.** Does a model trained on some cohorts predict colorectal cancer (CRC) in a cohort that it has never seen, and are the app's numbers right?

**Data.** `app/public/examples/crc_multistudy.json`: 551 stool metagenomes (291 CRC, 260 controls), MetaPhlAn2 species, five cohorts: FengQ_2015 (46 CRC / 61 controls), HanniganGD_2017 (27 / 28), VogtmannE_2016 (52 / 52), YuJ_2015 (75 / 53), ZellerG_2014 (91 / 66). Source: `CRC_abd` of the MMUPHin package.

**Models.** The app's own code: the worker task `crossStudy` (LASSO, elastic net with alpha 0.5, ridge; log10 abundances with pseudocount 1e-5, standardised; penalty chosen by 5-fold inner cross-validation, seed 1) and a random forest of 500 trees. All settings were the defaults of the app and were fixed before the results were seen.

## 1. Leave-one-study-out (LOSO)

Each cohort is predicted by one model trained on the other four. AUROC [95% DeLong interval]. The test samples are separate from training, so the interval is valid for this trained model in the population of the test cohort. It does not include the variation between cohorts or between training sets.

| Level | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG | Mean |
|---|---|---|---|---|---|---|---|
| Species | LASSO | 0.824 [0.74, 0.90] | 0.639 [0.49, 0.79] | 0.705 [0.60, 0.81] | 0.844 [0.78, 0.91] | 0.826 [0.76, 0.89] | 0.767 |
| Species | Elastic net | 0.833 [0.75, 0.91] | 0.634 [0.48, 0.78] | 0.724 [0.62, 0.82] | 0.837 [0.77, 0.91] | 0.826 [0.76, 0.89] | 0.771 |
| Species | Ridge | 0.834 [0.76, 0.91] | 0.619 [0.47, 0.77] | 0.701 [0.60, 0.80] | 0.884 [0.82, 0.94] | 0.846 [0.79, 0.91] | 0.777 |
| Species | Random forest | 0.865 [0.79, 0.93] | 0.596 [0.44, 0.75] | 0.745 [0.65, 0.84] | 0.895 [0.84, 0.95] | 0.820 [0.76, 0.88] | 0.784 |
| Genus | LASSO | 0.847 [0.77, 0.92] | 0.628 [0.48, 0.78] | 0.681 [0.57, 0.79] | 0.829 [0.76, 0.90] | 0.815 [0.75, 0.88] | 0.760 |
| Genus | Elastic net | 0.850 [0.77, 0.93] | 0.624 [0.47, 0.77] | 0.680 [0.57, 0.79] | 0.836 [0.77, 0.91] | 0.817 [0.75, 0.88] | 0.761 |
| Genus | Ridge | 0.851 [0.78, 0.93] | 0.601 [0.45, 0.75] | 0.686 [0.58, 0.79] | 0.851 [0.78, 0.92] | 0.803 [0.74, 0.87] | 0.758 |
| Genus | Random forest | 0.854 [0.78, 0.92] | 0.607 [0.45, 0.76] | 0.728 [0.63, 0.83] | 0.857 [0.79, 0.93] | 0.795 [0.73, 0.86] | 0.768 |

In HanniganGD_2017 every interval of this table includes 0.5, so these models are not shown to work there. With three other taxon panels (section 2) the lower limit of the LASSO interval is just above 0.5 (0.513, 0.513 and 0.535). With 55 samples this cohort gives no clear answer. The other four cohorts are above 0.5 with every model. The models do not differ clearly from each other. The two weakest cohorts are the two from North America.

ZellerG_2014 mixes two countries: 38 of its 43 German samples are cases. In its 114 French samples alone the same models give similar values (LASSO 0.838, ridge 0.856, forest 0.832 at species level), so the result there does not rest on the country.

**Transfer between two cohorts and cross-validation within one** (5 folds, 2 repeats; mean over cohorts or pairs, lowest to highest):

| Level | Model | LOSO | One cohort to another (20 pairs) | Within a cohort |
|---|---|---|---|---|
| Species | LASSO | 0.767 (0.639 to 0.844) | 0.644 (0.438 to 0.851) | 0.726 (0.558 to 0.858) |
| Species | Elastic net | 0.771 (0.634 to 0.837) | 0.653 (0.410 to 0.849) | 0.711 (0.470 to 0.862) |
| Species | Ridge | 0.777 (0.619 to 0.884) | 0.680 (0.463 to 0.820) | 0.728 (0.489 to 0.856) |
| Species | Random forest | 0.784 (0.596 to 0.895) | 0.687 (0.496 to 0.825) | 0.765 (0.530 to 0.902) |
| Genus | LASSO | 0.760 (0.628 to 0.847) | 0.644 (0.447 to 0.814) | 0.677 (0.493 to 0.814) |
| Genus | Elastic net | 0.761 (0.624 to 0.850) | 0.647 (0.516 to 0.820) | 0.698 (0.491 to 0.847) |
| Genus | Ridge | 0.758 (0.601 to 0.851) | 0.688 (0.480 to 0.836) | 0.674 (0.415 to 0.831) |
| Genus | Random forest | 0.768 (0.607 to 0.857) | 0.706 (0.562 to 0.851) | 0.750 (0.489 to 0.904) |

Training on one cohort transfers poorly on average. Training on four is better in every row. The within-cohort value is not an upper bound: a model from four cohorts has 3 to 11 times more training samples. LASSO, species, train (row) to test (column); the diagonal is cross-validation and its interval is approximate:

| | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG |
|---|---|---|---|---|---|
| FengQ | *0.858 [0.78, 0.94]* | 0.456 [0.30, 0.61] | 0.620 [0.51, 0.73] | 0.683 [0.59, 0.78] | 0.666 [0.58, 0.75] |
| HanniganGD | 0.438 [0.33, 0.55] | *0.558 [0.40, 0.71]* | 0.547 [0.43, 0.66] | 0.624 [0.53, 0.72] | 0.571 [0.48, 0.66] |
| VogtmannE | 0.720 [0.62, 0.82] | 0.597 [0.44, 0.75] | *0.618 [0.51, 0.73]* | 0.666 [0.57, 0.76] | 0.698 [0.62, 0.78] |
| YuJ | 0.756 [0.66, 0.85] | 0.522 [0.44, 0.60] | 0.721 [0.62, 0.82] | *0.767 [0.68, 0.85]* | 0.709 [0.63, 0.79] |
| ZellerG | 0.851 [0.77, 0.93] | 0.614 [0.46, 0.76] | 0.622 [0.51, 0.73] | 0.806 [0.73, 0.88] | *0.830 [0.76, 0.90]* |

All 240 values are in `auroc.tsv`. They were computed after the fixes of section 4.

## 2. Does anything leak from the test cohort?

Read in the code and probed by experiment (`probes.ts leak`):

- Screening (0.1% in at least one sample), means and standard deviations, the penalty path, the inner folds and the final fit use the training cohorts only.
- Reversing the test labels does not change one prediction. A test sample predicted alone gets the same probability as in its cohort. Both hold for the LASSO and for the forest.
- Training labels shuffled within each cohort give a mean AUROC of 0.494 (SD 0.077) for the LASSO (75 fits) and 0.510 (SD 0.082) for the forest (100 fits). The forest mean for FengQ_2015 was 0.558 (20 fits), which is more than chance. We repeated it with 60 new shuffles (`probes.ts mix`): 0.533 (standard error 0.010) when labels are shuffled within each cohort, and 0.514 (0.014) when they are shuffled over all cohorts. The first shuffle keeps the share of cases of each training cohort, so a model can still learn which cohort a sample resembles. This is a likely reason, but the two means do not differ clearly. The effect is small next to the 0.865 of the real labels.

Two things are shared between the cohorts. Both use abundances, never the diagnosis:

1. **The feature panel.** The app uses taxa found in every loaded study, so the test cohort helps to define it (200 of 232 species, 77 genera). For a transfer from A to B the panel also depends on the other three cohorts.
2. **The shipped file** keeps species found in at least 10% of all 551 samples, test cohort included (232 of 484).

The table repeats LOSO at species level with panels that never look at the test cohort (AUROC; mean of the five cohorts last):

| Model | Panel | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG | Mean |
|---|---|---|---|---|---|---|---|
| LASSO | app: in all five cohorts | 0.824 | 0.639 | 0.705 | 0.844 | 0.826 | 0.767 |
| LASSO | in all four training cohorts (shipped file) | 0.824 | 0.660 | 0.718 | 0.844 | 0.826 | 0.774 |
| LASSO | in 10% of the training samples (unfiltered table) | 0.844 | 0.660 | 0.745 | 0.833 | 0.851 | 0.787 |
| LASSO | no filter, 484 species | 0.871 | 0.680 | 0.736 | 0.832 | 0.832 | 0.790 |
| Random forest | app: in all five cohorts | 0.865 | 0.596 | 0.745 | 0.895 | 0.820 | 0.784 |
| Random forest | in all four training cohorts (shipped file) | 0.865 | 0.578 | 0.747 | 0.892 | 0.820 | 0.780 |
| Random forest | in 10% of the training samples (unfiltered table) | 0.863 | 0.601 | 0.768 | 0.875 | 0.834 | 0.788 |
| Random forest | no filter, 484 species | 0.855 | 0.591 | 0.753 | 0.884 | 0.821 | 0.781 |

The shared panel and the filter over all cohorts do not make the results look better. Panels chosen on the training cohorts alone, or no filter at all, give means from 0.004 below to 0.023 above those of the app. These are single runs with seed 1; the seed alone moves a cohort by up to 0.04, so the table does not show that another panel is better. For the LASSO glmnet gives 0.774 without a filter and 0.783 with the 10% filter on the training samples (`ref_unfiltered.R`, mean of five seeds); the app gives 0.790 and 0.787 (one seed). Without a filter and without ZellerG_2014 in training, glmnet itself stopped after 9 of the 30 penalties (its limit of 1e5 sweeps) and chose among those.

**Duplicates** (`duplicates.py`). No profile occurs twice and all 551 sample IDs differ. Between cohorts the highest rank correlation is 0.736 (median 0.354), so there is no sign of a shared sample. The closest pairs by Bray-Curtis (0.12) are only samples dominated by *Escherichia coli*. Within YuJ_2015 two pairs are almost identical: SZAXPI003435-11 and SZAXPI015250-39 (rank correlation 0.949; one is labelled CRC, the other control) and SZAXPI015237-23 and SZAXPI017582-94 (0.934; both CRC). The third pair is at 0.832. They may be repeated samples of one person or a labelling error; the file has no subject ID. They cannot affect the test of another cohort. Keeping each pair in one fold changed the LASSO cross-validation within YuJ_2015 from 0.791 to 0.799 (mean of five seeds), which is within the noise of the seeds.

## 3. The same analysis in R and Python

**glmnet** (`ref_glmnet.R`): the species table was rebuilt in R from the shipped file (largest difference 6e-17), the transformation was written again, and `cv.glmnet` chose the penalty with its own folds (AUROC, 5 folds).

- At the penalty chosen by the app, its predictions equal those of glmnet in all 30 fits (largest difference of a probability 3.3e-5). AUROC and DeLong intervals agree with pROC.
- The remaining differences come from the choice of the penalty. The inner folds are drawn differently. `cv.glmnet` also compares folds at the same penalty value, where the app compares the same position on the path, and here it standardises once before the inner folds, where the app does so within each fold.

AUROC, app minus glmnet, both with seed 1:

| Level | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG |
|---|---|---|---|---|---|---|
| Species | LASSO | -0.002 | -0.011 | -0.014 | +0.016 | 0.000 |
| Species | Elastic net | +0.006 | -0.008 | 0.000 | -0.010 | -0.012 |
| Species | Ridge | -0.007 | -0.005 | +0.002 | 0.000 | 0.000 |
| Genus | LASSO | +0.036 | -0.001 | +0.003 | +0.008 | 0.000 |
| Genus | Elastic net | +0.035 | -0.007 | +0.007 | +0.004 | 0.000 |
| Genus | Ridge | +0.015 | -0.007 | -0.006 | -0.001 | +0.001 |

No paired DeLong test gives p < 0.05 (smallest 0.065).

**scikit-learn** (`ref_forest.py`): `RandomForestClassifier`, 500 trees, same screen. Species level, mean of five seeds (lowest to highest):

| Cohort | App LASSO | glmnet LASSO | App forest | scikit-learn forest | Forest difference |
|---|---|---|---|---|---|
| FengQ | 0.826 (0.824 to 0.826) | 0.826 (0.824 to 0.826) | 0.851 (0.841 to 0.865) | 0.847 (0.840 to 0.860) | +0.004 |
| HanniganGD | 0.638 (0.630 to 0.653) | 0.643 (0.639 to 0.649) | 0.576 (0.559 to 0.596) | 0.577 (0.542 to 0.603) | -0.001 |
| VogtmannE | 0.718 (0.705 to 0.725) | 0.716 (0.705 to 0.719) | 0.750 (0.745 to 0.759) | 0.749 (0.742 to 0.754) | +0.001 |
| YuJ | 0.846 (0.828 to 0.853) | 0.841 (0.828 to 0.853) | 0.893 (0.881 to 0.900) | 0.888 (0.879 to 0.902) | +0.005 |
| ZellerG | 0.819 (0.799 to 0.834) | 0.824 (0.818 to 0.826) | 0.820 (0.813 to 0.824) | 0.820 (0.813 to 0.824) | 0.000 |

Seed 1, used in section 1, happens to be the best of the five forest seeds for FengQ and HanniganGD. The five-seed mean of the forest over the cohorts is 0.778, not 0.784.

**The forest.** The app's random forest (`rf.ts`) reports out-of-bag votes and cannot predict new samples. `forestTrainTest` in `ml.ts` adds this. With the same seed its out-of-bag votes equal those of `rf.ts` for every sample of the five cohorts, so it is the same forest. It is a library function for this comparison; the page offers the three penalised models only.

**Published results.** Wirbel et al. 2019 (Nat Med 25:679, doi:10.1038/s41591-019-0406-6) used a LASSO on species in five cohorts, four of which are close to ours (FR, AT, CN, US). They report LOSO AUROC from 0.71 to 0.91, at least 0.83 without the US cohort, and a loss of 0.07 +/- 0.12 from cross-validation to transfer. We see the same order: the US cohort VogtmannE_2016 is lowest of these four (0.705) and the others reach 0.824 to 0.844. Thomas et al. 2019 (Nat Med 25:667, doi:10.1038/s41591-019-0405-7) used a random forest on species. For six deeply sequenced datasets they report LOSO AUROC of at least 0.80, on average 0.84 (SD 0.03), and 0.50 to 0.86 for training on one dataset and testing on another. They note that the Hannigan study was not sequenced at high depth. Our forest reaches 0.745 to 0.895 in the four cohorts other than HanniganGD_2017 (mean 0.831) and 0.784 over all five. The cohorts, their number and the taxonomic profiles are not the same, so this is a comparison of the pattern only. Both papers were read as open full text (PMC7984229, PMC9533319); their values per cohort are in figures, which we did not read off.

## 4. Two bugs found and fixed

Both were found because the unfiltered table gave a much lower AUROC in the app than in glmnet (ZellerG_2014: 0.668 against 0.832 to 0.839). Both are in `ml.ts`. The fixes follow from the optimality conditions and from the definition of the penalty path, not from the AUROC.

**1. The solver could diverge on nearly separable data.** `enetLogistic` took full Newton steps. On the unfiltered table (394 training samples, 368 species) the penalised objective rose from 0.45 to 167 within four steps and then cycled. The last iterate was returned after 100 rounds without a warning. The optimality conditions were violated by 2 to 7 times the penalty at the three penalties checked (positions 10 to 12 of 30), and one of them took 49 seconds. A step that raises the objective is now halved until it does not. Between full sweeps only the non-zero coefficients are updated. All 1350 fits of `solver_check.ts` (15 training sets, three models, 30 penalties) now satisfy the conditions; the largest violation is 2.2e-6 of the largest gradient. The old solver had converged in the 900 of these fits that use the app's panel.

**2. The inner folds could tune another penalty than the one used.** The penalty is chosen by its position on a path of 30 values. The path ends at 0.0001 of its start when there are more samples than taxa, and at 0.01 otherwise. This was decided separately in every inner fold. When the training set had more samples than taxa but its inner folds had fewer, position 16 meant 0.09 of the start in the folds and 0.0085 in the final model, so the final penalty was far too weak. This was the case in four of the five unfiltered LOSO fits: the final models used 178 to 211 taxa. Every inner fold now spans the range of the final path, and these models use 57 to 93 taxa. `cv.glmnet` avoids the problem in another way: by default it compares the folds at the same penalty value, not at the same position.

**Effect on the shipped data.** No LOSO, transfer or species-level value changes; the predictions of LOSO are identical. Six of the 240 values of `auroc.tsv` change, all by the second bug: the cross-validation at genus level within FengQ_2015 and VogtmannE_2016 (about 84 training samples, 72 genera).

| Genus, within the cohort | LASSO before | after | Elastic net before | after | Ridge before | after |
|---|---|---|---|---|---|---|
| FengQ_2015 | 0.811 | 0.806 | 0.826 | 0.847 | 0.848 | 0.831 |
| VogtmannE_2016 | 0.551 | 0.512 | 0.504 | 0.491 | 0.596 | 0.554 |

Any data set in which the number of samples is slightly above the number of taxa could be affected in the same way. The coefficients of `validation/ml/core_check.ts` still agree with glmnet (largest difference 2.6e-7), and the cross-validation of `validation/ml/cv_real.ts` gives the same values before and after both fixes.

Three further changes in the app:

- `crossStudy` returns the DeLong interval of every value. The page shows it on the matrix, in a table for LOSO and in the TSV. With complete separation (AUROC 1), or when a model gives every sample the same probability (AUROC 0.5, for example a LASSO that keeps no taxon), DeLong gives an interval without width; the page says that there is none, and why.
- `forestTrainTest` was added (section 3).
- The page warns when the same sample profile occurs in two of the loaded studies, for example when a study was added twice.

## 5. The interval of the within-cohort AUROC

The app computes a DeLong interval from predictions averaged over repeated cross-validation. These predictions come from models with overlapping training sets, so the interval is approximate. It describes the sampling of the test cases only. The page, its methods text and the text for the paper now say so and point to testing on other studies.

## Limits

- Five cohorts are few. The AUROC ranges from 0.60 to 0.90 between them, and a new cohort may lie outside this range.
- One disease, one profiler (MetaPhlAn2), stool only. Age, sex, BMI and medication were not adjusted for.
- Country and diagnosis are linked in ZellerG_2014 (section 1). This can raise the cross-validation within that cohort and the models trained on it; we did not remove the German samples from training.
- One seed for the values of section 1. Only the LASSO and the forest at species level were repeated with five seeds.

## Reproduce

From `validation/` (about an hour, most of it for the shuffled labels):

```bash
sh cross_cohort/run_all.sh
```

| File | Content |
|---|---|
| `run_main.ts`, `data.ts` | LOSO, transfer and cross-validation with the app's code |
| `probes.ts`, `duplicates.py` | leakage probes, panels, seeds, shuffled labels, duplicates |
| `solver_check.ts` | optimality conditions of the solver |
| `ref_glmnet.R`, `ref_unfiltered.R`, `ref_forest.py`, `unfiltered.R` | references in R and Python |
| `tables.py` | collects the results and prints the tables above |
| `auroc.tsv`, `panels.tsv`, `seeds.tsv`, `null.tsv`, `ref_*.tsv` | results |
