# Calibration of the consensus for relative abundances (two methods)

Generated 2026-12-31. App code: `processDataset`, `runDA` and `runDesignDA`, used unchanged with input marked as relative. The same calls on the real data give the results of the article (French cohort: 105 genera, 7 consensus taxa; five cohorts: 90 genera, 26 consensus taxa).

**Result.** With independent samples, no batch, the same detection limit or read depth in both groups and as many taxa up as down, the rule "both methods agree" is conservative. It reports something in 1.1% to 3.7% of the permutations of real tables (14 tables, 16 settings) and in 0.1% to 2.7% of 27 simulated conditions without a difference. The mean false discovery proportion (FDP) is 0% to 4.3% in the metagenomic tables, simulated or real, and at most 5.2% in the 16S tables. Zeros, prevalence filter, rounding and unequal group sizes (88 v 53) change this little.

**When it does not hold.** (1) A batch that is unevenly spread over the groups: a call in 8% to 36% of the tables without a difference, FDP 8% to 26%. (2) Changes in one direction, or a large change of one dominant taxon, when the truth is absolute abundance: FDP up to 21%. Relative to the total the same calls are nearly all correct (FDP 0.2% to 2.2%). (3) A fourfold difference in read depth in sparse 16S tables (a call in 7.6% of the tables without a difference, FDP 5.7%), which cannot be seen in a table of proportions. A fourfold difference in the detection limit of metagenomic tables has a small effect (FDP 6.0%).

**Against single methods.** The rule has a lower FDP than the Wilcoxon test alone, by up to 15.5 points in the same conditions and far more when a dominant taxon changes. Against CLR-t alone it lowers the FDP by about 1.6 points (median of 55 conditions with balanced changes) and the sensitivity by 0 to 7.5 points (median 0.6). It finds less than either method alone, as it must.

**Against the four-method rule on counts.** On the same 16S tables, two methods on proportions have a somewhat lower FDP (except in stool with 20% of the taxa up: 12.8% against 9.5%) and find fewer changes. They are much less affected by unequal depth.

The app was not changed.

## Plan (written before any simulation or permutation was run)

**Question.** For read counts MADAME applies four methods and needs two votes; that rule was calibrated in `../consensus_benchmark`. For relative abundances it applies two methods, Welch's t-test on CLR values (CLR-t) and the Wilcoxon test on proportions, and needs both. How often does this rule report something when nothing differs, what is its mean false discovery proportion, and what does it find?

**Code under test.** The app's own `processDataset` (with `isRelative: true`), `runDA` and, for an adjusted design, `runDesignDA`, unchanged, FDR 0.05 per method, default prevalence filter 10%. Zeros: the app divides by the sum of the taxa kept, and adds half of the smallest positive proportion of the whole table before the logarithm. The consensus is `row.call`. With a design formula the app has only one model for proportions (a linear model on CLR values) and gives no consensus.

**1. Permutations of real tables, 1,000 each.** Group sizes are those of the studies.
- French cohort (`crc_zeller.json`, mOTUs, 88 controls, 53 CRC): genera and species.
- Five cohorts (`crc_multistudy.json`, MetaPhlAn2, 260 controls, 291 CRC): genera and species; labels permuted over all samples, and within cohort. The second keeps the real, slightly different share of cases in each cohort. The same within-cohort permutations are also analysed with `~ group + study` (one model, no consensus).
- Each of the five cohorts alone: genera and species.

**2. Simulated tables.** 1,000 per condition without a difference, 500 with one. One factor changes at a time from a base case: 50 per group, 4-fold change of the absolute abundance of 10% of the taxa, half up and half down, 10% prevalence filter, values rounded as in the shipped tables.
- *Genus template*: French cohort, genera as the app collapses them. All factors: 10, 25, 50, 100 per group and 88 v 53; 2-, 4-, 8-fold; 5, 10, 20% changed; all changed taxa up (10%, 20%); only the most abundant taxon up (4- and 8-fold); zeros: detection limit a tenth, as is, ten times; prevalence filter none, 5, 10, 20%; batch 75:25 (normal, SD 1 log2 unit per taxon) ignored and in the formula; full precision, and values with four decimals; detection limit of one group 2 or 4 times that of the other.
- *Species template*: five cohorts before any prevalence filter (484 species, `CRC_abd` of MMUPHin). A smaller set, with 275 per group added, because this is the size of the five-cohort comparison in the article.
- *16S templates*: the same count tables, with the same random numbers, as in `../consensus_benchmark` (scenarios of independent samples analysed as two groups), divided by their totals. They are run as often as there. The four-method results of these tables are read from its `results.tsv`.
- *Generator of the two metagenomic templates.* A Gaussian copula with one marginal per taxon: a log-normal distribution left-censored at the detection limit of the sample (its smallest positive value), with a share of structural zeros where the AIC prefers it. It is parametric because a change of abundance must be able to move a taxon across the detection limit, which resampled proportions do not allow. The latent correlation is adjusted until simulated tables have the (shrunk) rank correlations of the real one. Similarity with the real tables is checked before the results are looked at.

