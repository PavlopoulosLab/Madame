# Independent cross-cohort prediction of colorectal cancer

Generated 2026-12-31. R 4.5, glmnet 5.2, pROC 1.19.1; Python 3.12, scikit-learn 1.9.

**Question.** Does a model trained on some cohorts predict colorectal cancer (CRC) in a cohort that it has never seen, and are the app's numbers right?

**Data.** `app/public/examples/crc_multistudy.json`: 551 stool metagenomes (291 CRC, 260 controls), MetaPhlAn2 species, five cohorts: FengQ_2015 (46 CRC / 61 controls), HanniganGD_2017 (27 / 28), VogtmannE_2016 (52 / 52), YuJ_2015 (75 / 53), ZellerG_2014 (91 / 66). Source: `CRC_abd` of the MMUPHin package.

**Models.** The app's own code: the worker task `crossStudy` (LASSO, elastic net with alpha 0.5, ridge; log10 abundances with pseudocount 1e-5, standardised; penalty chosen by 5-fold inner cross-validation, seed 1) and a random forest of 500 trees. All settings were the defaults of the app and were fixed before the results were seen.

## 1. Leave-one-study-out (LOSO)

This section uses the taxa found in all five cohorts, as the app does; section 6 gives the same analysis with taxa chosen on the training cohorts alone. Each cohort is predicted by one model trained on the other four. AUROC [95% DeLong interval]. The test samples are separate from training, so the interval is valid for this trained model in the population of the test cohort. It does not include the variation between cohorts or between training sets.

| Level | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG | Mean |
|---|---|---|---|---|---|---|---|
| Species | LASSO | 0.824 [0.75, 0.90] | 0.639 [0.49, 0.79] | 0.705 [0.60, 0.81] | 0.844 [0.78, 0.91] | 0.826 [0.76, 0.89] | 0.767 |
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
| YuJ | 0.756 [0.66, 0.85] | 0.522 [0.44, 0.60] | 0.721 [0.62, 0.82] | *0.767 [0.68, 0.85]* | 0.708 [0.63, 0.79] |
| ZellerG | 0.851 [0.77, 0.93] | 0.614 [0.46, 0.76] | 0.622 [0.51, 0.73] | 0.806 [0.73, 0.88] | *0.830 [0.76, 0.90]* |

All 240 values are in `auroc.tsv`. They were computed after the fixes of section 4.

## 2. Does anything leak from the test cohort?

Read in the code and probed by experiment (`probes.ts leak`):

- Screening (0.1% in at least one sample), means and standard deviations, the penalty path, the inner folds and the final fit use the training cohorts only.
- Reversing the test labels does not change one prediction. A test sample predicted alone gets the same probability as in its cohort. Both hold for the LASSO and for the forest.
- Training labels shuffled within each cohort give a mean AUROC of 0.494 (SD 0.077) for the LASSO (75 fits) and 0.510 (SD 0.082) for the forest (100 fits). The forest mean for FengQ_2015 was 0.558 (20 fits), which is more than chance. We repeated it with 60 new shuffles (`probes.ts mix`): 0.533 (standard error 0.010) when labels are shuffled within each cohort, and 0.514 (0.014) when they are shuffled over all cohorts. The first shuffle keeps the share of cases of each training cohort, so a model can still learn which cohort a sample resembles. This is a likely reason, but the two means do not differ clearly. The effect is small next to the 0.865 of the real labels.

Three things are shared between the cohorts. They use abundances, never the diagnosis:

1. **The feature panel.** The app uses taxa found in every loaded study, so the test cohort helps to define it (200 of 232 species, 77 genera). For a transfer from A to B the panel also depends on the other three cohorts.
2. **The shipped file** keeps species found in at least 10% of all 551 samples, test cohort included (232 of 484).
3. **The table of 484 species**, called unfiltered below, had already passed a mild filter by the authors of MMUPHin: a relative abundance of 1e-5 in at least five of all 551 samples. Section 6 shows that this hardly matters.

The table repeats LOSO at species level with other panels; those of the last two rows of each model do not use the abundances of the test cohort, apart from point 3 (AUROC; mean of the five cohorts last):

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

