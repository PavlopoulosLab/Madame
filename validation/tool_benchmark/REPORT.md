# A small benchmark of MADAME and four other browser tools

31 December 2026. Scripts, input tables and all numbers are in this folder.

The whole benchmark was run a second time on the same day, by another agent, on a newer build of MADAME. The reference values were also computed a second time in R by a separate script, starting from the example files. All result tables came out the same, except the number of program files that MADAME loads (82 or 83). The check led to these corrections: the default filter of BioInCode in LinDA, its full report, the effect of the zeros in LinDA, and the requests that Chrome makes on its own.

## Question

Do MADAME and comparable tools give the same numbers when they get the same table and the same settings? What does each tool need before it can read the table, what can be taken out of it, can the analysis be repeated, and do the data leave the computer?

The reference is R (vegan, base R, MicrobiomeStat, ALDEx2), not one of the tools.

## Tools

| Tool | Version | Address used | Included |
|---|---|---|---|
| MADAME | 0.1.0, built on 31 December 2026 from a working copy after commit `559a2a6` that also held edits not yet committed (first run: after `789858e`, same results) | local copy | yes, through its pages and its REST API |
| BioInCode | page of 31 December 2026 | https://bioincodeee.github.io/BioInCode/ | yes |
| Microbiome Report | 0.2.0 of 27 September 2026 (number from its repository; the page shows none) | https://douaazak.github.io/microbiome-report/microbiome-report.html | yes |
| MetaTree | 1.4.0, page of 15 September 2026 | https://byemaxx.github.io/MetaTree/ | yes |
| AmpliLearn | page of 17 November 2026 (Pyodide 0.26.4) | https://meeg-lab.github.io/amplilearn/ | yes |
| AmpliconFlow | 0.9.2 | page opened, no data given | no: it accepts sequencing reads, not a count table |
| microeco, animalcules | | | no: not installed here, and nothing was installed for this test |
| MicrobiomeAnalyst, SimpleMicrobiome, MetaDAVis | | | no: they compute on a server. The steps for a later test are in `server_protocol.md` |

Reference: R 4.6.2, vegan 2.7-8, MicrobiomeStat 1.4, ALDEx2 1.44.0.

These tools have different aims. MetaTree draws and compares trees, and AmpliLearn is a teaching page. "Not found" below means that we did not see a function in the page. It does not prove that the function is absent.

## Data and settings

| Data set | Samples | Groups | Features | Zero cells | Reads per sample |
|---|---|---|---|---|---|
| Smokers, throat 16S | 73 | 36 nonsmokers, 37 smokers | 460 OTUs | 80.5% | 78 to 5,753 |
| Twins, gut 16S | 254 | 61 lean, 193 obese (overweight left out) | 129 genera | 78.2% | 53 to 10,585 |

Both come from the public examples of MADAME. MADAME was developed with them, so its import had an advantage here. The twins table has repeated and related people. We use it to compare numbers, not to draw conclusions about obesity.

- No sample or feature was filtered and nothing was rarefied. The default filters of MADAME, Microbiome Report and BioInCode (LinDA), and the default rarefaction of BioInCode, were switched off.
- No taxonomy was given, so that every tool works on the same features.
- The first group is the reference. A positive effect means more in smokers or in obese people.
- PERMANOVA used 999 free permutations.
- A hit is a feature with a Benjamini-Hochberg q below 0.05.

## 1. Import of the same table

| Tool | Plain table (features in rows) | Preparation | Left out by default |
|---|---|---|---|
| MADAME | read, both sets | none | 5 of 73 and 23 of 254 samples with few reads (named on the page), and features seen in fewer than 10% of the samples |
| BioInCode | twins read; smokers "could not be classified automatically" | for the smokers, letters (`OTU_`) in front of the numeric identifiers; other names for the first column (`#OTU ID`, `Feature ID`, `taxon` and others) did not help | in LinDA, features seen in fewer than 10% of the samples; diversity is computed on rarefied counts |
| Microbiome Report | read, both sets | none; a table of proportions to get Bray-Curtis on proportions | in the tests, features seen in fewer than 10% of the samples |
| AmpliLearn | read, both sets | none | nothing seen |
| MetaTree | read, both sets | a table of proportions, because the tests use the values as they are | nothing seen |