**3. Changes imposed on real tables, 500 each**, without the simulator: labels are permuted, 10% of the taxa are changed (half up, half down) by dividing the values of one group by 4 or 8; values that fall below the detection limit of their sample become zero, and the table is renormalised. A variant multiplies or divides in one group and leaves the zeros alone. Tables: French cohort, genera (88 v 53); Yu cohort, species (53 v 75); five cohorts, species (260 v 291).

**Measures**, for the consensus, CLR-t alone and Wilcoxon alone: percentage of tables with at least one call; mean false discovery proportion (FDP; 0 when nothing is called); sensitivity (share of the changed taxa in the filtered table that are found); Monte Carlo standard errors of all. A call is true when the absolute abundance of the taxon was changed in that direction. Two other truths are reported beside it: the change relative to the total and relative to the CLR mean (imposed log2 change minus the shift of the reference; below 0.1 log2 units counts as none).

**Reading rule.** A condition is "near the nominal level" when its mean FDP, or the percentage of tables with a call when nothing differs, exceeds 5% by no more than two standard errors. All conditions are reported.

## What changed after the plan was written

- *Before any calibration result.* In a first version of the generator the whole marginal was log-normal. The similarity check showed a dominant taxon that was too large (38% against 29%) and correlations that were too weak. Positive values now follow the quantiles of the real positive values; the log-normal gives only the part below the detection limit. The shrinkage of the correlations now removes just the variance expected from the number of samples.
- *Two stopped runs.* The first two runs stopped at species tables in which a sparse sample had no taxon left after the filter. The app leaves such a sample out, and the benchmark now does the same (7 samples in 7 tables). Of the 48,164 tables finished before, all but two gave identical results when repeated; the two contain such a sample.
- *Added after the first results.* Changing the detection limit, planned as the factor for sparsity, hardly changed the zeros among taxa that pass the filter (43% to 47%). Eight conditions with fewer or more zeros were added, marked *. They raise the share of zeros of every taxon to the power 2 or 0.4.

## Do the simulated tables look like the real ones?

Tables without a difference and with as many samples as the real table (100 for the genus, 30 for the species template): mean (2.5% to 97.5% quantile). Correlations use taxa found in at least 25% of the samples.

| Measure | Genus, real | Genus, simulated | Species, real | Species, simulated |
|---|---|---|---|---|
| zeros, all taxa, % | 55.20 | 55.95 (55.06 to 56.89) | 76.77 | 77.28 (76.95 to 77.76) |
| zeros, taxa in at least 10% of samples, % | 45.02 | 41.91 (39.85 to 44.35) | 55.70 | 56.32 (55.80 to 57.28) |
| median taxa per sample | 60.00 | 58.75 (57.00 to 60.00) | 116.0 | 109.9 (108.0 to 112.0) |
| median share of the largest taxon, % | 29.44 | 27.08 (25.44 to 28.54) | 20.17 | 18.34 (17.43 to 18.94) |
| median Bray-Curtis dissimilarity | 0.5421 | 0.4886 (0.4612 to 0.5165) | 0.7842 | 0.7445 (0.7360 to 0.7537) |
| slope of log variance on log mean | 1.833 | 1.781 (1.754 to 1.806) | 1.757 | 1.739 (1.708 to 1.763) |
| log10 variance at a mean of 0.1% | -5.106 | -5.232 (-5.267 to -5.195) | -4.821 | -4.901 (-4.919 to -4.877) |
| median SD of positive values, log2 | 2.294 | 2.228 (2.113 to 2.337) | 2.819 | 2.752 (2.709 to 2.803) |
| SD of Spearman correlations between taxa | 0.1397 | 0.1271 (0.1227 to 0.1329) | 0.1376 | 0.1155 (0.1110 to 0.1198) |
| 5% quantile of these correlations | -0.1768 | -0.1835 (-0.2025 to -0.1707) | -0.1421 | -0.1336 (-0.1438 to -0.1246) |
| 95% quantile of these correlations | 0.2839 | 0.2318 (0.2203 to 0.2446) | 0.3067 | 0.2421 (0.2304 to 0.2517) |
| 99% quantile of these correlations | 0.4200 | 0.3283 (0.3081 to 0.3470) | 0.4494 | 0.3608 (0.3497 to 0.3735) |
| correlation with real prevalence, by taxon | – | 0.9961 (0.9946 to 0.9970) | – | 0.9985 (0.9982 to 0.9988) |
| correlation with real log10 mean, by taxon | – | 0.9899 (0.9856 to 0.9936) | – | 0.9762 (0.9687 to 0.9817) |
| correlation with real log10 variance, by taxon | – | 0.9809 (0.9743 to 0.9874) | – | 0.9555 (0.9424 to 0.9653) |

Zeros, prevalence, means and the slope of the variance on the mean are close, although several real values lie just outside the range of the simulated ones. The simulated tables are too mild in four ways: strong positive correlations between taxa are weaker, samples are less dissimilar, the largest taxon is about two points smaller, and the variance at a given mean is about 25% (genera) and 17% (species) lower. The permuted and the changed real tables below do not have these problems.

## Real tables with permuted labels: permutations with any call

All numbers in this report are percentages with the Monte Carlo standard error in brackets.

