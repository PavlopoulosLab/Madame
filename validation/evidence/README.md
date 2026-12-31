# Independent check of the evidence matrix

Every number of the card "How robust is each finding?" (page *robustness*, `evidence()` in `app/src/lib/methods/evidence.ts`), recomputed in R from the example files. One command, about 15 seconds, run from `validation/`:

```
Rscript evidence/check.R
```

It needs `app/node_modules` and the R packages in `Rlib` (`jsonlite`, `metafor`, `modeest`). It bundles and runs `run.ts`, which calls the app's code without a browser and with the choices the page makes at the start, then recomputes everything and writes `comparison.tsv`. It ends with an error when a value is not equal.

## What is compared

| Case | Data | Taxa found |
|---|---|---|
| `zeller` | 141 French samples, genus, covariates Age, BMI, Gender, FOBT, no studies | 7 |
| `five_cohorts` | 551 samples, genus, covariates study, age, gender, BMI, country, studies = `study` | 26 |
| `five_cohorts_knha`, `_swapped`, `_species`; `zeller_species` | the same with the Hartung-Knapp test, with the groups swapped, or by species | 26, 26, 51, 10 |

Both examples hold proportions, so the vote is that of two methods (CLR-t and Wilcoxon), and covariates are tested with the CLR linear model alone. The four methods for read counts are **not** covered here. They have their own checks (`REPORT.md`, `design/REPORT.md`). Studies loaded on the Meta-analysis page are not covered either, only a study field.

| Columns | Recomputed with |
|---|---|
| 1 to 3: calls, votes, direction, averages, every filter setting | `t.test`, `wilcox.test(exact = FALSE)`, `p.adjust(method = "BH")` on tables filtered and transformed in R |
| 4 and 5: effect with and without each covariate, change, result | `lm` on the samples that have a value |
| 6 to 8: effect per study, pooled effect, interval, FDR, one study left out, I² | `modeest::mlv(method = "meanshift")` for the LinDA correction, `metafor::rma(method = "REML")` |

Also compared: which taxa are found, which fields are offered, which cannot be separated from the groups, and the taxa and samples behind each setting. Taxa are matched between studies by lineage, in R and in the app. Unclassified groups are not pooled.

`comparison.tsv` holds every value of the first two cases, and of the others only what is not equal. `difference` is absolute. `same` is `yes` (within 1e-7, for I² within 1e-5 percentage points), `normal tail` (see below) or `no`.

## Result

10,107 values: 9,971 equal, 136 with the `normal tail` difference, none wrong. All calls, counts, words and named fields are identical.

| Value | Largest difference |
|---|---|
| CLR-t effect, P, FDR; effects with and without covariates and their change | 3e-14 |
| Effect per study, pooled effect, pooled FDR | 1.3e-8 |
| 95% interval | 8e-8 |
| I² | 7e-7 percentage points |
| Wilcoxon P | 1.4e-7 |
| Wilcoxon FDR | 3.4e-6 |

- **Normal tail.** `normCdf` in `app/src/lib/stats/stats.ts` uses the Abramowitz and Stegun formula 7.1.26, with an error up to 1.5e-7. The BH correction multiplies it by up to the number of taxa. No call changes: the FDR nearest to 0.05 in the first two cases is 4.6e-4 away from it. Very small values are only approximate, and below about 1e-16 they become 0: in the five cohorts the Wilcoxon FDR of Parvimonas is 2.8e-15 in R, but 0 in the app, shown as "< 1e-16".
- **Interval.** The app uses 1.959964 for the normal quantile. The differences of the pooled values come from where the iterations stop.

The check was itself tested: five values of the app's result were changed by hand (an FDR by 1e-4, a change by 1e-5, a filter result, a left-out study, a missing pooled row), and all five were reported.
