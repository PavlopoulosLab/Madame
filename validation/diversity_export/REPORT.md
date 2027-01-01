# Can a diversity analysis be repeated from what MADAME saves?

Written on 31 December 2026 (R 4.6.2; vegan, phyloseq and GUniFrac from `../Rlib`).

`download.mjs` opens four published studies (`app/.cache/examples`, read from their sources by `app/scripts/fetch_examples.mjs`) in the running app and saves what a user would save: the
distance matrix, the PERMANOVA tables and the analysis ZIP. The two other scripts use only these files.

| Dataset | Samples | Distance | Tests |
| --- | --- | --- | --- |
| Smokers and nonsmokers, throat | 68 | Aitchison | groups (4,999 permutations); design with sex and age |
| Dietary intervention | 222 | Jaccard | groups (999); design with the time point, permuted within subject |
| Colorectal cancer, four of the five cohorts | 496 | Bray–Curtis | groups (999); design with sex and age, permuted within study, 368 samples with complete metadata (199) |
| GlobalPatterns | 26 | unweighted, weighted and generalised UniFrac | groups (999) |

**Same statistics as the R packages** (`check.R`). The UniFrac distances agree with phyloseq and GUniFrac within 4e-15. Pseudo-F, R²
and the sums of squares of every term agree with `vegan::adonis2` within 1e-11, and the degrees of freedom are equal. vegan draws
other permutations, so its p-values differ from those of MADAME within the error of sampling.

**Same p-values from the ZIP alone** (`reproduce_p.py`). The manifest in the ZIP states the seed, the number and the scheme of the
permutations and the generator of random numbers. An independent implementation in Python, which reads only the ZIP, gives exactly
the same p-value for all 14 terms.

Limits: the ZIP holds the distances of up to 500 samples (larger matrices are saved from the Beta diversity page). The p-values of
PERMDISP were not recomputed here.

Run, from `app/`, with the app built and running (`npm run build`, `npm run build:server`, `npm start`):

```
node ../validation/diversity_export/download.mjs http://127.0.0.1:8787 OUTDIR
cd ../validation/diversity_export
Rscript check.R OUTDIR
../pyenv/bin/python -I reproduce_p.py OUTDIR
```