| Table | Taxa | Controls v CRC | Consensus | CLR-t | Wilcoxon | Most consensus calls |
| --- | --- | --- | --- | --- | --- | --- |
| French cohort, genera | 105 | 88 v 53 | 1.2 (0.3) | 5.8 (0.7) | 3.1 (0.5) | 2 |
| French cohort, species | 263 | 88 v 53 | 1.4 (0.4) | 5.8 (0.7) | 2.8 (0.5) | 3 |
| five cohorts, over all samples, genera | 90 | 260 v 291 | 2.1 (0.4) | 4.1 (0.6) | 4.2 (0.6) | 5 |
| five cohorts, over all samples, species | 232 | 260 v 291 | 3.4 (0.6) | 5.2 (0.7) | 4.9 (0.7) | 2 |
| five cohorts, within cohort, genera | 90 | 260 v 291 | 3.2 (0.6) | 6.3 (0.8) | 6.2 (0.8) | 3 |
| five cohorts, within cohort, species | 232 | 260 v 291 | 3.7 (0.6) | 5.9 (0.8) | 6.0 (0.8) | 4 |
| Feng, genera | 87 | 61 v 46 | 2.4 (0.5) | 4.8 (0.7) | 3.7 (0.6) | 1 |
| Feng, species | 219 | 61 v 46 | 1.6 (0.4) | 3.7 (0.6) | 3.4 (0.6) | 2 |
| Hannigan, genera | 43 | 28 v 27 | 2.6 (0.5) | 4.0 (0.6) | 4.0 (0.6) | 2 |
| Hannigan, species | 106 | 28 v 27 | 1.1 (0.3) | 2.0 (0.4) | 2.2 (0.5) | 2 |
| Vogtmann, genera | 79 | 52 v 52 | 1.6 (0.4) | 4.5 (0.7) | 4.0 (0.6) | 5 |
| Vogtmann, species | 201 | 52 v 52 | 2.3 (0.5) | 4.1 (0.6) | 3.6 (0.6) | 2 |
| Yu, genera | 84 | 53 v 75 | 2.3 (0.5) | 4.5 (0.7) | 3.7 (0.6) | 5 |
| Yu, species | 213 | 53 v 75 | 2.3 (0.5) | 4.8 (0.7) | 4.3 (0.6) | 3 |
| Zeller, genera | 87 | 66 v 91 | 2.6 (0.5) | 5.8 (0.7) | 4.5 (0.7) | 4 |
| Zeller, species | 220 | 66 v 91 | 2.6 (0.5) | 5.9 (0.8) | 4.0 (0.6) | 4 |

The app finds a call in fewer permutations than either method alone, as it must: a consensus call needs both. The unequal share of cases in the five cohorts (43% to 59%) raises the rate a little, probably because the cohorts differ from each other: with the 4,000 permutations of `replicate.R` the consensus has a call in 3.6 (0.3) within cohort against 2.6 (0.2) over all samples for genera, and in 3.4 (0.3) against 2.2 (0.2) for species. The adjusted model `~ group + study` on the same permutations, a single model without a consensus, has a call in 5.0 (0.7) for genera and 5.7 (0.7) for species.

## Simulated metagenomic tables

"Taxa" is the mean number after the filter and "zeros" their share of zeros. FDP counts a table without a call as 0. The last column uses the change relative to the total as the truth.

### Genus template, no difference: tables with any call

| Condition | Taxa | Zeros, % | Consensus | CLR-t | Wilcoxon |
| --- | --- | --- | --- | --- | --- |
| base case | 99 | 43 | 2.3 (0.5) | 4.2 (0.6) | 4.3 (0.6) |
| 10 per group | 105 | 45 | 0.3 (0.2) | 2.0 (0.4) | 0.4 (0.2) |
| 25 per group | 101 | 44 | 1.7 (0.4) | 2.7 (0.5) | 3.2 (0.6) |
| 100 per group | 99 | 43 | 1.1 (0.3) | 2.4 (0.5) | 2.8 (0.5) |
| 88 v 53 | 97 | 42 | 2.3 (0.5) | 4.9 (0.7) | 4.0 (0.6) |
| few zeros * | 116 | 38 | 2.7 (0.5) | 4.5 (0.7) | 4.3 (0.6) |
| many zeros * | 81 | 51 | 2.4 (0.5) | 3.6 (0.6) | 3.3 (0.6) |
| no prevalence filter | 133 | 56 | 2.0 (0.4) | 3.1 (0.5) | 3.4 (0.6) |
| 5% prevalence filter | 120 | 52 | 2.0 (0.4) | 3.3 (0.6) | 3.7 (0.6) |
| 20% prevalence filter | 80 | 33 | 2.4 (0.5) | 4.1 (0.6) | 4.4 (0.7) |
| detection limit a tenth | 121 | 47 | 2.1 (0.4) | 3.6 (0.6) | 3.6 (0.6) |
| detection limit ten times | 81 | 44 | 1.8 (0.4) | 3.0 (0.5) | 4.0 (0.6) |
| values not rounded | 99 | 43 | 2.3 (0.5) | 4.2 (0.6) | 4.4 (0.7) |
| values with four decimals | 73 | 43 | 1.5 (0.4) | 2.4 (0.5) | 3.0 (0.5) |
| detection limit 2:1 | 99 | 43 | 2.2 (0.5) | 4.9 (0.7) | 4.9 (0.7) |
| detection limit 4:1 | 99 | 43 | 3.3 (0.6) | 7.4 (0.8) | 12.0 (1.0) |
| batch 75:25 ignored | 99 | 43 | 31.7 (1.5) | 34.7 (1.5) | 64.2 (1.5) |