The shared panel and the filter over all cohorts do not make the results look better. Panels chosen on the training cohorts alone, or no filter at all, give means from 0.004 below to 0.023 above those of the app. These are single runs with seed 1; the seed alone moves a cohort by up to 0.04, so the table does not show that another panel is better. Section 6 makes the third panel a full analysis. For the LASSO glmnet gives 0.774 without a filter and 0.783 with the 10% filter on the training samples (`ref_unfiltered.R`, mean of five seeds); the app gives 0.790 and 0.787 (one seed). Without a filter and without ZellerG_2014 in training, glmnet itself stopped after 9 of the 30 penalties (its limit of 1e5 sweeps) and chose among those.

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
| FengQ_2015 | 0.811 | 0.806 | 0.826 | 0.847 | 0.847 | 0.831 |
| VogtmannE_2016 | 0.551 | 0.512 | 0.504 | 0.491 | 0.596 | 0.554 |

Any data set in which the number of samples is slightly above the number of taxa could be affected in the same way. The coefficients of `validation/ml/core_check.ts` still agree with glmnet (largest difference 2.6e-7), and the cross-validation of `validation/ml/cv_real.ts` gives the same values before and after both fixes.

Three further changes in the app:

- `crossStudy` returns the DeLong interval of every value. The page shows it on the matrix, in a table for LOSO and in the TSV. With complete separation (AUROC 1), or when a model gives every sample the same probability (AUROC 0.5, for example a LASSO that keeps no taxon), DeLong gives an interval without width; the page says that there is none, and why.
- `forestTrainTest` was added (section 3).
- The page warns when the same sample profile occurs in two of the loaded studies, for example when a study was added twice.

## 5. The interval of the within-cohort AUROC

The app computes a DeLong interval from predictions averaged over repeated cross-validation. These predictions come from models with overlapping training sets, so the interval is approximate. It describes the sampling of the test cases only. The page, its methods text and the text for the paper now say so and point to testing on other studies.

## 6. The panel chosen on the training cohorts alone, as a full analysis

**Design, written down before the new values were computed.** The LASSO and forest AUROC of leave-one-study-out with this panel were already known from section 2; everything else was not.

- *Shared panel*: the 200 species found in all five cohorts, as in the app (section 1).
- *Training-derived panel*: species found in at least 10% of the training samples, selected again for every training set from the MMUPHin table of 484 species. For a transfer the training set is one cohort. The rest of the procedure is that of section 1: same code, settings and seed, four models.
- *AUROC* with the 95% DeLong interval. The two panels are compared per cohort by the paired DeLong test. The interval of the mean difference takes the five test cohorts as independent and as given.
- *Average precision* (AP, the step-wise area under the precision-recall curve) with a 95% percentile interval from 2000 bootstrap samples, cases and controls drawn separately. Its chance level is the share of cases in the cohort, so AP depends on prevalence and raw values must not be compared between cohorts.
- *At a fixed threshold*: sensitivity, specificity, balanced accuracy and the Matthews correlation coefficient (MCC). A sample is called a case when the predicted probability, or the share of votes of the forest, is at least 0.5. No cohort was used to choose this threshold.
- *Calibration*: the Brier score next to that of a constant prediction of the cohort's share of cases, p(1 - p); calibration-in-the-large (intercept of a logistic regression with the logit of the prediction as offset; ideal 0) and calibration slope (ideal 1), with Wald intervals. Probabilities were limited to 0.001 to 0.999 before the logit, because a forest can give 0 or 1.
- *Robustness*: seeds 1 to 5 for the LASSO and the forest. Seed 1 is the reported analysis, whatever the others give.
- The genus level has the shared panel only: for 95 of the 252 species that the shipped file leaves out, it holds no species with the same genus name, so their genus cannot be looked up there.

**Leave-one-study-out**, species, AUROC [95% DeLong interval]:

| Panel | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG | Mean |
|---|---|---|---|---|---|---|---|
| Training-derived | LASSO | 0.844 [0.77, 0.92] | 0.660 [0.51, 0.81] | 0.745 [0.65, 0.84] | 0.833 [0.76, 0.90] | 0.851 [0.79, 0.91] | 0.787 |
| Training-derived | Elastic net | 0.847 [0.77, 0.92] | 0.644 [0.49, 0.79] | 0.731 [0.63, 0.83] | 0.844 [0.78, 0.91] | 0.855 [0.80, 0.91] | 0.784 |
| Training-derived | Ridge | 0.849 [0.77, 0.92] | 0.642 [0.49, 0.79] | 0.720 [0.62, 0.82] | 0.875 [0.81, 0.94] | 0.861 [0.80, 0.92] | 0.789 |
| Training-derived | Random forest | 0.863 [0.79, 0.94] | 0.601 [0.45, 0.75] | 0.768 [0.68, 0.86] | 0.875 [0.81, 0.94] | 0.834 [0.77, 0.90] | 0.788 |
| Shared | LASSO | 0.824 [0.75, 0.90] | 0.639 [0.49, 0.79] | 0.705 [0.60, 0.81] | 0.844 [0.78, 0.91] | 0.826 [0.76, 0.89] | 0.767 |
| Shared | Elastic net | 0.833 [0.75, 0.91] | 0.634 [0.48, 0.78] | 0.724 [0.62, 0.82] | 0.837 [0.77, 0.91] | 0.826 [0.76, 0.89] | 0.771 |
| Shared | Ridge | 0.834 [0.76, 0.91] | 0.619 [0.47, 0.77] | 0.701 [0.60, 0.80] | 0.884 [0.82, 0.94] | 0.846 [0.79, 0.91] | 0.777 |
| Shared | Random forest | 0.865 [0.79, 0.93] | 0.596 [0.44, 0.75] | 0.745 [0.65, 0.84] | 0.895 [0.84, 0.95] | 0.820 [0.76, 0.88] | 0.784 |

The training-derived panels hold 229, 240, 239, 236 and 231 species (cohorts in the order of the table). The held-out cohort does not make the app's result look better: the training-derived panel is higher by 0.019 for the LASSO (95% interval 0.005 to 0.033), 0.014 for the elastic net (0.002 to 0.025), 0.013 for ridge (0.003 to 0.022) and 0.004 for the forest (-0.010 to 0.018), on average over the five cohorts. This does not show that the training-derived panel is the better one. The intervals hold for these trained models and these five cohorts only. Two of the 20 paired tests give p < 0.05 without correction (ZellerG_2014, elastic net 0.005 and ridge 0.033), and in YuJ_2015 the LASSO, ridge and the forest are slightly worse. Seed 1 also favours the training-derived panel: for the LASSO it is the best of the five seeds there, but only the fourth with the shared panel. The means over five seeds are 0.782 and 0.769 for the LASSO, and 0.782 and 0.778 for the forest, so the difference shrinks to 0.012 for the LASSO and stays at 0.004 for the forest.

HanniganGD_2017 stays unclear: only the LASSO has a lower limit above 0.5 (0.513), and only just.

**Transfer from one cohort to another**, the panel chosen in that one training cohort (254, 107, 217, 242 and 252 species), mean of 20 pairs (lowest to highest); "above 0.5" means the lower DeLong limit:

| Model | Training-derived panel | Pairs above 0.5 | Shared panel | Pairs above 0.5 |
|---|---|---|---|---|
| LASSO | 0.668 (0.445 to 0.867) | 14 of 20 | 0.644 (0.438 to 0.851) | 13 of 20 |
| Elastic net | 0.676 (0.421 to 0.860) | 13 of 20 | 0.653 (0.410 to 0.849) | 12 of 20 |
| Ridge | 0.685 (0.372 to 0.832) | 14 of 20 | 0.680 (0.463 to 0.820) | 15 of 20 |
| Random forest | 0.691 (0.464 to 0.839) | 15 of 20 | 0.687 (0.496 to 0.825) | 14 of 20 |

LASSO, training-derived panel, train (row) to test (column):

| | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG |
|---|---|---|---|---|---|
| FengQ |  | 0.483 [0.33, 0.64] | 0.679 [0.58, 0.78] | 0.737 [0.65, 0.82] | 0.730 [0.65, 0.81] |
| HanniganGD | 0.445 [0.33, 0.56] |  | 0.581 [0.47, 0.69] | 0.600 [0.50, 0.70] | 0.566 [0.48, 0.66] |
| VogtmannE | 0.759 [0.67, 0.85] | 0.606 [0.45, 0.76] |  | 0.716 [0.63, 0.81] | 0.728 [0.65, 0.81] |
| YuJ | 0.758 [0.67, 0.85] | 0.521 [0.46, 0.58] | 0.716 [0.62, 0.82] |  | 0.697 [0.62, 0.78] |
| ZellerG | 0.867 [0.79, 0.94] | 0.687 [0.54, 0.83] | 0.674 [0.57, 0.78] | 0.817 [0.74, 0.89] |  |

