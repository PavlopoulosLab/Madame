# Matched comparison of MADAME and MicrobiomeAnalyst: protocol

1 January 2027. Written before any analysis of this comparison was run, and before any data were sent to MicrobiomeAnalyst.

**What "fixed in advance" means here.** For MADAME and R it is weak: one author wrote the protocol on the same day, shortly before the first results, no copy of the first version was kept, and nobody outside recorded the time. For MicrobiomeAnalyst it is real as long as this file does not change after the first upload. Commit this folder before the upload. Every change of a rule is listed at the end.

**What we knew when we wrote it.** `validation/tool_benchmark` already analysed the same two public data sets without filtering and without a taxonomy: the smokers gave few or no significant OTUs, and the twins gave about 15 to 24 genera with LinDA, depending on its settings. We also knew the read depths, and that sample names of the twins hold a subject number. We had not seen results at the genus level with the filters below.

**State of the MicrobiomeAnalyst half.** It needs an upload to its server. The authors have not decided on that yet. Nothing was uploaded. Every MicrobiomeAnalyst result stays "not run yet" until its files are in `results/microbiomeanalyst/`.

Two kinds of statements about MicrobiomeAnalyst appear below. Its list of functions comes from our notes of 30 November and 31 December 2026 (`paper/tool_comparison_sources.md`, `paper/tool_comparison_2026-12-31.md`). The rule for names (English letters, numbers, underscores) was given to us with the task and has no source in the notes; the files follow it, and the first upload will show whether it is enough. Names of buttons, default values and the order of its steps marked with (?) are what we expect, and were **not** checked. The person who runs the server part writes down what the page shows.

## Question

Same public data, same filters, same design: do the two tools keep the same samples, test the same taxa, find the same directions and the same significant taxa? Which problems of the data does each tool show? Can the analysis be repeated?

