# Validation of the design-formula methods

Generated 2026-11-30. Reproduce: `Rscript design/reference_design.R`, then `node build/design_run.mjs` for cases A-D (see `design/specs.sh`), then `Rscript design/compare_design.R`.

Designs: A `~ diagnosis + age + sex` and B `~ age + sex` (continuous, per SD) and C `~ subtype + age` (CD vs control, 3 levels) on the simulated IBD example; D `~ side + subject` on MicrobiomeStat `smokers` (left vs right throat of 72 subjects; subject as fixed block). Numeric variables standardised in both tools.

References: `lm()` on CLR (pseudocount 0.5); `glm(family = binomial)` on presence with centred log depth; `MicrobiomeStat::linda(formula)`; `ALDEx2::aldex.glm(aldex.clr(conds = model.matrix), fdr.method = "BH")`; `vegan::adonis2(by = "terms")` for PERMANOVA.

| Design | Method vs reference | effect r | max abs effect diff | -log10 p rho | calls MADAME / R | kappa |
|---|---|---|---|---|---|---|
| ~ diagnosis + age + sex (IBD vs control) | CLR linear model vs lm() | 1.0000 | 5.8e-15 | 1.0000 | 26 / 26 | 1.000 |
| ~ diagnosis + age + sex (IBD vs control) | Prevalence logistic vs glm(binomial) | 1.0000 | 4.9e-15 | 1.0000 | 0 / 0 | 1.000 |
| ~ diagnosis + age + sex (IBD vs control) | LinDA (covariates) vs linda(formula) | 1.0000 | 8.1e-09 | 1.0000 | 19 / 19 | 1.000 |
| ~ diagnosis + age + sex (IBD vs control) | ALDEx2-glm-like vs aldex.glm | 0.9998 | 0.12 | 0.9989 | 19 / 18 | 0.961 |
| ~ age + sex (continuous: per SD of age) | CLR linear model vs lm() | 1.0000 | 1.3e-15 | 1.0000 | 0 / 0 | 1.000 |
| ~ age + sex (continuous: per SD of age) | Prevalence logistic vs glm(binomial) | 1.0000 | 2.2e-15 | 1.0000 | 0 / 0 | 1.000 |
| ~ age + sex (continuous: per SD of age) | LinDA (covariates) vs linda(formula) | 1.0000 | 1.3e-09 | 1.0000 | 0 / 0 | 1.000 |
| ~ age + sex (continuous: per SD of age) | ALDEx2-glm-like vs aldex.glm | 0.9988 | 0.075 | 0.9958 | 0 / 0 | 1.000 |
| ~ subtype + age (CD vs control, 3 levels) | CLR linear model vs lm() | 1.0000 | 6.2e-15 | 1.0000 | 23 / 23 | 1.000 |
| ~ subtype + age (CD vs control, 3 levels) | Prevalence logistic vs glm(binomial) | 1.0000 | 6.2e-15 | 1.0000 | 0 / 0 | 1.000 |
| ~ subtype + age (CD vs control, 3 levels) | LinDA (covariates) vs linda(formula) | 1.0000 | 1.1e-08 | 1.0000 | 20 / 20 | 1.000 |
| ~ subtype + age (CD vs control, 3 levels) | ALDEx2-glm-like vs aldex.glm | 0.9996 | 0.16 | 0.9983 | 16 / 16 | 1.000 |
| ~ side + subject (paired, 72 subjects) | CLR linear model vs lm() | 1.0000 | 1.3e-15 | 1.0000 | 0 / 0 | 1.000 |
| ~ side + subject (paired, 72 subjects) | LinDA (covariates) vs linda(formula) | 1.0000 | 4.7e-10 | 1.0000 | 0 / 0 | 1.000 |
| ~ side + subject (paired, 72 subjects) | ALDEx2-glm-like vs aldex.glm | 0.9711 | 0.16 | 0.8866 | 0 / 0 | 1.000 |

The prevalence model is not offered with a blocking factor, so it is not compared on the paired design.

ALDEx2 Monte Carlo noise on design D: two `aldex.glm` runs with different seeds agree with effect r = 0.973 and -log10 p rho = 0.892, so MADAME vs aldex.glm (0.971 / 0.887) is within that noise.

PERMANOVA (`permanovaDesign` vs `adonis2`): R2 and F identical to 6 significant digits on designs A (sequential terms age, sex, diagnosis: the variable of interest is tested last, after the covariates) and D (permutations within subject blocks); permutation p-values within Monte Carlo error (A: 0.150 vs 0.165, 0.579 vs 0.596, 0.001 vs 0.001; D: 0.751 vs 0.744).
