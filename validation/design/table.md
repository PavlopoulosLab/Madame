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
| ~ side + subject (paired, 72 subjects) | Prevalence logistic vs glm(binomial) | 1.0000 | 1.2e-14 | 1.0000 | 0 / 0 | 1.000 |
| ~ side + subject (paired, 72 subjects) | LinDA (covariates) vs linda(formula) | 1.0000 | 4.7e-10 | 1.0000 | 0 / 0 | 1.000 |
| ~ side + subject (paired, 72 subjects) | ALDEx2-glm-like vs aldex.glm | 0.9711 | 0.16 | 0.8866 | 0 / 0 | 1.000 |
