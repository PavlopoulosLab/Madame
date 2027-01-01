# Batch correction: validation

`app/src/lib/methods/batch.ts` ports `MMUPHin::adjust_batch` (Ma et al. 2022) function by function:

1. Setup. `construct_ind` (zero-inflation aware indicators), TSS with a pseudocount of half the smallest non-zero value, then log2.
2. Per-feature standardisation that protects the covariates (`fit_stand_feature`).
3. Per-batch location (mean) and scale (SD) estimates (`fit_EB`).
4. Empirical-Bayes priors and the iterative shrinkage `it_sol` (convergence 1e-4).
5. Relocation and rescaling, covariates added back, and back-transformation to the original totals, with zeros kept as zeros.

## Data

`MMUPHin::CRC_abd`/`CRC_meta`: 484 species × 551 stool metagenomes from 5 studies. The batch is `studyID` and the protected covariate is `study_condition`. Two runs: the original proportions, and counts made by rounding proportions × 20,000.

## Results

```
adj        484×551: 457 features adjusted; max |Δ| vs adjust_batch 1.10e-2 (see below)
adj_counts 484×551: 437 features adjusted; differs in 7679 cells after rounding (see below)
crc_abd.tsv:    vs MMUPHin with zero SDs handled consistently: max |Δ| 1.50e-14, 0 of 266684 cells differ
crc_counts.tsv: vs MMUPHin with zero SDs handled consistently: max |Δ| 0.00e+0, 0 of 266684 cells differ
```

MMUPHin replaces a within-batch SD of 0 by 1. This happens when a feature's non-zero values in a batch are all identical, which is common with counts. In R, floating-point rounding often leaves noise of about 1e-12 instead of an exact 0, so the replacement fires or not depending on that noise: 5 SDs in the proportions data and 8 in the counts data. MADAME treats SD < 1e-8 as zero. Rerunning MMUPHin's own internal pipeline with the same rule (`ties_check.R`) gives results identical to MADAME in every cell, for both proportions and counts. The raw `adjust_batch` output differs only through those noise-level SDs. Before this rule was added, MADAME matched `adjust_batch` on proportions to 1.5e-14.

## Results before and after the correction

The Robustness page compares the differential-abundance result before and after the correction. `before_after.R` repeats this for five colorectal cancer cohorts (551 samples) with MMUPHin (zero SDs handled as in `ties_check.R`), `MicrobiomeStat::linda` and `t.test`. Counts: 183 taxa before and 197 after, 56 and 62 with FDR < 0.05, the same taxa in both programs, largest difference 2.9e-9. Proportions: 178 and 181 taxa, 50 and 50, largest difference 4.1e-12.

## Reproduce

```
Rscript reference.R && Rscript ties_check.R
npx --prefix ../../app esbuild compare.ts --bundle --platform=node --format=esm --outfile=../build/batch_compare.mjs && node ../build/batch_compare.mjs
```
