# Validation of MADAME's taxon-set enrichment against TaxSEA

Generated 2026-11-30. Reproduce: `node build/enrich_run.mjs && Rscript enrichment/taxsea_compare.R` (see `enrichment/`).

- Reference: TaxSEA 1.4.0 (Pham et al., Brief Bioinform 2025, doi:10.1093/bib/bbaf173), with the `custom_db` interface so both tools test identical sets.
- Input: MADAME's built-in simulated IBD example (61 genera), ranked by the consensus log2 fold change (IBD vs control).
- Sets: 254 testable sets (BugSigDB v1.4.0 condition-level sets for *Homo sapiens*, taxa reported in ≥ 2 signatures; plus Madin et al. 2020 genus traits), min set size 5.
- Method (both tools): two-sided two-sample Kolmogorov–Smirnov test of the set members' log2FC against the ranking restricted to annotated taxa (taxa in ≥ 1 testable set of that library); exact p with ties (R ≥ 4.3 algorithm) when m·n < 10,000; Benjamini–Hochberg within each library.

| Quantity | Max absolute difference, MADAME vs TaxSEA |
|---|---|
| KS statistic D | 1.0e-15 |
| p-value | 1.0e-15 |
| FDR | 1.0e-15 |

The exact KS implementation was also checked directly against R's `ks.test` on 7 cases with and without ties (identical D and p).
