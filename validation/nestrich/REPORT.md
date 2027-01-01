# Richness estimation and phage–host network structure: validation

## Richness (`app/src/lib/stats/richnessRatios.ts`)

Since January 2027 MADAME has its own version of this method. It was written from the publications (Willis & Bunge 2015; Rocchetti, Bunge & Böhning 2011; Chao & Bunge 2002; Willis, Bunge & Whitman 2017), without the source code of the R package breakaway. **It is not meant to give the same numbers as the package, and it often does not.** Before, MADAME had a translation of the package, which gave identical results.

The comparison uses saved output of breakaway 4.8.4 (`reference.json`), published values, and simulated communities of known richness. All numbers below are in `richness_check.out`.

**26 samples of GlobalPatterns**

- The estimate is the same (within 0.1%) in 5 samples.
- The Chao1 estimate is a lower bound under every model used here. No estimate of MADAME lies below it; in R 15 of 26 do. Most of these are samples in which R falls back to a model where all taxa are equally common, and then reports a very small error (for example 2,947 ± 21, with a Chao1 estimate of 4,095).
- For such samples MADAME gives a higher estimate with a wide interval, which can be too wide to be useful (for example 12,330, 95% interval 4,362 to 57,764). The page marks these estimates as uncertain.
- The standard errors use another formula than the package. Where the estimates are equal, those of R are about twice as large.

**Single estimators.** The two straight-line models, Chao–Bunge and Chao1 give the values of R wherever both give one. Published values are reproduced (log line: 61,133, 495 and 459; Chao–Bunge: 757 and 668).

**Simulated communities.** The median estimate was 0.8 to 1.1 times the true richness. The 95% intervals held the true value in about 8 of 10 samples, less often in some communities (0.40 to 0.60) and about as often as they should in others (0.88 to 0.98). They are therefore somewhat too narrow, because no model fits every community.

## Comparison of groups

The group difference is estimated by restricted maximum likelihood with the error of each estimate taken into account (Willis, Bunge & Whitman 2017).

- Five simulated data sets on which the optimiser of R converges: coefficients within 4e-5 and standard errors within 5e-6 (relative) of `betta`.
- GlobalPatterns with the estimates of R: MADAME reaches a log-likelihood of −210.6, R stops at −233.4. A fine grid confirms −210.6 as the maximum.
- The standard errors are compared with the covariance matrix that `betta` returns, not with its printed table, which is too small when the columns of the design overlap (1.36 to 1.52 times in these data).
- The homogeneity P value differs slightly (for example 0.2245 and 0.2221).
- With 4 against 4 samples and real variation between samples, false positives reach 11% at a level of 5%; with 20 against 20 they are 6%. Groups of unequal sequencing depth give false differences (55% of 40 repeats at threefold depth) and must be rarefied first.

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
npx --prefix ../../app esbuild richness_check.ts --bundle --platform=node --format=esm --outfile=../build/richness_check.mjs && node ../build/richness_check.mjs > richness_check.out
npx --prefix ../../app esbuild compare.ts --bundle --platform=node --format=esm --outfile=../build/nestrich_compare.mjs && node ../build/nestrich_compare.mjs
npx --prefix ../../app esbuild betta_sim.ts --bundle --platform=node --format=esm --outfile=../build/betta_sim.mjs && node ../build/betta_sim.mjs
```
