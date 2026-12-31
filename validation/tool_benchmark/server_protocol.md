# Protocol for tools that compute on a server

**Not run.** These tools send the table to a server. Run this only after the authors agree to send the two public example tables there. Never use unpublished data.

The names of menus were taken from publications, documentation and public code, and were not tried. Write down the real name when it differs.

## Before you start

1. Use a fresh browser profile. Do not sign in. A person must read and accept any terms.
2. Note the date, the version shown by the site, and its statement on how long data are kept.
3. Open the developer tools, tab "Network", choose "Preserve log", and save the log (HAR) at the end. Remove cookies from it before you share it.
4. Run each analysis twice, the second time in a new profile.

## Input files (folder `inputs/`)

| Tool | Counts | Groups | Taxonomy |
|---|---|---|---|
| MicrobiomeAnalyst | `*_microbiomeanalyst_counts.txt` | `*_microbiomeanalyst_metadata.txt` | `*_microbiomeanalyst_taxonomy.txt` |
| SimpleMicrobiome | `*_counts.tsv` | `*_metadata.tsv` | `*_taxonomy.tsv` |
| MetaDAVis | made from `*_counts.tsv` and `*_taxonomy.tsv`, see below | `*_metadata.tsv` with the column `group` renamed to `Condition` | seven rank columns in the count table |

`*` is `smokers` or `twins`. If a tool rejects a file, note the message and the smallest change that made it work. That is the result of experiment 1. If numeric identifiers are the reason, use `smokers_counts_prefixed.tsv`.

## Settings for all tools

| Setting | Value |
|---|---|
| Level | feature (OTU for the smokers, genus for the twins), no merging |
| Filters (low count, prevalence, variance) | off; if a filter cannot be switched off, note its lowest value and the number of features left |
| Rarefaction | none |
| Scaling | total sum (proportions) for distances; none for tools that take counts |
| Groups | nonsmoker against smoker; Lean against Obese; the first is the reference |
| Shannon | natural logarithm; if the base is not stated, find it from sample `ESC.1.1.OPL.279586`, which must give 3.047528 |
| Bray-Curtis | on proportions; if the scale is not stated, find it from F of PERMANOVA in the smokers: 2.531 on proportions, 2.046 on counts |
| PERMANOVA | 999 permutations, no blocks |
| Correction | Benjamini-Hochberg, q below 0.05 |

## Steps

### MicrobiomeAnalyst (https://www.microbiomeanalyst.ca/)

1. Choose the module for marker-gene data and upload the three text files. Choose the taxonomy labels that fit, or "not specified".
2. Data filter: set the minimum count, the prevalence and the variance filter to 0. Note the features left.
3. Normalisation: no rarefying, total sum scaling, no transformation.
4. Alpha diversity: Shannon at feature level, Mann-Whitney test. Download the table of values.
5. Beta diversity: PCoA, Bray-Curtis, PERMANOVA. Note F, R2, P and, if shown, the number of permutations.
6. Differential abundance: the classical test (Mann-Whitney) and LinDA, without covariates. Note the settings of LinDA for zeros and winsorising: in the twins they alone change the number of hits from 24 to 15 (`results/linda_choices.tsv`). Download the tables.
7. Export one figure in every format. Download the R command history and the report.

### SimpleMicrobiome (https://simplemicrobiome.mglab.org/)

1. Upload counts, taxonomy and groups. Check the number of samples and features.
2. Switch off filters and rarefaction.
3. Alpha diversity: Shannon with the Wilcoxon test. Download the values.
4. Beta diversity: Bray-Curtis, PCoA, PERMANOVA with 999 permutations. Note whether counts or proportions are used.
5. Differential abundance: ANCOM-BC2, MaAsLin2 and MaAsLin 3 were seen in its documentation. MADAME's four tests were not. Compare each with the same R package and settings, not with another method.
6. Export one figure in every format.

SimpleMicrobiome also offers a Docker image and its source code. A local copy would avoid the upload.

### MetaDAVis (https://www.gudalab-rtools.net/MetaDAVis/)

1. Make the count table: seven columns (Kingdom to Species), then one column per sample. Replace missing ranks as the example file of the site does. Compare with that example first, since the exact form was not checked here. The table must keep one row per OTU; note it if rows with the same names are merged.
2. Make the group file with two columns, the sample and `Condition`.
3. Alpha diversity: Shannon. Beta diversity: Bray-Curtis, PCoA, `adonis2`. Note whether counts or proportions are used.
4. Differential abundance for two groups: Wilcoxon and t-test. Note the scaling. MaAsLin 3 is compared with the R package.
5. Export one figure in every format.

The code is on GitHub (GudaLab/MetaDAVis) and can be started in a local R, which would avoid the upload.

## What to write down

| Experiment | Values | Compare with |
|---|---|---|
| Import | accepted or not, message, change needed, samples and features left | `results/import.tsv` |
| Shannon | value per sample, P | vegan, `results/shannon.tsv` |
| Bray-Curtis | matrix or PCoA coordinates (the sign of an axis is arbitrary), counts or proportions | vegan, `results/bray_curtis.tsv` |
| PERMANOVA | F, R2, P, number of permutations, blocks | `results/permanova.tsv` (columns of vegan) |
| Differential abundance | feature, effect, P, q, transformation, zeros | the same test in R, `scripts/reference.R` |
| Figures | formats, text as text, pixels and dpi | `results/figures.tsv` |
| Repeat | same files in both runs, session file or script | `results/repeat.tsv` |
| Data transfer | requests other than GET, host, size, sample names in the body | `results/requests.tsv` |

Upload is expected here. State where the data go and how long the site says that it keeps them.
