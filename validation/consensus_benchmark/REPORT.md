# Benchmark of the consensus of differential-abundance methods on realistic tables

Generated 2026-12-31, checked and rerun the same day with the present agreement rule. App code: `app/src/lib/methods/da.ts` (`runDA`, `consensusCall`) and `designDA.ts` (`runDesignDA`), used unchanged, with the app's default prevalence filter (10%), FDR 0.05 per method and the app's fixed seed. R 4.6.2, ANCOMBC 2.14.0.

Repeated on 1 January 2027, after taxa without a read in the compared samples had been left out of the tests. All 9,400 simulated tables, the 2,500 permutations, the 6,300 tables of `check.ts` and the 9,200 tables with a batch were analysed again, and every percentage is the same. Of the 23,600 tables with unequal depth, every tenth and all with an adjusted P near 0.05 were analysed again; one percentage changed (stool, 100 per group, ratio 1.5: 7.7% to 8.0%), because small Wilcoxon P values are now computed more exactly. No simulated table has a taxon without reads in the compared samples, so the correction itself changes nothing here.

**Result.** With equal depth, independent samples and no batch, the default of two of four votes keeps the false discovery proportion (FDR below) near or below 5% (1.2% to 6.0%), except for 8-fold changes in the simulated throat tables (8.3%). That excess is a change of relative abundance: against this truth the FDR is 2.0%. With changes imposed on real tables, without the simulator, two votes have 2.5% to 4.2%. The rule is then almost the same as CLR-t alone: it is not more powerful. It is better controlled than LinDA-like alone, and than Wilcoxon alone in most settings with a large effect. Three votes have a lower FDR (0% to 6.4%) and find 14% to 35% fewer changes than two (4-fold or larger changes, 34 or more samples per group). No vote rule repairs a flawed design: unequal depth, a batch, or several samples per subject in one group give false calls under two and three votes alike, because the methods agree on them.

**Recommendation.** The numbers support two of four votes as the default when read depth is similar. They do not show that three is the better default. Three is the stricter choice when a false lead costs more than a missed taxon, or when depths differ and the table cannot be rarefied. For design formulas keep the present rule. Checking depth, batch and subjects matters far more than the number of votes. The app was not changed.

## Simulator

`fit_templates.R` estimates the parameters from two real 16S tables of the app, `simulator.ts` draws the tables.

- **Templates.** Throat: smokers (Charlson et al. 2010), 222 OTUs in 68 samples, median 1,990 reads. Stool: American Gut (SpiecEasi subset), 138 OTUs in 261 samples, median 29,446 reads. Samples with fewer than 1,000 reads and OTUs in fewer than 10% of samples were left out first.
- **Counts.** For each OTU a negative binomial with depth offset was fitted by maximum likelihood, with zero inflation where the AIC preferred it (16 throat and 21 stool OTUs; the low dispersion parameter explains most zeros, median theta 0.20 and 0.28). The simulator draws absolute abundances from the gamma part, converts them to proportions, and draws Poisson counts at a read depth taken from the real samples.
- **Correlation.** A Gaussian copula carries the correlation of the randomised quantile residuals, shrunk towards zero (Schäfer-Strimmer; lambda 0.57 throat, 0.09 stool).
- **Repeated samples.** Two samples of one subject have a latent correlation of 0.65. This is the value between the left and right throat of 61 subjects, for OTUs found in at least half of the samples; over all 198 OTUs it is 0.37, because the randomised residuals of rare OTUs are noisy. Simulated pairs are not more alike than the real ones: the mean Spearman correlation over the OTUs is 0.43 (real 0.48).
- **Truth.** The generator multiplies the absolute abundance of randomly chosen OTUs in group B. A call is true only if the OTU was changed and the direction is right. Two other truths are also reported: the change of the CLR (imposed log2 change minus its mean over the analysed OTUs) and of the relative abundance (imposed log2 change minus the change of the total). Here a change below 0.1 log2 units counts as none.

One hundred simulated tables without effect per template, with as many samples as the real table: mean (2.5% to 97.5% quantile). Correlations use OTUs found in at least 25% of samples.

| Measure | Throat, real | Throat, simulated | Stool, real | Stool, simulated |
|---|---|---|---|---|
| zeros, % | 62.9 | 63.0 (62.1 to 64.1) | 26.2 | 28.1 (27.2 to 29.3) |
| median reads per sample | 1,990 | 1,982 (1,831 to 2,100) | 29,450 | 29,630 (28,200 to 31,460) |
| median features per sample | 81.0 | 81.8 (79.2 to 84.0) | 106.0 | 102.0 (100.5 to 103.5) |
| median share of the largest feature, % | 17.9 | 17.1 (15.5 to 19.4) | 45.5 | 28.6 (26.4 to 31.9) |
| median Bray-Curtis dissimilarity | 0.62 | 0.63 (0.60 to 0.65) | 0.75 | 0.70 (0.68 to 0.71) |
| slope of log variance on log mean | 1.73 | 1.70 (1.67 to 1.73) | 2.06 | 2.01 (1.98 to 2.02) |
| log10 variance at a mean of 10 reads | 2.66 | 2.57 (2.53 to 2.62) | 2.72 | 2.61 (2.58 to 2.64) |
| SD of Spearman correlations between features | 0.22 | 0.14 (0.13 to 0.14) | 0.22 | 0.18 (0.16 to 0.19) |
| 5% quantile of these correlations | -0.26 | -0.22 (-0.22 to -0.21) | -0.30 | -0.23 (-0.26 to -0.21) |
| 95% quantile of these correlations | 0.45 | 0.23 (0.22 to 0.25) | 0.43 | 0.34 (0.31 to 0.37) |
| 99% quantile of these correlations | 0.65 | 0.33 (0.31 to 0.35) | 0.60 | 0.48 (0.45 to 0.51) |
| correlation with real prevalence, by feature | - | 0.98 (0.98 to 0.99) | - | 0.94 (0.92 to 0.95) |
| correlation with real log10 mean count, by feature | - | 0.97 (0.96 to 0.98) | - | 0.99 (0.99 to 0.99) |
| correlation with real log10 variance, by feature | - | 0.95 (0.94 to 0.96) | - | 0.97 (0.97 to 0.98) |

Sparsity, depth and the mean-variance relation are close. Two things are too mild: correlations between features are weaker than in the real tables, above all in the throat template, and the dominant taxon of a stool sample takes less of it. The label permutations below have neither problem.

## Scenarios and measures

Base case: throat template, 50 samples per group, 4-fold change of 10% of the OTUs, half up and half down, equal depth distribution. One factor changes at a time (`SCENARIOS` in `simulator.ts`). Each scenario has 200 tables, the base cases and the main null scenarios 500. Scenarios, effect sizes and table numbers were fixed before the results, apart from one test table of six scenarios. The rows marked * were added afterwards to follow up the depth problem.

FDR is the mean over tables of false calls divided by all calls (0 when there is none). Sensitivity is the share of the changed OTUs in the filtered table that are found. All numbers are percentages with the Monte Carlo standard error in brackets. All values, with the other measures, are in `results.tsv`; differences between rules on the same tables are in `paired.tsv`.

