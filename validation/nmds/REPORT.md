# Validation of NMDS

MADAME's non-metric multidimensional scaling was compared with `vegan::metaMDS` (k = 2, `trymax = 50`) on the same Bray-Curtis matrices of four published example datasets. MADAME uses the number of random starts and iterations of the application. A lower stress is a better fit.

| Dataset | Samples | MADAME stress | metaMDS stress | Difference |
|---|---|---|---|---|
| Diet swap | 222 | 0.1443 | 0.1429 | 0.0014 |
| Colorectal cancer (Zeller) | 141 | 0.2512 | 0.2430 | 0.0082 |
| GlobalPatterns | 26 | 0.1747 | 0.1721 | 0.0026 |
| Twins | 278 | 0.1692 | 0.1668 | 0.0024 |

Bray-Curtis was computed on the proportions of all features, without the filters of the application, so these values differ from those shown in MADAME after filtering.

Reproduce, in `validation/`:

```
../app/node_modules/.bin/esbuild nmds/compare.ts --bundle --platform=node --format=esm --outfile=build/nmds.mjs
node build/nmds.mjs
Rscript nmds/reference.R
```