R is the reference for both tools. **The settings of the main R reference are those of MADAME** (Mann-Whitney with the normal approximation, Welch's t-test, 0.5 added to zeros, winsorised LinDA). So MADAME must agree with it if its code is right, while MicrobiomeAnalyst may use another valid setting. R therefore also runs each test with the other common setting, and both tools are compared with both. A difference from the main reference alone is a difference of settings, not an error. It may be called an error only if R with the settings of that tool does not give its values.

## Data

| | Primary: smokers | Secondary: twins |
|---|---|---|
| Source | Charlson et al. 2010, throat 16S, study `smokers` of MADAME | Turnbaugh et al. 2009, gut 16S, study `twins` of MADAME |
| Samples | 73 people, one sample each: 36 nonsmokers, 37 smokers | 254 samples: 61 lean, 193 obese (24 overweight left out) |
| Values | read counts, 460 OTUs with taxonomy | read counts, 129 genera |
| Metadata given to the tools | `smoker`, `sex`, `age` | `phenotype`, `subject` |
| Role | **all conclusions** | only to compare lists of significant taxa |

- The smokers are primary because the samples are independent, the values are counts and the design has two groups of equal size. All tests below are valid for such data. Few taxa are expected to be significant, so an overlap of lists may say little.
- The twins are secondary because they give more significant taxa. Most people gave two samples and the people are related, so the P values are not valid for a conclusion about obesity.
- `subject` is not a field of the public example. We derive it from the sample name (`TS100` and `TS100.2` are subject `TS100`). Both tools receive it.
- **Probe table.** Neither set has small groups or a confounded field. For the diagnostics only, we make one table from the smokers: the first 5 nonsmokers, all smokers, and an invented field `run` that equals the group. No P value from it is compared.

Names hold only English letters, numbers and underscores, as MicrobiomeAnalyst asks. Every other character in a name of a sample, a taxon or a group becomes an underscore, and OTU numbers get the prefix `OTU_`. Both tools receive these same files. The script stops if two names become equal.

MADAME was developed with both data sets. This is an advantage for MADAME, mainly for the import.

## Arms

| Arm | Table | Filters |
|---|---|---|
| `common` | filtered once by `scripts/prepare_inputs.py` | off in both tools |
| `closest` | unfiltered | each tool, with its settings closest to the common rules |
| `default` | unfiltered | each tool, with the settings it proposes |

Common rules, in this order:

1. Samples with fewer than 1,000 reads are removed.
2. Reads are summed by genus (the full lineage down to genus). OTUs without a genus are summed by their lowest known rank.
3. Genera found in fewer than 10% of the remaining samples are removed.
4. No variance filter, no rarefaction.

Rule 2 is how MADAME treats OTUs without a genus. Another tool may put all of them into one group (?) or may filter OTUs before it sums them (?). In the `common` arm this has no effect. In the other two arms it is part of the result.

## Tests

Group B is smokers or obese, group A nonsmokers or lean. Positive means more in B. Alpha is 0.05 after Benjamini-Hochberg correction over the taxa of one table.

| Test | MADAME | R reference | MicrobiomeAnalyst |
|---|---|---|---|
| Mann-Whitney on proportions | "Wilcoxon" | `wilcox.test(exact = FALSE, correct = TRUE)` | single-factor, non-parametric, total sum scaling |
| t-test on CLR | Welch, zeros + 0.5 | Welch; also equal variances | single-factor, parametric, CLR; which t-test and which treatment of zeros: to be noted |
| LinDA | "LinDA" | `MicrobiomeStat::linda`, default; also without winsorising | LinDA without covariates; settings to be noted |
| PERMANOVA | Bray-Curtis on proportions, 999 permutations | `vegan::adonis2` | the same |
| Shannon | natural logarithm, Mann-Whitney | `vegan::diversity`, `wilcox.test` | the same, filtered data |

MADAME also runs ALDEx2 and an agreement rule over four methods. They are reported apart, because we do not know the same function in MicrobiomeAnalyst.

The extra R columns (exact Mann-Whitney, equal variances, LinDA without winsorising) are printed beside the main comparison for both tools, whatever the result. They do not replace it. Treatment of zeros and other settings of MicrobiomeAnalyst are noted during the run; if a further R variant is needed, it is added and logged as a later change.

## Measures

| Measure | Definition |
|---|---|
| Samples kept | samples that enter the group tests |
| Taxa tested | taxa with a P value; also the number in both tools |
| Direction agreement | taxa with the same sign of the effect, divided by the taxa with a sign other than zero in both. Mann-Whitney, MADAME and R: the side with the higher ranks. A table of MicrobiomeAnalyst can hold only a fold change, so it is compared with the fold changes of mean proportions of MADAME and R. If a table of a tool has no effect, the direction is "not given" |
| Significant taxa | adjusted P below 0.05; number in each tool, in both, in only one |
| Largest difference in P | maximum of the absolute differences over the shared taxa, unadjusted P |
| Equal P | every difference is below 1e-6, or no larger than the rounding of the printed value (zeros that are not printed at the end are taken into account) |
| In the `default` arm | each tool uses its own filters and normalisation, so differences in P are printed but say nothing about correctness |
| PERMANOVA | F, R2; P only as a description, since permutations are random |

There is no overall score and no "winner".

## Diagnostics, fixed in advance

Each item gets one of: **shown unasked** (a message or a flag appears without starting a check; if the text needs a click, this is noted), **on request** (the user must open or start a function), **not found** (we looked on the pages of the workflow and in the results; this does not prove absence), or **not triggered**.

| # | Item | Table that should trigger it |
|---|---|---|
| 1 | Read depth by group | twins (to be seen), smokers |
| 2a | Metadata field with no shared value between the groups (confounded) | probe |
| 2b | Metadata field spread unevenly over the groups | smokers (to be seen) |
| 3 | Repeated subjects | twins |
| 4 | Sparsity | smokers, unfiltered OTUs |
| 5 | Small groups | probe |
| 6 | Samples removed by filters are reported by name | smokers, `closest` and `default` |

MADAME was built with these warnings in mind, and the list is ours. It therefore favours MADAME. The list of functions that only MicrobiomeAnalyst has (below) must be printed next to it.

## Reproducibility, fixed in advance

1. Two independent runs give identical result tables.
2. The settings are recorded in an export.
3. A script can be exported.
4. A session file can be saved and opened again with the same results.
5. The exported script, run in R, gives the same numbers. Note every change that was needed to run it.

## What MicrobiomeAnalyst does that MADAME does not

From our notes on its publications, public pages and code (`paper/tool_comparison_sources.md`, `paper/tool_comparison_2026-12-31.md`), not tested here:

- raw amplicon reads to an abundance table (DADA2);
- prediction of functions from 16S data (PICRUSt, Tax4Fun, Tax4Fun2);
- edgeR, DESeq2 and metagenomeSeq; ANCOM-BC2 in the normal workflow (in MADAME only through an optional R backend);
- MaAsLin2 with its models for counts (CPLM, NEGBIN, ZINB);
- LEfSe with more than two classes;
- SECOM networks, MOFA, DIABLO with a cross-validated error, prediction of metabolites with genome-scale models;
- comparison with its collection of public 16S data;
- a PDF report, and an R history of every step together with an R package (the script of MADAME covers the main steps only);
- no dependence on the memory of the user's computer, and many years of use by others.

## Server run, step by step

Only after the authors agree. The files are public data with changed names. The site says that it removes data within 72 hours.

Open https://www.microbiomeanalyst.ca/ and the module for marker-gene data. No login. Write down the date, the version on the page and the R version.

### Once per upload

| Upload | Files in `inputs/` | Needed for |
|---|---|---|
| U1 | `smokers_common_*` | `common`, primary |
| U2 | `smokers_unfiltered_*` | `closest`, then `default`, primary; diagnostics 1, 2b, 4, 6 |
| U3 | `twins_common_*` | `common`, secondary; diagnostics 1, 3 |
| U4 | `twins_unfiltered_*` | `closest`, `default`, secondary |
| U5 | `probe_*` | diagnostics 2a, 5 |
| U6 | `smokers_common_*` again, in a new session | reproducibility 1 |

If fewer uploads are wanted, do U1, U2 and U6.

1. Choose the text format. Upload `*_counts.txt`, `*_metadata.txt` and `*_taxonomy.txt`. Taxonomy labels: "not specific" or the closest choice (?). Submit.
2. Data check page: save it as `<upload>_check.pdf` or a picture. Note samples, features and every message. This is where diagnostics are looked for first.
3. Data filter:
   - `common`: all filters off or at their lowest value. Note the features left. They must be the number in `results/inputs.tsv`. If not, note which were removed and do not call the arm "common".
   - `closest`: minimum count at the lowest value that means "present", prevalence 10%, variance filter 0%. If samples below 1,000 reads cannot be removed here, look for an editor of samples; if they are removed by hand, note it. Names to remove are in `results/inputs_removed_samples.tsv`.
   - `default`: change nothing; note the values (we expect 4 reads in 20% of the samples and 10% by interquartile range (?)).
4. Normalisation **N1**: no rarefaction, total sum scaling, no transformation.
   1. Alpha diversity: filtered data, Shannon, genus (`common`: feature), Mann-Whitney. Save the table of values.
   2. Beta diversity: PCoA, Bray-Curtis, PERMANOVA, the same level. Note F, R2, P and the number of permutations.
   3. Single-factor test: Mann-Whitney, same level, alpha 0.05. Save the **full** table, not only the significant rows. If only these can be saved, note it.
5. Go back to normalisation, **N2**: no rarefaction, no scaling, CLR. Single-factor test: t-test/ANOVA. Save the full table.
6. LinDA with the group as the only factor and the first group as reference. Save the full table. Note zero handling, winsorising and which normalisation it uses.
   In the `default` arm, steps 4 and 5 use the proposed normalisation instead, and only the tests are chosen. The t-test is then not on CLR values unless CLR is proposed: keep the file name `_ttest_clr.csv`, which the script needs, and write the normalisation into `values.tsv` as quantity `normalisation`.
7. Save the R command history and the PDF report. Look for a way to save and open a session.
8. Repeat steps 1 to 6 of U1 in U6 and compare the files.

### Files to save in `results/microbiomeanalyst/`

| File | Content |
|---|---|
| `<arm>_<set>_mannwhitney.csv`, `_ttest_clr.csv`, `_linda.csv` | as downloaded, unchanged; `<arm>` is common, closest or default, `<set>` is smokers or twins |
| `<arm>_<set>_shannon.csv` | sample and Shannon value, as downloaded |
| `run2_smokers_<test>.csv` | the same from U6 |
| `values.tsv` | columns `arm`, `dataset`, `quantity`, `value`; quantities: samples_kept, taxa_tested, permanova_F, permanova_R2, permanova_p, permutations, shannon_p |
| `checklist.tsv` | columns `item`, `answer`, `note` for the diagnostics (1, 2a, 2b, 3, 4, 5, 6) and the reproducibility items (R1 to R5) |
| `history_<upload>.R`, `report_<upload>.pdf`, pictures of the check page | as downloaded |

Then run `python3 scripts/compare.py`. Do not type a value that the site did not show.

## Changes after the first local run

Made on 1 January 2027, after MADAME had run once and before any data were sent to MicrobiomeAnalyst.

1. The probe table has a second invented field, `centre` (`centre_1` for the 5 nonsmokers and the first 5 smokers, `centre_2` for the others). Reason: item 2b was triggered by none of the tables, because sex and age of the smokers differ less between the groups than the limits of MADAME (9 of 34 smokers and 16 of 34 nonsmokers are women, chi-squared P 0.08). Item 2b is therefore also read from the probe.
2. The R reference has an extra column with the exact Mann-Whitney test. Reason: R 4.6.2 uses it by default when both groups are below 50, also with tied values, and a tool that calls `wilcox.test` without options may do the same. It serves only to explain a difference.
3. Corrections of the text, without effect on the analysis: a statement that MicrobiomeAnalyst runs the original LinDA code was removed (our notes say that it has its own version); MiRKAT and ANOSIM were removed from the list of functions that MADAME lacks, because MADAME has them; and step 8 now repeats all steps of U1.

## Changes after the independent check

Made on 1 January 2027 by a second reader, still before any data were sent to MicrobiomeAnalyst. No result of MADAME or R changed.

1. The main R reference uses the settings of MADAME. This was not said before. It is now stated under "Question", and `compare.py` prints both tools against the R variants too.
2. Direction in the Mann-Whitney test. The script compared the fold change of MicrobiomeAnalyst with the side of the ranks in MADAME and R. These differ in 26 of 85 genera of the smokers and 10 of 56 of the twins with R alone, so a correct result would have looked wrong. Fold changes are now compared with fold changes.
3. Rounding. R prints 0.1 for 0.1000 and 1 for 1.0000. The script read this as rounding to one digit and accepted differences up to 0.05 or 0.5 as equal. The limit now uses the digits of the whole column.
4. Sources of the statements about MicrobiomeAnalyst are named, MaAsLin2 models and DIABLO were added to its list, and the meaning of "fixed in advance" and of the t-test in the `default` arm is stated.

## Changes and notes of the server run

Written on 1 January 2027, after the server run. The text above was not changed.

**What was run.** MicrobiomeAnalyst (the page shows "3.0", last updated 28 October 2026; it does not show its R version), as a guest, with the uploads U1, U2 and U6 of the smokers. The twins (U3, U4) and the probe (U5) were not uploaded, so the secondary data and items 2a, 2b, 3 and 5 have no answer for MicrobiomeAnalyst. The tables were read from the page's own download form and saved with a script, not typed. The numbers in `values.tsv` were copied from the pages.

**Different from the plan**

1. Filters in `common`: the lowest prevalence that the slider offers is 10%. With a count of 0 and a variance filter of 0 all 85 taxa stayed, so the arm is `common` as defined.
2. `closest`: the 5 samples below 1,000 reads were removed by hand in the site's sample editor. Minimum count 1, prevalence 10%, variance 0. The site filters OTUs before it sums them, and puts all OTUs without a genus into one group, `Not_Assigned`.
3. `closest`, t-test on CLR: not possible. At the genus level the site stops with "Negative counts not allowed" (three attempts). The table says "refused by the server".
4. `default`: proposed values are 4 reads, 20% prevalence and 10% by interquartile range. Proposed normalisation is total sum scaling, so the file `default_smokers_ttest_clr.csv` is a t-test on proportions (see `normalisation` in `values.tsv`).
5. The number of permutations is not shown. Pictures of the check page were not kept. A PDF report was not available to guests.
6. Two results were discarded before they were used: a t-test for which the page had not applied CLR ("No data transformation was performed"), and a filter that had kept values of an earlier step. Both were repeated with the right settings.

**Added after we saw the results** (so they explain, and do not test)

7. `scripts/explain.R` repeats the three tests of `common` in R with the settings that the server seems to use. They were found by trial. The result is in `results/explained_differences.tsv`.
8. `scripts/compare.py` reads the sample names of the Shannon file from its column `sample_id` and prints "refused by the server" for point 3.