## No effect: tables with any call

| No effect | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|
| throat, n = 50 | 3.2 (0.8) | 3.4 (0.8) | 0.0 (0.0) | 5.4 (1.0) | 3.8 (0.9) | 1.6 (0.6) | 0.0 (0.0) |
| throat, n = 10 | 2.0 (0.6) | 0.2 (0.2) | 0.0 (0.0) | 4.4 (0.9) | 2.0 (0.6) | 0.2 (0.2) | 0.0 (0.0) |
| stool, n = 50 | 3.8 (0.9) | 3.2 (0.8) | 1.0 (0.4) | 8.4 (1.2) | 3.4 (0.8) | 2.2 (0.7) | 0.8 (0.4) |

## Real tables with permuted labels: permutations with any call

No simulator is involved. The labels were permuted 500 times. The smokers have the group sizes of the study; American Gut was split at random. Samples with fewer than 1,000 reads were left out.

| Table | Taxa | Group sizes | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|---|---|
| smokers, OTUs | 222 | 33 v 35 | 2.2 (0.7) | 1.8 (0.6) | 0.2 (0.2) | 4.2 (0.9) | 2.2 (0.7) | 1.0 (0.4) | 0.2 (0.2) |
| smokers, genera | 85 | 33 v 35 | 5.0 (1.0) | 4.4 (0.9) | 0.6 (0.4) | 7.4 (1.2) | 4.2 (0.9) | 3.2 (0.8) | 0.4 (0.3) |
| American Gut, OTUs | 138 | 130 v 131 | 6.0 (1.1) | 5.0 (1.0) | 2.0 (0.6) | 10.6 (1.4) | 6.4 (1.1) | 3.2 (0.8) | 1.4 (0.5) |
| American Gut, OTUs, random subsets | 138 | 25 v 25 | 3.2 (0.8) | 2.0 (0.6) | 0.2 (0.2) | 8.0 (1.2) | 2.6 (0.7) | 1.4 (0.5) | 0.2 (0.2) |
| American Gut, genera | 43 | 130 v 131 | 5.0 (1.0) | 5.6 (1.0) | 1.6 (0.6) | 10.2 (1.4) | 5.4 (1.0) | 2.4 (0.7) | 0.8 (0.4) |

Two votes stay near 5%. LinDA-like alone is above 5% in four of the five tables. When calls occur in a permutation they can be many: up to 16 with two votes and 10 with three, because taxa are correlated.

## Effects, equal depth: FDR

| Scenario | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|
| throat, base case | 4.2 (0.4) | 4.9 (0.5) | 0.1 (0.1) | 5.5 (0.5) | 3.9 (0.4) | 2.7 (0.4) | 0.1 (0.1) |
| throat, n = 10 | 0.7 (0.5) | 0.5 (0.5) | 0.0 (0.0) | 3.4 (1.2) | 1.2 (0.7) | 0.0 (0.0) | 0.0 (0.0) |
| throat, n = 25 | 1.7 (0.5) | 1.7 (0.6) | 0.0 (0.0) | 3.3 (0.9) | 1.8 (0.6) | 0.9 (0.4) | 0.0 (0.0) |
| throat, n = 100 | 6.0 (0.6) | 7.6 (0.9) | 0.2 (0.2) | 6.7 (0.6) | 5.7 (0.6) | 3.0 (0.4) | 0.2 (0.2) |
| throat, 2-fold | 1.8 (0.8) | 2.2 (0.9) | 0.2 (0.2) | 4.8 (1.3) | 1.8 (0.8) | 1.5 (0.8) | 0.0 (0.0) |
| throat, 8-fold | 8.8 (0.9) | 11.9 (1.2) | 0.5 (0.3) | 9.3 (0.9) | 8.3 (0.9) | 6.4 (0.8) | 0.5 (0.3) |
| throat, 5% changed | 3.3 (0.9) | 4.8 (0.9) | 0.5 (0.5) | 4.0 (0.9) | 3.8 (0.9) | 1.9 (0.7) | 0.5 (0.5) |
| throat, 20% changed | 6.3 (0.6) | 7.2 (0.7) | 0.6 (0.3) | 6.4 (0.6) | 5.4 (0.6) | 3.9 (0.5) | 0.3 (0.2) |
| stool, base case | 4.1 (0.4) | 7.2 (0.7) | 0.3 (0.1) | 6.2 (0.6) | 4.1 (0.4) | 2.0 (0.4) | 0.3 (0.1) |
| stool, n = 10 | 6.5 (1.7) | 1.8 (0.9) | 0.5 (0.5) | 12.2 (2.1) | 6.0 (1.6) | 0.5 (0.5) | 0.0 (0.0) |
| stool, n = 25 | 4.8 (1.1) | 4.7 (1.2) | 1.0 (0.7) | 7.3 (1.4) | 5.5 (1.2) | 3.8 (1.1) | 0.5 (0.5) |
| stool, 2-fold | 3.3 (1.1) | 2.2 (0.8) | 0.0 (0.0) | 7.9 (1.7) | 2.8 (1.0) | 0.9 (0.6) | 0.0 (0.0) |
| stool, 20% changed | 4.3 (0.5) | 7.9 (1.0) | 1.2 (0.5) | 6.8 (0.7) | 4.3 (0.5) | 2.8 (0.5) | 1.1 (0.4) |

## Effects, equal depth: sensitivity

| Scenario | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|
| throat, base case | 21.9 (0.5) | 20.0 (0.5) | 5.9 (0.2) | 22.3 (0.5) | 21.2 (0.5) | 18.0 (0.4) | 5.9 (0.2) |
| throat, n = 10 | 0.8 (0.2) | 0.2 (0.1) | 0.1 (0.1) | 1.2 (0.2) | 0.9 (0.2) | 0.3 (0.1) | 0.0 (0.0) |
| throat, n = 25 | 6.5 (0.5) | 5.9 (0.5) | 1.9 (0.2) | 7.4 (0.5) | 6.6 (0.5) | 5.2 (0.4) | 1.9 (0.2) |
| throat, n = 100 | 52.1 (0.9) | 43.9 (0.9) | 15.0 (0.6) | 49.9 (0.9) | 49.5 (0.9) | 40.9 (0.9) | 15.0 (0.6) |
| throat, 2-fold | 1.8 (0.2) | 1.9 (0.2) | 0.5 (0.1) | 1.8 (0.2) | 1.8 (0.2) | 1.2 (0.2) | 0.5 (0.1) |
| throat, 8-fold | 50.6 (0.9) | 46.2 (0.9) | 15.5 (0.7) | 51.1 (0.9) | 50.1 (0.9) | 41.6 (0.9) | 15.5 (0.7) |
| throat, 5% changed | 18.7 (1.1) | 17.7 (1.1) | 6.2 (0.6) | 19.1 (1.1) | 18.4 (1.1) | 15.6 (1.0) | 6.2 (0.6) |
| throat, 20% changed | 28.2 (0.7) | 24.3 (0.6) | 6.8 (0.3) | 27.9 (0.7) | 26.9 (0.6) | 21.7 (0.5) | 6.8 (0.3) |
| stool, base case | 25.5 (0.7) | 23.2 (0.6) | 6.6 (0.3) | 25.9 (0.7) | 24.8 (0.7) | 17.3 (0.5) | 6.5 (0.3) |
| stool, n = 10 | 0.5 (0.1) | 0.1 (0.1) | 0.0 (0.0) | 1.4 (0.2) | 0.5 (0.1) | 0.1 (0.1) | 0.0 (0.0) |
| stool, n = 25 | 5.9 (0.6) | 5.0 (0.5) | 1.0 (0.2) | 6.5 (0.6) | 5.6 (0.6) | 3.0 (0.4) | 0.8 (0.2) |
| stool, 2-fold | 1.4 (0.2) | 1.9 (0.3) | 0.3 (0.1) | 1.6 (0.3) | 1.3 (0.2) | 0.8 (0.2) | 0.3 (0.1) |
| stool, 20% changed | 33.7 (0.9) | 29.8 (0.8) | 8.3 (0.4) | 33.5 (0.9) | 32.5 (0.9) | 23.1 (0.8) | 8.1 (0.4) |