### Genus template, with differences

| Condition | FDP consensus | CLR-t | Wilcoxon | Sensitivity consensus | CLR-t | Wilcoxon | FDP consensus, relative truth |
| --- | --- | --- | --- | --- | --- | --- | --- |
| base case | 2.9 (0.4) | 3.9 (0.5) | 10.2 (0.9) | 19.0 (0.6) | 19.7 (0.6) | 27.4 (0.7) | 1.6 (0.3) |
| 10 per group | 0.7 (0.4) | 2.2 (0.6) | 1.2 (0.5) | 0.7 (0.1) | 1.5 (0.2) | 1.3 (0.2) | 0.3 (0.2) |
| 25 per group | 1.9 (0.5) | 2.5 (0.5) | 5.0 (0.7) | 8.6 (0.4) | 9.2 (0.5) | 14.4 (0.6) | 1.0 (0.4) |
| 100 per group | 3.2 (0.4) | 5.0 (0.5) | 15.8 (1.1) | 31.1 (0.7) | 32.1 (0.8) | 41.1 (0.8) | 1.3 (0.3) |
| 88 v 53 | 3.1 (0.5) | 5.3 (0.6) | 12.2 (1.0) | 24.5 (0.7) | 25.4 (0.7) | 33.6 (0.8) | 1.8 (0.4) |
| 2-fold | 2.7 (0.7) | 4.7 (0.9) | 4.5 (0.7) | 2.9 (0.3) | 3.0 (0.3) | 8.9 (0.5) | 2.3 (0.6) |
| 8-fold | 3.8 (0.4) | 5.7 (0.5) | 19.3 (1.2) | 34.8 (0.8) | 36.2 (0.8) | 43.0 (0.8) | 1.5 (0.3) |
| 5% changed | 2.1 (0.5) | 4.2 (0.7) | 8.2 (0.9) | 16.4 (0.8) | 16.9 (0.8) | 24.8 (0.9) | 1.6 (0.4) |
| 20% changed | 3.4 (0.4) | 5.5 (0.4) | 15.2 (0.9) | 21.6 (0.4) | 22.6 (0.5) | 30.8 (0.5) | 1.2 (0.2) |
| 10% changed, all up | 5.2 (0.7) | 6.8 (0.8) | 21.3 (1.3) | 13.7 (0.5) | 14.2 (0.5) | 22.2 (0.6) | 1.3 (0.4) |
| 20% changed, all up | 14.5 (0.9) | 15.1 (0.9) | 41.6 (1.3) | 12.1 (0.3) | 13.3 (0.4) | 20.2 (0.4) | 0.4 (0.1) |
| most abundant taxon up 4-fold | 6.6 (0.8) | 9.3 (0.9) | 79.2 (0.8) | 99.0 (0.4) | 99.0 (0.4) | 100.0 (0.0) | 1.2 (0.3) |
| most abundant taxon up 8-fold | 20.8 (1.3) | 31.4 (1.4) | 96.0 (0.0) | 100.0 (0.0) | 100.0 (0.0) | 100.0 (0.0) | 2.2 (0.4) |
| few zeros * | 2.6 (0.4) | 3.5 (0.4) | 10.1 (0.9) | 27.5 (0.6) | 28.9 (0.7) | 34.4 (0.6) | 1.5 (0.3) |
| many zeros * | 3.0 (0.5) | 5.1 (0.7) | 10.4 (0.9) | 13.2 (0.6) | 13.8 (0.6) | 19.9 (0.7) | 1.5 (0.4) |
| no prevalence filter | 2.5 (0.4) | 5.2 (0.7) | 8.6 (0.8) | 13.6 (0.4) | 14.1 (0.5) | 19.7 (0.5) | 0.9 (0.2) |
| 5% prevalence filter | 2.6 (0.4) | 4.0 (0.5) | 9.1 (0.9) | 15.3 (0.5) | 15.9 (0.5) | 22.0 (0.5) | 1.1 (0.3) |
| 20% prevalence filter | 2.9 (0.4) | 3.8 (0.5) | 11.0 (0.9) | 25.3 (0.8) | 25.8 (0.8) | 35.6 (0.8) | 1.8 (0.4) |
| detection limit a tenth | 3.1 (0.5) | 4.4 (0.5) | 10.0 (0.9) | 14.2 (0.5) | 14.7 (0.5) | 22.8 (0.6) | 1.6 (0.3) |
| detection limit ten times | 2.9 (0.5) | 4.5 (0.6) | 10.4 (0.9) | 28.1 (0.8) | 29.8 (0.8) | 35.1 (0.8) | 1.4 (0.3) |
| values not rounded | 2.9 (0.4) | 3.9 (0.5) | 10.2 (0.9) | 19.0 (0.6) | 19.7 (0.6) | 27.4 (0.7) | 1.6 (0.3) |
| values with four decimals | 3.6 (0.5) | 6.2 (0.6) | 10.6 (0.9) | 36.5 (0.8) | 39.7 (0.9) | 40.8 (0.9) | 1.1 (0.3) |
| detection limit 2:1 | 2.9 (0.4) | 4.5 (0.5) | 12.0 (0.9) | 20.0 (0.6) | 20.6 (0.6) | 28.6 (0.7) | 1.4 (0.3) |
| detection limit 4:1 | 6.0 (0.7) | 9.5 (0.9) | 16.5 (1.1) | 20.5 (0.6) | 21.2 (0.6) | 30.4 (0.7) | 3.0 (0.6) |
| batch 75:25 ignored | 23.9 (1.2) | 27.3 (1.3) | 46.0 (1.2) | 20.2 (0.6) | 20.8 (0.6) | 29.9 (0.7) | 14.6 (1.1) |

