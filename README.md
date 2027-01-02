<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/madame-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/logo/madame-light.svg">
    <img alt="MADAME: Microbiome Analysis, Data integration, Annotation, Meta-analysis and Exploration" src="docs/logo/madame-light.svg" width="640">
  </picture>
</p>

<h3 align="center">Statistics for microbiome data, in your browser</h3>

<p align="center">
  <b><a href="https://madame.pavlopouloslab.info/">Open MADAME: madame.pavlopouloslab.info</a></b><br>
  Free. No installation, no account, no upload for the built-in analyses.
</p>

<p align="center">
  <img src="docs/images/home.png" width="860" alt="Home page of MADAME: the composition of 50 samples, each drawn as a column of coloured marks">
</p>

MADAME takes the tables that microbiome pipelines produce (QIIME 2, DADA2, MetaPhlAn, Kraken/Bracken, HUMAnN, MGnify, BIOM and others) and takes you from a first check of the data to figures, tests, a methods text and code. The statistics are written in TypeScript for this application and run on your own computer. Data leave the browser only when you share them, call an optional online service or run the optional R methods.

**Contents:** [What you can do](#what-you-can-do) · [Search repositories](#search-repositories) · [Input formats](#input-formats) · [How reliable is it?](#how-reliable-is-it) · [Run it yourself](#run-it-yourself) · [Data and licences](#data-and-licences) · [Citation](#citation)

## What you can do

An analysis follows five steps, shown at the top of every page:

| Step | Question | What you find there |
|---|---|---|
| **1 Load data** | Where do the data come from? | Your files, nine published studies, ten simulated examples, or a search in public repositories (see [below](#search-repositories)) |
| **2 Check data** | Are the samples, reads and groups fine? | Verdicts on the input and on the study design, metadata clean-up, and data preparation: marker genes, read mapping, contamination, batch correction, absolute abundance |
| **3 Explore** | Who is there, and how diverse? | Composition, Krona, core microbiome, alpha and beta diversity, links with the metadata, community types, single samples and taxa |
| **4 Compare groups** | What differs, and does it hold? | Several differential-abundance methods and their agreement, heat trees, LEfSe, three or more groups, robustness, prediction, taxon-set enrichment, taxon lists |
| **5 Report & export** | How do I write it up? | Methods text with references, figures, tables, R and Python examples, STORMS checklist, one archive with everything |

**Advanced analyses** go further:

| Topic | Analyses |
|---|---|
| **Community ecology** | Co-occurrence networks (SparCC, CLR correlation, proportionality), pattern search, source tracking (model of FEAST) |
| **Study design** | Repeated samples over time, power and sample size (experimental) |
| **Data integration** | Random-effects meta-analysis, shared and study-specific taxa, multi-omics (Mantel, Procrustes, sparse PLS) |
| **Specialised profiles** | Functional profiles, resistance genes, metagenome-assembled genomes, strain sharing, viruses |

<p align="center">
  <img src="docs/images/compare.png" width="640" alt="Differential abundance page: the settings in one sentence, then the seven taxa that differ between colorectal cancer and controls">
  &nbsp;
  <img src="docs/images/phone.png" width="196" alt="The same page on a phone">
</p>

**Made to be easy to use**

- **The settings are one sentence.** Samples, groups, taxonomic level and cut-offs stand under each page title. Click a highlighted phrase to change it.
- **The answer comes first**, then the figures and tables behind it. Explanations open in a small window when you ask for them.
- **See what is expected.** A question mark beside every file button shows an example file for each tool.
- **See and edit your data.** Preview a table, its metadata and its taxonomy before or after loading, correct a value by hand, and undo it. Edits are recorded in the session and in the methods text.
- **Several analyses at once.** Up to six stay open in one tab. Switch between them in the Session menu; each comes back with its own settings and page.
- **Your work is protected.** MADAME asks before work that is not saved is lost, and, if you switch it on, keeps recovery copies in your own browser.
- **Studies are told apart.** MADAME asks what identifies a study before it tests anything across studies. Centres and batches are called domains, sex and age classes subgroups, and the results are named after them.
- **Problems are explained.** Files are checked when you choose them, and a message says what is wrong and how to fix it. MADAME also warns about unequal sequencing depth, repeated samples and batches that coincide with your groups.
- **Every figure can be adjusted**: labels, sizes, colours and palettes, 2D or 3D for ordinations and networks, and export as PNG, SVG, PDF, JPEG or WebP at journal widths, with or without a transparent background.
- **Everything is linked.** Select a taxon in one figure and it is marked in the others. **Find** (⌘ K or Ctrl K) searches pages, analyses, samples and taxa.
- **Phones and tablets** have their own layout, and there is a light and a dark theme.
- **Help** explains every page in steps, shows an example of every input format, and has answers to common questions and a glossary. You can search it, and every page opens its own topic.

**Works with other tools.** Networks open in Arena3D<sup>web</sup> and NORMA, trees in iTOL, and files are written for Cytoscape. A session file (`.madame.json`) restores an analysis on any computer without uploading anything.

<details>
<summary><b>More about the methods</b></summary>

- **Differential abundance.** Read counts: CLR with Welch's t-test, Wilcoxon, ALDEx2-like and LinDA-like tests. A taxon is reported when at least two and at least half of the methods find it in one direction, more than in the other, and the median effect has that direction. Robust rank aggregation is shown beside the votes. Design formulas add covariates and blocks for repeated samples. ANCOM-BC2, MaAsLin 3, LinDA and ALDEx2 can be run in R on the server, after your consent.
- **Study design and robustness.** Check data shows the read depth of the two groups for every table of read counts, and warns when depth goes along with the groups, when subjects are repeated, and when a metadata field such as a batch or age is distributed unevenly between the groups. The Robustness page then shows, in one table per taxon, whether each finding holds with other methods, filters and metadata, and in other studies.
- **Diversity.** Faith's PD, estimates of total richness with a test between groups; Bray–Curtis, Jaccard, Aitchison and UniFrac; PCoA, NMDS, robust Aitchison PCA and db-RDA; PERMANOVA with several terms and strata, PERMDISP, ANOSIM and MiRKAT. The complete distance matrix and the PERMANOVA table can be downloaded with full precision, and the session and the archive record the distance, the number of permutations and the seeds.
- **Three or more groups.** Kruskal–Wallis with all pairwise contrasts, pairwise PERMANOVA, indicator species (IndVal), group × time slopes.
- **Enrichment.** BugSigDB signatures and microbial traits, read from GitHub when the user asks for them.
- **Prediction** (in Compare groups). *Classification* fits one model: LASSO, elastic net, ridge, a random forest or a log-ratio signature. *Compare models* runs seven classifiers on the same splits: LASSO, elastic net, ridge, random forest, linear and RBF support vector machines, and gradient boosted trees, with paired intervals, calibration and curves. Every parameter can stay automatic, be fixed, or be searched inside the training folds; the files record what was tried and what was chosen. *Candidate biomarkers* shows the taxa that several models share. *Cross-study validation* trains on some studies and tests on another, once you have said what identifies a study. Also: whether the microbiome adds to the metadata, and export as tables, figures, and R and Python scripts. For research and exploration, not a validated clinical diagnostic system.
- **Meta-analysis.** REML or DerSimonian–Laird, z-test or Hartung–Knapp, prediction intervals, I², forest plots, leave-one-out. Shared and study-specific taxa (UpSet, heatmap and table), each study judged on its own samples, and how the pooled result changes with another test or without one study.
- **Linked views.** Interactive UpSet charts of the methods (by direction, with conflicting results), of the core microbiome of each group and of taxon lists; prevalence and abundance of each taxon in both groups with sample counts and 95% intervals; how many samples each set of covariates leaves (for curatedMetagenomicData, before a study is opened); and slopegraphs of how each finding changes with covariates and filters. A taxon selected in one view stays selected in the next, up to the Robustness page.
- **Time.** Trajectories, volatility, distance to baseline, intraclass correlation, trajectory clusters, recovery after a disturbance.
- **Preparing the data.** Removal of chloroplasts, mitochondria and off-target reads; copy-number correction (with the table of rrnDB, which the user downloads and opens); decontam-style contaminant scores; breadth-of-coverage filter; MMUPHin-style batch correction; microbial load, spike-in and quantitative profiling.
- **Profiles.** HUMAnN and PICRUSt2 with contributing taxa; RGI and AMRFinderPlus by drug class, with genes on plasmids; CheckM2, GTDB-Tk, DRAM and CoPTR; StrainPhlAn and inStrain; geNomad, CheckV, iPHoP, BACPHLIP, PhaTYP and vConTACT2.

</details>

<details>
<summary><b>From data to a reproducible result</b></summary>

1. Load a table and metadata. On Check data, review sample identifiers and exclusions.
2. Open Differential abundance (in Compare groups). Define independent groups or a design formula. Inspect study design warnings, model assumptions and the method-specific results.
3. For independent groups, download CLR uncertainty for pointwise intervals and leave-one-out direction stability. The consensus is exploratory. Per-method correction does not guarantee FDR control over consensus calls.
4. Save SVG snapshots with **Add to ZIP**. In Report & export, review the snapshots and download the archive. Keep it private if samples, metadata or lists identify participants.
5. Extract the files and open `analysis.madame.json` in MADAME. Check `manifest.json` for hashes and build provenance. Review the scripts before running them. The archive leaves out the studies of a meta-analysis and the results of the R packages.

[Scientific interpretation, validation limits and release checklist](docs/verification.md)

</details>

## Search repositories

MADAME is not a database and passes no copies on. It reads public data from their official source when you ask for them, and records the source, accession, date, version and a checksum with the data. A shared link loads the data again and says so when they have changed.

| Repository | In MADAME |
|---|---|
| [MGnify](https://www.ebi.ac.uk/metagenomics) | Search and analyse directly |
| [curatedMetagenomicData](https://bioconductor.org/packages/curatedMetagenomicData/) | Search and analyse directly. The study list comes from the repository of the package, the profiles from ExperimentHub when you ask for them |
| [Qiita](https://qiita.ucsd.edu) | Search by word, download the files at Qiita, open them in MADAME |
| [GMrepo](https://gmrepo.humangut.info), [SRAscout](https://www.srascout.com/) | Link only |

Providers, terms, licences and what each service learns about you are on the page **Data sources & licences** of the application and in [DATA_LICENSES.md](DATA_LICENSES.md).

## Input formats

Processed tables, not raw reads (no FASTQ), up to 200 MB per file. Only the abundance table is required. Say what its values are (read counts, proportions, signal intensities or absolute abundances): methods that model counts are used for read counts only.

<details>
<summary><b>Accepted files</b></summary>

| Data | Accepted files |
|---|---|
| Abundance table | TSV/CSV (features × samples, optional `taxonomy` column), BIOM 1.0 (JSON) and 2.1 (HDF5), the ZIP file that Qiita gives for a table, QIIME 2 exports, DADA2 `seqtab` (samples as rows; sequence IDs become QIIME 2 MD5 IDs), merged MetaPhlAn, Kraken 2/Bracken (e.g. via `kraken-biom`), MGnify, CoverM |
| Taxonomy | QIIME 2 `taxonomy.tsv` (with Confidence), one column per rank (DADA2), lineages from SILVA, Greengenes(2), GTDB, UNITE, PR2, MetaPhlAn |
| Sample metadata | One row per sample; ID column `sample-id`, `#SampleID`, `sample` or the first column; QIIME 2 `#q2:types` rows are ignored |
| Phylogeny | Newick with feature IDs as tips (enables UniFrac and Faith's PD) |
| Sequences | FASTA of ASVs/OTUs |
| Functions | HUMAnN pathway and gene-family tables (stratified rows give per-taxon contributions), PICRUSt2 unstratified and contribution tables |
| Viruses | geNomad, CheckV, iPHoP, BACPHLIP, PhaTYP, vConTACT2 tables for vOTUs; vOTU FASTA |
| Strains | StrainPhlAn trees (one Newick per species), inStrain `genomeWide_compare.tsv`, or species / sample1 / sample2 / distance-or-ANI tables |
| Resistance genes | RGI main output or `gene_mapping_data.txt` (bwt), AMRFinderPlus, any genes × samples ARG table with a class column, geNomad `plasmid_summary.tsv` |
| MAGs | CheckM2/CheckM, GTDB-Tk, dRep, DRAM `product.tsv`, CoPTR/iRep growth rates |
| Read mapping, assembly | CoverM breadth of coverage, samtools/MultiQC mapping rates, QUAST `report.tsv` |
| Second omics table | Any numeric table on the same samples (metabolites, host genes, proteins) |

Files are checked for their extension and their contents. A spreadsheet, an archive, a `.qza`, raw reads or the wrong kind of table is refused with an explanation. Tables above 20,000 features × 1,000 samples are reduced on loading, unless you decline: features seen in one sample or beyond the 20,000 most abundant are removed, with a note of the reads they held.

</details>

## How reliable is it?

Three questions are answered separately, because the first does not answer the other two:

1. **Does MADAME compute the same as the reference software?** Yes, for the modules in the table below; most statistics are identical to numerical precision.
2. **Do the methods keep their error rates?** In simulated 16S tables with 50 samples per group, equal depth and independent samples, about 4% of the calls of two votes were false, and 2 to 3% of those of three votes, which found fewer true changes. Votes do not repair a flawed design: unequal read depth, an ignored batch or several samples per subject gave many false calls. The limit at which MADAME warns about an uneven field comes from [9,200 further simulations](validation/consensus_benchmark/REPORT.md), and the limit for read depth from 23,600 more. Tables of proportions allow two methods, and both must agree; this rule was [calibrated separately](validation/proportions_benchmark/REPORT.md): about 3% of its calls were false in balanced comparisons, but 15 to 25% when a batch was ignored or when many taxa changed in one direction. See the [reliability report](validation/RELIABILITY.md).
3. **Does a finding hold in other studies?** That depends on the finding, so MADAME lets you test it: predict a cohort from others, or combine studies with prediction intervals and leave-one-out. As an example, a classifier for colorectal cancer that was trained on four public cohorts, with species chosen in those four alone, reached an AUROC of 0.66 to 0.85 (mean 0.79) in the fifth; with the species shared by all five cohorts it reached 0.64 to 0.84 (mean 0.77). Trained on a single cohort it reached 0.67 and 0.64 on average. A fixed probability threshold did not carry over to every cohort. See the [cross-cohort report](validation/cross_cohort/REPORT.md).

As a worked example of one finding, *Fusobacterium* was higher in colorectal cancer in all four cohorts in which it was detected, but two of five filter settings remove it before the test: see the [example](validation/evidence/fusobacterium_example.md).

Four other browser tools were given the same two public tables. They agree with R as well for the functions they offer; differences between tools come mostly from their settings. See the [tool benchmark](validation/tool_benchmark/REPORT.md). In a [matched comparison](validation/microbiomeanalyst/REPORT.md) with MicrobiomeAnalyst on one table of 68 samples and 85 genera, the Shannon index, PERMANOVA and the genera found by the Wilcoxon test were the same. LinDA gave 5 genera in MADAME and 3 in MicrobiomeAnalyst, and the t-test on CLR values 4 and 0, because the two tools treat zeros and scaling differently; R reproduces both.

What leaves the browser was tested as well: see the [privacy report](validation/PRIVACY.md). Every method and tool that MADAME cites is listed with its DOI and PubMed ID in [docs/REFERENCES.md](docs/REFERENCES.md).

<details>
<summary><b>Comparison with reference software, module by module</b></summary>

| Module | Reference | Result | Report |
|---|---|---|---|
| Differential abundance | ALDEx2, MicrobiomeStat::linda, `t.test`, `wilcox.test` | CLR-t and Wilcoxon identical; LinDA-like effects within 1e-8; ALDEx2-like within ALDEx2's own Monte Carlo noise | [report](validation/REPORT.md) |
| Design formulas | `lm`, `glm`, `aldex.glm`, `linda(formula)`, `vegan::adonis2` | linear and logistic models identical; LinDA-like within 1.2e-8; PERMANOVA equal to six digits; ALDEx2-glm-like within its Monte Carlo noise | [report](validation/design/REPORT.md) |
| Enrichment | TaxSEA, `ks.test` | KS statistics, p-values and FDR identical | [report](validation/enrichment/REPORT.md) |
| Longitudinal | q2-longitudinal definitions, `lm`, `lmer` | identical; intraclass correlation within 1.2e-7 | [report](validation/longitudinal/REPORT.md) |
| Contamination QC | decontam | scores and calls identical | [report](validation/decontam/REPORT.md) |
| Meta-analysis | metafor `rma` | DerSimonian–Laird estimates and p-values identical; REML and Hartung–Knapp within 1e-9, prediction limits within 5e-9, 95% limits of the z-test within 4e-8 | [report](validation/meta/REPORT.md) |
| Prediction: elastic net | glmnet, pROC, PRROC, SIAMCAT | coefficients within 3e-7; AUROC and DeLong CI identical; CV AUROC matches SIAMCAT on real data | [report](validation/ml/REPORT.md) |
| Support vector machines | scikit-learn, e1071 | 216 fits: objective within 2.2e-11, decision values within 6.3e-5 of the largest, the same class for all new samples | [report](validation/svm/REPORT.md) |
| Gradient boosted trees | scikit-learn | every split and leaf follows the definition; identical with one split per tree; deeper trees differ where several splits are equally good, without a difference in mean AUROC (XGBoost was not compared) | [report](validation/gradient_boosting/REPORT.md) |
| Comparison of models, parameters at other values than the defaults | scikit-learn, glmnet, e1071, pROC | metrics identical; the same analysis in scikit-learn gives mean AUROCs within 0.01. The 95% intervals are too narrow: without any signal, 11% of them leave out 0.5 | [comparison](validation/model_comparison/REPORT.md), [parameters](validation/model_parameters/REPORT.md) |
| Shared and study-specific taxa | recomputed in R | every count, pooled effect and FDR equal | [report](validation/cross_study/REPORT.md) |
| Random forest | scikit-learn | the best split at all 260 nodes checked; cross-validated AUROC within 0.005 on six data sets | [report](validation/random_forest/REPORT.md) |
| LEfSe | independent versions in R (`MASS::lda`) and Python | the same clades and directions; LDA scores within 3e-11 on the same random draws | [report](validation/lefse/REPORT.md) |
| Rank aggregation of the consensus | definition of Kolde et al. 2012 written in R | within 1e-9 in 60 tables with ties and missing values | [report](validation/rank_aggregation/REPORT.md) |
| Power (experimental) | `power.t.test`, vegan `adonis2`, simulated and real tables | power per taxon within 2e-4 of `power.t.test`; PERMANOVA power right on average, but uncertain from one small pilot | [report](validation/power/REPORT.md) |
| Phylogenetic diversity | phyloseq `UniFrac`, GUniFrac, picante `pd` (GlobalPatterns, 19,216-tip tree) | unweighted, weighted and generalised UniFrac and Faith's PD identical (≤ 1.6e-12), also on a pruned subtree | [report](validation/phylo/REPORT.md) |
| Networks | SpiecEasi `sparcc` (American Gut) | SparCC core identical (1e-14); full SparCC within SpiecEasi's own Monte Carlo noise | [report](validation/network/REPORT.md) |
| Multi-omics | `cor.test`, vegan `mantel` / `protest`, mixOmics `spls` (nutrimouse) | correlations, p-values, Mantel and Procrustes statistics, sPLS loadings and variates identical | [report](validation/integration/REPORT.md) |
| Richness and network structure | breakaway `breakaway` / `betta` (GlobalPatterns), vegan `nestednodf`, bipartite `computeModules` | richness is written from the publications and often differs from breakaway (same value in 5 of 26 samples; intervals are too narrow in simulations, see the report); the test between groups agrees within 4e-5 where R's optimiser converges; NODF identical; modularity Q equal or higher | [report](validation/nestrich/REPORT.md) |
| Batch correction | MMUPHin `adjust_batch` (5 CRC cohorts) | identical in every cell once zero within-batch SDs are handled consistently (R leaves ~1e-12 noise instead of 0) | [report](validation/batch/REPORT.md) |
| Ordination, community types, source tracking | vegan `dbrda`, gemelli `rpca`, DirichletMultinomial `dmn`, FEAST | db-RDA and RPCA identical; DMM fit statistics identical and assignments identical (same seed); source tracking follows the model of FEAST and finds known mixtures about as well as the R package (r 0.91 and 0.85) | [report](validation/ordination/REPORT.md) |
| Dispersion, association tests | vegan `betadisper`, `anosim`; MiRKAT | statistics identical | [permdisp](validation/permdisp), [assoc_tests](validation/assoc_tests) |
| Repeating a diversity analysis | the saved files, read by vegan, phyloseq and an independent program in Python | F, R² and UniFrac distances within 1e-11; 14 of 14 PERMANOVA p-values exactly equal from the ZIP alone | [report](validation/diversity_export/REPORT.md) |
| Statistical distributions | R 4.6.2 (511 points) | within 4e-10 | [report](validation/special_functions/REPORT.md) |
| Indicator species, log-ratio signatures, neutral model | indicspecies, coda4microbiome, the model of Sloan et al. written in R | see the reports | [indval](validation/indval), [logratio_balances](validation/logratio_balances), [neutral_model](validation/neutral_model) |

Modules that are not listed follow published methods but have not been compared with a reference yet. From `app/`, `npm run validate` checks the saved reference results without R, and `npm run benchmark:da` repeats the simulations.

</details>

## Run it yourself

You need Node.js 22 or newer (24 recommended).

```bash
git clone https://github.com/PavlopoulosLab/Madame.git
cd Madame/app
npm install
npm run dev
```

Open http://localhost:5178. To build once and serve the application and the REST API together on http://localhost:8787:

```bash
npm run build
npm start
```

`npm test` runs the self-test of the statistics and file readers. To host MADAME for others, see [deploy/README.md](deploy/README.md): Dockerfiles with and without R, docker-compose with automatic HTTPS, nginx and systemd examples.

<details>
<summary><b>REST API</b></summary>

`npm start` also exposes an API under `/api/v1`: send a table and get processed data, diversity, differential abundance with the consensus, tests of several groups, associations with the metadata and the data checks as JSON or TSV. The OpenAPI description is at `/api/v1/openapi.json`, and the **API** page in the app lets you try every endpoint. See [`app/README.md`](app/README.md#rest-api) for details.

The differential endpoint accepts the same design settings as the browser. Enable a model with a main field, covariates, an optional subject block and a standardisation choice. Invalid or underdetermined models return an error. When a design is enabled, the report omits unadjusted alpha and beta tests. Composition JSON retains relative abundances and adds values on the selected scale. Composition TSV uses that scale.

</details>

<details>
<summary><b>Optional R methods</b></summary>

The **Differential abundance** page can also run **ANCOM-BC2**, **MaAsLin 3**, **LinDA** (with a random intercept) and **ALDEx2** `aldex.glm` on the server and add them to the consensus. It is opt-in: data leave the browser only after an explicit consent tick, user text is never evaluated in R, and job files are deleted when the job ends. It needs R ≥ 4.4 with ANCOMBC, maaslin3, MicrobiomeStat, ALDEx2, phyloseq and jsonlite. To install them into a local library that the server finds by default:

```bash
cd validation && Rscript install.R && Rscript -e '.libPaths(c("Rlib", .libPaths())); BiocManager::install("maaslin3", lib = "Rlib")'
```

Configure with `MADAME_R=off`, `MADAME_RSCRIPT`, `MADAME_R_LIBS` and `MADAME_R_TIMEOUT_S`.

</details>

<details>
<summary><b>Security and limits of the server</b></summary>

By default `npm start` listens on `127.0.0.1` only. To serve other machines, keep that address, put a reverse proxy with HTTPS on the same machine and set `MADAME_TRUST_PROXY=1` (so rate limits see client addresses; the number is how many of your own proxies stand in front, see [`deploy/README.md`](deploy/README.md)). Set `MADAME_HOST=0.0.0.0` only in a container or private network where nobody but the proxy reaches the port; otherwise visitors can go around the limits. Limits "per address" count an IPv6 /64 network as one address.

- **Your data stay in the browser.** Analyses run there. Tables are stored in the browser only after the user switches on local copies (IndexedDB, with a time limit and a button to delete them). Data leave it only when you ask for it: you create a snapshot link, run the optional R methods, send files to the REST API (also from the API page), or send a network or tree to Arena3D, NORMA or iTOL.
- **Headers.** The app is served with a strict Content Security Policy (scripts from its own origin only; network calls to its own origin and to the listed data sources; no framing), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
- **Relay for public data.** Most public data go from their source directly to the browser. Three sources do not answer browsers, so the server asks them: the study search of MGnify, the profile of one study of curatedMetagenomicData, and the word search of Qiita. The server builds each address itself from checked parts, stores nothing on disk, and keeps small answers (never sample metadata) in memory for 10 minutes. Other websites cannot use it. Limits: 30 s, 20 MB, a bounded queue and `MADAME_RELAY_PER_MIN` (300) requests per address. `MADAME_CURATED=off` switches the second one off.
- **Snapshot links.** Only for your own data: the server refuses snapshots of data from a repository or a published study (422), which a settings link loads again from their source. Rate-limited per address (`MADAME_SHARE_PER_HOUR`, default 20, to create; `MADAME_SHARE_READS_PER_HOUR`, default 300, to open). Storage is capped by `MADAME_SHARE_TOTAL_MB` (1024) and `MADAME_SHARE_MAX_FILES` (2000), one address can store `MADAME_SHARE_PER_DAY` (50) snapshots and `MADAME_SHARE_MB_PER_DAY` (200) megabytes a day, and each snapshot, as stored, is capped by `MADAME_SHARE_MAX_MB` (20). The share dialog shows how long this server keeps snapshots (`MADAME_SHARE_DAYS`, default 30, at most 365) before anything is uploaded. A reverse proxy has its own upload limit, so raise both together. Turn snapshots off with `MADAME_SHARE=off`. Delete tokens are accepted in the `Authorization` header only.
- **R backend.** Jobs run one at a time from a bounded queue: `MADAME_R_MAX_QUEUE` (10) waiting jobs, `MADAME_R_PER_IP` (2) per address and `MADAME_R_PER_HOUR` (30). No user text reaches R; all names are replaced by safe tokens. Job files are readable only by the server's user and are deleted when the job ends or the server restarts.
- **External tools.** After a question, a network goes from the browser directly to Arena3D or NORMA. Trees for iTOL go through the server with your own iTOL key, which is forwarded once and never stored (`MADAME_SEND_PER_HOUR`, default 60).
- **Heavy computations** (differential abundance, SparCC, permutation tests, ML, richness, DMM, ordinations, batch correction) run in Web Workers with progress bars and cancel buttons, so the page stays responsive.
- **Analysis API.** Limited to `MADAME_API_PER_MIN` (120) requests per address, 25 MB per request and `MADAME_API_MAX_CELLS` (5 million) table cells. Analyses run in up to `MADAME_API_WORKERS` (2) worker threads, each with `MADAME_API_MEMORY_MB` (512) of memory and `MADAME_API_TIMEOUT_S` (120) seconds, so one large request does not stop the site. The API answers 429 when `MADAME_API_MAX_QUEUE` (10) analyses are waiting, or when one address already has `MADAME_API_PER_IP` (4) in progress. Server errors are logged, not echoed to clients.
- **Uploads.** All uploads being received or processed share `MADAME_UPLOADS_MB` (200) of memory, and one address can use half of it. Above that the server answers 503 or 429 instead of running out of memory.

</details>

## Repository layout

```
app/          the web app (React + TypeScript + Vite) and the Node server (REST API, R backend, share links)
validation/   comparisons with reference software (R and Python) for the modules in the table above, simulations, and reports
examples/     R script that builds the two data files of others that are part of MADAME
enrichment/   script that checks the taxon-set libraries
deploy/       Docker, nginx, Caddy and systemd examples for a server
design/logo/  logo concepts and the script that renders them
docs/         project plan, verification guide, references, and the logo with the script that writes its versions
```

## Data and licences

- **Data from others.** [DATA_LICENSES.md](DATA_LICENSES.md) lists every source with its provider, licence, terms and citation, and what is not settled yet. Only two third-party data files are part of this repository's application: the diet-swap study (CC0) and a small table of lineages from the NCBI Taxonomy.
- **Featured studies.** The other eight are read from the public repository of an R package (phyloseq, MicrobiomeStat, SIAMCAT, MMUPHin, maaslin3, DirichletMultinomial, mia) at a fixed version. Please cite the original studies, which MADAME names with the data.
- **Guided examples, simulated** (IBD, time course, low biomass, functions, multi-omics, virome, MAGs and others) were made for MADAME.
- **Code from others.** [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists the libraries and adapted parts with their licences.
- **Logos** of external tools (`app/public/logos`, sources in `SOURCES.txt`) belong to their owners and only identify those tools.
- A licence for MADAME itself has not been chosen yet.

## Citation

> Pavlopoulos lab. *MADAME: a browser-native platform for integrated and reproducible microbiome analysis*. Submitted for publication. https://madame.pavlopouloslab.info/

MADAME is developed by the [Pavlopoulos lab](https://github.com/PavlopoulosLab), which also makes [Flame](https://github.com/PavlopoulosLab/Flame), NORMA, Arena3D<sup>web</sup> and SRAscout.