Precision, pooled over all calls of the scenario:

| Scenario | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|
| throat, base case | 94.1 (0.5) | 93.0 (0.7) | 99.7 (0.2) | 92.5 (0.6) | 94.5 (0.5) | 96.2 (0.5) | 99.7 (0.2) |
| stool, base case | 94.1 (0.6) | 84.8 (1.7) | 98.9 (0.5) | 90.4 (0.8) | 94.0 (0.6) | 96.5 (0.6) | 98.9 (0.5) |

![FDR and sensitivity of the vote rules](fdr_sensitivity.svg)

- Two votes against CLR-t alone, base case, same tables: FDR lower by 0.3 (0.2) points, sensitivity lower by 0.6 (0.1) points. Against LinDA-like alone: 1.5 (0.3) and 1.1 (0.2) points lower.
- Three votes against two: FDR lower by 1.3 (0.2) and sensitivity by 3.3 (0.2) points in the throat base case; 2.1 (0.3) and 7.5 (0.4) points in the stool base case.
- Four votes equal ALDEx2-like alone, the strictest method. They find about a quarter of what two votes find.
- With 10 samples per group, or with 2-fold changes, no rule finds more than 2% of the changed taxa. In the stool template with n = 10 more than half of the few two-vote calls are false.
- Calls in the wrong direction are very rare. At equal depth no scenario has more than one per rule. No rule of three or four votes made one in any scenario. With depth 4:1 in the throat template CLR-t made 18 among 12,372 calls.
- The excess of two votes after 8-fold changes is mostly a real change of relative abundance: against that truth the FDR is 2.0% (next table).

## Changes in one direction: the truth matters

| Scenario | Truth | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|---|
| throat, 10% up | absolute abundance | 7.2 (0.9) | 10.5 (1.3) | 1.0 (0.7) | 8.8 (1.1) | 7.5 (1.0) | 5.8 (0.9) | 1.0 (0.7) |
| throat, 10% up | CLR | 1.1 (0.4) | 0.3 (0.2) | 0.0 (0.0) | 1.9 (0.4) | 0.9 (0.3) | 0.2 (0.1) | 0.0 (0.0) |
| throat, 10% up | relative abundance | 1.1 (0.4) | 0.3 (0.2) | 0.0 (0.0) | 1.9 (0.4) | 0.9 (0.3) | 0.2 (0.1) | 0.0 (0.0) |
| throat, 20% up | absolute abundance | 19.5 (1.1) | 33.5 (1.8) | 6.9 (1.6) | 20.8 (1.4) | 21.6 (1.4) | 22.5 (1.6) | 6.9 (1.6) |
| throat, 20% up | CLR | 0.7 (0.2) | 0.1 (0.1) | 0.0 (0.0) | 1.4 (0.2) | 0.4 (0.1) | 0.1 (0.1) | 0.0 (0.0) |
| throat, 20% up | relative abundance | 0.7 (0.2) | 0.1 (0.1) | 0.0 (0.0) | 1.4 (0.2) | 0.4 (0.1) | 0.1 (0.1) | 0.0 (0.0) |
| stool, 20% up | absolute abundance | 12.5 (1.2) | 26.7 (2.6) | 1.5 (0.7) | 6.3 (0.8) | 9.5 (1.2) | 7.5 (1.6) | 1.6 (0.8) |
| stool, 20% up | CLR | 1.3 (0.6) | 0.8 (0.5) | 0.2 (0.2) | 2.6 (0.5) | 1.3 (0.6) | 1.2 (0.7) | 0.2 (0.2) |
| stool, 20% up | relative abundance | 1.3 (0.6) | 0.8 (0.5) | 0.2 (0.2) | 2.6 (0.5) | 1.3 (0.6) | 1.2 (0.7) | 0.2 (0.2) |
| throat, 8-fold, balanced | absolute abundance | 8.8 (0.9) | 11.9 (1.2) | 0.5 (0.3) | 9.3 (0.9) | 8.3 (0.9) | 6.4 (0.8) | 0.5 (0.3) |
| throat, 8-fold, balanced | CLR | 8.7 (0.9) | 11.7 (1.1) | 0.5 (0.3) | 9.1 (0.9) | 8.1 (0.9) | 6.2 (0.8) | 0.5 (0.3) |
| throat, 8-fold, balanced | relative abundance | 4.8 (0.6) | 0.9 (0.2) | 0.0 (0.0) | 2.7 (0.4) | 2.0 (0.3) | 0.9 (0.2) | 0.0 (0.0) |

When 20% of the taxa increase, the others fall as a share of the total. The methods find that fall and agree on it, so more votes do not help: in the throat template three votes have the same FDR as two. Against the compositional truths the same calls are nearly all correct. A call therefore supports a change relative to the community, not a change of cells per gram. In the stool template LinDA-like alone is the best choice in this case (its bias correction works there), and the consensus halves its sensitivity.

## Unequal depth

Depth is the ratio of the median depth of the groups. Tables without effect and with any call:

| No effect, depth B:A | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|
| throat, 1:1 | 3.2 (0.8) | 3.4 (0.8) | 0.0 (0.0) | 5.4 (1.0) | 3.8 (0.9) | 1.6 (0.6) | 0.0 (0.0) |
| throat, 1.5:1 * | 26.5 (3.1) | 4.0 (1.4) | 0.5 (0.5) | 24.0 (3.0) | 12.5 (2.3) | 1.5 (0.9) | 0.5 (0.5) |
| throat, 2:1 * | 84.0 (2.6) | 12.5 (2.3) | 7.5 (1.9) | 77.5 (3.0) | 66.5 (3.4) | 11.0 (2.2) | 0.5 (0.5) |
| throat, 4:1 | 100.0 (0.0) | 67.2 (2.1) | 80.2 (1.8) | 100.0 (0.0) | 100.0 (0.0) | 86.2 (1.5) | 3.2 (0.8) |
| throat, 4:1, rarefied first * | 3.0 (1.2) | 2.0 (1.0) | 0.0 (0.0) | 4.5 (1.5) | 3.0 (1.2) | 1.0 (0.7) | 0.0 (0.0) |
| stool, 4:1 | 15.0 (2.5) | 12.5 (2.3) | 3.0 (1.2) | 23.5 (3.0) | 14.0 (2.5) | 5.5 (1.6) | 2.0 (1.0) |