### Species template, no difference: tables with any call

| Condition | Taxa | Zeros, % | Consensus | CLR-t | Wilcoxon |
| --- | --- | --- | --- | --- | --- |
| base case | 239 | 57 | 2.2 (0.5) | 3.7 (0.6) | 3.2 (0.6) |
| 10 per group | 263 | 60 | 0.1 (0.1) | 2.0 (0.4) | 0.1 (0.1) |
| 100 per group | 235 | 57 | 2.5 (0.5) | 3.6 (0.6) | 5.1 (0.7) |
| 275 per group | 233 | 57 | 2.7 (0.5) | 4.9 (0.7) | 4.6 (0.7) |
| 88 v 53 | 231 | 56 | 1.2 (0.3) | 6.6 (0.8) | 3.0 (0.5) |
| few zeros * | 305 | 51 | 1.6 (0.4) | 3.4 (0.6) | 3.0 (0.5) |
| many zeros * | 175 | 68 | 1.1 (0.3) | 3.3 (0.6) | 2.3 (0.5) |
| no prevalence filter | 454 | 76 | 1.1 (0.3) | 1.9 (0.4) | 1.2 (0.3) |
| 5% prevalence filter | 313 | 66 | 2.1 (0.4) | 2.9 (0.5) | 2.5 (0.5) |
| 20% prevalence filter | 176 | 47 | 2.5 (0.5) | 4.6 (0.7) | 4.0 (0.6) |
| detection limit 2:1 | 239 | 57 | 2.1 (0.4) | 4.0 (0.6) | 3.3 (0.6) |
| detection limit 4:1 | 239 | 57 | 2.3 (0.5) | 3.8 (0.6) | 4.3 (0.6) |
| batch 75:25 ignored | 238 | 58 | 8.2 (0.9) | 10.4 (1.0) | 21.1 (1.3) |

### Species template, with differences

