# Matched comparison of MADAME and MicrobiomeAnalyst

1 January 2027. Rules, definitions and steps are in `PROTOCOL.md`; its last section lists what differed from the plan. `scripts/run_all.sh` repeats everything except the server run.

**Short answer.** On the same filtered table (68 throat samples, 85 genera) the two tools gave the same Shannon index, the same PERMANOVA F and R2, and the same two significant genera with Mann-Whitney. They differed in LinDA (3 genera in MicrobiomeAnalyst, 5 in MADAME) and in the t-test on CLR values (0 and 4). Both differences come from how zeros and scaling are handled before the test, and R reproduces both tools. Neither is an error of calculation. With the settings that each tool proposes, the results differ more, because the filters differ.

**How to read it.** The main R reference uses the settings of MADAME, so the agreement of MADAME with R checks its code and is not an advantage. There is no overall score.

MADAME was run through the functions in `app/src/lib` that its pages call, not through the browser. Version: `results/madame/version.txt`. R 4.6.2, vegan 2.7.8, MicrobiomeStat 1.4. MicrobiomeAnalyst 3.0 was used on its website on 1 January 2027.

## Tables

| Table | Samples | Groups | Taxa | Zero cells | Reads per sample | Uploaded |
|---|---|---|---|---|---|---|
| Smokers, unfiltered (primary) | 73 | 36 nonsmokers, 37 smokers | 460 OTUs | 80.5% | 78 to 5,753 | yes |
| Smokers, common filters | 68 | 34, 34 | 85 genera | 50.3% | 1,050 to 5,652 | yes, twice |
| Twins, unfiltered (secondary) | 254 | 61 lean, 193 obese | 129 genera | 78.2% | 53 to 10,585 | no |
| Twins, common filters | 223 | 55, 168 | 56 genera | 51.9% | 977 to 10,583 | no |
| Probe (diagnostics only) | 42 | 5, 37 | 430 OTUs | 80.0% | 282 to 4,001 | no |

Reads are counted after the filters. "Genera" includes groups of OTUs without a genus name.

## Common arm: both tools receive the same filtered table (smokers)

| | MADAME | R, settings of MADAME | MicrobiomeAnalyst |
|---|---|---|---|
| Samples kept | 68 | 68 | 68 |
| Taxa tested | 85 | 85 | 85 |
| PERMANOVA F; R2; P | 2.803; 0.0407; 0.009 | 2.803; 0.0407; 0.013 | 2.803; 0.0407; 0.011 |
| Shannon, Mann-Whitney P | 0.267 | 0.267 | 0.269 |
| Significant, Mann-Whitney | 2 | 2 | 2, the same |
| Significant, LinDA | 5 | 5 | 3, all among the 5 |
| Significant, t-test on CLR | 4 | 4 | 0 |

- Shannon is the same in all 68 samples (within the rounding of the printed values, 5e-6).
- Mann-Whitney: *Neisseria* and *Veillonella* in both tools. 80 of 85 P values are equal; the largest difference is 0.0014.
- LinDA: *Neisseria*, *Clostridium* and *Blautia* in both. *Abiotrophia* (adjusted P 0.062 in MicrobiomeAnalyst) and *Fusobacterium* only in MADAME and R. The direction is the same in 72 of 85 genera.
- t-test on CLR: *Neisseria*, *Clostridium*, *Blautia* and *Abiotrophia* only in MADAME and R. The lowest adjusted P in MicrobiomeAnalyst is 0.064.
- P of PERMANOVA differs because permutations are random.

### Where the differences come from

We looked for these settings after we had seen the results. R with each setting then gives the printed P values of MicrobiomeAnalyst within about 5e-6 for all 85 genera (`scripts/explain.R`, `results/explained_differences.tsv`).

| Test | MADAME | MicrobiomeAnalyst |
|---|---|---|
| Mann-Whitney | normal approximation for all genera | exact test for genera without tied values, the approximation for the others; also exact for Shannon |
| t-test on CLR | 0.5 added to every count; Welch | zeros stay 0 and are not transformed; for the other counts the sum of logarithms is divided by the number of all genera; Welch |
| LinDA | read counts | proportions multiplied by 1,000,000, zeros imputed |

With its CLR, a genus that is absent (0) can rank above a genus with one read (-1.3 in one sample). LinDA is described for read counts, and its treatment of zeros uses the depth of each sample, which is lost after scaling. We did not test which setting is closer to the truth in these data, because the truth is not known. Both tools are right for the settings they use, but the settings matter for the list of genera.

MADAME also differs from R with other common settings:

| Variant of R (smokers; twins) | Significant, MADAME | Significant, variant | In both | Largest difference in P |
|---|---|---|---|---|
| Mann-Whitney, exact (default of R 4.6.2 for groups below 50) | 2; 16 | 3; 17 | 2; 16 | 0.15; 0.03 |
| t-test on CLR, equal variances | 4; 20 | 6; 19 | 4; 18 | 0.001; 0.07 |
| LinDA without winsorising | 5; 23 | 5; 24 | 5; 23 | 0.21; 0.12 |

## Arms in which each tool filters (smokers)

