# Validation of LEfSe

Generated 2026-12-31. R 4.6.2, MASS 7.3.66. App code: `app/src/lib/methods/lefse.ts`.

**Result.** MADAME and an independent R version select the same clades with the same direction in all six tables. The LDA scores of the former code were wrong for some clades (up to 1.3 log10 units; median 0.26 in a 5 v 5 table). The code was corrected. On the same bootstrap draws the scores now equal those of `MASS::lda` (largest difference 3e-11). With their own random draws, the two programs differ on average as much as two R seeds do. A second reference, written in Python by a second reader, gives the same result (section 4).

## Reference

- Method: Segata et al. 2011, Genome Biol 12:R60. Details not given there were read in the original program, github.com/SegataLab/lefse, version 1.1.2, commit `ff93a8b` (2022-05-25; `lefse/lefse.py` last changed in `6bee886`, 2021-08-23). The original program and its R ports were not installed and not run.
- `reference.R` is written with `kruskal.test`, `wilcox.test` and `MASS::lda` and shares no code with MADAME. It uses the defaults of the original: Kruskal-Wallis p < 0.05; Wilcoxon step; abundances scaled to 1e6; noise on clades with few distinct values in a class; 30 rounds, each of 0.67 n samples drawn with replacement from all samples; `lda(tol = 1e-10)`; score log10(1 + mean of (|class mean difference| + |unit discriminant x effect|) / 2); threshold 2.
- Both programs ran with 400 seeds per table. The app uses the fixed seed 1982; this run is the first of its 400.
- MADAME and both references leave out clades named "Unassigned" or "unclassified". The original has no such rule.

## Data

All ranks from kingdom to genus. Real tables pass through the app's default filters.

| Table | Samples | Clades | Purpose |
|---|---|---|---|
| crc_zeller | 88 control, 53 CRC | 217 | real, shotgun |
| smokers | 34 nonsmoker, 34 smoker | 158 | real, 16S |
| dietswap, first time point | 21 AAM, 17 AFR | 141 | more significant clades than samples in a draw |
| dietswap_5v5 | first 5 of each group | 141 | small groups |
| sim_known | 30, 30 | 70 | 8 of 45 genera changed |
| sim_constant | 8, 8 | 76 | genera absent from one class, and genera with one constant value per class |

## 1. Tests and selection

| Table | Significant, R | Significant, MADAME | Shared | Direction differs | Largest p difference |
|---|---|---|---|---|---|
| crc_zeller | 55 | 55 | 55 | 0 | 2.4e-3 (3e-12 after rounding) |
| smokers | 34 | 34 | 34 | 0 | 2.4e-7 |
| dietswap | 61 | 61 | 61 | 0 | 5e-14 |
| dietswap_5v5 | 33 | 33 | 33 | 0 | 4e-14 |
| sim_known | 33 | 33 | 33 | 0 | 4e-14 |
| sim_constant | 27 | 27 | 27 | 0 | 4e-14 |

- The one p-value that differs in crc_zeller is that of the kingdom Bacteria (R 0.4847, MADAME 0.4872). Sums of proportions carry rounding noise of about 1e-16, and this noise breaks ties. MADAME now rounds proportions to 12 decimals before ranking. R gives 0.4872 on the rounded values too, the same p as for its mirror image, Archaea. The original program removes such noise only from clades that are constant in all samples.
- The 2.4e-7 in smokers is a clade with p = 1 (R 1.0000000, MADAME 0.9999998), from the approximation of the chi-square tail near zero.
- **Error found and corrected.** In a table with one kingdom, the kingdom is 100% in every sample. The former code ranked the rounding noise. With random group labels Bacteria was significant in 28, 20 and 29 of 500 splits (smokers, dietswap, sim_known); now in none (`one_kingdom.ts`, `one_kingdom.tsv`). Its LDA score was about 0, so the plot never showed it, but the clade was counted as significant, written to the TSV and entered in the discriminant.
- **The Wilcoxon step removes nothing without subclasses.** The original then compares the two classes once more, at two-sided p < 0.1 (twice alpha), if both have at least 10 samples. For two groups the normal-approximation Wilcoxon p equals the Kruskal-Wallis p (largest difference 3e-13, except for the noise in Bacteria described above). A clade with p < 0.05 always passes. MADAME omits the step. The original uses the R package coin; `wilcox.test` without continuity correction was used here.