| Condition | FDP consensus | CLR-t | Wilcoxon | Sensitivity consensus | CLR-t | Wilcoxon | FDP consensus, relative truth |
| --- | --- | --- | --- | --- | --- | --- | --- |
| base case | 2.7 (0.6) | 3.2 (0.6) | 3.0 (0.5) | 2.0 (0.1) | 2.1 (0.1) | 5.9 (0.3) | 1.4 (0.4) |
| 10 per group | 0.0 (0.0) | 2.0 (0.6) | 0.0 (0.0) | 0.0 (0.0) | 0.1 (0.0) | 0.0 (0.0) | 0.0 (0.0) |
| 25 per group | 0.7 (0.4) | 3.0 (0.7) | 1.4 (0.4) | 0.7 (0.1) | 0.8 (0.1) | 1.7 (0.1) | 0.3 (0.2) |
| 100 per group | 3.4 (0.6) | 4.9 (0.7) | 5.2 (0.5) | 5.5 (0.3) | 5.6 (0.3) | 15.6 (0.4) | 2.7 (0.5) |
| 275 per group | 3.8 (0.4) | 5.1 (0.4) | 9.4 (0.6) | 23.1 (0.5) | 24.6 (0.5) | 34.3 (0.5) | 2.0 (0.3) |
| 88 v 53 | 4.3 (0.8) | 6.6 (1.0) | 5.1 (0.6) | 3.1 (0.2) | 3.3 (0.2) | 9.0 (0.3) | 2.7 (0.6) |
| 2-fold | 1.6 (0.5) | 3.4 (0.8) | 2.6 (0.7) | 0.2 (0.0) | 0.3 (0.1) | 0.7 (0.1) | 1.4 (0.5) |
| 8-fold | 1.8 (0.4) | 3.5 (0.6) | 6.8 (0.7) | 6.7 (0.3) | 7.0 (0.3) | 14.1 (0.4) | 0.7 (0.3) |
| 5% changed | 2.0 (0.6) | 3.6 (0.8) | 2.8 (0.6) | 1.9 (0.2) | 2.0 (0.2) | 5.6 (0.3) | 1.8 (0.6) |
| 20% changed | 2.1 (0.5) | 3.0 (0.5) | 4.2 (0.5) | 2.1 (0.1) | 2.2 (0.1) | 6.4 (0.2) | 1.0 (0.4) |
| 10% changed, all up | 3.3 (0.7) | 4.4 (0.8) | 6.5 (0.9) | 1.3 (0.1) | 1.3 (0.1) | 3.4 (0.2) | 0.8 (0.4) |
| 20% changed, all up | 6.3 (1.0) | 7.4 (1.1) | 21.7 (1.4) | 0.8 (0.1) | 0.9 (0.1) | 2.5 (0.1) | 0.7 (0.4) |
| most abundant taxon up 4-fold | 2.6 (0.6) | 4.9 (0.8) | 4.3 (0.7) | 65.6 (2.1) | 65.6 (2.1) | 96.8 (0.8) | 0.8 (0.3) |
| most abundant taxon up 8-fold | 2.4 (0.5) | 5.4 (0.7) | 11.2 (1.0) | 97.2 (0.7) | 97.2 (0.7) | 100.0 (0.0) | 0.4 (0.2) |
| few zeros * | 2.8 (0.5) | 3.8 (0.5) | 4.9 (0.5) | 6.1 (0.2) | 6.3 (0.3) | 13.0 (0.3) | 1.5 (0.4) |
| many zeros * | 2.6 (0.7) | 3.6 (0.8) | 4.2 (0.8) | 0.2 (0.1) | 0.3 (0.1) | 1.6 (0.1) | 1.4 (0.5) |
| no prevalence filter | 1.7 (0.5) | 1.8 (0.5) | 1.8 (0.4) | 0.9 (0.1) | 0.9 (0.1) | 2.5 (0.1) | 1.0 (0.4) |
| 5% prevalence filter | 2.1 (0.5) | 2.2 (0.5) | 2.7 (0.5) | 1.4 (0.1) | 1.5 (0.1) | 4.1 (0.2) | 1.3 (0.4) |
| 20% prevalence filter | 2.3 (0.5) | 3.4 (0.7) | 3.7 (0.6) | 2.9 (0.2) | 3.1 (0.2) | 8.7 (0.4) | 1.2 (0.3) |
| detection limit 4:1 | 2.1 (0.5) | 2.7 (0.5) | 4.4 (0.6) | 2.2 (0.1) | 2.3 (0.1) | 6.3 (0.3) | 1.3 (0.4) |
| batch 75:25 ignored | 8.2 (1.1) | 9.6 (1.2) | 21.5 (1.4) | 2.3 (0.2) | 2.3 (0.2) | 6.2 (0.3) | 4.8 (0.9) |

- **Few samples, small changes.** With 10 per group or 2-fold changes, hardly anything is found (at most 3% of the changed taxa).
- **A low mean FDP is partly the result of empty tables.** Among the tables with a call, the FDP is 3.4% in the genus base case, but 7.5% in the species base case, where only 36% of the tables have a call, and 29% for 2-fold changes of species (6% of the tables). A single call in an underpowered study is less reliable than the mean FDP suggests.
- **One dominant taxon.** *Bacteroides* (23% of the mean composition) rising 8-fold lowers all other proportions. Wilcoxon calls nearly all of them (FDP 96%), CLR-t some (31%), the consensus fewer (21%). In the species template the most abundant species holds 6%, and the effect is small.
- **Detection limit.** A fourfold difference between the groups gives Wilcoxon a call in 12.0% of the genus tables without a difference, CLR-t in 7.4%, the consensus in 3.3%. With changed taxa the FDP of the consensus is 6.0 (0.7).
- **Rounding** as in the example tables makes no difference. Four decimals remove the rare taxa (73 instead of 99 are tested); the FDP of the consensus is 3.6 (0.5).
- A call in the wrong direction on a changed taxon occurred 7 times in all runs of the consensus.

### A batch in the design formula

With a formula the app fits one linear model on CLR values to proportions and gives no consensus. On the same tables as "batch ignored" (genus 31.7, species 8.2, throat 35.5 without a difference):

| Data | No difference: tables with a call | FDP | Sensitivity |
| --- | --- | --- | --- |
| genus template | 5.3 (0.7) | 5.8 (0.7) | 15.6 (0.6) |
| species template | 4.7 (0.7) | 4.3 (0.8) | 1.4 (0.1) |
| throat as proportions | 3.5 (1.3) | 5.4 (1.1) | 13.0 (0.7) |

One adjusted model is better than the agreement of two unadjusted ones.

## Changes imposed on real tables