Training on one cohort remains much weaker than training on four. Models trained on HanniganGD_2017 (55 samples) reach at most 0.643, and the ridge model among them is below chance in FengQ_2015 (0.372, interval 0.26 to 0.48).

**What still depends on the held-out cohort?**

- *Not the panel, the screen, the scaling, the penalty or the coefficients.* `metrics.ts proof` replaces every abundance of the held-out cohort by random values and repeats all steps from the table on. For each of the four models and each of the five cohorts the panel and the fitted model are identical to the last digit (for the forest: all out-of-bag votes, and its votes for the original samples). The same holds for a transfer when the four other cohorts are replaced. As a control, the shared panel fails this test, as it must: setting one species to 0 in HanniganGD_2017 alone (*Parvimonas* unclassified, found in 1 of its 55 samples) removes it from the panel (200 to 199), its coefficient of 0.273 is lost, and other coefficients of the LASSO change by up to 0.111.
- *The list of 484 species does, slightly.* The table comes from MMUPHin, whose authors had kept species that reach a relative abundance of 1e-5 in at least five of all 551 samples. The proof cannot see this earlier step. No species of the five LOSO panels depends on it: each reaches 1e-5 in at least five training samples. The list also sets the total by which a sample is divided. We repeated the rule on the training samples alone (applied to the proportions: 440 to 484 species kept; `metrics.ts source`): the panels keep their size, the AUROC of the LASSO changes by at most 0.0015 (single predictions by up to 0.083) and that of the forest by at most 0.017. A forest changes by a similar amount with another seed (range of five seeds 0.013 to 0.053 per cohort), but here no cohort gains and four lose, and its mean falls from 0.788 to 0.782, just below the 0.784 of the shared panel. The small advantage of the training-derived panel for the forest is therefore not reliable. Species that the authors had removed cannot be checked, because they are not in the table.
- *The held-out samples themselves* are divided by their own totals and scaled with the means and standard deviations of the training samples. No statistic of the held-out cohort is used.
- *The profiles* of all cohorts come from the same profiler and collection (MetaPhlAn2, curatedMetagenomicData). The settings of the analysis are the defaults of the app; they were not chosen on these results.

## 7. Metrics beyond AUROC

**Average precision** [95% bootstrap interval], species, LOSO. Its chance level is the share of cases, in the last row. Compare a value with the chance level of its own column, not with another column:

| Panel | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG |
|---|---|---|---|---|---|---|
| Training-derived | LASSO | 0.838 [0.76, 0.91] | 0.707 [0.58, 0.83] | 0.792 [0.71, 0.87] | 0.860 [0.78, 0.93] | 0.898 [0.85, 0.94] |
| Training-derived | Elastic net | 0.839 [0.76, 0.91] | 0.681 [0.56, 0.81] | 0.779 [0.69, 0.86] | 0.867 [0.78, 0.94] | 0.900 [0.86, 0.94] |
| Training-derived | Ridge | 0.839 [0.76, 0.91] | 0.643 [0.52, 0.79] | 0.770 [0.68, 0.85] | 0.888 [0.81, 0.96] | 0.906 [0.86, 0.94] |
| Training-derived | Random forest | 0.860 [0.79, 0.92] | 0.630 [0.51, 0.76] | 0.816 [0.74, 0.89] | 0.894 [0.82, 0.96] | 0.888 [0.84, 0.93] |
| Shared | LASSO | 0.805 [0.72, 0.89] | 0.671 [0.55, 0.80] | 0.764 [0.68, 0.85] | 0.871 [0.79, 0.94] | 0.875 [0.83, 0.92] |
| Shared | Elastic net | 0.814 [0.72, 0.90] | 0.655 [0.54, 0.80] | 0.776 [0.69, 0.86] | 0.870 [0.79, 0.94] | 0.875 [0.82, 0.92] |
| Shared | Ridge | 0.821 [0.74, 0.90] | 0.619 [0.50, 0.76] | 0.754 [0.67, 0.84] | 0.897 [0.82, 0.96] | 0.889 [0.84, 0.93] |
| Shared | Random forest | 0.862 [0.79, 0.93] | 0.621 [0.50, 0.76] | 0.787 [0.70, 0.87] | 0.911 [0.84, 0.97] | 0.873 [0.82, 0.92] |
| | Chance (share of cases) | 0.430 | 0.491 | 0.500 | 0.586 | 0.580 |

