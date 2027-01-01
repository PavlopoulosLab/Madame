# Worked example: the robustness row of Fusobacterium

Data: the public example *Colorectal cancer, 5 cohorts* (`crc_multistudy`, read from its source by `app/scripts/fetch_examples.mjs`; 551 metagenomes, 291 CRC, 260 controls), opened with the default settings (genus, prevalence at least 10%, FDR 0.05, CRC vs control, studies = `study`, z-test). `sh evidence/fusobacterium_example.sh` calls `evidence()` as the page does and writes `fusobacterium_example.tsv`. It also writes the numbers behind the marks: how often the genus is detected under each filter and in each cohort, and the pooled effect with one cohort left out. The script stops if these differ from the result of `evidence()`.

## The reviewer's numbers

| Evidence | Reviewer | Here | Remark |
|---|---|---|---|
| Direction across evaluable cohorts | 4/4 agree | 4/4, higher in CRC | The fifth cohort, Hannigan, is not evaluated: the genus is detected in 0 of its 55 samples |
| Heterogeneity | I² = 0% | I² = 0% | Imprecise with four cohorts: 95% interval 0 to 91% (Q-profile), so heterogeneity is not excluded |
| One cohort left out | 4/4 at nominal significance | 4/4 | P < 1e-18 (z-test); 0.0009 to 0.012 (Hartung-Knapp). Not corrected for the 80 genera |
| Filter settings | 3/5 retained | 3/5 | The default setting is one of the three. A sixth setting, prevalence at least 5%, gives the same table as the default and is not counted |
| Other settings | removed before the test | 2 of 2 removed, none tested and lost | See below |

All five agree. What the list does not say: the pooled FDR is 1.7e-28 in the z-test, but 0.074 in the Hartung-Knapp test, which is not below 0.05. "Retained" in the third row means the same direction with unadjusted P < 0.05.

## Why two filters remove it

| Counts as present | Minimum prevalence | Genus present in | Controls | CRC | Taxa tested | Result |
|---|---|---|---|---|---|---|
| any trace (default) | 10% | 123 of 551 (22.3%) | 4.6% | 38.1% | 90 | found |
| any trace | 20% | 22.3% | 4.6% | 38.1% | 76 | found |
| any trace | 30% | 22.3% | 4.6% | 38.1% | 67 | removed |
| share above 0.01% | 10% | 74 of 551 (13.4%) | 0.8% | 24.7% | 74 | found |
| share above 0.1% | 10% | 24 of 551 (4.4%) | 0.4% | 7.9% | 51 | removed |

The filter counts all samples together, so a taxon that is rare in the controls can fall below the minimum although it is common in the cases.

## Limits

- The published table holds only species found in at least 10% of the samples, so the settings 5% and 10% cannot differ. *F. nucleatum* is its only species of the genus.
- Age, gender and BMI are recorded in three cohorts only (Feng, Vogtmann, Zeller), so these models use 368 or 361 samples.
- The filters of the page do not act on the pooled effect: each cohort is analysed without them, and needs the genus in at least 10% of its own samples.
- The genus is rare in the controls: 1 of 61 (Feng), 3 of 52 (Vogtmann), 5 of 53 (Yu) and 3 of 66 (Zeller). Most values are zeros, so the size of the effect depends on the small share that is added before the logarithm: the pooled effect is 3.65 with half the smallest share (the app), 4.51 with a tenth of it and 2.90 with twice it. Direction, I² of 0% and P < 0.05 in both tests are the same in all of these. The size should not be read as a measured fold change.
- The cohorts are parts of the same table, so columns 6 to 8 are not independent of columns 1 to 5.

## Checks

The pooled effect, its intervals and P, with all cohorts and with each left out, were recomputed from the effects and standard errors of the table with `metafor::rma` (both tests): equal within 1e-6, and the very small P within 0.03% of their value. The counts of samples were recomputed from the example file in Python. The rest of the row was checked before by `check.R` (`comparison.tsv`).

A second check, written without `check.R`, read the example file in Python and used base R, `modeest` and `metafor`. It gave the same counts, taxa tested, effects, FDR, intervals, left-out results and interval of I². For this genus `wilcox.test(CRC, control)` in R 4.6.2 returns P = 0, but 7.34e-22, the value of the app, when the groups are swapped or the normal approximation is calculated directly.