| Table | Change | FDP consensus | CLR-t | Wilcoxon | Sensitivity consensus | CLR-t | Wilcoxon |
| --- | --- | --- | --- | --- | --- | --- | --- |
| French cohort, genera, 88 v 53 | 4-fold | 2.7 (0.5) | 4.7 (0.6) | 4.7 (0.6) | 25.5 (0.7) | 26.7 (0.7) | 34.7 (0.8) |
| French cohort, genera, 88 v 53 | 8-fold | 2.5 (0.4) | 4.7 (0.5) | 5.3 (0.5) | 47.8 (0.8) | 51.7 (0.8) | 51.6 (0.8) |
| French cohort, genera, 88 v 53 | 4-fold, zeros kept | 2.4 (0.5) | 4.4 (0.7) | 9.3 (0.9) | 16.6 (0.5) | 16.9 (0.5) | 27.4 (0.7) |
| Yu cohort, species, 53 v 75 | 4-fold | 3.4 (0.6) | 5.8 (0.8) | 3.9 (0.5) | 4.2 (0.2) | 4.3 (0.2) | 11.5 (0.4) |
| Yu cohort, species, 53 v 75 | 8-fold | 3.6 (0.4) | 6.0 (0.6) | 4.7 (0.4) | 16.0 (0.4) | 16.9 (0.5) | 25.6 (0.5) |
| Yu cohort, species, 53 v 75 | 4-fold, zeros kept | 3.7 (0.6) | 6.3 (0.8) | 5.3 (0.6) | 3.5 (0.2) | 3.5 (0.2) | 10.9 (0.4) |
| five cohorts, species, 260 v 291 | 4-fold | 3.1 (0.4) | 4.3 (0.4) | 4.6 (0.4) | 23.9 (0.5) | 25.4 (0.5) | 35.0 (0.5) |
| five cohorts, species, 260 v 291 | 8-fold | 3.0 (0.3) | 4.5 (0.3) | 4.5 (0.3) | 49.0 (0.5) | 55.5 (0.5) | 51.6 (0.5) |
| five cohorts, species, 260 v 291 | 4-fold, zeros kept | 3.5 (0.5) | 4.8 (0.5) | 8.8 (0.6) | 14.3 (0.4) | 14.8 (0.4) | 29.4 (0.5) |

These tables have the real zeros, dominance and correlations. The FDP of the consensus is 2.4% to 3.7%. The simulated tables give 3.1% for genera with the same group sizes, and 4.3% (88 v 53) and 3.8% (275 per group) for species.

## The 16S tables of the four-method benchmark, as proportions

The same tables, divided by their totals. For rows without a difference the first two columns give the tables with any call, for the others the FDP. The four-method numbers are copied from `../consensus_benchmark/results.tsv`.

| Condition | Tables with a call or FDP: two methods, proportions | Two of four votes, counts | Sensitivity: two methods, proportions | Two of four votes, counts |
| --- | --- | --- | --- | --- |
| throat, no difference | 2.4 (0.7) | 3.8 (0.9) |  |  |
| throat, no difference, n = 10 | 0.2 (0.2) | 2.0 (0.6) |  |  |
| throat, no difference, depth 1.5:1 | 2.0 (1.0) | 12.5 (2.3) |  |  |
| throat, no difference, depth 2:1 | 4.5 (1.5) | 66.5 (3.4) |  |  |
| throat, no difference, depth 4:1 | 7.6 (1.2) | 100.0 (0.0) |  |  |
| throat, no difference, batch ignored | 35.5 (3.4) | 48.0 (3.5) |  |  |
| stool, no difference | 2.2 (0.7) | 3.4 (0.8) |  |  |
| stool, no difference, depth 4:1 | 7.0 (1.8) | 14.0 (2.5) |  |  |
| throat, base case | 2.7 (0.4) | 3.9 (0.4) | 17.6 (0.4) | 21.2 (0.5) |
| throat, n = 10 | 0.5 (0.5) | 1.2 (0.7) | 0.1 (0.1) | 0.9 (0.2) |
| throat, n = 25 | 0.9 (0.4) | 1.8 (0.6) | 4.9 (0.4) | 6.6 (0.5) |
| throat, n = 100 | 3.2 (0.5) | 5.7 (0.6) | 41.4 (0.9) | 49.5 (0.9) |
| throat, 2-fold | 1.4 (0.8) | 1.8 (0.8) | 1.3 (0.2) | 1.8 (0.2) |
| throat, 8-fold | 5.2 (0.7) | 8.3 (0.9) | 42.3 (0.9) | 50.1 (0.9) |
| throat, 5% changed | 2.9 (0.8) | 3.8 (0.9) | 15.8 (1.0) | 18.4 (1.1) |
| throat, 20% changed | 3.7 (0.5) | 5.4 (0.6) | 21.5 (0.5) | 26.9 (0.6) |
| throat, 10% up | 6.2 (0.9) | 7.5 (1.0) | 12.9 (0.5) | 17.1 (0.7) |
| throat, 20% up | 20.0 (1.4) | 21.6 (1.4) | 9.4 (0.4) | 13.9 (0.5) |
| throat, depth 4:1 | 5.7 (0.9) | 69.5 (0.7) | 17.0 (0.7) | 36.8 (0.8) |
| throat, batch ignored | 26.3 (1.6) | 30.7 (1.5) | 18.6 (0.7) | 23.2 (0.8) |
| stool, base case | 2.6 (0.4) | 4.1 (0.4) | 17.6 (0.5) | 24.8 (0.7) |
| stool, n = 10 | 1.0 (0.7) | 6.0 (1.6) | 0.1 (0.1) | 0.5 (0.1) |
| stool, n = 25 | 3.5 (1.1) | 5.5 (1.2) | 3.0 (0.4) | 5.6 (0.6) |
| stool, 2-fold | 1.2 (0.6) | 2.8 (1.0) | 0.9 (0.2) | 1.3 (0.2) |
| stool, 20% changed | 3.2 (0.5) | 4.3 (0.5) | 23.4 (0.7) | 32.5 (0.9) |
| stool, 20% up | 12.8 (1.9) | 9.5 (1.2) | 5.9 (0.5) | 13.2 (0.7) |
| stool, depth 4:1 | 5.0 (1.0) | 9.5 (1.0) | 15.4 (0.8) | 31.9 (1.0) |