All intervals lie above the chance level. In HanniganGD_2017 this is close for ridge and the forest, and a percentile interval tends to be too optimistic in a sample of this size: an interval on the logit scale (Boyd et al. 2013) includes the chance level there for every model of this table but the LASSO on the training-derived panel. We give no mean over cohorts, because the chance levels differ.

**At the threshold of 0.5**, sensitivity / specificity:

| Panel | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG | Mean |
|---|---|---|---|---|---|---|---|
| Training-derived | LASSO | 0.72 / 0.79 | 0.15 / 1.00 | 0.79 / 0.38 | 0.72 / 0.75 | 0.68 / 0.85 | 0.61 / 0.75 |
| Training-derived | Elastic net | 0.74 / 0.79 | 0.15 / 1.00 | 0.85 / 0.31 | 0.76 / 0.74 | 0.73 / 0.82 | 0.64 / 0.73 |
| Training-derived | Ridge | 0.78 / 0.74 | 0.19 / 0.86 | 0.87 / 0.29 | 0.87 / 0.68 | 0.75 / 0.80 | 0.69 / 0.67 |
| Training-derived | Random forest | 0.78 / 0.82 | 0.19 / 0.96 | 0.88 / 0.31 | 0.84 / 0.77 | 0.75 / 0.73 | 0.69 / 0.72 |
| Shared | LASSO | 0.72 / 0.80 | 0.15 / 1.00 | 0.81 / 0.37 | 0.73 / 0.74 | 0.73 / 0.77 | 0.63 / 0.74 |
| Shared | Elastic net | 0.70 / 0.79 | 0.15 / 1.00 | 0.81 / 0.37 | 0.79 / 0.70 | 0.73 / 0.79 | 0.63 / 0.73 |
| Shared | Ridge | 0.78 / 0.70 | 0.19 / 0.86 | 0.85 / 0.23 | 0.88 / 0.68 | 0.76 / 0.79 | 0.69 / 0.65 |
| Shared | Random forest | 0.74 / 0.79 | 0.15 / 0.89 | 0.87 / 0.31 | 0.87 / 0.77 | 0.76 / 0.71 | 0.68 / 0.69 |

Balanced accuracy; MCC:

| Panel | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG | Mean |
|---|---|---|---|---|---|---|---|
| Training-derived | LASSO | 0.752; 0.50 | 0.574; 0.29 | 0.587; 0.19 | 0.737; 0.47 | 0.765; 0.52 | 0.683; 0.39 |
| Training-derived | Elastic net | 0.763; 0.52 | 0.574; 0.29 | 0.577; 0.18 | 0.748; 0.49 | 0.772; 0.54 | 0.687; 0.40 |
| Training-derived | Ridge | 0.760; 0.52 | 0.521; 0.06 | 0.577; 0.19 | 0.773; 0.56 | 0.775; 0.54 | 0.681; 0.37 |
| Training-derived | Random forest | 0.801; 0.60 | 0.575; 0.24 | 0.596; 0.24 | 0.807; 0.61 | 0.737; 0.47 | 0.703; 0.43 |
| Shared | LASSO | 0.760; 0.52 | 0.574; 0.29 | 0.587; 0.19 | 0.735; 0.46 | 0.749; 0.49 | 0.681; 0.39 |
| Shared | Elastic net | 0.741; 0.48 | 0.574; 0.29 | 0.587; 0.19 | 0.742; 0.48 | 0.757; 0.51 | 0.680; 0.39 |
| Shared | Ridge | 0.744; 0.48 | 0.521; 0.06 | 0.538; 0.10 | 0.780; 0.58 | 0.773; 0.54 | 0.671; 0.35 |
| Shared | Random forest | 0.763; 0.52 | 0.521; 0.06 | 0.587; 0.21 | 0.820; 0.64 | 0.735; 0.47 | 0.685; 0.38 |