| | MADAME | MicrobiomeAnalyst |
|---|---|---|
| **Closest settings** | | |
| Samples; taxa | 68; 85 | 68 (5 removed by hand); 59 |
| Significant, Mann-Whitney | 2 | 2, the same |
| Significant, LinDA | 5 | 1, *Neisseria* |
| Significant, t-test on CLR | 4 | refused by the server at the genus level |
| PERMANOVA F; R2; P | 2.803; 0.0407; 0.009 | 2.786; 0.0405; 0.013 |
| Shannon, P | 0.267 | 0.229 |
| **Proposed settings** | | |
| Samples; taxa | 68; 85 | 73; 22 |
| Significant, Mann-Whitney | 2 | 5, among them the same 2 |
| Significant, LinDA | 5 | 3, 2 of them in both |
| Significant, t-test | 4 (CLR) | 4 (proportions), 1 of them in both |
| PERMANOVA F; R2; P | 2.803; 0.0407; 0.009 | 3.079; 0.0416; 0.013 |
| Shannon, P | 0.267 | 0.224 |

The common rules are nearly the proposed settings of MADAME, which helps MADAME in the `closest` arm. MicrobiomeAnalyst filters OTUs before it sums them to genera (222 of 460 OTUs stay in `closest`, 58 in `default`), MADAME afterwards. MicrobiomeAnalyst proposes no limit for reads per sample, so a sample with 78 reads stays. All tools agree on the main points: *Neisseria* is lower in smokers, the communities differ a little (R2 about 0.04), and Shannon does not differ.

The small number of significant genera is a limit: an overlap of two to five genera is a weak test. The P values of all 85 genera say more.

## Secondary data: twins, MADAME and R only

Numbers only, since the samples are not independent. MADAME and R: 223 samples, 56 genera; 16, 20 and 23 significant (Mann-Whitney, CLR, LinDA) in both; F 2.575, R2 0.0115; Shannon P 0.300. MicrobiomeAnalyst: not run.

## Checks of MADAME against R

| | Smokers | Twins |
|---|---|---|
| Same direction | 84/84 (Mann-Whitney), 85/85 (CLR), 85/85 (LinDA) | 56/56 in all three |
| Significant in only one | 0 | 0 |
| Largest difference in P | 2e-15, 6e-14, 4e-9 | 2e-15, 5e-14, 2e-8 |
| Largest difference in Shannon | 5e-15 | 4e-16 |

An independent check in plain Python rebuilt both common tables from the public examples and found the same samples, taxa and totals (142,147 and 481,719 reads), the same P values of Mann-Whitney and CLR (within 1e-12) and the same F, R2 and P of Shannon. One genus of the smokers has no direction in Mann-Whitney.

## Diagnostics

The list is ours and favours MADAME. Read it together with the next table. "Not found" means that we did not see it on the pages we used.

| # | Item | MADAME | MicrobiomeAnalyst |
|---|---|---|---|
| 1 | Read depth by group | shown unasked; warning in the twins (1.47-fold), none in the smokers (1.14-fold) | not found; the check page shows the lowest, mean and highest number of reads and a plot by sample |
| 2a | Confounded field | shown unasked (probe) | not run |
| 2b | Uneven field | shown unasked (probe) | not run |
| 3 | Repeated subjects | shown unasked (twins), only if the metadata hold a subject field | not run |
| 4 | Sparsity | on request; the warning above 80% was not triggered | not found |
| 5 | Small groups | shown unasked (probe) | not run; the check page asks for three samples in each group |
| 6 | Removed samples by name | shown unasked: 5 samples with reads and reason | not triggered: no filter for samples with few reads; they can be removed by hand |

What only MicrobiomeAnalyst has (from its publications and pages, not tested here): raw reads to tables with DADA2, functions from 16S data, edgeR, DESeq2, metagenomeSeq and ANCOM-BC2 in the normal workflow, models for counts in MaAsLin2, LEfSe with more than two classes, SECOM networks, MOFA, metabolite models, larger libraries of taxon sets, comparison with public 16S data, no dependence on the memory of the user's computer, and many years of use by others.

Limits of MADAME that we saw:

- With its proposed settings MADAME does **not** warn about depth in the twins if the subject field is given (1.48-fold, P 0.0103). It warns above 1.5-fold, or from 1.1-fold if P is below 0.01.
- In the smokers 9 of 34 smokers and 16 of 34 nonsmokers are women (chi-squared P 0.08). MADAME does not mention it.

## Reproducibility

| # | Item | MADAME | MicrobiomeAnalyst |
|---|---|---|---|
| R1 | Two runs identical | yes, all files byte by byte | yes; three of four files byte by byte, LinDA within the fifth digit in 4 genera |
| R2 | Settings recorded | yes (`parameters.json`, session file) | yes (R command history) |
| R3 | Script exported | yes, R and Python for selected methods | yes, R for every step; needs its package MicrobiomeAnalystR |
| R4 | Session opened again, same results | yes, six of six cases | not found for guests |
| R5 | Exported R script gives the same numbers | yes, apart from random draws | not run, the package is not installed here |

The exported R script of MADAME (`results/madame/export_check.tsv`) ran after the two Maaslin2 commands were left out, because that package is not installed here. ALDEx2 and the P of PERMANOVA differ by random draws. The Python script was not run.
