# Validation of the cross-study meta-analysis

Generated 2026-11-30.

1. Random-effects pooling vs `metafor::rma` (metafor 5.2.1), 200 random meta-analyses (k = 2-10, with and without heterogeneity): DerSimonian-Laird identical (max differences around 1e-14); REML identical to about 1e-9 when metafor runs to full precision (`control = list(threshold = 1e-12)`). With metafor's default stopping threshold (1e-5) its REML estimate differs from the converged value by up to 5e-5 in tau2. Reproduce: `node build/rma_check.mjs && Rscript meta/rma_ref.R`.
2. Whole pipeline on the 4 simulated IBD cohorts (per-study CLR effects with Welch SE, optional LinDA mean-shift bias correction, name harmonisation, REML pooling) vs an independent R recomputation + metafor:
   - clr: 57 taxa; max |diff| est 1.3e-11, se 2.1e-11, p 8.1e-12, tau2 3.0e-11
   - linda: 57 taxa; max |diff| est 4.1e-09, se 4.7e-09, p 1.1e-08, tau2 3.8e-08
   Harmonisation merged Escherichia-Shigella = Escherichia and Clostridium sensu stricto 1 = Clostridium across cohorts. Reproduce: `node build/pipeline_run.mjs && Rscript meta/pipeline_ref.R`.

## Hartung-Knapp test, prediction interval and small numbers of studies

Generated 2026-12-31, metafor 5.2.1. The page offers a second test of the pooled effect, Hartung-Knapp(-Sidik-Jonkman): the standard error is multiplied by the square root of the weighted mean squared deviation (sum of w (y - estimate)^2, divided by k - 1), and p and the 95% CI come from a t distribution with k - 1 degrees of freedom. It works with both estimators of tau2 (REML, DerSimonian-Laird). The z-test stays the default. The factor is not truncated at 1, as in `test = "knha"` of metafor.

3. Agreement with `metafor::rma(test = "z")` and `rma(test = "knha")`: 206 meta-analyses (200 random ones with k = 2, 3, 5, 8, 15 and true tau 0 or 0.5; 4 edge cases; 2 sets on which plain Fisher scoring does not converge), each with REML and DL. 176 of the 412 Hartung-Knapp fits have tau2 = 0. Largest absolute differences:

   | Quantity | knha, DL | knha, REML | z, DL | z, REML |
   |---|---|---|---|---|
   | estimate | 9.8e-13 | 4.6e-10 | 9.8e-13 | 4.6e-10 |
   | standard error | 4.0e-12 | 2.3e-10 | 4.6e-12 | 3.1e-10 |
   | 95% CI limits | 4.7e-11 | 9.5e-10 | 3.5e-08 | 3.1e-08 |
   | p | 5.0e-13 | 2.2e-10 | 5.2e-13 | 3.2e-10 |
   | tau2 | 4.2e-12 | 4.3e-10 | 4.2e-12 | 4.3e-10 |
   | prediction limits (k >= 3) | 5.0e-11 | 4.1e-09 | 4.8e-11 | 4.5e-09 |

   The CI limits of the z-test differ by more because MADAME uses 1.959964 for the normal quantile. MADAME writes 12 significant digits to the file, so differences near 1e-12 are rounding.
4. Pooling of the 57 taxa of the four simulated IBD cohorts. Both programs get the LinDA effects of MADAME, which item 2 checks separately: estimate, SE, CI, p, tau2 and q (Benjamini-Hochberg) agree with metafor to 5.7e-11 or better for Hartung-Knapp, and the prediction limits to 4.8e-10. At FDR < 0.05 the z-test finds 37 taxa and Hartung-Knapp 22, with REML and with DL; all 22 are among the 37. Of these, 31 and 16 hold when any one study is left out (REML), where the same test is used with three studies. This example cannot show which test makes fewer errors: the simulation gave an effect to 54 of the 57 taxa (95%), so almost any list has few taxa without one (2 of the 37 and 1 of the 22). In 4 of the 37 and 3 of the 22 the pooled effect has the opposite sign to the simulated shift; when nearly all taxa change, effects from relative abundances are not on the scale of the simulated ones. Error rates are in the simulation below.
5. Prediction interval. The table and its TSV show `predictionInterval()`: a t distribution with k - 2 degrees of freedom for both tests, with the standard error of the chosen test, and no interval below three studies. This is `predict(fit, predtype = "Riley")`. The default of `predict()` is different: normal quantiles after `test = "z"`, and t with k - 1 degrees of freedom after `test = "knha"`; both are narrower. For k = 2 metafor sets the Riley degrees of freedom to 1, MADAME gives no interval.
6. Two cases in which MADAME departs from metafor on purpose. If all effects are identical (for example the same study added twice), the Hartung-Knapp factor is 0 and metafor reports SE = 0 and p = 0; MADAME keeps the z-test for that taxon, and the column `test` of the TSV says so. With one study both use the z-test.

### Type I error and power

`knha_sim.ts`: 20,000 meta-analyses per row, REML, known within-study variances from U(0.02, 0.42), normal random effects with standard deviation tau, nominal level 0.05, one seed per row. Power is for a mean effect of 0.5. Settings were fixed before the run. All rows are in `knha_sim.tsv`.

