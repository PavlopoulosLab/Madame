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

**Contents:** [What you can do](#what-you-can-do) · [Input formats](#input-formats) · [How reliable is it?](#how-reliable-is-it) · [Run it yourself](#run-it-yourself) · [Data and licences](#data-and-licences) · [Citation](#citation)

## What you can do

An analysis follows five steps, shown at the top of every page:

| Step | Question | What you find there |
|---|---|---|
| **1 Load data** | Where do the data come from? | Your files, nine published studies, ten simulated tutorials, or a search of MGnify that shows which studies have a table and metadata to compare by |
| **2 Check data** | Are the samples, reads and groups fine? | Verdicts on the input and on the study design, metadata clean-up, contaminants, marker-gene filters, batch correction, absolute abundance |
| **3 Explore** | Who is there, and how diverse? | Composition, Krona, core microbiome, alpha and beta diversity, community types, single samples and taxa |
| **4 Compare groups** | What differs, and how sure is it? | Several differential-abundance methods and their agreement, heat trees, LEfSe, three or more groups, taxon-set enrichment, robustness analysis |
| **5 Report & export** | How do I write it up? | Methods text with references, figures, tables, R and Python examples, STORMS checklist, one archive with everything |

**Advanced analyses** go further:

| Topic | Analyses |
|---|---|
| **Community ecology** | Co-occurrence networks (SparCC, CLR correlation, proportionality), pattern search, source tracking (FEAST), community types |
| **Statistical modelling** | Classifiers with nested cross-validation, random forests, log-ratio signatures, repeated samples over time, power and sample size (experimental) |
| **Data integration** | Random-effects meta-analysis across studies, prediction of a new cohort, multi-omics (Mantel, Procrustes, sparse PLS) |
| **Specialised profiles** | Functional profiles, resistance genes, metagenome-assembled genomes, strain sharing, viruses |

<p align="center">
  <img src="docs/images/compare.png" width="640" alt="Differential abundance page: the settings in one sentence, then the seven taxa that differ between colorectal cancer and controls">
  &nbsp;
  <img src="docs/images/phone.png" width="196" alt="The same page on a phone">
</p>

**Made to be easy to use**

- **The settings are one sentence.** Samples, groups, taxonomic level and cut-offs stand under each page title. Click a yellow phrase to change it.
- **The answer comes first**, then the figures and tables behind it.
- **Problems are explained.** Files are checked when you choose them, and a message says what is wrong and how to fix it. MADAME also warns about unequal sequencing depth, repeated samples and batches that coincide with your groups.
- **Every figure can be adjusted**: labels, sizes, colours and palettes, 2D or 3D for ordinations and networks, and export as PNG, SVG, PDF, JPEG or WebP at journal widths, with or without a transparent background.
- **Everything is linked.** Select a taxon in one figure and it is marked in the others. **Find** (⌘ K or Ctrl K) searches pages, analyses, samples and taxa.
- **Phones and tablets** have their own layout, and there is a light and a dark theme.
- **Help** has an example of every input format, an explanation of every analysis, an FAQ and a glossary.

**Works with other tools.** Networks open in Arena3D<sup>web</sup> and NORMA, trees in iTOL, and files are written for Cytoscape. A session file (`.madame.json`) restores an analysis on any computer without uploading anything.

<details>
<summary><b>More about the methods</b></summary>

- **Differential abundance.** Read counts: CLR with Welch's t-test, Wilcoxon, ALDEx2-like and LinDA-like tests. A taxon is reported when at least two and at least half of the methods find it in one direction, more than in the other, and the median effect has that direction. Robust rank aggregation is shown beside the votes. Design formulas add covariates and blocks for repeated samples. ANCOM-BC2, MaAsLin 3, LinDA and ALDEx2 can be run in R on the server, after your consent.
- **Study design and robustness.** Check data shows the read depth of the two groups for every table of read counts, and warns when depth goes along with the groups, when subjects are repeated, and when a metadata field such as a batch or age is distributed unevenly between the groups. The Robustness page then shows, in one table per taxon, whether each finding holds with other methods, filters and metadata, and in other studies.
- **Diversity.** Faith's PD, breakaway and betta; Bray–Curtis, Jaccard, Aitchison and UniFrac; PCoA, NMDS, robust Aitchison PCA and db-RDA; PERMANOVA with several terms and strata, PERMDISP, ANOSIM and MiRKAT. The complete distance matrix and the PERMANOVA table can be downloaded with full precision, and the session and the archive record the distance, the number of permutations and the seeds.
- **Three or more groups.** Kruskal–Wallis with all pairwise contrasts, pairwise PERMANOVA, indicator species (IndVal), group × time slopes.
- **Enrichment.** BugSigDB signatures and microbial traits.
- **Prediction.** LASSO, elastic net and ridge with ROC and precision–recall curves, feature robustness and a confounder screen; random forests with permutation importance.
- **Meta-analysis.** REML or DerSimonian–Laird, z-test or Hartung–Knapp, prediction intervals, I², forest plots, leave-one-out.
- **Time.** Trajectories, volatility, distance to baseline, intraclass correlation, trajectory clusters, recovery after a disturbance.
- **Preparing the data.** Removal of chloroplasts, mitochondria and off-target reads; copy-number correction (rrnDB 5.10); decontam-style contaminant scores; breadth-of-coverage filter; MMUPHin-style batch correction; microbial load, spike-in and quantitative profiling.
- **Profiles.** HUMAnN and PICRUSt2 with contributing taxa; RGI and AMRFinderPlus by drug class, with genes on plasmids; CheckM2, GTDB-Tk, DRAM and CoPTR; StrainPhlAn and inStrain; geNomad, CheckV, iPHoP, BACPHLIP, PhaTYP and vConTACT2.

</details>

<details>
<summary><b>From data to a reproducible result</b></summary>

1. Load a table and metadata. On Check data, review sample identifiers and exclusions.
2. Open Compare groups → Differential abundance. Define independent groups or a design formula. Inspect study design warnings, model assumptions and the method-specific results.
3. For independent groups, download CLR uncertainty for pointwise intervals and leave-one-out direction stability. The consensus is exploratory. Per-method correction does not guarantee FDR control over consensus calls.
4. Save SVG snapshots with **Add to ZIP**. In Report & export, review the snapshots and download the archive. Keep it private if samples, metadata or lists identify participants.
5. Extract the files and open `analysis.madame.json` in MADAME. Check `manifest.json` for hashes and build provenance. Review the scripts before running them. The archive excludes separate meta-analysis studies and external backend state.

[Scientific interpretation, validation limits and release checklist](docs/verification.md)

</details>

## Input formats

Processed tables, not raw reads (no FASTQ), up to 200 MB per file. Only the abundance table is required. Say what its values are (read counts, proportions, signal intensities or absolute abundances): methods that model counts are used for read counts only.

<details>
<summary><b>Accepted files</b></summary>

| Data | Accepted files |
|---|---|
| Abundance table | TSV/CSV (features × samples, optional `taxonomy` column), BIOM 1.0 JSON, QIIME 2 exports, DADA2 `seqtab` (samples as rows; sequence IDs become QIIME 2 MD5 IDs), merged MetaPhlAn, Kraken 2/Bracken (e.g. via `kraken-biom`), MGnify, CoverM |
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
3. **Does a finding hold in other studies?** That depends on the finding, so MADAME lets you test it: predict a cohort from others, or combine studies with prediction intervals and leave-one-out. As an example, a classifier for colorectal cancer that was trained on four public cohorts, with species chosen in those four alone, reached an AUROC of 0.66 to 0.85 (mean 0.79) in the fifth; with the species shared by all five cohorts, as in the app, it reached 0.64 to 0.84 (mean 0.77). Trained on a single cohort it reached 0.67 and 0.64 on average. A fixed probability threshold did not carry over to every cohort. See the [cross-cohort report](validation/cross_cohort/REPORT.md).

As a worked example of one finding, *Fusobacterium* was higher in colorectal cancer in all four cohorts in which it was detected, but two of five filter settings remove it before the test: see the [example](validation/evidence/fusobacterium_example.md).

Four other browser tools were given the same two public tables. They agree with R as well for the functions they offer; differences between tools come mostly from their settings. See the [tool benchmark](validation/tool_benchmark/REPORT.md). A matched comparison with MicrobiomeAnalyst is [prepared](validation/microbiomeanalyst/REPORT.md): the protocol, the input files and the results of MADAME and R are there, and MicrobiomeAnalyst itself has not been run yet.

What leaves the browser was tested as well: see the [privacy report](validation/PRIVACY.md). Every method and tool that MADAME cites is listed with its DOI and PubMed ID in [docs/REFERENCES.md](docs/REFERENCES.md).

<details>
<summary><b>Comparison with reference software, module by module</b></summary>

| Module | Reference | Result | Report |
|---|---|---|---|
| Differential abundance | ALDEx2, MicrobiomeStat::linda, `t.test`, `wilcox.test` | CLR-t identical; Wilcoxon p-values within 2e-7 and LinDA-like effects within 1e-8; ALDEx2-like within ALDEx2's own Monte Carlo noise | [report](validation/REPORT.md) |
| Design formulas | `lm`, `glm`, `aldex.glm`, `linda(formula)`, `vegan::adonis2` | linear and logistic models identical; LinDA-like within 1.2e-8; PERMANOVA equal to six digits; ALDEx2-glm-like within its Monte Carlo noise | [report](validation/design/REPORT.md) |
| Enrichment | TaxSEA, `ks.test` | KS statistics, p-values and FDR identical | [report](validation/enrichment/REPORT.md) |
| Longitudinal | q2-longitudinal definitions, `lm`, `lmer` | identical; intraclass correlation within 1.2e-7 | [report](validation/longitudinal/REPORT.md) |
| Contamination QC | decontam | scores and calls identical | [report](validation/decontam/REPORT.md) |
| Meta-analysis | metafor `rma` | DerSimonian–Laird estimates and p-values identical; REML and Hartung–Knapp within 1e-9, prediction limits within 5e-9, 95% limits of the z-test within 4e-8 | [report](validation/meta/REPORT.md) |
| Machine learning | glmnet, pROC, PRROC, SIAMCAT | coefficients within 3e-7; AUROC and DeLong CI identical; CV AUROC matches SIAMCAT on real data | [report](validation/ml/REPORT.md) |
| Random forest | scikit-learn | the best split at all 260 nodes checked; cross-validated AUROC within 0.005 on six data sets | [report](validation/random_forest/REPORT.md) |
| LEfSe | independent versions in R (`MASS::lda`) and Python | the same clades and directions; LDA scores within 3e-11 on the same random draws | [report](validation/lefse/REPORT.md) |
| Rank aggregation of the consensus | definition of Kolde et al. 2012 written in R | within 1e-9 in 60 tables with ties and missing values | [report](validation/rank_aggregation/REPORT.md) |
| Power (experimental) | `power.t.test`, vegan `adonis2`, simulated and real tables | power per taxon within 2e-4 of `power.t.test`; PERMANOVA power right on average, but uncertain from one small pilot | [report](validation/power/REPORT.md) |
| Phylogenetic diversity | phyloseq `UniFrac`, GUniFrac, picante `pd` (GlobalPatterns, 19,216-tip tree) | unweighted, weighted and generalised UniFrac and Faith's PD identical (≤ 1.6e-12), also on a pruned subtree | [report](validation/phylo/REPORT.md) |
| Networks | SpiecEasi `sparcc` (American Gut) | SparCC core identical (1e-14); full SparCC within SpiecEasi's own Monte Carlo noise | [report](validation/network/REPORT.md) |
| Multi-omics | `cor.test`, vegan `mantel` / `protest`, mixOmics `spls` (nutrimouse) | correlations, p-values, Mantel and Procrustes statistics, sPLS loadings and variates identical | [report](validation/integration/REPORT.md) |
| Richness and network structure | breakaway `breakaway` / `betta` (GlobalPatterns), vegan `nestednodf`, bipartite `computeModules` | breakaway: same estimator chosen for 26/26 samples, estimates within 1e-7; betta identical where R's optimiser converges (and a higher likelihood where it does not); NODF identical; modularity Q equal or higher | [report](validation/nestrich/REPORT.md) |
| Batch correction | MMUPHin `adjust_batch` (5 CRC cohorts) | identical in every cell once zero within-batch SDs are handled consistently (R leaves ~1e-12 noise instead of 0) | [report](validation/batch/REPORT.md) |
| Ordination, community types, source tracking | vegan `dbrda`, gemelli `rpca`, DirichletMultinomial `dmn`, FEAST | db-RDA and RPCA identical; DMM fit statistics identical and assignments identical (same seed); FEAST tracks known mixtures as well as the R package | [report](validation/ordination/REPORT.md) |
| Dispersion, association tests | vegan `betadisper`, `anosim`; MiRKAT | statistics identical | [permdisp](validation/permdisp), [assoc_tests](validation/assoc_tests) |
| Repeating a diversity analysis | the saved files, read by vegan, phyloseq and an independent program in Python | F, R² and UniFrac distances within 1e-11; 14 of 14 PERMANOVA p-values exactly equal from the ZIP alone | [report](validation/diversity_export/REPORT.md) |
| Indicator species, log-ratio signatures, neutral model | indicspecies, coda4microbiome, `sncm.fit` | see the reports | [indval](validation/indval), [logratio_balances](validation/logratio_balances), [neutral_model](validation/neutral_model) |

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

Open http://localhost:5178. To build once and serve the application, the REST API and the public-data relay together on http://localhost:8787:

```bash
npm run build
npm start
```

`npm test` runs the self-test of the statistics and file readers. To host MADAME for others, see [deploy/README.md](deploy/README.md): Dockerfiles with and without R, docker-compose with automatic HTTPS, nginx and systemd examples.

<details>
<summary><b>REST API</b></summary>

`npm start` also exposes a stateless API under `/api/v1`: upload a table and get processed data, diversity, differential abundance and the consensus as JSON. The OpenAPI description is at `/api/v1/openapi.json`, and the **API** page in the app lets you try every endpoint. See [`app/README.md`](app/README.md#rest-api) for details.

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

- **Your data stay in the browser.** Analyses run there. Data leave it only when you ask for it: you create a snapshot link, run the optional R methods, send files to the REST API (also from the API page), or send a network or tree to Arena3D, NORMA or iTOL.
- **Headers.** The app is served with a strict Content Security Policy (scripts and network calls from its own origin only, no framing), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
- **Public-data relay.** It only reaches MGnify (and SRAscout for the API relay), with a 30 s timeout, a size cap, a bounded queue, a bounded cache and a limit per address (`MADAME_RELAY_PER_MIN`, default 300). Large tables are passed on as they arrive, never held whole in memory. Upstream responses are always relayed as JSON or plain text, never as HTML.
- **Snapshot links.** Rate-limited per address (`MADAME_SHARE_PER_HOUR`, default 20, to create; `MADAME_SHARE_READS_PER_HOUR`, default 300, to open). Storage is capped by `MADAME_SHARE_TOTAL_MB` (1024) and `MADAME_SHARE_MAX_FILES` (2000), one address can store `MADAME_SHARE_PER_DAY` (50) snapshots and `MADAME_SHARE_MB_PER_DAY` (200) megabytes a day, and each snapshot, as stored, is capped by `MADAME_SHARE_MAX_MB` (20). The share dialog shows how long this server keeps snapshots (`MADAME_SHARE_DAYS`, default 30, at most 365) before anything is uploaded. A reverse proxy has its own upload limit, so raise both together. Turn snapshots off with `MADAME_SHARE=off`. Delete tokens are accepted in the `Authorization` header only.
- **R backend.** Jobs run one at a time from a bounded queue: `MADAME_R_MAX_QUEUE` (10) waiting jobs, `MADAME_R_PER_IP` (2) per address and `MADAME_R_PER_HOUR` (30). No user text reaches R; all names are replaced by safe tokens. Job files are readable only by the server's user and are deleted when the job ends or the server restarts.
- **External tools.** “Open in Arena3D / NORMA / iTOL” is relayed by the server to those hosts only, after the user confirms; returned links are accepted only on the tool's own site (`MADAME_SEND_PER_HOUR`, default 60). iTOL API keys are forwarded once and never stored.
- **Heavy computations** (differential abundance, SparCC, permutation tests, ML, breakaway, DMM, ordinations, batch correction) run in Web Workers with progress bars and cancel buttons, so the page stays responsive.
- **Analysis API.** Limited to `MADAME_API_PER_MIN` (120) requests per address, 25 MB per request and `MADAME_API_MAX_CELLS` (5 million) table cells. Analyses run in up to `MADAME_API_WORKERS` (2) worker threads, each with `MADAME_API_MEMORY_MB` (512) of memory and `MADAME_API_TIMEOUT_S` (120) seconds, so one large request does not stop the site. The API answers 429 when `MADAME_API_MAX_QUEUE` (10) analyses are waiting, or when one address already has `MADAME_API_PER_IP` (4) in progress. Server errors are logged, not echoed to clients.
- **Uploads.** All uploads being received or processed share `MADAME_UPLOADS_MB` (200) of memory, and one address can use half of it. Above that the server answers 503 or 429 instead of running out of memory.

</details>

## Repository layout

```
app/          the web app (React + TypeScript + Vite) and the Node server (REST API, R backend, share links)
validation/   comparisons with reference software (R and Python) for the modules in the table above, simulations, and reports
enrichment/   scripts that build the taxon-set libraries shipped in app/public/enrichment
design/logo/  logo concepts and the script that renders them
docs/         project plan, references, and the logo with the script that writes its versions
```

## Data and licences

- Taxon-set enrichment uses [BugSigDB](https://bugsigdb.org) (CC BY 4.0) and the microbial trait compilation of Madin et al. 2020, *Scientific Data*.
- The built-in examples (IBD, time course, low biomass, functions, multi-omics, virome, MAGs) are simulated.
- The real public datasets (`app/public/examples`, rebuilt by `examples/build_examples.R`) come from R packages that redistribute them. Please cite the original studies: Caporaso et al. 2011 (GlobalPatterns, via phyloseq), O'Keefe et al. 2015 (diet swap, via microbiome), McDonald et al. 2018 (American Gut, via SpiecEasi), Zeller et al. 2014 (via SIAMCAT), Pasolli et al. 2017 (curatedMetagenomicData, via MMUPHin) and Turnbaugh et al. 2009 (twins, via DirichletMultinomial) and Charlson et al. 2010 (upper airways of smokers, 16S counts, via MicrobiomeStat). Names in the two colorectal-cancer datasets follow the NCBI Taxonomy (`examples/ncbi_lineages.tsv`).
- 16S copy numbers (`app/public/data/rrndb_copy_numbers.json`) are the genus-to-domain means of the rrnDB 5.10 pan-taxa statistics (NCBI taxonomy), downloaded from rrndb.umms.med.umich.edu. Cite Stoddard et al. 2015, *Nucleic Acids Res* 43:D593.
- Logos of external tools (`app/public/logos`, sources in `SOURCES.txt`) belong to their owners and only identify those tools.
- A licence for MADAME itself has not been chosen yet.

## Citation

> Pavlopoulos lab. *MADAME: a browser-native platform for integrated and reproducible microbiome analysis*. Submitted for publication. https://github.com/PavlopoulosLab/Madame

MADAME is developed by the [Pavlopoulos lab](https://github.com/PavlopoulosLab), which also makes [Flame](https://github.com/PavlopoulosLab/Flame), NORMA, Arena3D<sup>web</sup> and SRAscout.