Default settings therefore give different results from tool to tool, even where the formulas agree.

## 2. Shannon diversity (natural logarithm)

| Tool | Largest difference from vegan, smokers | Largest difference, twins | Where the value was read |
|---|---|---|---|
| MADAME | 4.9e-15 | 4.4e-16 | exported table |
| Microbiome Report | 4.9e-15 | 4.4e-16 | exported table |
| AmpliLearn | 6.2e-15 | 1.3e-15 | function of the page (the page shows a figure only) |
| BioInCode | 5.0e-5 | 5.0e-5 | page, 4 decimals: the difference is the rounding |
| MetaTree | not found | not found | |

The Wilcoxon rank-sum P value for Shannon was 0.417 (smokers) and 0.553 (twins) in the four tools and in R.

## 3. Bray-Curtis distances

| Tool | Computed on | What was compared | Largest difference from vegan |
|---|---|---|---|
| MADAME | proportions | all distances | 5.6e-16 |
| BioInCode | proportions (option; the default is rarefied counts) | all distances | 1.2e-15 |
| AmpliLearn | counts | all distances | 5.6e-16 |
| Microbiome Report | the values given: counts or proportions | PCoA axes 1 and 2 | 2.9e-14 |
| MetaTree | not found | | |

There are 2,628 distances for the smokers and 32,131 for the twins. Every tool is exact for the scale that it uses, but the scale matters: the distance of the same two samples differs by up to 0.56 (smokers) and 0.76 (twins) between counts and proportions. A comparison of tools must state it.

BioInCode exports the distance matrix. We found no such export in MADAME, so its matrix was read from the messages between the page and its Web Worker.

## 4. PERMANOVA

| Data | Tool | Distance from | F | R2 | P (999 permutations) | vegan F | vegan R2 | vegan P (99,999 permutations) |
|---|---|---|---|---|---|---|---|---|
| Smokers | MADAME | proportions | 2.53127 | 0.03442 | 0.007 | 2.53127 | 0.03442 | 0.0052 |
| Smokers | BioInCode | proportions | 2.531 | 0.0344 | 0.010 | 2.53127 | 0.03442 | 0.0052 |
| Smokers | Microbiome Report | proportions | 2.53127 | 0.03442 | 0.007 | 2.53127 | 0.03442 | 0.0052 |
| Smokers | Microbiome Report | counts | 2.04562 | 0.02800 | 0.015 | 2.04562 | 0.02800 | 0.0146 |
| Twins | MADAME | proportions | 3.27476 | 0.01283 | 0.004 | 3.27476 | 0.01283 | 0.0065 |
| Twins | BioInCode | proportions | 3.275 | 0.0128 | 0.007 | 3.27476 | 0.01283 | 0.0065 |
| Twins | Microbiome Report | proportions | 3.27476 | 0.01283 | 0.004 | 3.27476 | 0.01283 | 0.0065 |
| Twins | Microbiome Report | counts | 4.31818 | 0.01685 | 0.001 | 4.31818 | 0.01685 | 0.0002 |

F and R2 agree to all digits shown. P differs a little because each tool draws other permutations. With another seed, vegan at 99,999 permutations gave P = 0.0054 and 0.0060 on proportions, and 0.0144 and 0.0004 on counts (smokers, twins).

| Tool | Number of permutations | Permutations within blocks |
|---|---|---|
| MADAME | 999 on the Beta diversity page; 9 to 9,999 in the REST API | only in the PERMANOVA for a design (not used here) |
| BioInCode | 99 to 9,999 | a block column can be chosen (not used here) |
| Microbiome Report | 999 | not found |

No PERMANOVA was found in MetaTree and AmpliLearn. The page of MADAME rounds F to two decimals and R2 to 0.1%. The full values come from the Web Worker and agree with the REST API.

## 5. Differential abundance

Each tool is compared with the same test on the same transformation in R.

