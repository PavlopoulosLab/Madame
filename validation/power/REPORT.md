# Validation of the power and sample-size calculations

Generated 2026-12-31. R 4.6.2 (`power.t.test`, `t.test`, `p.adjust`), vegan 2.7.8 (`adonis2`). Code: `app/src/lib/methods/power.ts` and `app/src/features/compare/Power.tsx`.

The page offers two calculations: the power to find single taxa that change by a chosen factor (t test on CLR values, FDR 5% by Benjamini-Hochberg), and the power of PERMANOVA by drawing smaller studies from the loaded one. The first was clearly too optimistic. Five errors were corrected. "Before" is the code until 2026-12-31, "after" the present code.

## Single taxa

1. **One taxon at a fixed level, against `power.t.test(strict = TRUE)`** (1,440 cases: SD 0.3 to 3, fold change 1.5 to 4, level 0.0001 to 0.05, n = 2 to 300). Before, a normal approximation: too high by up to 0.93 at n = 3, 0.34 at n = 10, 0.11 at n = 30 and 0.01 at n = 300. After, the noncentral t distribution: largest difference 0.0002. The sample size is now identical in all 240 cases; before, it was 1 to 4 per group too small.

2. **Whole tables with FDR control, against simulated studies** (13 scenarios × 5 sizes, 300 to 3,000 studies each; 50 to 1,000 independent normal taxa, 5 to 20% changed, fold change 1.5 to 4, equal and unequal SDs; t tests with BH). Before, the level per taxon was fixed at alpha × share changed. That assumes that nearly all changed taxa are found. After, the level is the one at which BH settles for the power reached at that n. Examples with SD 1, fold change 2, 200 taxa, 10% changed:

   | n per group | before | after | achieved (SE) |
   |---|---|---|---|
   | 10 | 0.104 | 0.000 | 0.013 (0.001) |
   | 20 | 0.269 | 0.050 | 0.089 (0.003) |
   | 40 | 0.615 | 0.500 | 0.514 (0.005) |
   | 80 | 0.943 | 0.935 | 0.933 (0.002) |

   Over all 65 cases, prediction minus achieved power was 0.000 to +0.273 before (mean +0.083) and -0.089 to +0.004 after (mean -0.012). Where the achieved power is 0.2 or more, the present code is within 0.026. Below that it is too cautious, most for small tables (50 taxa: 0.050 predicted, 0.139 achieved), because it describes the average of a large table. For 80% average power the needed n rose by 3 to 23 per group in these scenarios (56 to 60 in the table above). Welch's test gave the same power within 0.03. The Wilcoxon test (first scenario only, 200 studies) reached 0.474 instead of 0.514 at n = 40.

3. **Real samples with a known change.** Two groups of n samples were drawn at random from each of five public tables (the controls of the two cancer tables, all samples of the other three), so nothing differs at first. Then 10% of the taxa were multiplied by 2 or 4 (all up, or half up and half down) in one half, and the CLR and the tests were recomputed (400 studies per row, `da_real.tsv`). A factor does not change a zero, and the pseudocount damps low counts. So the mean CLR shift was only 38 to 70% of the log fold change. The old calculation ignored this. Now the change is put into the loaded samples themselves (`changedSpread`): the shift and the SD of the changed group are measured there, for a rise and for a fall, and the power is the mean of the two. Fold change 4:

   | Data | n per group | before | after | achieved, all up | achieved, half up and half down |
   |---|---|---|---|---|---|
   | CRC France, controls, genera | 44 | 0.44 | 0.13 | 0.10 | 0.13 |
   | CRC five cohorts, controls, species | 80 | 0.49 | 0.03 | 0.03 | 0.04 |
   | American Gut, OTU counts | 40 | 0.66 | 0.15 | 0.12 | 0.21 |
   | American Gut, OTU counts | 80 | 0.92 | 0.45 | 0.36 | 0.50 |
   | Smokers, genus counts | 34 | 0.93 | 0.18 | 0.14 | 0.20 |
   | Twins, genus counts | 100 | 1.00 | 0.42 | 0.33 | 0.49 |

   In 41 of the 56 rows less than 10% of the changed taxa were found, so a mean over all rows says little. In the 15 rows with an achieved power of 10% or more, prediction minus achieved power was +0.58 on average before (0.30 to 0.79). After, it is +0.05 when all taxa rise (0.00 to +0.10) and -0.05 when half rise and half fall (-0.07 to -0.01).