## 2. Discriminant on identical draws

The noise-treated table and the 30 draws of R seed 1 were given to MADAME's `ldaEffect` (`exact.ts`, `exact.tsv`).

| Table | Largest score difference, now | Largest, former code | Median, former code |
|---|---|---|---|
| crc_zeller | 3.0e-11 | 1.2 | 0.0009 |
| smokers | 3.1e-14 | 0.56 | 0.0005 |
| dietswap | 2.7e-15 | 0.53 | 0.15 |
| dietswap_5v5 | 4.4e-16 | 0.54 | 0.39 |
| sim_known | 1.7e-14 | 0.18 | 0.0008 |
| sim_constant | 6.7e-15 | 0.60 | 0.19 |

## 3. Full runs with independent random draws

Score of the default MADAME run against the 400 R runs. "Inside" is the share of clades within the central 95% of the R seeds. "Lowest R runs" is the 5% quantile of the same share when each R run is judged in this way; clades of one run share their draws, so single runs vary much.

| Table | SD between R seeds, median (max) | Largest difference from R mean, former code | Largest difference, now | Inside, former code | Inside, now | Lowest R runs | Inside, mean of 400 MADAME seeds | Largest difference of the 400-seed means |
|---|---|---|---|---|---|---|---|---|
| crc_zeller | 0.043 (0.076) | 1.29 | 0.065 | 82% | 100% | 84% | 95% | 0.006 |
| smokers | 0.039 (0.059) | 0.78 | 0.068 | 71% | 100% | 79% | 95% | 0.008 |
| dietswap | 0.043 (0.098) | 0.52 | 0.17 | 41% | 98% | 84% | 95% | 0.012 |
| dietswap_5v5 | 0.044 (0.105) | 0.59 | 0.30 | 9% | 94% | 79% | 94% | 0.014 |
| sim_known | 0.034 (0.066) | 0.28 | 0.10 | 88% | 94% | 85% | 94% | 0.006 |
| sim_constant | 0.040 (0.118) | 0.58 | 0.15 | 52% | 78% | 82% | 94% | 0.016 |

- The seed-averaged scores of the two programs agree within 0.016. The largest standardised difference over all 243 clades is 3.1, about what 243 comparisons give by chance. The spread between seeds is the same (ratio of the SDs 0.97 to 1.03).
- The default seed is unlucky in two tables. In sim_constant 78% of clades are inside, just below the lowest 5% of R runs. In dietswap_5v5 one clade, *Moraxellaceae*, is 0.30 above the R mean (3 SD); a deviation of this size occurs in 1 of 400 R runs and 6 of 400 MADAME runs. The seed was not changed.
- Between two MADAME seeds, 87 to 93% of the scores differ by less than 0.1. The largest difference in a run is usually 0.12 to 0.18.
- Clades with LDA score of at least 2: the same number as in R in five tables. In dietswap MADAME has 51 and the median R run 54. Ten clades there cross 2 from one R seed to another. The mean Jaccard index between the selected sets of two R seeds is 0.968, and between MADAME (first 40 seeds) and R 0.967.

## 4. Second reference

`reference.py` was written from `lefse.py` by a second reader, with scipy's Kruskal-Wallis test and numpy's SVD. It uses no R, no MASS and no code of MADAME or of `reference.R`. It ran with 100 seeds against the 400 of MADAME, on the six tables and on three with very small or unequal groups (`second_reference.tsv`).

| Table | Significant, Python = MADAME = shared | Direction differs | Largest difference of the mean scores | Score at least 2: Python median (central 95%) | MADAME, default seed |
|---|---|---|---|---|---|
| crc_zeller | 55 | 0 | 0.010 | 48 (48 to 48) | 48 |
| smokers | 34 | 0 | 0.011 | 33 (33 to 33) | 33 |
| dietswap | 61 | 0 | 0.018 | 54 (50 to 55) | 51 |
| dietswap_5v5 | 33 | 0 | 0.015 | 33 (33 to 33) | 33 |
| sim_known | 33 | 0 | 0.013 | 33 (33 to 33) | 33 |
| sim_constant | 27 | 0 | 0.009 | 27 (27 to 27) | 27 |
| dietswap, 3 v 3 | 45 | 0 | 0.016 | 35 (34 to 36) | 36 |
| dietswap, 21 v 4 | 31 | 0 | 0.010 | 31 (31 to 31) | 31 |
| crc_zeller, 88 v 5 | 17 | 0 | 0.013 | 13 (13 to 14) | 13 |