A fixed threshold does not carry over to every cohort. In HanniganGD_2017 the LASSO finds 4 of 27 cases and no false positive; in VogtmannE_2016 it finds 41 of 52 cases but calls 32 of 52 controls a case. The ranking of the samples (AUROC 0.660 and 0.745) is better than these classifications suggest. A new cohort would need its own threshold, set on samples with a known diagnosis. We did not do this, because it would use the held-out labels.

**Calibration.** Brier score (lower is better); the last row is a constant prediction of the cohort's own share of cases:

| Panel | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG | Mean |
|---|---|---|---|---|---|---|---|
| Training-derived | LASSO | 0.165 | 0.239 | 0.221 | 0.163 | 0.163 | 0.190 |
| Training-derived | Elastic net | 0.170 | 0.252 | 0.230 | 0.160 | 0.160 | 0.194 |
| Training-derived | Ridge | 0.174 | 0.291 | 0.235 | 0.157 | 0.167 | 0.205 |
| Training-derived | Random forest | 0.176 | 0.265 | 0.215 | 0.165 | 0.175 | 0.199 |
| Shared | LASSO | 0.172 | 0.256 | 0.239 | 0.160 | 0.170 | 0.199 |
| Shared | Elastic net | 0.175 | 0.256 | 0.225 | 0.169 | 0.170 | 0.199 |
| Shared | Ridge | 0.175 | 0.296 | 0.237 | 0.164 | 0.177 | 0.210 |
| Shared | Random forest | 0.177 | 0.260 | 0.224 | 0.167 | 0.182 | 0.202 |
| | Constant prediction | 0.245 | 0.250 | 0.250 | 0.243 | 0.244 | 0.246 |

Calibration-in-the-large (ideal 0; positive: cases are more frequent than predicted) and slope (ideal 1; above 1: the predictions are too close to one another), training-derived panel, with 95% intervals:

| Measure | Model | FengQ | HanniganGD | VogtmannE | YuJ | ZellerG |
|---|---|---|---|---|---|---|
| In-the-large | LASSO | -0.33 [-0.76, 0.10] | +0.55 [0.01, 1.10] | -0.61 [-1.04, -0.19] | +0.05 [-0.38, 0.49] | +0.53 [0.13, 0.94] |
| In-the-large | Elastic net | -0.31 [-0.73, 0.11] | +0.70 [0.15, 1.26] | -0.70 [-1.13, -0.27] | +0.02 [-0.39, 0.43] | +0.45 [0.07, 0.84] |
| In-the-large | Ridge | -0.35 [-0.77, 0.06] | +1.16 [0.57, 1.75] | -0.69 [-1.11, -0.28] | -0.06 [-0.45, 0.33] | +0.29 [-0.06, 0.64] |
| In-the-large | Random forest | -0.27 [-0.67, 0.14] | +0.69 [0.14, 1.24] | -0.48 [-0.88, -0.07] | +0.11 [-0.26, 0.49] | +0.19 [-0.16, 0.53] |
| Slope | LASSO | 1.73 [1.03, 2.43] | 1.47 [0.18, 2.76] | 1.04 [0.51, 1.58] | 0.85 [0.50, 1.21] | 0.96 [0.62, 1.30] |
| Slope | Elastic net | 2.01 [1.20, 2.82] | 0.94 [0.02, 1.86] | 0.94 [0.44, 1.44] | 1.09 [0.65, 1.54] | 1.19 [0.77, 1.61] |
| Slope | Ridge | 1.95 [1.18, 2.72] | 0.46 [-0.06, 0.98] | 1.19 [0.56, 1.82] | 1.97 [1.26, 2.67] | 1.99 [1.32, 2.66] |
| Slope | Random forest | 2.86 [1.75, 3.98] | 0.75 [-0.28, 1.79] | 2.11 [1.19, 3.04] | 2.69 [1.73, 3.65] | 1.97 [1.33, 2.60] |