With an effect:

| Scenario | Measure | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|---|
| throat, 4:1 | FDR | 84.0 (0.3) | 37.7 (1.4) | 46.3 (2.5) | 79.6 (0.5) | 69.5 (0.7) | 39.6 (1.9) | 2.0 (0.6) |
| throat, 4:1 | sensitivity | 49.4 (0.8) | 29.8 (0.9) | 9.6 (0.5) | 37.6 (0.8) | 36.8 (0.8) | 16.8 (0.6) | 8.8 (0.5) |
| throat, 4:1, rarefied first * | FDR | 4.1 (0.7) | 4.7 (0.7) | 0.0 (0.0) | 5.4 (0.8) | 4.0 (0.7) | 2.3 (0.6) | 0.0 (0.0) |
| throat, 4:1, rarefied first * | sensitivity | 27.4 (1.0) | 23.5 (1.0) | 5.7 (0.4) | 27.9 (1.0) | 26.4 (1.0) | 22.0 (0.9) | 5.7 (0.4) |
| stool, 4:1 | FDR | 10.8 (1.0) | 8.2 (1.1) | 2.6 (0.9) | 13.4 (1.2) | 9.5 (1.0) | 3.0 (0.7) | 1.4 (0.6) |
| stool, 4:1 | sensitivity | 34.1 (1.1) | 22.5 (0.9) | 8.2 (0.6) | 34.2 (1.0) | 31.9 (1.0) | 18.1 (0.8) | 7.1 (0.5) |

The rarefied tables keep about 146 OTUs after the prevalence filter, the others about 206. Their sensitivities therefore have different denominators and must not be compared.

This is the most serious finding. In sparse, shallow tables, depth decides how many zeros a group has. The zeros become differences in all four methods. At 2:1 two votes give a false call in two of three tables; at 1.5:1 the share is already 12.5%. When the app warns is evaluated below (“When does a difference in read depth deserve a warning?”). Three votes reduce the damage but do not remove it. Rarefying all samples to the same depth before the analysis removes it (tested at 4:1). The app does not offer this for these tests: the normalisation "rarefy" changes the plots, while `runDA` reads the unrarefied counts. In the deep stool template the problem is smaller.

## Repeated samples, batch, and the design route

The design route uses CLR linear model, ALDEx2-glm-like, LinDA and a logistic prevalence model. With a subject block the prevalence model is left out, so the rules are two or three of three.

| Scenario | Analysis | Measure | CLR model | LinDA | ALDEx2 | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|---|
| Base case (200 tables) | `~ group` | FDR | 4.3 (0.8) | 5.2 (0.8) | 0.2 (0.2) | 3.7 (0.7) | 0.7 (0.5) | 0.0 (0.0) |
| Base case (200 tables) | `~ group` | sensitivity | 22.5 (0.9) | 22.3 (0.9) | 6.1 (0.4) | 20.8 (0.8) | 7.4 (0.4) | 0.2 (0.1) |
| 25 pairs, no effect | pairs ignored | any false call | 0.0 (0.0) | 0.5 (0.5) | 0.0 (0.0) | 0.0 (0.0) | 0.0 (0.0) | 0.0 (0.0) |
|  | subject as block | any false call | 2.0 (1.0) | 2.0 (1.0) | 0.0 (0.0) | 1.5 (0.9) | 0.0 (0.0) | - |
| 25 pairs, base effect | pairs ignored | FDR | 0.0 (0.0) | 0.6 (0.3) | 0.0 (0.0) | 0.2 (0.2) | 0.0 (0.0) | 0.0 (0.0) |
| 25 pairs, base effect | pairs ignored | sensitivity | 4.8 (0.4) | 4.9 (0.4) | 1.7 (0.2) | 4.7 (0.4) | 4.3 (0.4) | 1.7 (0.2) |
|  | subject as block | FDR | 2.0 (0.5) | 3.4 (0.7) | 0.0 (0.0) | 1.7 (0.5) | 0.0 (0.0) | - |
|  | subject as block | sensitivity | 14.6 (0.7) | 14.5 (0.7) | 3.5 (0.3) | 13.8 (0.7) | 3.5 (0.3) | - |
| 10 subjects x 4 samples per group, no effect | 40 samples as independent | any false call | 94.5 (1.6) | 96.5 (1.3) | 50.0 (3.5) | 95.0 (1.5) | 91.5 (2.0) | 49.5 (3.5) |
|  | reads summed per subject | any false call | 1.5 (0.9) | 3.5 (1.3) | 0.0 (0.0) | 1.5 (0.9) | 0.0 (0.0) | 0.0 (0.0) |
| Batch 75:25, no effect | unadjusted | any false call | 46.5 (3.5) | 51.0 (3.5) | 10.5 (2.2) | 48.0 (3.5) | 42.0 (3.5) | 10.0 (2.1) |
|  | `~ group + batch` | any false call | 3.0 (1.2) | 5.0 (1.5) | 0.0 (0.0) | 3.0 (1.2) | 0.0 (0.0) | 0.0 (0.0) |
| Batch 75:25, base effect | unadjusted | FDR | 29.3 (1.5) | 31.4 (1.6) | 9.5 (1.7) | 30.7 (1.5) | 26.9 (1.6) | 9.4 (1.7) |
| Batch 75:25, base effect | unadjusted | sensitivity | 24.3 (0.9) | 24.0 (0.9) | 6.7 (0.4) | 23.2 (0.8) | 19.1 (0.7) | 6.7 (0.4) |
|  | `~ group + batch` | FDR | 5.8 (0.9) | 5.8 (1.0) | 0.0 (0.0) | 4.4 (0.9) | 0.2 (0.2) | 0.0 (0.0) |
|  | `~ group + batch` | sensitivity | 14.8 (0.7) | 14.4 (0.7) | 3.5 (0.3) | 13.6 (0.7) | 3.9 (0.3) | 0.0 (0.0) |

- Pairs that are ignored cost power (4.7% against 13.8% found) but give no false calls.
- Several samples per subject within one group, treated as independent, give false calls in 95% of the tables without effect, and in 92% with three votes. With a weaker latent correlation of 0.37 the shares are still 60% and 52%. Summing the reads per subject repairs this. A subject block cannot, because subjects do not cross the groups.
- A partly confounded batch gives false calls under every rule. Adding it to the formula repairs this.
- With a design formula, three votes lose about two thirds of the sensitivity, since prevalence rarely changes. Two votes have an FDR of 1.7% to 4.4%.

## How uneven may a batch be?

