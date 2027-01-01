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

## Libraries

MADAME holds no copy of BugSigDB and of the traits. The browser reads the two files below and builds the libraries itself. Checked on 1 January 2027 with `python3 enrichment/build_libraries.py` and `libraries_check.ts`: the result is identical to that of the Python script and to the libraries that MADAME shipped before, in every signature, taxon, condition, site and host and in their order (11,918 signatures, 937 conditions, 2,159 genera and 5,135 species; 10 trait sets with 7,558 genera). The comparison with TaxSEA was repeated with them: the same values.

| File | Version | SHA-256 |
|---|---|---|
| full_dump.csv (waldronlab/BugSigDBExports) | tag v1.4.0 | 2e92ba5fedef8629b122b1388070f212e9f9be6402f71425343407daf9d9d6fa |
| condensed_species.csv (jmadin/bacteria_archaea_traits) | commit 96fb61689de98e877f11f42f6a270b64d1973463 | f55cd6243762d1e802b310418f254fa2931e71a4ce6c7559df5c78ae674376c8 |

Reproduce from `validation/`: put the two files in `../enrichment/raw/` (the second as `madin_condensed_species.csv`), run the Python script, then bundle `enrichment/libraries_check.ts` with esbuild into `build/` and start it with node.
