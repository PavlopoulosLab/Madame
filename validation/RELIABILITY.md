# MADAME scientific reliability review

Updated 2026-12-31. This page is about the calls of the differential-abundance consensus: how often they are wrong, and when.

## Three kinds of evidence

| Question | Evidence | Where |
|---|---|---|
| Does the code compute what the published method computes? | Numerical agreement with reference software on the same tables | [two-group methods](REPORT.md), [design formulas](design/REPORT.md), and one folder per module |
| Are the calls right as often as they claim? | Statistical calibration: simulated tables that resemble real ones, and real tables with permuted labels | [consensus benchmark](consensus_benchmark/REPORT.md) |
| Do findings hold in other people? | Generalisation to independent data | [cross-cohort validation](cross_cohort/REPORT.md) |

One does not replace another. A method can match its reference to the last digit and still give too many false calls. A calibrated method can find real differences that do not repeat in the next cohort.

## The rule

Four methods vote on count tables with two groups: CLR with Welch's t test, Wilcoxon, ALDEx2-like and LinDA-like, each at FDR 0.05. A taxon is called when at least two methods find it in the same direction, more methods find that direction than the opposite one, and the median effect has the same direction. In general the number needed is half of the methods, and at least two. The consensus is an exploratory summary. It carries no formal FDR guarantee: three of the four methods use CLR values, so their votes are not independent.

## Calibration under realistic conditions

The [benchmark](consensus_benchmark/REPORT.md) makes 9,400 analyses of simulated tables, from templates of 138 and 222 taxa. A second check imposes changes on the real tables themselves. Abundance, spread, zeros, depth and correlation come from two real 16S data sets (throat of smokers and nonsmokers; stool, American Gut). Base case: 50 samples per group, 10% of the taxa changed 4-fold, half up and half down. "Any call" is the share of tables with a call when nothing differs. FDR is the mean false discovery proportion. Percentages, with Monte Carlo standard errors.

| Condition | Measure | ≥ 2 votes | ≥ 3 votes | 4 votes |
|---|---|---|---|---|
| Real throat table, labels permuted | any call | 2.2 (0.7) | 1.0 (0.4) | 0.2 (0.2) |
| Real stool table, labels permuted | any call | 6.4 (1.1) | 3.2 (0.8) | 1.4 (0.5) |
| No effect, throat | any call | 3.8 (0.9) | 1.6 (0.6) | 0.0 (0.0) |
| No effect, stool | any call | 3.4 (0.8) | 2.2 (0.7) | 0.8 (0.4) |
| Base case, throat | FDR | 3.9 (0.4) | 2.7 (0.4) | 0.1 (0.1) |
|  | sensitivity | 21.2 (0.5) | 18.0 (0.4) | 5.9 (0.2) |
| Base case, stool | FDR | 4.1 (0.4) | 2.0 (0.4) | 0.3 (0.1) |
|  | sensitivity | 24.8 (0.7) | 17.3 (0.5) | 6.5 (0.3) |
| Real throat table, 4-fold change imposed | FDR | 2.5 (0.4) | 0.9 (0.2) | 0.0 (0.0) |
| Real throat table, 8-fold change imposed | FDR | 3.0 (0.4) | 1.7 (0.3) | 0.1 (0.1) |
| Real stool table, 4-fold change imposed | FDR | 4.2 (0.5) | 2.1 (0.4) | 0.5 (0.3) |
| Real stool table, 8-fold change imposed | FDR | 4.2 (0.4) | 2.4 (0.3) | 0.6 (0.2) |
| 8-fold change, throat | FDR | 8.3 (0.9) | 6.4 (0.8) | 0.5 (0.3) |
| 20% changed, all up, throat | FDR | 21.6 (1.4) | 22.5 (1.6) | 6.9 (1.6) |
| No effect, depth 2:1, throat | any call | 66.5 (3.4) | 11.0 (2.2) | 0.5 (0.5) |
| No effect, depth 4:1, throat | any call | 100.0 (0.0) | 86.2 (1.5) | 3.2 (0.8) |
| the same, rarefied first | any call | 3.0 (1.2) | 1.0 (0.7) | 0.0 (0.0) |
| No effect, depth 4:1, stool | any call | 14.0 (2.5) | 5.5 (1.6) | 2.0 (1.0) |
| No effect, 4 samples per subject treated as independent | any call | 95.0 (1.5) | 91.5 (2.0) | 49.5 (3.5) |
| No effect, batch 75:25, ignored | any call | 48.0 (3.5) | 42.0 (3.5) | 10.0 (2.1) |
| No effect, batch 75:25, in the design | any call | 3.0 (1.2) | 0.0 (0.0) | 0.0 (0.0) |

What this means in practice:

1. **Equal depth, independent samples, no batch.** Two votes have a false discovery proportion of 1% to 6%. The exception is 8-fold changes in the simulated throat tables (8.3%), where most of the excess is a real change of relative abundance (2.0% against that truth). Changes imposed on real tables give 2.5% to 4.2%.
2. **The consensus is not more powerful than one good method.** Two votes behave almost like CLR with a t test alone. The gain is protection from the excess false calls of LinDA-like or Wilcoxon in some settings.
3. **Small studies find little.** With 10 samples per group, or 2-fold changes, less than 2% of the changed taxa are found.
4. **Votes do not repair the design.** Unequal depth, a batch, and several samples per subject mislead the methods in the same way. Put the batch in the design formula. Use one sample per subject, or pairs with the subject as block. Compare the read depth of the groups first. The app shows the depth of both groups and warns when the means differ more than 1.5-fold, or at least 1.1-fold with P < 0.01 (Welch t-test on log depth). The old limit of 1.5-fold alone missed 22.5% of the simulated tables from settings in which depth did harm; the new one missed none of them, but also flags many tables in which depth does no harm. These figures are for 10 to 100 samples per group, and the criterion was chosen on the same tables. With 275 samples per group, ratios of 1.15 and 1.2 already did harm, and the new criterion missed 8.3% and 0.3% of those tables. Where depth varied more within the groups, as in the twins example, it still missed 9% of the tables from harmful settings (the old limit 65%), so also read the depths when there is no warning. In shallow, sparse tables with 50 samples per group, two votes give a false call in 12.5% of the tables at 1.5-fold and in 66.5% at twofold. Rarefying the table to even depth before loading removed this in the test at 4:1.
5. **Calls are about composition.** If many taxa increase and none decrease, the others fall as a share of the total and are called. These calls are correct for relative abundance and wrong for absolute abundance.
6. **Proportions (two methods, both must agree).** Calibrated separately in [proportions_benchmark](proportions_benchmark/REPORT.md). Without a batch, with the same detection limit in both groups and with balanced changes, the rule is conservative: a call in 1.1% to 3.7% of permutations of real tables, and a mean false discovery proportion of 0% to 4.3% in metagenomic tables (at most 5.2% in 16S tables). It finds slightly less than CLR-t alone and clearly less than Wilcoxon alone, with fewer false calls. A second implementation in R gave the same results within Monte Carlo error (`replicate.tsv`). It fails for the same reasons as the rule for counts: an ignored batch (8% to 26%) and, against absolute abundance, changes in one direction or of one dominant taxon (up to 21%). Read depth cannot be checked in a table of proportions.

**Two votes or three?** The app uses two, and the benchmark supports this when read depth is similar. It does not show that three is the better default. Three votes lower the false discovery proportion by one to three points and find 14% to 35% fewer changes. They suit cases in which a false lead costs more than a missed taxon, or in which depths differ and the table cannot be rarefied. With design formulas two is the better choice, since the prevalence model rarely votes. Choose before looking at the results. This advice was reasoned after the results. The rule written beforehand would select four votes, which miss about 94% of the changes; the [report](consensus_benchmark/REPORT.md) explains why we do not follow it.

## The older, simple simulation

Kept as a regression check. It is too simple to describe real data: 20 taxa, 2 × 12 samples, Poisson counts without extra variation. In particular, its depth scenario looks harmless, while realistic sparse tables are not.

| Scenario (1,000 tables each) | Tables with any call, ≥ 2 | ≥ 3 | 4 | Mean FDP, ≥ 2 | ≥ 3 | 4 |
|---|---:|---:|---:|---:|---:|---:|
| No effect, equal depth | 36 | 18 | 0 | 3.60% | 1.80% | 0% |
| One large shift | 1,000 | 1,000 | 1,000 | 17.70% | 5.46% | 0% |
| No effect, sparse | 41 | 18 | 0 | 4.10% | 1.80% | 0% |
| No effect, fourfold depth difference | 58 | 23 | 0 | 5.80% | 2.30% | 0% |
| Batch identical with group | 1,000 | 1,000 | 1,000 | 100% | 100% | 100% |

Poisson means are 20. The shift multiplies the first taxon in group B by 4.5; every rule found it in all 1,000 tables. Sparse tables have a mean of 0.4 in ten taxa. The batch scenario multiplies four taxa by 4.5 and has no biological effect. Truth is the change imposed on the counts, so changes of the other taxa by closure count as false; with 20 taxa this explains most of the 17.70% (nearly all false calls are decreases). The numbers were repeated on 2026-12-31 with the present rule and did not change. Run `npm run benchmark:da` in `app/`.

## Safeguards in the analysis

- Only read counts allow the methods that model counts. Other values (proportions, intensities, absolute abundances) use CLR-t and Wilcoxon, and both must agree. With a design formula they use the CLR linear model alone, without a consensus. Whole numbers alone do not show what was measured: state it in the upload form or with `measure` in the API.
- Design formulas on counts use a CLR linear model, ALDEx2-glm-like, LinDA and a logistic prevalence model. The prevalence model is left out when a subject block is set, because it cannot model the block. The rule is then two of three.
- The number of methods depends on the data and the design. Check it before comparing votes between analyses.
- In machine learning, taxa are screened, transformed and scaled within each training fold. The filters of the workspace act before that. Do not choose them by the outcome.

## What is still open

- Shotgun tables and genus-level simulation. Correlation between taxa is weaker in the simulator than in real tables; the real tables with permuted labels and with imposed changes cover this.
- Results depend on the generators and on two 16S data sets. They do not measure clinical accuracy.
- Use by researchers who are new to the app has not been tested.