`batch_share.ts` adds 9,200 tables without any true difference, 200 for each cell. A batch (effect as above, SD 1 log2 unit per taxon) holds the first share of group B and the second share of group A. The numbers are the tables with at least one consensus call (two votes), in percent. Standard errors are at most 3.5 points. Bold: Check data warns. Empty: not simulated.

| Template | n per group | 50:50 | 55:45 | 59:41 | 60:40 | 65:35 | 70:30 | 80:20 |
|---|---|---|---|---|---|---|---|---|
| Throat | 10 | 2.0 |  |  | 2.0 | 5.5 | 3.0 | **2.5** |
| Throat | 25 | 2.5 |  |  | 2.5 | 5.0 | **9.0** | **15.0** |
| Throat | 50 | 4.5 |  |  | 2.5 | **9.5** | **16.5** | **67.0** |
| Throat | 100 | 3.5 |  |  | **10.5** | **23.5** | **54.0** | **98.0** |
| Throat | 275 | 3.0 | 5.5 | **22.0** |  |  |  |  |
| Stool | 10 | 5.5 |  |  | 4.5 | 5.0 | 6.0 | **12.0** |
| Stool | 25 | 6.5 |  |  | 4.0 | 6.5 | **9.0** | **20.5** |
| Stool | 50 | 3.0 |  |  | 5.5 | **14.0** | **16.0** | **44.5** |
| Stool | 100 | 3.5 |  |  | **10.5** | **15.5** | **41.0** | **90.5** |
| Stool | 275 | 2.0 | 8.0 | **13.5** |  |  |  |  |

The app warns when a field that both groups share is associated with them with a strength of at least 0.1 and P < 0.01. The strength is Cramér's V, or for numbers the correlation of the ranks with the groups. Every cell with calls in 9% of the tables or more is above this limit. Every cell below it stays at 8% or less, against 2.0% to 6.5% with an even batch. The risk grows with the number of samples, and so does the power of the test, which is why P does most of the work.

The limit of the strength was first set to 0.2, from the first tables with up to 100 samples per group. A check then found that this silenced a harmful batch in a larger study, so the cells with 275 samples per group were added and the limit was lowered to 0.1. With 0.2, the two cells of 59:41 (strength 0.18) would give calls in 22% and 13.5% of the tables without a warning.

Limits: one batch with two levels and one strength of its effect. A stronger batch can do harm below the limit, a weaker one may do none above it. Shares are rounded to whole samples, so 65:35 and 70:30 are the same with 10 samples per group. All cells: `batch_share.tsv`.

False alarms of the rule itself (fields unrelated to the groups, 1,500 for each of seven kinds of field and seven group sizes from 6 against 6 to 25 against 200): 0 to 1.8%. With four or five samples per subject: 1.0 to 1.6%. The strength and P of 220 associated fields agree with R (`cor.test` on ranks, `chisq.test`) within 1e-14; where P comes from shuffling, within 0.003. Scripts: `field_alarms.ts` and `field_alarms.R`. A study with many fields will therefore see a chance finding now and then.

## When does a difference in read depth deserve a warning?

**Question.** The app warned only when the mean depths of the groups differ by more than 1.5-fold. In the twins example (lean against obese) they differ 1.48-fold with the default filters, log depth is associated with the group (Welch t-test, P = 0.0048; `depth_check.R`), and nothing was said. Without filters the values are 1.47-fold and P = 0.011. An equal-variance t-test gives 0.004 there; the app uses Welch's test, because the groups have 61 and 193 samples. Is another criterion better?

**Design, written before the run.** `depth_criterion.ts` draws tables without any true difference: true depth ratios of 1, 1.1, 1.25, 1.35, 1.5, 1.75 and 2; 10, 25, 50 and 100 samples per group; both templates; 300 tables per cell, 16,800 in all. The depth of each sample is drawn from the depths of the real samples and multiplied by the root of the ratio in one group and divided by it in the other. Within a group the depths therefore vary as in the real tables (SD of log10 depth 0.14 throat, 0.17 stool). The consensus is the one of the app with its default filter and two of four votes. The mean ratio and P (Welch t-test on log10 depth) are taken from the depths that the app sees after its filter.

- A cell is *harmful* when at least 10% of its tables have a consensus call.
- Criteria: (a) ratio > 1.5, as before; (b) ratio > 1.25; (b2) ratio > 1.35; (c) P < 0.01; (d) ratio > 1.5, or ratio at least 1.2 and P < 0.01; (e) ratio > 1.5 or P < 0.01; (f) ratio at least 1.2 and P < 0.01.
- *False alarms* are the flagged tables at a true ratio of 1. Acceptable: at most 5% on average over the eight cells and at most 10% in each.
- *Missed*: tables of harmful cells that are not flagged. A harmful cell counts as covered when at least 80% of its tables are flagged.
- The criterion is changed only if another one has acceptable false alarms, covers more harmful cells than (a), and lowers the mean share of missed tables by at least 10 points. Among several, the one with the fewest missed tables is taken; within 2 points, the simplest one. Flags in harmless cells with unequal depth are reported but do not decide.

**A check added after the main result, its rule written before its run.** Criteria (d) and (f) ignore ratios below 1.2. Small imbalances could do harm in larger studies. The throat template is therefore run with 275 samples per group at ratios of 1, 1.1, 1.15 and 1.2, 300 tables each. If a harmful cell is flagged in fewer than 80% of its tables with the lowest ratio of 1.2, that ratio is lowered to 1.1, and if this does not suffice it is dropped.

**Result.** Tables with at least one consensus call (two votes), in percent. Standard errors are at most 2.8 points. Bold: harmful cells. Empty: not simulated.

| Template | n per group | 1 | 1.1 | 1.15 | 1.2 | 1.25 | 1.35 | 1.5 | 1.75 | 2 |
|---|---|---|---|---|---|---|---|---|---|---|
| Throat | 10 | 3.0 | 4.0 |  |  | 1.3 | 2.3 | 1.3 | 3.7 | 3.7 |
| Throat | 25 | 2.3 | 1.7 |  |  | 1.7 | 2.7 | 7.7 | **12.3** | **22.3** |
| Throat | 50 | 2.7 | 2.7 |  |  | 4.7 | 6.7 | **18.0** | **34.0** | **61.0** |
| Throat | 100 | 5.7 | 5.7 |  |  | 8.3 | **16.0** | **36.3** | **83.3** | **99.0** |
| Throat | 275 | 5.0 | 5.7 | **10.3** | **17.3** |  |  |  |  |  |
| Stool | 10 | 5.3 | 5.0 |  |  | 3.3 | 4.3 | 5.7 | 5.7 | 8.0 |
| Stool | 25 | 4.3 | 6.3 |  |  | 4.0 | 5.7 | 6.7 | 4.3 | 6.0 |
| Stool | 50 | 5.3 | 4.3 |  |  | 3.0 | 5.7 | 4.3 | 4.0 | 7.7 |
| Stool | 100 | 3.0 | 3.0 |  |  | 4.0 | 7.0 | 8.0 | 7.3 | 7.0 |

Judged on the 56 planned cells, of which 9 are harmful, all in the throat template:

| Criterion | False alarms, mean | False alarms, highest cell | Harmful cells covered | Missed tables in harmful cells | Flagged in harmless cells with unequal depth |
|---|---|---|---|---|---|
| (a) ratio > 1.5, as before | 0.1 | 0.3 | 6 of 9 | 22.5 | 35.1 |
| (b) ratio > 1.25 | 3.4 | 13.0 | 9 of 9 | 0.4 | 67.2 |
| (b2) ratio > 1.35 | 0.9 | 4.0 | 8 of 9 | 6.5 | 52.2 |
| (c) P < 0.01 | 1.0 | 2.0 | 9 of 9 | 0.0 | 60.4 |
| (d) ratio > 1.5, or ratio ≥ 1.2 and P < 0.01 | 0.5 | 1.3 | 9 of 9 | 0.0 | 60.7 |
| (e) ratio > 1.5 or P < 0.01 | 1.1 | 2.0 | 9 of 9 | 0.0 | 63.2 |
| (f) ratio ≥ 1.2 and P < 0.01 | 0.4 | 1.3 | 9 of 9 | 0.0 | 57.9 |
| (g) ratio > 1.5, or ratio ≥ 1.1 and P < 0.01 * | 1.0 | 1.7 | 9 of 9 | 0.0 | 63.2 |

All columns but the fourth are percentages. * Added after the check in the larger study.

- The old limit misses harm. With 100 samples per group and a ratio of 1.35, 16% of the tables have a call and 1% were flagged. At a true ratio of 1.5 about half of the tables fall just below the limit by chance.
- The harm grows with the number of samples, and so does the power of the t-test. This is why P does most of the work, as for an uneven batch.
- In the larger study, ratios of 1.15 and 1.2 are harmful as well (10.3% and 17.3%; the first is within the standard error, 1.8 points, of the limit). With a lowest ratio of 1.2 only 7% and 48% of these tables are flagged, so by the rule above it was lowered to 1.1, which flags 92% and 100%.
- With 50 samples per group and a ratio of 1.5 the share is 18.0% (2.2); the 200 other tables above gave 12.5% (2.3).
- In the deep stool template no cell is harmful, up to a ratio of 2 (at most 8.0%). With 10 samples per group none is harmful in either template.

**Decision.** The planned rule supports a change: (c), (d), (e) and (f) all pass and miss no table, and (c) is the simplest. The app uses (g), which is (c) with two additions that were reasoned after the results. A ratio below 1.1 is not flagged, because very large studies would otherwise name trifles; at 1.1 no cell is harmful, up to 275 samples per group. A ratio above 1.5 is still flagged in small studies, as before, although no cell with 10 samples per group is harmful here. Both additions leave the missed tables and the false alarms of (c) as they are (0.0% and 1.0%).

**The price** is more warnings that would not have been needed: in harmless cells with unequal depth 63% of the tables are flagged, against 35% before. The warning therefore asks for a second look and does not say that a result is wrong. The app also shows the depth of the two groups for every table of read counts, with and without a warning.

When P cannot be computed (every sample of a group has the same depth, as after rarefying each group to a depth of its own, or a group has one subject), a ratio of at least 1.1 alone leads to the warning.

**An independent repeat.** Its cells were fixed before its run, and the criterion was not changed after it. `depth_repeat.ts` draws ten of the cells above again with new seeds (300 tables each, 200 with 275 samples per group). It adds 14 cells of 200 tables that use the throat template with the depths of the twins example. These vary more (SD of log10 depth 0.22), and some cells have groups of 175 and 56 samples, as the twins do.

- Eight of the ten repeated cells fall on the same side of the 10% limit. The other two lie close to it: 100 per group at 1.25 now has 14.0% (8.3% above), 25 per group at 1.75 has 8.7% (12.3% above). The number of nine harmful cells is therefore approximate. The new criterion flags at least 91.5% of the tables in each of the six cells that are harmful in either run.
- With the depths of the twins, any call and tables flagged by (a) and (g), in percent:

| Samples (deeper, other) | Ratio | Any call | Flagged by (a) | Flagged by (g) |
|---|---|---|---|---|
| 50, 50 | 1 | 2.0 | 0.0 | 0.0 |
| 50, 50 | 1.25 | 8.5 | 12.5 | 34.5 |
| 50, 50 | 1.35 | 8.0 | 21.0 | 65.0 |
| 50, 50 | 1.5 | **10.5** | 50.5 | 93.0 |
| 100, 100 | 1 | 4.5 | 0.0 | 1.0 |
| 100, 100 | 1.25 | 8.5 | 3.0 | 68.5 |
| 100, 100 | 1.35 | **15.5** | 18.5 | 92.0 |
| 100, 100 | 1.5 | **32.0** | 53.5 | 100.0 |
| 56, 175 | 1 | 2.0 | 0.0 | 1.0 |
| 56, 175 | 1.25 | **13.5** | 3.0 | 59.0 |
| 56, 175 | 1.35 | **25.0** | 17.0 | 94.0 |
| 56, 175 | 1.5 | **36.0** | 53.5 | 100.0 |
| 175, 56 | 1.25 | 4.5 | 4.5 | 61.5 |
| 175, 56 | 1.5 | **14.0** | 51.5 | 97.5 |

- The new criterion stays clearly better than the old one: it covers 6 of these 7 harmful cells and misses 9.2% of their tables on average, the old one covers none and misses 64.6%. But it is not complete. When depth varies widely within the groups the t-test has less power, and with a small deeper group 41% of the tables at a ratio of 1.25 stay without a warning although the cell is harmful. No warning does not prove that depth is harmless; this is why the depths are always shown.
- In the setting closest to the twins (56 deeper samples against 175, ratio 1.5) 36% of the tables without any true difference have a call.

Limits: two 16S templates, and the same spread of depth in both groups. The larger study was simulated with the throat template only. Ratios between 1.1 and 1.15, and studies with more than 275 samples per group, were not tested. All cells: `depth_cells.tsv`; criteria: `depth_criteria.tsv`; the repeat: `depth_repeat.tsv`.

## ANCOM-BC2 on a subset

The first 50 tables of five scenarios, `ancombc2` with BH adjustment and no further filter. The second column keeps only calls that pass its pseudo-count sensitivity analysis, as its authors advise.

