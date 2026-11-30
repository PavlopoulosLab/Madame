# Validation of the longitudinal metrics

Generated 2026-11-30 on the simulated antibiotic time course (16 subjects x 6 days). Reproduce: `node build/long_run.mjs && Rscript longitudinal/long_ref.R`.

- distance to baseline / first distances: 176 values compared, max |diff| = 5.55e-17
- ICC vs lmer variance components: r = 1.000000, max |diff| (taxa with positive variance) = 1.18e-07 (61 of 61 taxa)
- trend ~ day + subject (CLR-LM) vs lm: max |effect diff| = 3.30e-17, max |p diff| = 6.94e-13

Definitions follow q2-longitudinal (Bokulich et al. 2018, mSystems): distance to baseline, first distances (consecutive samples of a subject), first differences, volatility control limits (mean +/- 2 and 3 SD). Individuality = ICC(1) from a one-way ANOVA on subject (equals the REML variance-component ICC for balanced designs when the between-subject variance is positive). Within-subject trend = CLR linear model `~ day + subject` (validated with the design-formula methods).
