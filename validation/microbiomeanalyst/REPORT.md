# Matched comparison of MADAME and MicrobiomeAnalyst: local half

1 January 2027. Rules, definitions and the steps for the server are in `PROTOCOL.md`. Run everything here with `scripts/run_all.sh`.

**MicrobiomeAnalyst was not run.** It needs an upload to its server, and the authors have not decided on that. Its columns say "not run yet". No value was estimated. This report therefore compares MADAME with R only and says nothing yet about MicrobiomeAnalyst.

**The agreement of MADAME with R is a check of its code, not an advantage over another tool.** The R reference was run with the settings of MADAME. With the other common settings of R, MADAME differs as well (see "MADAME and other settings of R").

MADAME was run through the functions in `app/src/lib` that its pages call, not through the browser. Version: commit 8532f41, no changed file in `app/src/lib` (`results/madame/version.txt`). Reference: R 4.6.2, vegan 2.7.8, MicrobiomeStat 1.4.

## Tables

| Table | Samples | Groups | Taxa | Zero cells | Reads per sample |
|---|---|---|---|---|---|
| Smokers, unfiltered (primary) | 73 | 36 nonsmokers, 37 smokers | 460 OTUs | 80.5% | 78 to 5,753 |
| Smokers, common filters | 68 | 34, 34 | 85 genera | 50.3% | 1,050 to 5,652 |
| Twins, unfiltered (secondary) | 254 | 61 lean, 193 obese | 129 genera | 78.2% | 53 to 10,585 |
| Twins, common filters | 223 | 55, 168 | 56 genera | 51.9% | 977 to 10,583 |
| Probe (diagnostics only) | 42 | 5, 37 | 430 OTUs | 80.0% | 282 to 4,001 |

Reads are counted after the filters. "Genera" includes groups of OTUs without a genus name.

## Common arm: both tools receive the same filtered table

| | MADAME | R | MicrobiomeAnalyst |
|---|---|---|---|
| **Smokers** | | | |
| Samples kept | 68 | 68 | not run yet |
| Taxa tested | 85 | 85 | not run yet |
| Significant, Mann-Whitney | 2 | 2 | not run yet |
| Significant, t-test on CLR | 4 | 4 | not run yet |
| Significant, LinDA | 5 | 5 | not run yet |
| PERMANOVA F; R2; P | 2.803; 0.0407; 0.009 | 2.803; 0.0407; 0.013 | not run yet |
| Shannon, Mann-Whitney P | 0.267 | 0.267 | not run yet |
| **Twins** (numbers only, samples are not independent) | | | |
| Samples kept | 223 | 223 | not run yet |
| Taxa tested | 56 | 56 | not run yet |
| Significant, Mann-Whitney | 16 | 16 | not run yet |
| Significant, t-test on CLR | 20 | 20 | not run yet |
| Significant, LinDA | 23 | 23 | not run yet |
| PERMANOVA F; R2; P | 2.575; 0.0115; 0.021 | 2.575; 0.0115; 0.023 | not run yet |
| Shannon, Mann-Whitney P | 0.300 | 0.300 | not run yet |

Agreement (`results/agreement.tsv`, `results/shannon_agreement.tsv`):

| | MADAME and R | MicrobiomeAnalyst and R | MicrobiomeAnalyst and MADAME |
|---|---|---|---|
| Same direction, smokers | 84/84 (Mann-Whitney), 85/85 (CLR), 85/85 (LinDA) | not run yet | not run yet |
| Same direction, twins | 56/56 in all three | not run yet | not run yet |
| Significant in only one tool | 0 in all six comparisons | not run yet | not run yet |
| Largest difference in P, smokers | 4e-14, 7e-13, 4e-9 | not run yet | not run yet |
| Largest difference in P, twins | 4e-14, 7e-13, 2e-8 | not run yet | not run yet |
| Largest difference in Shannon | 5e-15 | not run yet | not run yet |

An independent check in plain Python (no packages) rebuilt both common tables from the public examples and found the same samples, taxa and totals (142,147 and 481,719 reads). It also gave the same P values for the Mann-Whitney and CLR t-tests (within 1e-12), the same F, R2 and P of Shannon. LinDA was checked with its R package only.

One genus of the smokers has no direction in the Mann-Whitney test. The P values of PERMANOVA differ because the permutations are random; with 99,999 permutations R gives 0.014 and 0.023.

Significant in the smokers: *Neisseria* (fewer reads in smokers) with all three tests; *Clostridium*, *Blautia* and *Abiotrophia* (more) with the CLR t-test and LinDA; *Fusobacterium* (fewer) with LinDA only; *Veillonella* (more) with Mann-Whitney only. The agreement rule of MADAME, which also uses its version of ALDEx2, calls *Neisseria*, *Clostridium*, *Blautia* and *Abiotrophia*. ALDEx2 alone finds none. In the twins the rule calls 16 genera.

The small number of significant taxa in the primary data is a limit: an overlap of two to five taxa is a weak test. Direction and P over all 85 taxa say more.