In the 3 v 3 table a clade passes Kruskal-Wallis only when the groups do not overlap at all (p = 0.0495, or 0.037 if the clade is absent from one group). Such tables are too small for LEfSe.

## 5. Causes of the former differences

`causes.tsv` changes one element at a time (mean of 40 seeds against the mean of the R seeds).

1. **Ridge instead of the pseudo-inverse of MASS.** The former code added 1e-6 of the mean variance to the diagonal of the unscaled scatter matrix. MASS scales each clade to unit within-class variance and discards directions with a singular value below 1e-10. The ridge distorts the weights of rare clades: *Oscillibacter* in crc_zeller scored 2.03 instead of 0.74 and was reported wrongly. It also puts the discriminant into directions without within-class variation when a draw has fewer samples than clades. This is why the small tables had wrong scores throughout.
2. **Sampling.** The former code drew two thirds of each class without replacement. The original draws 0.67 n from the pooled samples with replacement, and redraws while a class is too small or a clade too uniform. Effect up to 0.17 in dietswap and 0.22 in sim_known. The SD between seeds was also 40% too low in five of the six tables.
3. **No noise on sparse clades.** The original adds noise (SD 5% of the value, at least 0.01 per million) where a class has few distinct values. The noise separates exactly collinear clades, for example a genus that is the only member of its family. Without it scores change by up to 0.69 for some sparse clades (smokers) and 0.88 for a genus that is constant within both classes. In that last case `MASS::lda` would stop without the noise.

All three now follow the original. The function keeps its interface.

`before.tsv` holds the numbers of the former code (`git show e184997:app/src/lib/methods/lefse.ts`, run through `madame.ts`); `old_step.ts` keeps its discriminant for `exact.ts` and `causes.ts`.

## 6. Scope and limits

- MADAME compares **two classes without subclasses**. It has no multi-class mode, no subjects field and no all-against-all option.
- Subclasses would not be a trivial addition. The library needs pairwise Wilcoxon tests with the direction and minimum-size rules of the original (about 40 lines). The app also needs a field selector, a check that subclasses are nested in groups, and a comparison with R. It was not added.
- The noise is part of the published program. The scores of sparse, collinear clades therefore depend on it. This is a property of LEfSe and not of MADAME.
- **Large tables deviate from the original.** The original fits all significant clades together. MADAME does the same up to 200 clades, or up to 2000 clades if a draw has at most 200 samples (up to about 300 samples in total). Beyond that it fits blocks of 200 clades. In a simulated table with 400 samples and 400 clades the scores of the blocks and of the single fit differ by 0.000 (median), 0.07 (95th percentile) and 0.44 (maximum). Past 2000 significant clades the rest are scored from the class mean difference alone and marked.
- Processor time of one run in Node: 0.2 s or less for the tables above; 3 s with 439 significant clades in 200 samples; 19 s with 1348 clades in 400 samples; 29 s with 2104 clades in 298 samples, the slowest case tried. The former code took 10.5 s for the 400 samples (measured on a shared machine).
- LEfSe itself does not correct for multiple testing or for compositional effects. In sim_known, 8 genera were changed, and R and MADAME both report 17 genera with a score of at least 2. Agreement with LEfSe is not evidence that a clade differs.
- The comparison is with two references written from the paper and the source code, not with output of the original program. A detail that both readers missed would not be seen here.

## Files

`export.ts` tables, `reference.R` reference, `madame.ts` app runs, `compare.R` comparison (`after.tsv`, `before.tsv`, scores per clade in `after_clades.tsv`), `exact.ts` identical draws, `reference.py` second reference, `one_kingdom.ts` the 100% clade, `causes.ts` attribution, `large.ts` large tables.

```bash
validation/lefse/run.sh        # 400 seeds, about 10 minutes; run.sh 40 for a quick check
```