- With the training-derived panel only the LASSO beats the constant prediction in HanniganGD_2017 (0.239 against 0.250), and hardly; the elastic net, ridge and the forest are worse than it.
- The mean probability is too low in HanniganGD_2017 (all models) and ZellerG_2014 (LASSO and elastic net), and too high in VogtmannE_2016 (all models).
- The votes of the forest are too close to 0.5 in four cohorts (slope 1.97 to 2.86). This is expected: a share of votes is not a probability. Ridge has the same fault in FengQ_2015, YuJ_2015 and ZellerG_2014 (1.95 to 1.99), and in FengQ_2015 so do the LASSO (1.73) and the elastic net (2.01).
- The predicted values should be read as a ranking, not as an individual risk of cancer.

The values of the shared panel and of the genus level, and all transfers, are in `metrics.tsv`.

## 8. Check of the metrics by independent code

- **scikit-learn** (`ref_metrics.py`), all 300 rows of `metrics.tsv`: the counts of the confusion matrix are identical; AUROC, average precision, sensitivity, specificity, balanced accuracy, MCC, the Brier scores and the mean probability agree within the rounding of the file (5e-7). In 27 transfers all samples get the same call; MCC is undefined there and stored as NA, where scikit-learn returns 0.
- **pROC and glm** (`ref_metrics.R`), all 300 rows: AUROC and DeLong limits agree within 5e-7, calibration-in-the-large within 6e-7 and the slope within 1e-5, limits included.
- **PRROC** interpolates between the points of the curve and is therefore not the same quantity as AP. Its area differs from ours by at most 0.010 in LOSO (0.043 in the transfers, 0.005 on average over all rows).
- **Bootstrap**: the same intervals with NumPy's generator and scikit-learn's AP differ by 0.003 on average and at most 0.013 (60 LOSO rows).
- **Models on the training-derived panel**: the panel was rebuilt in R and has the same size in all 75 fits. At the penalty of the app its predictions equal those of glmnet (largest difference of a probability 2.9e-5 in LOSO, 5.5e-4 in the transfers). With their own inner folds and five seeds glmnet gives a mean AUROC of 0.783 for the LASSO (app 0.782), 0.782 for the elastic net and 0.787 for ridge; scikit-learn's forest gives 0.783 (app 0.782). All are in `seeds_training.tsv`.
- **Shared panel**: the 200 AUROC values equal those of `auroc.tsv` within its rounding.

## Limits

- Five cohorts are few. The AUROC ranges from 0.60 to 0.90 between them, and a new cohort may lie outside this range.
- One disease, one profiler (MetaPhlAn2), stool only. Age, sex, BMI and medication were not adjusted for.
- Country and diagnosis are linked in ZellerG_2014 (section 1). This can raise the cross-validation within that cohort and the models trained on it; we did not remove the German samples from training.
- One seed for the values of sections 1, 6 and 7. Only the LASSO and the forest at species level were repeated with five seeds.
- The threshold and the calibration were assessed without any adjustment to a new cohort. The share of cases (43% to 59%) is that of case-control studies, far above that of screening, so AP and the calibration do not carry over to a population.
- The training-derived panel was analysed at species level only.
- For ridge trained on FengQ_2015 or ZellerG_2014 alone (training-derived panel) the chosen penalty is the weakest of the 30, so a longer path might have given a still weaker one.

## Reproduce

From `validation/` (about two hours on a busy laptop, most of it for the shuffled labels):

```bash
sh cross_cohort/run_all.sh
sh cross_cohort/run_metrics.sh   # sections 6 to 8
```

| File | Content |
|---|---|
| `run_main.ts`, `data.ts` | LOSO, transfer and cross-validation with the app's code |
| `probes.ts`, `duplicates.py` | leakage probes, panels, seeds, shuffled labels, duplicates |
| `solver_check.ts` | optimality conditions of the solver |
| `ref_glmnet.R`, `ref_unfiltered.R`, `ref_forest.py`, `unfiltered.R` | references in R and Python |
| `tables.py` | collects the results and prints the tables of sections 1 to 3 |
| `metrics.ts` | training-derived panel, metrics, proof that the held-out cohort is not used |
| `ref_metrics.py`, `ref_metrics.R`, `tables_metrics.py` | their check in Python and R, tables of sections 6 and 7 |
| `metrics.tsv` | one row per rank, panel, model, scheme, training set and test cohort: AUROC, AP, counts at the threshold, calibration |
| `seeds_training.tsv` | training-derived panel, five seeds, app and references |
| `auroc.tsv`, `panels.tsv`, `seeds.tsv`, `null.tsv`, `ref_*.tsv` | results |