| Data | Test | Tool | Largest difference in P | Largest difference in effect | Same direction | Hits: tool / R / shared |
|---|---|---|---|---|---|---|
| Smokers | Wilcoxon on proportions | MADAME | 1.7e-15 | below 1e-15 | 460/460 | 0 / 0 / 0 |
| Smokers | Wilcoxon on proportions | MetaTree | 0.016 | below 1e-15 | 460/460 | 0 / 0 / 0 |
| Smokers | Welch t on proportions | MetaTree | 1.5e-8 | below 1e-15 | 460/460 | 0 / 0 / 0 |
| Smokers | Welch t on CLR | MADAME | 6.5e-13 | below 1e-15 | 460/460 | 0 / 0 / 0 |
| Smokers | Wilcoxon on CLR | Microbiome Report | 1.4e-7 | below 1e-15 | 460/460 | 0 / 0 / 0 |
| Smokers | LinDA | MADAME | 9.4e-9 | 5.6e-10 | 460/460 | 0 / 0 / 0 |
| Smokers | LinDA | BioInCode | 5.2e-8 | 4.3e-9 | 460/460 | 0 / 0 / 0 |
| Smokers | ALDEx2 | MADAME | 0.10 | 0.30 | 415/460 | 0 / 0 / 0 |
| Smokers | ALDEx2 | ALDEx2, other seed | 0.14 | 0.31 | 410/460 | 0 / 0 / 0 |
| Twins | Wilcoxon on proportions | MADAME | 1.8e-15 | below 1e-15 | 129/129 | 17 / 17 / 17 |
| Twins | Wilcoxon on proportions | MetaTree | 1.4e-7 | below 1e-15 | 129/129 | 17 / 17 / 17 |
| Twins | Welch t on proportions | MetaTree | 2.0e-8 | below 1e-15 | 129/129 | 10 / 10 / 10 |
| Twins | Welch t on CLR | MADAME | 5.1e-14 | below 1e-15 | 129/129 | 28 / 28 / 28 |
| Twins | Wilcoxon on CLR | Microbiome Report | 1.4e-7 | below 1e-15 | 129/129 | 14 / 14 / 14 |
| Twins | LinDA | MADAME | 2.2e-8 | 9.8e-10 | 129/129 | 24 / 24 / 24 |
| Twins | LinDA | BioInCode | 3.1e-9 | 1.2e-10 | 129/129 | 16 / 16 / 16 |
| Twins | ALDEx2 | MADAME | 0.10 | 0.18 | 118/129 | 6 / 5 / 5 |
| Twins | ALDEx2 | ALDEx2, other seed | 0.10 | 0.24 | 118/129 | 4 / 5 / 4 |

- **ALDEx2** draws random numbers. MADAME differs from the package about as much as the package differs from itself with another seed.
- **MetaTree, Wilcoxon.** The difference of 0.016 concerns 27 features whose P in R is 1; MetaTree gives 0.984 or more. It has no practical effect. MetaTree also tests the root of the tree, which adds one test to the correction.
- **LinDA is not the same LinDA in the two tools.** MADAME follows the default output of MicrobiomeStat 1.4: winsorised at 3%, zeros + 0.5. BioInCode does not winsorise. It also replaces zeros by a value that depends on the read depth when depth and group are associated, which is the case in the twins (P = 0.004). Each tool matches R with its own settings, yet they share only 14 hits of 24 (MADAME) and 16 (BioInCode). The effect has the same sign for 99 of 129 genera (twins), for all 14 shared hits, and for 402 of 460 OTUs (smokers).
- **The match with the default of R needs a caveat.** For the twins, MicrobiomeStat 1.4 prints "Imputation approach is used", but then adds 0.5. Its code compares "Imputation" with "imputation", so the branch is never reached. The R script exported by BioInCode says the same. MADAME therefore matches what the package returns, not what it announces. With imputation really on, 15 genera are hits, of which 13 are among the 24:

| LinDA in R, twins | Hits | Shared with the default |
|---|---|---|
| winsorised, zeros + 0.5 (default output; MADAME) | 24 | 24 |
| not winsorised, zeros + 0.5 | 21 | 21 |
| winsorised, zeros imputed from the depth | 15 | 13 |
| not winsorised, zeros imputed from the depth (BioInCode) | 16 | 14 |

  Most of the difference between the two tools comes from the zeros, not from the winsorising. We do not know which list is closer to the truth.
- **Agreement rule of MADAME** (at least 2 of 4 methods, same direction): 0 calls for the smokers and 20 for the twins. All 14 hits of Microbiome Report and 15 of the 16 hits of BioInCode are among the 20. This shows overlap, not correctness, since the truth is unknown here.

