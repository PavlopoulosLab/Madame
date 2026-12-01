# Indicator species (IndVal.g): MADAME vs indicspecies::multipatt

Compares MADAME's `app/src/lib/methods/indval.ts` with indicspecies 1.8.0
`multipatt(x, cluster, func = "IndVal.g", duleg, max.order, control = how(nperm))`, run on relative abundances.
Taxa whose total is zero are dropped.

Reproduce with `bash validation/indval/run.sh [nperm]` (default 9999). It runs `indval_ref.R` (data export and
reference), then `indval_run.ts` (bundled with esbuild to `validation/build/indval_run.mjs`), then
`indval_compare.R`, which writes `compare_<nperm>.txt`.

## Data

| set | source | samples × taxa | groups |
|---|---|---|---|
| dietswap_nat | data/dietswap_counts.tsv | 38 × 113 genera | nationality AAM 21 / AFR 17 |
| dietswap_bmi | microbiome::dietswap | 222 × 123 genera | bmi_group lean 56 / overweight 76 / obese 90 |
| ibd_diag | data/ibd_sim_counts.tsv | 50 × 61 genera | Control 24 / IBD 26 |
| ibd_subtype | same table | 50 × 61 genera | Control 24 / CD 14 / UC 12 |

Modes:
- `single` = duleg TRUE.
- `comb` = duleg FALSE with max.order = k, which is multipatt's default; a taxon assigned to the all-groups set gets p = NA.
- `combk1` = max.order = k − 1, the card's default for combinations.

## Statistics (A, B, IndVal) and assignment

| set / mode | taxa × combinations | max \|dA\| | max \|dB\| | max \|dIndVal\| | same best combination | p = NA pattern |
|---|---|---|---|---|---|---|
| dietswap_nat single | 113 × 2 | 8.9e-16 | 5.0e-16 | 6.7e-16 | 100% | identical |
| dietswap_bmi single | 123 × 3 | 7.2e-16 | 5.0e-16 | 7.8e-16 | 100% | identical |
| dietswap_bmi comb | 123 × 7 | 7.2e-16 | 5.6e-16 | 7.8e-16 | 100% | identical (107 taxa NA) |
| dietswap_bmi combk1 | 123 × 6 | 7.2e-16 | 5.6e-16 | 7.8e-16 | 100% | identical |
| ibd_diag single | 61 × 2 | 6.7e-16 | 4.4e-16 | 6.1e-16 | 100% | identical |
| ibd_subtype single | 61 × 3 | 8.3e-16 | 4.4e-16 | 6.7e-16 | 100% | identical |
| ibd_subtype comb | 61 × 7 | 8.3e-16 | 5.6e-16 | 7.8e-16 | 100% | identical (60 taxa NA) |
| ibd_subtype combk1 | 61 × 6 | 8.3e-16 | 5.6e-16 | 7.8e-16 | 100% | identical |

## Permutation p-values

n is the number of taxa with a p in both. SE = sqrt(2p(1−p)/nperm), the standard error of the difference between two independent runs.

| set / mode | n | 9999: max \|dp\| | r | within 2 SE | 99999: max \|dp\| | r | within 2 SE | p < 0.05 R / MADAME (9999; 99999) |
|---|---|---|---|---|---|---|---|---|
| dietswap_nat single | 113 | 0.0147 | 0.99992 | 93.8% | 0.0049 | 0.99999 | 98.2% | 40/40; 40/40 |
| dietswap_bmi single | 123 | 0.0184 | 0.99990 | 95.1% | 0.0051 | 0.99999 | 93.5% | 38/38; 39/39 |
| dietswap_bmi comb | 16 | 0.0126 | 0.99985 | 87.5% (14/16) | 0.0033 | 0.99998 | 93.8% | 3/3; 3/3 |
| dietswap_bmi combk1 | 123 | 0.0145 | 0.99988 | 96.7% | 0.0048 | 0.99998 | 91.9% | 43/43; 43/43 |
| ibd_diag single | 61 | 0.0175 | 0.99981 | 95.1% | 0.0040 | 0.99999 | 98.4% | 38/38; 38/38 |
| ibd_subtype single | 61 | 0.0121 | 0.99987 | 95.1% | 0.0057 | 0.99998 | 95.1% | 31/32; 31/32 |
| ibd_subtype comb | 1 | 0.0007 | NA | 100% | 0.0004 | NA | 100% | 0/0; 0/0 |
| ibd_subtype combk1 | 61 | 0.0174 | 0.99979 | 98.4% | 0.0051 | 0.99998 | 91.8% | 30/30; 30/30 |

## Interpretation

- A, B and IndVal agree to ≤ 9e-16 for every taxon and combination: the statistics are identical.
- The best group or combination matches for 100% of taxa, and the p = NA pattern is identical.
- p-values agree within Monte-Carlo error. The largest differences shrink by about √10 from 9999 to 99999 permutations.
- At 9999 permutations, 87.5–98.4% of taxa fall within 2 SE.
  - The low end is dietswap_bmi comb, where only 16 taxa have a p (14 of 16), so one taxon moves the figure by 6 points.
  - Shares below 95% are expected. All taxa in one run share the same permutations, so their errors are correlated, and the per-set share varies more than it would for independent taxa.
- Three taxa in dietswap_nat had |z| > 3 at 9999 permutations, from the same correlation.
  - For Staphylococcus, R gave 0.1068 and MADAME 0.1215; a third, independent 20 000-permutation run gave 0.113, between the two.
  - Counting exceedances exactly (>=) or with MADAME's 1e-12 relative tolerance gave identical counts.
- The one p < 0.05 count difference (ibd_subtype single, 31 vs 32) is a taxon with p ≈ 0.05.
- With max.order = k, most taxa go to the all-groups set (107 of 123, 60 of 61) and get no p-value, hence the card's k − 1 default.

## Speed

- On the validation sets at 9999 permutations, MADAME takes 0.1–0.5 s in Node; multipatt takes 1.7–4.9 s in R.
- The tally loop visits only the non-zeros of each taxon. This changes neither the sums nor the p-values: compare_9999.txt was identical before and after the change.
- Benchmark on 1000 samples × 2000 taxa (synthetic):

| zeros | k = 3 single, 999 perms | k = 3 combinations, 999 perms | k = 8 combinations (255), 199 perms |
|---|---|---|---|
| 0% (dense) | 3.4 s | 3.5 s | 2.1 s |
| 80% | 0.8 s | 0.9 s | 1.8 s |

With k = 8 the 255-combination loop dominates, so 9999 permutations take about 1.5 minutes at this size. The task runs in a worker with progress and cancel.