### MADAME and other settings of R

Each variant is a valid form of the same test (`results/summary.tsv`, `results/agreement.tsv`; common arm, smokers; twins):

| Variant of R | Significant, MADAME | Significant, variant | In both | Largest difference in P |
|---|---|---|---|---|
| Mann-Whitney, exact (default of R 4.6.2 for groups below 50) | 2; 16 | 3; 17 | 2; 16 | 0.15; 0.03 |
| t-test on CLR, equal variances | 4; 20 | 6; 19 | 4; 18 | 0.001; 0.07 |
| LinDA without winsorising | 5; 23 | 5; 24 | 5; 23 | 0.21; 0.12 |

Directions are the same in all. If MicrobiomeAnalyst uses such a setting, differences of this size are expected and are not errors. PERMANOVA on counts instead of proportions gives F 2.401 and 4.217.

## Arms in which each tool filters

| | MADAME | R, same rules | MicrobiomeAnalyst |
|---|---|---|---|
| Closest settings, smokers | 68 samples, 85 genera; same results as the common arm | the same | not run yet |
| Closest settings, twins | 223 samples, 56 genera; same results as the common arm | the same | not run yet |
| Proposed settings, smokers | 1,000 reads, 10%: same as the common arm | | not run yet |
| Proposed settings, twins | 900 reads, 10%: 231 samples, 56 genera; significant 18, 19 and 22 | | not run yet |

The common rules are nearly the default settings of MADAME. That is an advantage for MADAME in the `closest` arm. The rules were written again in R and gave the same table, so the common table does not depend on MADAME's code.

## Diagnostics

| # | Item | MADAME | MicrobiomeAnalyst |
|---|---|---|---|
| 1 | Read depth by group | shown unasked: always one line beside the results. Warning in the twins (1.47-fold, common and closest arms). No warning in the smokers (1.14-fold) | not run yet |
| 2a | Confounded field | shown unasked (probe, `run`) | not run yet |
| 2b | Uneven field | shown unasked (probe, `centre`) | not run yet |
| 3 | Repeated subjects | shown unasked (twins: 223 samples from 133 subjects), only if the metadata hold a subject field | not run yet |
| 4 | Sparsity | on request: percentage of zeros in the list of checks. The warning above 80% was **not triggered** and so not tested | not run yet |
| 5 | Small groups | shown unasked (probe) | not run yet |
| 6 | Removed samples by name | shown unasked: all 5 samples with reads and reason | not run yet |

The messages come from the functions; where a page shows them was read in the code, not in the browser. The result page names the number of points, and the text of most points opens with one click. The page "Check data" shows them in full.

Limits that we saw:

- With its proposed settings MADAME does **not** warn about depth in the twins if the subject field is given: 1.48-fold, P 0.0103. It warns above 1.5-fold, or from 1.1-fold if P is below 0.01. With the subject field the test uses one mean for each person. The public example has no subject field. There P is 0.005 and the warning appears (`results/madame/values.tsv`).
- In the smokers 9 of 34 smokers and 16 of 34 nonsmokers are women (chi-squared P 0.08). MADAME does not mention it, because its limit is P below 0.01.
- The list of items is ours and favours MADAME. Print the functions that only MicrobiomeAnalyst has (`PROTOCOL.md`) next to it.

## Reproducibility

| # | Item | MADAME | MicrobiomeAnalyst |
|---|---|---|---|
| R1 | Two runs identical | yes, all 15 result files and all exports byte by byte | not run yet |
| R2 | Settings recorded | yes (`parameters.json`, session file) | not run yet |
| R3 | Script exported | yes, R and Python for selected methods | not run yet |
| R4 | Session opened again, same results | yes, six of six cases | not run yet |
| R5 | Exported R script gives the same numbers | yes, apart from random draws, see below | not run yet |

The exported R script (`results/madame/export_check.tsv`):

- It ran after the two Maaslin2 commands were left out, because that package is not installed here.
- Shannon, F, R2 and LinDA were the same (largest difference in P 2e-8). ALDEx2 and the P of PERMANOVA differ by random draws.
- The Mann-Whitney P values are the same (largest difference 4e-14), and so are the significant genera. In the first run they were not: the script called `wilcox.test` without `exact = FALSE`, and R 4.6.2 then used the exact test in the smokers, with P up to 0.15 apart and 3 instead of 2 significant genera. The script now asks for the normal approximation, as MADAME uses it, and the check was repeated.
- The Python script was not run.

A server that calls `wilcox.test` without options could differ from MADAME in the same way. The R tables therefore also hold the exact test.

## If MicrobiomeAnalyst is run

Follow "Server run" in `PROTOCOL.md`, put the files into `results/microbiomeanalyst/` and run `python3 scripts/compare.py`. It fills the same tables. The reader was tested twice with invented files in a temporary folder, which were not kept. The second test led to two corrections (`PROTOCOL.md`, last section). Names of columns in the real downloads are not known yet; the script stops with a message if it finds no column of P values.