4. **The headline of the page.** It names the smallest n per group at which the median taxon reaches 80% power. This number was tested directly: 2,000 studies of that size were drawn with replacement from each of nine tables, and the power of each taxon was counted (`headline.tsv`). "Presence rule" is a first correction, which only divided the spread by the share of samples that contain the taxon. The headline was wrong with it, so it was replaced. Fold change 4, 10% of the taxa changed, half of them up and half down (all up in brackets):

   | Data | before: n | median power achieved | presence rule: n | achieved | after: n | achieved |
   |---|---|---|---|---|---|---|
   | American Gut, OTUs | 50 | 0.21 (0.10) | 125 | 0.75 (0.55) | 150 | 0.88 (0.70) |
   | American Gut, families | 60 | 0.42 (0.24) | 125 | 0.81 (0.64) | 150 | 0.91 (0.77) |
   | Smokers, genera | 15 | 0.01 (0.01) | 100 | 0.57 (0.21) | 200 | 0.92 (0.70) |
   | Smokers, species | 15 | 0.01 (0.00) | 125 | 0.58 (0.22) | 250 | 0.90 (0.64) |
   | Twins, genera | 20 | 0.01 (0.00) | 150 | 0.68 (0.24) | 300 | 0.94 (0.65) |
   | dietswap, genera | 10 | 0.62 (0.48) | 15 | 0.88 (0.81) | 15 | 0.88 (0.82) |

   For the three tables of the cancer studies the present code gives no n up to 300; the old code gave 125 to 150, where the median taxon has a power of 2 to 4%. Over all 11 cases (fold changes 2 to 4) in which the present code names an n, the median power is 0.86 to 0.94 with balanced changes. The number is therefore sufficient, and somewhat cautious. **It is too small when all changed taxa go in the same direction** (0.64 to 0.82), because the centring of the CLR removes part of the shift. The page says so. In that case the FDR of the tests also rises, to 8 to 25% instead of 5%.

   The present rule has no fitted constants. It was written after the presence rule had failed, and it was run once on all nine tables. The study population here is the pilot itself, so the error from a small pilot is not included.

5. **Unequal groups.** The page used the mean group size for "power now". It now uses the harmonic mean. SD 1, fold change 2, level 0.005: for 88 and 53 samples the exact power is 0.869 (before 0.892, after 0.867); for 10 and 90 it is 0.221 (before 0.722, after 0.199).

   The sample sizes on the page change much for sparse tables. For the smokers example and a fold change of 4, half of the genera reach 80% power at 200 per group; before, the page said 15. For dietswap, where nearly every genus is found in every sample, a fold change of 2 needs 50 instead of 40 (`examples.tsv`).

## PERMANOVA

600 simulated pilots (40 per group, 60 log-normal taxa, 12 of them shifted by 0, 0.5 or 0.8 SD, Bray-Curtis). F and R² of the pilots agree with `adonis2` to 5e-13. The truth is the share of 2,000 new studies per size that `adonis2` finds at p ≤ 0.05 with 999 permutations.

| shift | n per group | truth (SE) | before, mean of 200 pilots | after (SE) | SD of one pilot's estimate |
|---|---|---|---|---|---|
| 0 | 20 | 0.051 (0.005) | 0.036 | 0.045 (0.005) | 0.07 |
| 0.5 | 10 | 0.159 (0.008) | 0.125 | 0.149 (0.007) | 0.10 |
| 0.5 | 20 | 0.327 (0.011) | 0.268 | 0.309 (0.015) | 0.22 |
| 0.5 | 30 | 0.526 (0.011) | 0.463 | 0.509 (0.023) | 0.33 |
| 0.5 | 40 | 0.693 (0.010) | 0.639 | 0.686 (0.029) | 0.41 |
| 0.8 | 10 | 0.418 (0.011) | 0.384 | 0.427 (0.011) | 0.16 |
| 0.8 | 20 | 0.826 (0.008) | 0.800 | 0.836 (0.013) | 0.18 |

1. **On average over pilots the estimate is right.** The largest deviation of the present code in the 15 cases is 0.028 (shift 0.8, n = 5: 0.184 against 0.156). Before, studies with p < 0.05 were counted. With 99 permutations this is a test at the 4% level, and the power came out up to 0.06 too low. Now p ≤ 0.05 counts.
2. **One pilot can be far off, and more so near its own size.** At n = 40 every drawn study is the pilot itself, so the estimate is close to 0 or 1. With a shift of 0.5 the true power at 40 per group is 69%, but 121 of the 200 pilots (60%) reached 80% at 40 or fewer. Only 2 did so at half the pilot size or below. The page therefore names a sufficient size only up to half of the smaller group. Beyond that it says that the size is too close to the pilot to count on. This rule was set after seeing these results. It costs little for the larger effect: 151 of 200 pilots still get an answer at 20 or below, where the true power is 83%.
3. Each point uses 40 drawn studies, a standard error of up to 0.08. This is smaller than the difference between pilots.

Limits: independent taxa in the simulations of point 2; CLR and t tests only (no power for ALDEx2 or LinDA); one community model, one distance and equal groups for PERMANOVA; a small pilot also gives uncertain SDs, which was not studied here.

Files: `da_ttest.txt`, `da_simulation.tsv`, `da_real.tsv`, `headline.tsv`, `examples.tsv`, `permanova.txt`, `permanova.tsv`. In `da_real.tsv`, `level_only` is the calculation with the new level but without the correction for zeros and low counts, `shift` the share of the log fold change that reached the CLR scale, and the `common_` columns are the taxa found in at least 90% of the samples. Reproduce (from `validation/power/`, about 15 minutes):

```bash
b() { ../../app/node_modules/.bin/esbuild $1.ts --bundle --platform=node --format=esm --outfile=work/$1.mjs && node work/$1.mjs; }
b da_predict && Rscript da_reference.R
b da_real_predict && Rscript da_real_reference.R
b headline_predict && Rscript headline_reference.R
mkdir -p work && Rscript permanova_reference.R simulate && b permanova_run && Rscript permanova_reference.R compare
```