The choices of LinDA are in `results/linda_choices.tsv`. All pairs of lists are in `results/differential_overlap.tsv`, every feature in `results/differential_all.tsv`.

## 6. Figures for publication

One figure per tool was exported (Shannon by group; for MetaTree the comparison tree).

| Tool | Formats | Text kept as text | Resolution |
|---|---|---|---|
| MADAME | SVG, PDF, PNG, JPEG, WebP | SVG and PDF | 96 to 1,200 dpi can be chosen; the PNG at 300 is marked 300 dpi |
| BioInCode | SVG, PDF, PNG, TIFF | SVG; the PDF holds one image | PNG and TIFF marked 300 dpi |
| Microbiome Report | SVG | SVG | not needed for SVG |
| MetaTree | SVG, PNG | SVG | PNG marked 300 dpi |
| AmpliLearn | a picture in the page, no export button found | no | 751 x 492 pixels, 110 dpi |

The second run gave the same file in every case. For the comparison we ignored the date in PDF files and the time that MetaTree writes into the name of a colour gradient. Only the SVG, PDF, PNG and TIFF files were inspected inside; JPEG and WebP were compared between runs only.

## 7. Repeating an analysis

Every analysis was run twice in a fresh browser with the same input. All 40 result files compared, from the five tools, were identical byte for byte. The second run of the whole benchmark gave the same 40 files again.

| Tool | Session file | Script for R | Same result after loading the session in a fresh browser |
|---|---|---|---|
| MADAME | yes | yes, with methods text and settings in a ZIP | yes: PERMANOVA line and the whole differential abundance table, both sets |
| BioInCode | yes; the page says that it holds the data, the chart styles, the language and the name | yes, one per analysis with the data inside; also a full report with methods, figures and tables (seen, not tested) | tables came back; the choice "Proportions" did not. The page returned to rarefied counts, so PERMANOVA changed (twins: R2 0.0128 to 0.0087, P 0.007 to 0.040) |
| Microbiome Report | not found | not found | |
| MetaTree | not found | not found | |
| AmpliLearn | not found | not found | |

We did not run the R scripts that the tools export. The script of MADAME calls itself "examples for selected methods"; it needs Maaslin2 and ANCOMBC and does not compute the agreement rule.

## 8. Do the data leave the device?

All requests of the page were recorded, from opening it to the last export, in 20 runs (5 tools, 2 data sets, 2 repeats). Requests other than GET would have been stopped and WebSockets closed.

| Tool | Requests per run | Other than GET | With a body or a query | With a sample name | Hosts |
|---|---|---|---|---|---|
| MADAME | 82 to 83 | 0 | 0 | 0 | local copy only |
| BioInCode | 135 to 170 | 0 | 0 | 0 | bioincodeee.github.io |
| Microbiome Report | 1 | 0 | 0 | 0 | douaazak.github.io |
| MetaTree | 21 | 0 | 0 | 0 | byemaxx.github.io |
| AmpliLearn | 21 | 0 | 0 | 0 | meeg-lab.github.io, cdn.jsdelivr.net |

The guard sees only what a page asks for. In a separate run with the twins, Chrome also wrote its own log of all traffic (`results/network_log.tsv`). It showed the same requests of the pages, plus requests that Chrome made on its own:

- 1 to 12 requests per run to Google's autofill service. Their addresses hold short codes for the fields of a form. We found no sample or taxon name in them.
- With AmpliLearn, one report (a POST of 422 bytes) to `a.nel.cloudflare.com`. The content network that delivers Pyodide asks browsers for such reports. It held the address and loading data of one program file, and no data of the user. The guard did not stop it.

No sample name, and no taxon name longer than 7 letters, was found in any address, request header or readable copy of the bytes sent. Traffic over QUIC is encrypted in the log; for it we rely on the list of requests, all of them GET.

No sample-level data were thus seen to leave the device in the steps that we ran, with any of the five tools. MADAME and BioInCode load further program files (scripts, styles, icons, fonts) when a page is opened; the pages of the other three made no request after the data were loaded. Keeping the data on the device does not set MADAME apart from these tools. The optional parts of MADAME that do contact a server (R on the server, sharing, links to other sites, the REST API) were not used in the browser runs.

## Another observation