| Scenario | Tables | Measure | ANCOM-BC2, BH only | ANCOM-BC2, with sensitivity filter | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|---|
| throat, no effect | 50 | any false call | 100.0 (0.0) | 0.0 (0.0) | 6.0 (3.4) | 2.0 (2.0) | 0.0 (0.0) | 0.0 (0.0) |
| throat, base case | 50 | FDR | 75.4 (0.6) | 0.0 (0.0) | 4.7 (1.4) | 3.5 (1.2) | 2.0 (0.9) | 0.7 (0.7) |
| throat, base case | 50 | sensitivity | 70.1 (1.6) | 8.9 (1.2) | 23.1 (1.5) | 22.4 (1.6) | 18.6 (1.4) | 6.9 (0.9) |
| throat, 20% up | 50 | FDR | 60.0 (1.0) | 4.0 (2.8) | 21.2 (2.3) | 22.9 (2.1) | 22.1 (2.7) | 3.3 (2.2) |
| throat, 20% up | 50 | sensitivity | 66.7 (1.8) | 2.6 (0.4) | 15.3 (0.9) | 13.4 (0.7) | 9.6 (0.5) | 2.8 (0.3) |
| stool, base case | 50 | FDR | 16.2 (2.1) | 0.0 (0.0) | 5.6 (1.6) | 3.5 (1.1) | 1.3 (0.7) | 0.0 (0.0) |
| stool, base case | 50 | sensitivity | 39.3 (2.6) | 0.6 (0.3) | 25.3 (2.1) | 24.3 (2.1) | 15.9 (1.7) | 6.0 (1.0) |
| stool, 20% up | 50 | FDR | 23.1 (2.4) | 0.0 (0.0) | 5.5 (1.6) | 11.3 (3.3) | 11.8 (4.3) | 4.5 (2.6) |
| stool, 20% up | 50 | sensitivity | 37.1 (2.1) | 0.4 (0.2) | 24.5 (2.1) | 11.0 (1.5) | 5.9 (1.1) | 2.4 (0.5) |

Without the filter ANCOM-BC2 calls many unchanged taxa in the throat template. This is not caused by the simulator: `ancombc_check.R` finds the same in the real throat table with permuted labels (5 permutations; q < 0.05 for 158 of 485 taxa found in 15 samples or fewer, and for 2 of 65 found in more than 60 of the 68 samples). The excess sits in rare taxa, whose zeros the method treats as missing. With the filter it is very strict: hardly any false call, and lower sensitivity than two or three votes. These runs keep taxa from 10% prevalence, as in the app. A higher limit suits the method better but does not remove the excess: in 10 permutations of the real throat table, 7 had a call at a limit of 30% and 2 at 50%, without the filter. The comparison is therefore not a general verdict on ANCOM-BC2.

## Check without the simulator, and with new random numbers

`check.ts` was added after the main results. "Real" tables are real samples with random labels (34 v 34 throat, 50 v 50 stool). A change was imposed on 10% of the OTUs, half up and half down, by binomial thinning of the real counts in one group. Zeros, dominance and correlation stay as they are. "New tables" repeat simulated scenarios with other random numbers. 500 tables each, 1,000 for the throat 8-fold case and 300 for n = 100.

| Tables | Measure | CLR-t | Wilcoxon | ALDEx2-like | LinDA-like | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|---|---|---|---|
| real throat, no effect | any call | 3.2 (0.8) | 1.4 (0.5) | 0.0 (0.0) | 3.6 (0.8) | 2.4 (0.7) | 1.0 (0.4) | 0.0 (0.0) |
| real stool, no effect | any call | 4.2 (0.9) | 3.8 (0.9) | 0.6 (0.4) | 7.4 (1.2) | 4.0 (0.9) | 2.0 (0.6) | 0.4 (0.3) |
| simulated throat, no effect, new tables | any call | 2.2 (0.7) | 2.4 (0.7) | 0.2 (0.2) | 3.2 (0.8) | 2.4 (0.7) | 1.4 (0.5) | 0.2 (0.2) |
| real throat, 4-fold | FDR | 2.3 (0.4) | 2.1 (0.4) | 0.0 (0.0) | 3.9 (0.5) | 2.5 (0.4) | 0.9 (0.2) | 0.0 (0.0) |
|  | FDR, relative abundance | 2.0 (0.4) | 1.8 (0.4) | 0.0 (0.0) | 3.4 (0.5) | 2.1 (0.4) | 0.7 (0.2) | 0.0 (0.0) |
|  | sensitivity | 11.9 (0.4) | 10.9 (0.4) | 2.7 (0.2) | 12.7 (0.4) | 11.8 (0.4) | 9.5 (0.4) | 2.7 (0.2) |
| real throat, 8-fold | FDR | 2.8 (0.3) | 3.6 (0.4) | 0.1 (0.1) | 4.5 (0.5) | 3.0 (0.4) | 1.7 (0.3) | 0.1 (0.1) |
|  | FDR, relative abundance | 2.4 (0.3) | 3.0 (0.4) | 0.1 (0.1) | 4.1 (0.4) | 2.6 (0.3) | 1.5 (0.3) | 0.1 (0.1) |
|  | sensitivity | 33.2 (0.6) | 29.5 (0.6) | 9.1 (0.3) | 34.6 (0.6) | 32.9 (0.6) | 27.5 (0.6) | 9.1 (0.3) |
| real stool, 4-fold | FDR | 4.3 (0.4) | 5.5 (0.6) | 0.6 (0.3) | 6.2 (0.6) | 4.2 (0.5) | 2.1 (0.4) | 0.5 (0.3) |
|  | FDR, relative abundance | 3.9 (0.4) | 3.1 (0.4) | 0.5 (0.3) | 5.7 (0.5) | 3.7 (0.4) | 1.7 (0.3) | 0.4 (0.2) |
|  | sensitivity | 38.3 (0.7) | 30.7 (0.7) | 8.4 (0.4) | 38.7 (0.7) | 36.8 (0.7) | 24.1 (0.6) | 8.1 (0.4) |
| real stool, 8-fold | FDR | 4.4 (0.4) | 5.9 (0.5) | 0.8 (0.2) | 6.4 (0.5) | 4.2 (0.4) | 2.4 (0.3) | 0.6 (0.2) |
|  | FDR, relative abundance | 4.0 (0.3) | 3.5 (0.4) | 0.8 (0.2) | 6.1 (0.5) | 3.8 (0.3) | 2.1 (0.2) | 0.6 (0.2) |
|  | sensitivity | 79.1 (0.5) | 72.0 (0.6) | 35.7 (0.6) | 79.0 (0.5) | 78.4 (0.5) | 67.2 (0.7) | 35.6 (0.6) |
| simulated throat, base case, new tables | FDR | 4.5 (0.4) | 5.7 (0.5) | 0.1 (0.1) | 6.2 (0.5) | 4.6 (0.4) | 3.2 (0.4) | 0.1 (0.1) |
|  | FDR, relative abundance | 2.8 (0.3) | 1.9 (0.3) | 0.0 (0.0) | 3.4 (0.4) | 2.2 (0.3) | 1.4 (0.3) | 0.0 (0.0) |
|  | sensitivity | 21.1 (0.5) | 18.9 (0.5) | 5.4 (0.2) | 21.6 (0.5) | 20.5 (0.5) | 17.1 (0.4) | 5.4 (0.2) |
| simulated throat, 8-fold, new tables | FDR | 8.1 (0.4) | 12.2 (0.5) | 0.4 (0.1) | 8.9 (0.4) | 8.0 (0.4) | 5.3 (0.3) | 0.4 (0.1) |
|  | FDR, relative abundance | 4.6 (0.3) | 1.1 (0.1) | 0.0 (0.0) | 2.5 (0.2) | 2.1 (0.1) | 0.9 (0.1) | 0.0 (0.0) |
|  | sensitivity | 50.1 (0.4) | 44.9 (0.4) | 15.6 (0.3) | 50.1 (0.4) | 49.2 (0.4) | 40.7 (0.4) | 15.6 (0.3) |
| simulated stool, base case, new tables | FDR | 5.2 (0.5) | 6.1 (0.7) | 1.1 (0.4) | 7.2 (0.7) | 5.0 (0.5) | 2.8 (0.4) | 0.9 (0.3) |
|  | FDR, relative abundance | 3.9 (0.5) | 2.5 (0.4) | 0.9 (0.3) | 5.8 (0.6) | 3.9 (0.5) | 1.9 (0.4) | 0.7 (0.3) |
|  | sensitivity | 27.1 (0.7) | 23.2 (0.6) | 6.3 (0.3) | 26.9 (0.7) | 26.1 (0.6) | 17.6 (0.6) | 6.1 (0.3) |
| simulated stool, 8-fold | FDR | 5.2 (0.4) | 10.4 (0.8) | 0.4 (0.1) | 6.7 (0.4) | 5.4 (0.4) | 3.0 (0.3) | 0.3 (0.1) |
|  | FDR, relative abundance | 2.8 (0.2) | 1.2 (0.2) | 0.2 (0.1) | 3.7 (0.3) | 2.5 (0.2) | 0.9 (0.1) | 0.1 (0.1) |
|  | sensitivity | 66.2 (0.7) | 60.0 (0.7) | 30.4 (0.6) | 65.4 (0.7) | 65.1 (0.7) | 55.4 (0.7) | 30.1 (0.7) |
| simulated stool, n = 100 | FDR | 5.1 (0.4) | 9.6 (1.0) | 1.0 (0.3) | 6.2 (0.5) | 5.0 (0.5) | 2.9 (0.4) | 0.9 (0.3) |
|  | FDR, relative abundance | 4.1 (0.4) | 3.3 (0.4) | 0.9 (0.3) | 4.8 (0.4) | 3.7 (0.4) | 2.1 (0.3) | 0.8 (0.3) |
|  | sensitivity | 64.3 (0.9) | 59.0 (0.9) | 28.1 (0.8) | 62.3 (0.8) | 63.0 (0.9) | 53.3 (0.9) | 27.9 (0.8) |

