# Shared and study-specific taxa: independent check

What the card *Shared and study-specific taxa* and the card *How does the pooled result change?* of the page *Meta-analysis* say about the five colorectal cancer cohorts, recomputed in R from the published table. One command, about 5 seconds, run from `validation/`:

```
Rscript cross_study/check.R
```

It needs `app/node_modules` and the R packages in `Rlib` (`jsonlite`, `modeest`, `metafor`). `run.ts` calls the app's code without a browser. `check.R` reads nothing of the app but these results, recomputes each of them, writes the tables of this folder, and ends with an error when a value is not equal.

**Data.** `crc_multistudy`, read from its source by `app/scripts/fetch_examples.mjs`: 551 stool metagenomes (260 controls, 291 CRC), MetaPhlAn2 proportions. The source had already removed species found in fewer than 10% of all samples. The tables here hold counts per cohort and group, never values of a single sample.

**Recomputed with.** Counting in base R; `t.test`, `wilcox.test(exact = FALSE)` and `p.adjust` for the comparison within each study; `modeest::mlv(method = "meanshift")` for the LinDA correction; `metafor::rma(method = "REML")` with `test = "z"` and `test = "knha"`.

## Definitions

- Genera are named rows at genus level: 80. Ten unclassified groups are left out, because they can hold different genera in each cohort.
- *Detected*: a proportion above zero in at least one sample of the cohort. *Prevalent*: in at least 10% of the samples of that cohort. Each cohort has its own denominator; nothing is pooled.
- *Different within a study*: filter at 10% of the samples of the cohort, proportions of the remaining taxa, Welch's test on CLR values and Wilcoxon's test, Benjamini-Hochberg within the cohort over all rows that remain, the unclassified groups included; both tests must have FDR < 0.05 and point in the same direction. These are the methods and the rule of the page *Differential abundance* for proportions.
- *Pooled*: LinDA-corrected difference of mean CLR per cohort, random effects (REML), genera in at least 10% of the samples of at least two cohorts.

## Result

Every count, combination, genus and word is identical; pooled effects and standard errors agree within 1e-7. The largest difference in a P value or FDR is 5e-8. It comes from the search for the mode in the LinDA correction: with the same effects and standard errors, `rma` gives the same P values within 1e-11.

| Genera that are | in all five | in all but HanniganGD_2017 | combinations that occur |
|---|---|---|---|
| detected | 67 | 12 | 3 (one genus is missing in YuJ_2015 only) |
| in at least 10% of the samples | 37 | 27 | 11 |

Every genus is detected in at least four cohorts, and every one reaches 10% in at least two. That says little about biology: the table was filtered over all cohorts together before it was published, so a genus of one cohort only could hardly enter it.

*Fusobacterium*, samples in which it is found:

| | FengQ_2015 | HanniganGD_2017 | VogtmannE_2016 | YuJ_2015 | ZellerG_2014 | Total |
|---|---|---|---|---|---|---|
| Controls | 1/61 | 0/28 | 3/52 | 5/53 | 3/66 | 12/260 |
| CRC | 21/46 | 0/27 | 18/52 | 37/75 | 35/91 | 111/291 |

| Within each cohort | FengQ_2015 | HanniganGD_2017 | VogtmannE_2016 | YuJ_2015 | ZellerG_2014 |
|---|---|---|---|---|---|
| Different (higher, lower in CRC) | 13 (9, 4) | 0 (0, 0) | 1 (1, 0) | 9 (6, 3) | 10 (6, 4) |
| Removed by the filter before the test | 2 | 41 | 10 | 6 | 3 |

No genus differs in all five. *Fusobacterium* differs in four of them, always higher in CRC; in HanniganGD_2017 it has no reads, so it was not tested there. This is not evidence against it.

| Pooled, 80 genera | FDR < 0.05 |
|---|---|
| z-test | 12 |
| Hartung-Knapp | 0 (smallest FDR 0.074) |

The estimates are the same with both tests; only the doubt about them differs. Without one of the cohorts, z-test:

| Left out | found with and without | only with all five | only without it | no longer pooled |
|---|---|---|---|---|
| FengQ_2015 | 7 | 5 | 3 | 5 |
| HanniganGD_2017 | 11 | 1 | 1 | 0 |
| VogtmannE_2016 | 9 | 3 | 3 | 1 |
| YuJ_2015 | 9 | 3 | 1 | 1 |
| ZellerG_2014 | 7 | 5 | 0 | 3 |

## Files

- `combinations.tsv`: every combination of cohorts that occurs, for each of the five definitions, with its genera.
- `prevalence.tsv`: samples with each genus per cohort and group, and the result within the cohort.
- `pooled.tsv`: pooled effect, I², P and FDR with both tests. `leave_one_out.tsv`: the table above.

## Not covered

The four methods for read counts within a study (they have their own checks, `REPORT.md`), studies loaded from different files and the matching of their names (`meta/REPORT.md`, `app/src/test/bugs_cross_study.ts`), and levels other than genus.