In AmpliLearn, the choice "NMDS" gave the same points as "PCoA" for both data sets. Only the title and the axis labels differ, and the code of the page uses the PCoA coordinates for both (read in the code during the check as well).

## Points to improve in MADAME

1. **The tested build of MADAME did not say that read depth differs between the groups of the twins.** The mean depth differs 1.47-fold (1.48-fold with the default filters), and log depth is associated with the group (Welch t-test, P = 0.011 for all samples and 0.0048 with the default filters; the 0.004 given here before came from an equal-variance t-test on all samples). That build warned above 1.5-fold only. The data check warned that depth varies more than tenfold between samples, but did not link this to the groups. BioInCode reports the difference between the groups. The app has since been changed: it always shows the depth of both groups and names this difference with the default filters (see `validation/consensus_benchmark/REPORT.md`).
2. **LinDA always adds 0.5 to zeros** (`lindaLike` in `app/src/lib/methods/da.ts`). This equals the default output of MicrobiomeStat 1.4, but not imputation by depth, which the package announces for such data. For the twins it means 24 hits instead of 15. The methods text of the tested build does not say so. A sentence on this was added to the working copy after that build and was not tested here.
3. **No export of the distance matrix was found** in the tested build, only of the PCoA coordinates. Added since.
4. **The Beta diversity page rounds PERMANOVA** to F with two decimals and R2 to 0.1%, and does not offer another number of permutations. Both changed since: four significant digits, a table with full precision, and a choice of permutations.
5. **The methods text leaves out diversity and PERMANOVA.** The page says so itself. The list of seeds in `manifest.json` does not hold the seed of PERMANOVA. Both were added since: tests of diversity that have run are described, and the manifest holds their distance, permutations and seeds.
6. **Default filters are strong**: 5 of 73 and 23 of 254 samples and all taxa seen in fewer than 10% of the samples are left out. The page names the samples. Microbiome Report and BioInCode use the same 10% limit in their tests, but do not leave out samples.

None of these is an error in a computed value. Nothing in MADAME was changed for this report.

## Limits

- Two data sets, both from the examples of MADAME, with two groups each and no covariates. The smokers had no hit with any method, so agreement of hits is tested by the twins only.
- The unfiltered tables are a stress test of the formulas, not a recommended analysis.
- The tests show agreement with R. They do not show which method is right.
- MADAME was tested as a local copy, not at its public address.
- Some values were read inside the page because the tool shows less: the distance matrix and full PERMANOVA values of MADAME, the PERMANOVA values of Microbiome Report, and the Shannon values and distances of AmpliLearn. For AmpliLearn the script also moved between lessons with the functions of the page instead of the buttons.
- Service workers were blocked, because their requests cannot be stopped by the same guard. In normal use they are active.
- "Identical" refers to one computer and one browser (Google Chrome).
- The public pages can change at any time, so a later run may differ.
- The authors of MADAME prepared this comparison.

## How to repeat

You need Node.js, Google Chrome, the packages of `app/`, Python 3 and the R library in `validation/Rlib`.

```sh
export BENCH_TMP=/some/empty/folder
python3 validation/tool_benchmark/scripts/prepare_inputs.py   # writes inputs/
# start a local copy of MADAME at http://127.0.0.1:47330/ (or set MADAME_URL)
validation/tool_benchmark/scripts/run_all.sh                  # all tools, both sets, two runs
node validation/tool_benchmark/scripts/run_session.mjs        # session files
Rscript validation/tool_benchmark/scripts/reference.R         # values from R
python3 validation/tool_benchmark/scripts/compare.py          # writes results/
# network log of Chrome itself (section 8)
for t in madame bioincode mreport amplilearn metatree; do BENCH_NETLOG=1 node validation/tool_benchmark/scripts/run_$t.mjs twins net; done
python3 validation/tool_benchmark/scripts/network_log.py
```

| File in `results/` | Content |
|---|---|
| `datasets.tsv`, `import.tsv` | the two tables and how they were read |
| `shannon.tsv`, `bray_curtis.tsv`, `permanova.tsv` | experiments 2 to 4 |
| `differential_summary.tsv`, `differential_overlap.tsv`, `linda_choices.tsv`, `differential_all.tsv` | experiment 5 |
| `figures.tsv`, `repeat.tsv`, `session.tsv`, `requests.tsv`, `network_log.tsv` | experiments 6 to 8 |