| Studies | tau | Mean I2 | Error, z | Error, HK | Power, z | Power, HK | HK interval narrower than z |
|---|---|---|---|---|---|---|---|
| 2 | 0 | 15% | 0.036 | 0.049 | 0.361 | 0.117 | 12% |
| 2 | 0.2 | 19% | 0.064 | 0.053 | 0.344 | 0.108 | 11% |
| 2 | 0.5 | 30% | 0.147 | 0.058 | 0.304 | 0.085 | 8% |
| 3 | 0 | 15% | 0.035 | 0.050 | 0.506 | 0.263 | 19% |
| 3 | 0.2 | 20% | 0.066 | 0.057 | 0.462 | 0.230 | 16% |
| 3 | 0.5 | 38% | 0.128 | 0.060 | 0.349 | 0.147 | 8% |
| 4 | 0 | 14% | 0.037 | 0.047 | 0.632 | 0.443 | 23% |
| 4 | 0.2 | 20% | 0.066 | 0.058 | 0.562 | 0.368 | 18% |
| 4 | 0.5 | 41% | 0.122 | 0.066 | 0.401 | 0.218 | 8% |
| 5 | 0 | 13% | 0.036 | 0.050 | 0.725 | 0.587 | 26% |
| 5 | 0.2 | 20% | 0.065 | 0.058 | 0.659 | 0.497 | 19% |
| 5 | 0.5 | 44% | 0.118 | 0.068 | 0.450 | 0.283 | 7% |
| 7 | 0 | 12% | 0.038 | 0.048 | 0.858 | 0.785 | 31% |
| 7 | 0.2 | 20% | 0.066 | 0.060 | 0.792 | 0.691 | 21% |
| 7 | 0.5 | 48% | 0.102 | 0.064 | 0.542 | 0.409 | 5% |
| 10 | 0 | 10% | 0.042 | 0.052 | 0.953 | 0.929 | 36% |
| 10 | 0.2 | 20% | 0.065 | 0.062 | 0.912 | 0.867 | 24% |
| 10 | 0.5 | 52% | 0.092 | 0.060 | 0.665 | 0.570 | 4% |
| 20 | 0 | 8% | 0.042 | 0.051 | 0.999 | 0.999 | 45% |
| 20 | 0.2 | 20% | 0.064 | 0.060 | 0.997 | 0.995 | 29% |
| 20 | 0.5 | 59% | 0.069 | 0.055 | 0.911 | 0.888 | 7% |

- With real differences between studies (tau = 0.5) and two to seven studies, the z-test rejects a true null hypothesis in 10 to 15% of cases, and with ten studies in 9%. Hartung-Knapp stays between 5 and 7%. It is close to the nominal level, but slightly above it when the study variances are unequal.
- Without heterogeneity the z-test is conservative (about 4%) and Hartung-Knapp is on target.
- The price is power: with three studies Hartung-Knapp finds 15 to 26% of effects of size 0.5, the z-test 35 to 51%. With tau above 0 part of this difference comes from the higher error rate of the z-test.
- Hartung-Knapp is not always the more cautious test. Its interval is narrower than that of the z-test in 4 to 45% of the simulated cases, most often without heterogeneity. Four effects of 0.31, 0.42, 0.28 and 0.50 (variances 0.1, 0.2, 0.05, 0.3) give p = 0.044 with the z-test and p = 0.004 with Hartung-Knapp.

Limits: normal effects and known variances. In MADAME the variances are Welch estimates from the samples of each study, so small studies add an error that neither test takes into account.

### Two errors of the REML code found and corrected

Both were there before the Hartung-Knapp test was added, and both concern the default result. `reml_check.ts` compares the present `rma()` and the earlier code with a direct maximisation of the restricted likelihood on 140,000 random sets (20,000 for each of k = 2, 3, 4, 5, 10, 20, 40; true tau 0, 0.2 or 0.5); `reml_check.R` runs metafor on the sets where the results differ.

- **No check of convergence.** Fisher scoring was stopped after 100 steps. On some data it swings around the maximum and never settles, and the last step was then reported. This happened in 0, 3, 2, 31, 235, 184 and 96 of the 20,000 sets with 2, 3, 4, 5, 10, 20 and 40 studies (551 in all, 1.2% with ten studies). The error reached 0.27 in tau2 and 0.49 in p. metafor stops with an error message on 381 of the 551 with its default settings. `rma()` now halves the interval around the maximum when scoring has not settled after 100 steps, and agrees with metafor (run with half steps) to 8.1e-11 in tau2 and 2.1e-10 in p.
- **A higher maximum at tau2 = 0.** In 6 of the 140,000 sets the restricted likelihood has a local maximum above 0, which was reported, and a higher one at 0. The error reached 0.16 in tau2 and 0.33 in p. metafor compares the two and returns 0; `rma()` now does the same, with the same tolerance (1.2e-4 in the log-likelihood).

After both corrections the log-likelihood of `rma()` is nowhere more than that tolerance below the highest value found. The example with four cohorts and the files `pipeline_*.tsv` are the same as before; one of the 400 fits in `rma_madame.tsv` changed, by 4e-10 in tau2.

Reproduce (from `validation/`):

```bash
ESB=../app/node_modules/.bin/esbuild
$ESB meta/knha_run.ts --bundle --platform=node --format=esm --outfile=build/knha_run.mjs && node build/knha_run.mjs && Rscript meta/knha_ref.R
$ESB meta/knha_sim.ts --bundle --platform=node --format=esm --outfile=build/knha_sim.mjs && node build/knha_sim.mjs
$ESB meta/reml_check.ts --bundle --platform=node --format=esm --outfile=build/reml_check.mjs && node build/reml_check.mjs && Rscript meta/reml_check.R
```