Two votes stay near 5% in the real tables, also after 8-fold changes. The simulated scenarios repeat the main results.

## Is two of four the right default?

The rule for this decision was written down before the first summary (`summarise.mjs`): among the scenarios with independent samples, no batch and no one-directional change, a vote rule passes if its FDR is nowhere above 5% by more than two standard errors; the most sensitive rule that passes is the best default. The design route and the scenarios marked * are not counted.

| Rule | Above the limit (of 20) | Of these at equal depth (of 16) |
|---|---|---|
| CLR-t | 6 | 2 |
| Wilcoxon | 9 | 5 |
| ALDEx2-like | 2 | 0 |
| LinDA-like | 11 | 7 |
| ≥ 2 votes | 5 | 1 |
| ≥ 3 votes | 2 | 0 |
| 4 votes | 0 | 0 |

Taken literally, only four votes pass, because the scenarios with unequal depth are included. We do not recommend four: this is ALDEx2-like alone at equal depth, and it misses about 94% of the changes in the base case. Everything below was reasoned after the results.

- **Unequal depth.** At 4:1 both fail in the throat template; in the stool template only two votes fail (9.5% against 3.0% with an effect). Three votes are clearly less affected, but not safe. Depth should be corrected before the test, not by votes. At 1.5:1 and 2:1 they give a false call in 1.5% and 11.0% of the tables, two votes in 12.5% and 66.5%.
- **At equal depth** three votes pass everywhere and two fail once, for 8-fold changes in the throat template. A new set of 1,000 tables repeats this (8.0% and 5.3%). The excess disappears when the truth is relative abundance (2.1%). The rule leaves out one-directional scenarios for this same reason. The excess is not seen with 8-fold changes in the stool template (5.4%) or in real tables (3.0% and 4.2%).

One scenario whose result depends on the definition of truth is not enough to change the default. Two votes are supported at equal depth. Three votes lower the FDR by one to three points and cost 14% to 35% of the findings.

When the consensus is better than one method: it does not depend on picking the right method, and it avoids the excess of LinDA-like (up to 10.6% of permutations with a call) and of Wilcoxon (FDR up to 11.9%). When it is not better: against CLR-t alone two votes gain nothing measurable, at equal depth no rule has a clearly lower FDR than ALDEx2-like alone, and no rule helps when all methods share the same bias. Three of the four methods work on CLR values, so their votes are not independent. The consensus gives no formal FDR guarantee.

## Limits

- Two 16S templates, OTU level, two groups. No shotgun data and no genus-level simulation.
- Every changed taxon changes by the same factor, and rare taxa are as likely to change as common ones. This lowers all sensitivities.
- Template parameters come from mixed groups of people, so the spread includes real differences between them.
- Simulated correlations are weaker than the real ones. The thinned and the permuted real tables cover this point.
- Thinning imposes a change on taxa that are present. It does not add taxa to samples that lack them.
- Batch strength (SD of 1 log2 unit per taxon, 75:25) and the within-subject correlation are single choices.

## Reproduce

From this folder, with `OUT` an empty folder. Simulation 20 to 25 minutes with three processes, permutations 5 minutes, check 12 minutes, ANCOM-BC2 about one hour.

```bash
Rscript fit_templates.R OUT
for f in similarity run check permute export_ancombc batch_share depth_criterion depth_repeat; do
  ../../app/node_modules/.bin/esbuild $f.ts --bundle --platform=node --format=esm --outfile=OUT/$f.mjs
done
node OUT/similarity.mjs OUT > similarity.tsv
for i in 0 1 2; do node OUT/run.mjs OUT OUT $i 3 & done; wait
for i in 0 1 2; do node OUT/check.mjs OUT OUT $i 3 & done; wait
for i in 0 1 2; do node OUT/permute.mjs OUT $i 3 & done; wait
for i in 0 1 2; do node OUT/batch_share.mjs OUT OUT/batch$i.tsv $i 3 200 & done; wait   # one line per table; batch_share.tsv is their summary
for i in 0 1; do node OUT/depth_criterion.mjs OUT OUT/depth$i.tsv $i 2 300 & done; wait   # one line per table
node depth_summary.mjs OUT/depth0.tsv OUT/depth1.tsv   # depth_cells.tsv and depth_criteria.tsv
for i in 0 1 2 3; do node OUT/depth_repeat.mjs OUT OUT/repeat$i.tsv $i 4 & done; wait
node OUT/depth_repeat.mjs summary OUT/repeat[0-3].tsv > depth_repeat.tsv
Rscript depth_check.R   # reference values of app/src/test/depth.ts
node OUT/export_ancombc.mjs OUT OUT
for i in 0 1 2; do Rscript ancombc.R OUT $i 3 & done; wait
Rscript ancombc_check.R OUT
node summarise.mjs OUT && node figure.mjs
```
