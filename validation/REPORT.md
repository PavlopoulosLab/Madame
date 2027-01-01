# Validation of MADAME's differential-abundance methods

Generated 2026-12-31 by `make_report.R` from the files in `results/`. Reproduce everything with `./run_all.sh`.

MADAME runs four differential-abundance methods in the browser. Two are textbook tests; two ("ALDEx2-like", "LinDA-like") re-implement published R packages in JavaScript. This report compares each browser method with its reference R implementation on the same count tables, using the same code that runs in the app (`app/src/lib/methods/da.ts`).

Reference software: R version 4.6.2 (2026-10-29); ALDEx2 1.44.0; MicrobiomeStat 1.4; ANCOMBC 2.14.0; modeest 2.5.0.

## Datasets

| Dataset | Source | Comparison | Samples | Features |
|---|---|---|---|---|
| smokers | MicrobiomeStat (`smokers`, left throat; LinDA vignette) | non-smoker vs smoker | 73 | 200 |
| dietswap | microbiome (`dietswap`, baseline; O'Keefe 2015) | African-American vs rural African | 38 | 113 |
| selex | ALDEx2 (`selex`, McMurrough 2014) | non-selected vs selected | 14 | 1600 |
| ibd_sim | MADAME built-in simulated IBD example (known truth) | control vs IBD | 50 | 61 |

Features present in fewer than 10% of samples were removed once, before both tools saw the table, so both analyse identical input.

## Agreement with the reference implementations

Effects are log2 fold changes (B vs A). Calls are FDR < 0.05. κ = Cohen's kappa on the significant/non-significant calls.

| Dataset | Method | Effect r | Effect ρ | Median |Δ effect| | −log10 p ρ | Calls MADAME / R / both | Jaccard | κ |
|---|---|---|---|---|---|---|---|---|
| smokers | CLR + Welch t (R t.test) | 1.0000 | 1.0000 | 4.6e-16 | 1.0000 | 4 / 4 / 4 | 1.000 | 1.000 |
| smokers | Wilcoxon (R wilcox.test) | 1.0000 | 1.0000 | 3.3e-16 | 1.0000 | 2 / 2 / 2 | 1.000 | 1.000 |
| smokers | ALDEx2-like vs ALDEx2 | 0.9929 | 0.9837 | 0.051 | 0.9565 | 0 / 0 / 0 | 1.000 | 1.000 |
| smokers | LinDA-like vs LinDA | 1.0000 | 1.0000 | 1.6e-09 | 1.0000 | 2 / 2 / 2 | 1.000 | 1.000 |
| dietswap | CLR + Welch t (R t.test) | 1.0000 | 1.0000 | 1.2e-15 | 1.0000 | 38 / 38 / 38 | 1.000 | 1.000 |
| dietswap | Wilcoxon (R wilcox.test) | 1.0000 | 1.0000 | 3.3e-16 | 1.0000 | 29 / 29 / 29 | 1.000 | 1.000 |
| dietswap | ALDEx2-like vs ALDEx2 | 0.9991 | 0.9959 | 0.031 | 0.9951 | 19 / 19 / 19 | 1.000 | 1.000 |
| dietswap | LinDA-like vs LinDA | 1.0000 | 1.0000 | 1.2e-09 | 1.0000 | 36 / 36 / 36 | 1.000 | 1.000 |
| selex | CLR + Welch t (R t.test) | 1.0000 | 1.0000 | 2.1e-15 | 1.0000 | 738 / 738 / 738 | 1.000 | 1.000 |
| selex | Wilcoxon (R wilcox.test) | 1.0000 | 1.0000 | 2.7e-15 | 1.0000 | 1593 / 1593 / 1593 | 1.000 | 1.000 |
| selex | ALDEx2-like vs ALDEx2 | 0.9965 | 0.9898 | 0.083 | 0.9734 | 70 / 67 / 67 | 0.957 | 0.977 |
| selex | LinDA-like vs LinDA | 1.0000 | 1.0000 | 3.2e-09 | 1.0000 | 759 / 759 / 759 | 1.000 | 1.000 |
| ibd_sim | CLR + Welch t (R t.test) | 1.0000 | 1.0000 | 7.8e-16 | 1.0000 | 26 / 26 / 26 | 1.000 | 1.000 |
| ibd_sim | Wilcoxon (R wilcox.test) | 1.0000 | 1.0000 | 8.9e-16 | 1.0000 | 35 / 35 / 35 | 1.000 | 1.000 |
| ibd_sim | ALDEx2-like vs ALDEx2 | 0.9991 | 0.9985 | 0.023 | 0.9990 | 19 / 19 / 19 | 1.000 | 1.000 |
| ibd_sim | LinDA-like vs LinDA | 1.0000 | 1.0000 | 9.8e-09 | 1.0000 | 20 / 20 / 20 | 1.000 | 1.000 |

### Is the ALDEx2 gap just Monte Carlo noise?

ALDEx2 is stochastic (128 Dirichlet draws per sample), so two runs of ALDEx2 itself never agree perfectly. The table compares MADAME-vs-ALDEx2 with ALDEx2-vs-ALDEx2 across 5 random seeds (10 pairs per dataset, medians shown).

| Dataset | Effect r: MADAME vs R | Effect r: R vs R | −log10 p ρ: MADAME vs R | −log10 p ρ: R vs R | κ: MADAME vs R | κ: R vs R |
|---|---|---|---|---|---|---|
| smokers | 0.9929 | 0.9928 | 0.9565 | 0.9577 | 1.000 | 1.000 |
| dietswap | 0.9991 | 0.9987 | 0.9951 | 0.9937 | 1.000 | 0.969 |
| selex | 0.9965 | 0.9967 | 0.9734 | 0.9750 | 0.977 | 0.977 |
| ibd_sim | 0.9991 | 0.9992 | 0.9990 | 0.9989 | 1.000 | 1.000 |

## Accuracy on the simulated IBD data (known truth)

Truly differential = simulated absolute log-shift |s| ≥ 0.5 in IBD (47 of 61 genera). This is a demanding definition: the shift is applied before closure, so taxa with small or zero absolute shift still change in relative abundance when others bloom or collapse.

| Method | Called | True positives | False positives | Sensitivity | FDR |
|---|---|---|---|---|---|
| MADAME CLR-t | 26 | 20 | 6 | 0.426 | 0.231 |
| MADAME Wilcoxon | 35 | 31 | 4 | 0.660 | 0.114 |
| MADAME ALDEx2-like | 19 | 13 | 6 | 0.277 | 0.316 |
| MADAME LinDA-like | 20 | 12 | 8 | 0.255 | 0.400 |
| MADAME consensus | 26 | 20 | 6 | 0.426 | 0.231 |
| R t.test (CLR) | 26 | 20 | 6 | 0.426 | 0.231 |
| R wilcox.test | 35 | 31 | 4 | 0.660 | 0.114 |
| R ALDEx2 | 19 | 13 | 6 | 0.277 | 0.316 |
| R LinDA | 20 | 12 | 8 | 0.255 | 0.400 |
| R ANCOM-BC2 | 38 | 38 | 0 | 0.809 | 0.000 |

## Runtime

| Dataset | ALDEx2 (R, s) | LinDA (R, s) | ANCOM-BC2 (R, s) |
|---|---|---|---|
| smokers | 2.22 | 0.04 | 21.3 |
| dietswap | 0.58 | 0.02 | 13.0 |
| selex | 5.89 | 0.52 | 159.3 |
| ibd_sim | 0.40 | 0.01 | 5.4 |

MADAME runs all four methods together in well under a second on each dataset (see the `madame_run` log lines).

## Figures

Each panel pair plots MADAME (y) against the reference (x): effects and −log10 p-values, dashed line = identity.

![smokers](results/smokers_scatter.png)
![dietswap](results/dietswap_scatter.png)
![selex](results/selex_scatter.png)
![ibd_sim](results/ibd_sim_scatter.png)
