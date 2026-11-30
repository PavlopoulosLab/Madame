# SparCC networks: validation

`app/src/lib/methods/sparcc.ts` ports SparCC (Friedman & Alm 2012) from `SpiecEasi::sparcc`, function by function:

- `sparccinner`: basis variances from the variation matrix.
- `exclude_pairs`: iterative exclusion of the most strongly correlated pair (|r| > 0.1), taking the first two cells in column-major order, as R does.
- `basis_var` and `C_from_V`.
- Median over 20 Dirichlet(counts + 1) draws.

## Data

`SpiecEasi::amgut1.filt` (American Gut): 289 samples × 127 OTUs.

## Results

```
sparccinner (fixed fractions) vs SpiecEasi: max |diff| 1.04e-14, median 9.71e-16, 99th pct 5.29e-15
full SparCC (20 Dirichlet draws) in 723 ms
  SpiecEasi seed 1 vs seed 2 (Monte Carlo noise): max |diff| 0.0539, median 0.0081, 99th pct 0.0335, r = 0.99563
  MADAME vs SpiecEasi seed 1:                     max |diff| 0.0601, median 0.0082, 99th pct 0.0333, r = 0.99560
  MADAME vs SpiecEasi seed 2:                     max |diff| 0.0488, median 0.0081, 99th pct 0.0338, r = 0.99561
  edges |r|>=0.3: SpiecEasi 216/214, MADAME 219; Jaccard R1-R2 0.955, MADAME-R1 0.951, MADAME-R2 0.942
```

- **Deterministic core.** Run on the same fixed fractions, `sparccInner` and SpiecEasi's `sparccinner` agree to 1e-14.
- **Full SparCC.** The Dirichlet draws are random, so the full estimate is only identical up to Monte Carlo noise. MADAME differs from SpiecEasi exactly as much as two SpiecEasi runs with different seeds differ from each other: same median and 99th-percentile differences, same correlation between matrices (0.9956), and the same edge-set overlap at |r| ≥ 0.3.

## Significance

SpiecEasi offers bootstrap p-values (`sparccboot`). MADAME instead uses the original SparCC pseudo-p-values: each taxon is shuffled independently across samples and SparCC is re-run (100 shuffles, 5 draws each). Under this null every pair is exchangeable, so the null |r| values of all pairs and shuffles are pooled. That gives p-values fine enough for a Benjamini–Hochberg FDR over thousands of pairs. With 100 shuffles and no pooling, p could not go below 1/101, and no edge could ever pass FDR control.

## Differential networks

`differentialAssociations` (`network.ts`) compares two groups' networks:

- Pairs: Fisher z test of equal correlation (exact for Pearson; approximate for Spearman, SparCC and ρ), BH-adjusted, each pair classed as gained, lost, sign flip, stronger or weaker.
- Whole network: edge-set Jaccard and the adjusted Rand index of the two module partitions.

These are standard formulas; they are covered by the self-test, not by an R comparison.

## Reproduce

```
Rscript reference.R
npx --prefix ../../app esbuild compare.ts --bundle --platform=node --format=esm --outfile=../build/net_compare.mjs && node ../build/net_compare.mjs
```
