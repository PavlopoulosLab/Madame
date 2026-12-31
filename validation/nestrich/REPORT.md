# Richness estimation and phage–host network structure: validation

## breakaway richness (`app/src/lib/stats/richness.ts`)

MADAME ports `breakaway::breakaway()` (v4.8.4) function by function:

- **Kemp-type rational models** of the frequency-count ratios, fitted by weighted nonlinear least squares. Four parts are ported exactly:
  - R's `nls` Gauss–Newton: forward-difference gradient, QR increments, step halving, the relative-offset convergence criterion with tolerance 1e-5, and failure on a singular gradient.
  - The chained starting values between the eight models.
  - The root check on the denominators.
  - The iterative reweighting loop, including R's round-half-even.
- **The fallback chain**: WLRM untransformed → Chao–Bunge → Poisson model (Brent's `uniroot`) → WLRM transformed → Chao1 → sample richness.

**Data:** all 26 samples of `phyloseq::GlobalPatterns`, raw OTU counts.

```
CL3        Kemp 1/1     11148.98 ± 2139.11   R: Kemp 1/1     11148.98 ± 2139.11
CC1        Kemp 1/1     12333.55 ± 1985.07   R: Kemp 1/1     12333.55 ± 1985.07
SV1        Kemp 1/1     8903.63 ± 1062.61    R: Kemp 1/1     8903.63 ± 1062.61
M31Fcsw    Poisson      2947.49 ± 21.47      R: Poisson      2947.49 ± 21.47
…
breakaway on 26 GlobalPatterns samples: same model 26/26; max relative |Δ| estimate 8.49e-8, SE 2.22e-6
```

The same estimator is chosen for every sample, and estimates and standard errors agree with R to within nls' convergence tolerance.

## betta

`betta()` maximises a restricted likelihood over the heterogeneity σ²ᵤ and the coefficients. For a fixed σ²ᵤ the coefficients are the GLS solution, so MADAME maximises the profile likelihood exactly by a one-dimensional search. R instead uses L-BFGS-B over all parameters jointly.

**Well-conditioned data** (5 simulated data sets, `betta_sim.R`), where R's optimiser converges:

```
beta rel Δ 2.0e-6, se rel Δ 1.1e-7, ssq_u 8.0007 vs R 8.0007, homogeneity p 0.2221 vs 0.2221
beta rel Δ 1.1e-6, se rel Δ 6.6e-7, ssq_u 12.9537 vs R 12.9536, homogeneity p 0.0486 vs 0.0486
beta rel Δ 6.9e-6, se rel Δ 5.0e-6, ssq_u 52.9671 vs R 52.9662, homogeneity p 0.0007 vs 0.0007
beta rel Δ 3.9e-5, se rel Δ 2.3e-6, ssq_u 37.5736 vs R 37.5732, homogeneity p 0.0122 vs 0.0122
beta rel Δ 1.3e-6, se rel Δ 4.5e-7, ssq_u 6.6875 vs R 6.6875, homogeneity p 0.2176 vs 0.2176
```

The two agree to within R's optimiser tolerance.

**Which standard errors.** They are compared with the square root of the diagonal of `cov`, the covariance matrix (X'WX)⁻¹ that `betta()` returns, and not with the printed `table`. The table of breakaway 4.8 takes the square root of 1/diag(X'WX). This is right only when the columns of the design do not overlap; a group and an intercept always do. In the five data sets the table is 1.36 to 1.52 times too small for the group. MADAME copied the table until December 2026: with the standard errors of that time, comparisons of two groups without a difference were significant at 0.05 in about 18% of 1,000 simulated cases instead of 5%. `app/src/test/bugs_statistics.ts` repeats this check.

**GlobalPatterns** (richness of human-associated vs environmental samples): estimates span 2,400–67,000 taxa, so σ²ᵤ is about 10⁸ while the coefficients are about 10⁴. Here R's L-BFGS-B stops at a lower likelihood than MADAME. Evaluated in R (`betta_check.R`), the log-likelihood is −234.1 at R's solution and −210.6 at MADAME's. A grid over σ²ᵤ confirms MADAME's solution is the maximum. On such badly scaled data, MADAME's estimate is therefore the more reliable one.

## Nestedness and modularity (`app/src/lib/stats/bipartiteNet.ts`)

**Data:** five interaction webs shipped with `bipartite`.

| Web | Size | NODF (MADAME = vegan `nestednodf`) | Q, MADAME LPAwb+ | Q, `bipartite::computeModules` |
|---|---|---|---|---|
| Safariland | 9 × 27 | 24.547804 | 0.5575 | 0.5575 |
| vazarr | 10 × 29 | 29.536216 | 0.5419 | 0.5408 |
| barrett1987 | 12 × 102 | 30.784672 | 0.4865 | 0.4757 |
| olesen2002aigrettes | 14 × 13 | 51.873767 | 0.3336 | 0.3336 |
| memmott1999 | 25 × 79 | 42.841963 | 0.3404 | 0.3330 |

- **NODF.** The overall value and its row and column components are identical to vegan.
- **Modularity.** Maximising Q is a heuristic search in both programs. MADAME (LPAwb+ with 20–30 random restarts) reaches the same or a slightly higher Q than `computeModules` on every web, and its Q for a given partition is Barber's formula exactly.
- **Null models.** MADAME's curveball null keeps every row and column total, burns in 1,000 swaps (or 20 × rows), then takes 5 × rows swaps between samples. vegan's `oecosimu(method = "curveball")` has no burn-in by default and thins by 1, so its null matrices stay close to the observed one: its null mean sits almost on the observed NODF (e.g. 42.82 vs 42.84 for memmott1999). P-values therefore differ by design. MADAME's are the better mixed.

## Reproduce

```
Rscript reference.R && Rscript betta_sim.R && Rscript betta_check.R
npx --prefix ../../app esbuild compare.ts --bundle --platform=node --format=esm --outfile=../build/nestrich_compare.mjs && node ../build/nestrich_compare.mjs
npx --prefix ../../app esbuild betta_sim.ts --bundle --platform=node --format=esm --outfile=../build/betta_sim.mjs && node ../build/betta_sim.mjs
```