At equal depth two methods find less: 17.6 against 21.2 (throat) and 17.6 against 24.8 (stool). Under unequal depth they are far less affected. A likely reason lies in the pseudocount: half a read is a larger share of a shallow sample than of a deep one, while half of the smallest proportion is the same in every sample. CLR-t alone calls something in 100% of the count tables at depth 4:1 and in 8.0% of the same tables as proportions. Wilcoxon alone uses no pseudocount and has 67.2% in both. This was not examined further, and it is not a reason to convert counts to proportions: the depth difference would then no longer be visible.

![Calls without a difference, false discovery proportion and sensitivity](fdr_sensitivity.svg)

## Reading rule

A condition is near the nominal level when it exceeds 5% by no more than two standard errors (`rule.tsv`).

| Rule | Simulated and changed real tables, above the limit (of 112) | Permutation settings, above the limit (of 16) |
|---|---|---|
| Consensus | 11 | 0 |
| CLR-t alone | 20 | 0 |
| Wilcoxon alone | 47 | 0 |

The 11 are the six with an ignored batch, the four with changes in one direction (20% of the taxa up in genera, throat and stool; the dominant genus 8-fold up) and the throat tables with depth 4:1 and no difference. The rule is lenient: five more conditions with changed taxa are between 5.7% and 6.6% (10% up in the throat, 20% up in species, dominant genus 4-fold up, detection limit 4:1, throat depth 4:1), and stool depth 4:1 without a difference has 7.0 (1.8).

## Checks

- `check.R` recomputed 271 tables with base R (`t.test`, `wilcox.test`, `lm`, `p.adjust`): 231 simulated tables with their own seeds, at least one from every simulated condition, and the two example tables with real and permuted labels. The calls of every rule and all scores are identical; P differs by at most 4e-11.
- `replicate.R` is a second implementation of the whole study in R (generator, changes of real tables, permutations, tests, rule and scores) with other random numbers. It shares only the fitted parameters and the list of conditions. All 118 conditions and 16 permutation settings were repeated, the latter with 4,000 permutations. The 1,067 percentages agree within Monte Carlo error: the differences divided by their standard errors have an SD of 0.95 and a mean of -0.02, and the largest is 2.9 (`replicate.tsv`).
- The conclusions are the same in the repetition. Without a bias, the consensus has a call in 0.1% to 4.4% of the simulated tables without a difference, and an FDP of 0% to 4.4% in metagenomic and at most 5.9% in 16S tables. The same 11 conditions are above the limit of the reading rule, and in addition the dominant genus 4-fold up (6.6%) and the throat tables with depth 4:1 (7.6%), which were just below it here. The highest and lowest values of a list of conditions are partly chance and should not be read to the decimal.
- With 4,000 permutations, CLR-t alone is above the limit in 6 of the 16 settings (5.8% to 6.9%), Wilcoxon alone in one (6.3%), the consensus in none (1.1% to 3.6%).
- All tables and permutations were repeated after the app had changed its calculation of small Wilcoxon P values. Three of the 68,100 tables gained one call of Wilcoxon alone; no call of the consensus changed. The numbers here are from the new version. All 68,100 tables and 18,000 permutation analyses were repeated on 1 January 2027, after taxa without a read in the compared samples had been left out of the tests: every table gave the same calls.
- The Wilcoxon results of 27 scenarios shared with `../consensus_benchmark` are the same, except for one call among about 2,160 in one scenario (rounding of ties when a proportion is normalised twice).

## Limits

- Two metagenomic templates, both stool and both from colorectal cancer cohorts. Other body sites and profilers were not tested.
- All changed taxa change by the same factor, and rare taxa are as likely to change as common ones, which lowers every sensitivity.
- The templates were fitted to patients and controls together, and the species template to five cohorts together. Differences between these samples are part of the spread.
- The mOTUs table had already lost species below 5% prevalence, so "no filter" in the genus template starts there. The species template starts from the unfiltered table.
- One factor changes at a time. Combinations, such as changes in one direction with 275 samples per group, may be worse.
- One strength of the batch (SD 1 log2 unit per taxon, 75:25). The detection limit is a sharp cut in the simulator; real profilers miss taxa more gradually.
- The FDP is an average over tables. The consensus has no controlled error rate of its own.

## Files

`results.tsv` (all conditions and rules), `paired.tsv` (consensus minus each single method on the same tables), `permutations.tsv`, `rule.tsv`, `similarity.tsv`, `replicate.tsv` (each percentage beside its value from the second implementation), `fdr_sensitivity.svg`. The tables above are printed by `tables.mjs`.

## Reproduce

From this folder, `OUT` an absolute path to an empty folder; four processes:

```bash
sh run_all.sh OUT
node tables.mjs
```
