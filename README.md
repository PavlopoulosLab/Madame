<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo/madame-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/logo/madame-light.svg">
    <img alt="MADAME: Microbiome Analysis, Data integration, Annotation, Meta-analysis and Exploration" src="docs/logo/madame-light.svg" width="640">
  </picture>
</p>

<p align="center">
  A scientific workbench for exploring, comparing and interpreting microbial communities in the browser.<br>
  Analysis runs locally by default. Snapshots, server methods, API requests and external integrations can transfer data.
</p>

<p align="center">
  <b>Use MADAME online: <a href="https://madame.pavlopouloslab.info/">madame.pavlopouloslab.info</a></b><br>
  Free, with no installation and no account.
</p>

---

MADAME takes the taxonomic profiles that 16S and shotgun pipelines produce (QIIME 2, DADA2, MetaPhlAn, Kraken/Bracken, MGnify, BIOM) and turns them into figures and tests in a few clicks. It runs several differential-abundance methods side by side, combines them into a consensus, interprets the hits against published signatures, and exports processed tables and R and Python examples for selected steps. Several statistical modules have reference comparisons (see [Validation](#validation)).

MADAME belongs to the [Pavlopoulos lab](https://github.com/PavlopoulosLab) toolset, next to [Flame](https://github.com/PavlopoulosLab/Flame), SRAscout, NORMA and Arena3D<sup>web</sup>.

## What it does

The path across the top follows an analysis in five numbered steps: **Load data**, **Check data**, **Explore**, **Compare groups** and **Report & export**. The pages of the open step are listed on the left, every page ends with a button for the next step, and each step keeps its number and shows whether you visited it, whether its automatic checks passed, or whether something needs a look. **Advanced analyses** holds four topics: community ecology, statistical modelling, data integration and specialised profiles. The menu says beforehand what a page still needs, such as another file. **Find** (⌘ K or Ctrl K) searches pages, single analyses (for example the five forms of PERMANOVA), samples and taxa. A click on the data in the header opens a short summary of them. **Help** and **About** (last update, how to cite) are in the header of every page.

The header shows the open data as a small picture of their composition, with their name and number of samples. Under each page title one sentence states the settings of the analysis: samples, groups, taxonomic level, filters and cut-offs. Every phrase marked yellow is a button that opens Settings at that point. On a phone the sentence folds into one line that opens on a tap.

**Check data** gives two separate verdicts. *Input quality* says which samples are left out and why, and how to fix what needs attention. *Study design* says what the chosen comparison can show, with the same checks as the Differential abundance page, or that nothing was assessed because no groups are compared. **Clean up metadata** shows missing values and adds a cleaned field while keeping the original. **Robustness analysis** (under Compare groups) repeats a comparison under other filters. **Compare settings** (under Report & export) compares named settings for the current dataset or exports a recipe with rank, depth, prevalence, detection and FDR thresholds. Branches expire when other data are loaded or the page is reloaded.

### From data to a reproducible result

1. Load a table and metadata. On Check data, review sample identifiers and exclusions.
2. Open Compare groups → Differential abundance. Define independent groups or a design formula. Inspect study design warnings, model assumptions and the method-specific results.
3. For independent groups, download CLR uncertainty for pointwise intervals and leave-one-out direction stability. The consensus is exploratory. Per-method correction does not guarantee FDR control over consensus calls.
4. Save SVG snapshots with **Add to ZIP**. In Report & export, review the snapshots and download the archive. Keep it private if samples, metadata or lists identify participants.
5. Extract the files and open `analysis.madame.json` in MADAME. Check `manifest.json` for hashes and build provenance. Review the scripts before running them. The archive excludes separate meta-analysis studies and external backend state.

[Scientific interpretation, validation limits and release checklist](docs/verification.md)

| Section | Views | Highlights |
|---|---|---|
| **1 Load data · 2 Check data** | Your files · Published studies · Tutorials · Search MGnify · Data check · Clean up metadata · Marker genes · Read mapping · Contamination · Batch correction · Absolute abundance | Absolute abundance from a measured microbial load (flow cytometry, qPCR) or a spike-in, with optional QMP rarefaction: load by group, absolute composition, and taxa that change in proportion but not in amount (or the reverse). Marker genes (16S / 18S / ITS): chloroplast, mitochondria, unassigned and off-target removal, a classification-confidence filter (QIIME 2 taxonomy.tsv), 16S copy-number correction with rrnDB 5.10, UNITE and PR2 lineages, DADA2 sequence IDs converted to QIIME 2 MD5 IDs and ASV matching across studies. Tables, BIOM, QIIME 2, MetaPhlAn, DADA2, MGnify, Kraken/Bracken and CoverM formats; HUMAnN and PICRUSt2 functional tables; Newick phylogenies; viral annotations (geNomad, CheckV, iPHoP, BACPHLIP, PhaTYP, vConTACT2); lineage harmonisation (SILVA, Greengenes, GTDB, MetaPhlAn); taxonomy browser; rarefaction; sample subsetting by metadata rules; seven real public datasets (GlobalPatterns, throat of smokers and nonsmokers, diet swap, American Gut, two colorectal-cancer metagenome sets, obese/lean twins). Breadth-of-coverage detection filter, length normalisation, mapping rates and QUAST statistics. MMUPHin-style batch correction. Search of MGnify's analysed studies by keyword and biome, with one-click import of a study's taxonomic table and sample metadata (SRAscout linked for raw-read projects). decontam-style contaminant scores (prevalence, frequency, combined) and mock-community checks. |
| **3 Explore**, and under *Advanced analyses*: community ecology and specialised profiles | Composition (with Krona and core microbiome) · Diversity (alpha diversity, beta diversity, metadata associations) · Community types · Sample explorer · Taxon explorer · Networks (with pattern search) · Source tracking · Functional profiles · Resistome · MAGs · Strain sharing · Virome | FEAST source tracking. Strains: strain sharing (same person, related, unrelated) from StrainPhlAn trees or inStrain popANI, with per-species thresholds and sharing rates. Resistome: antimicrobial resistance genes from RGI (CARD, contigs or reads) and AMRFinderPlus, by drug class and mechanism, group tests per drug class, genes on plasmids (geNomad), genomes carrying them, and the resistome as a dataset for every view or as a second table to link genes to taxa. Core microbiome: prevalence × detection heatmap, the core of each group and the taxa all groups share. Pattern search: taxa that follow a chosen taxon, a numeric variable or a trend across ordered groups. ITS / 18S guidance (unidentified fraction, ITS length variation, UNITE species hypotheses). Stacked bars and clustered heatmaps at any rank; synchronised Krona sunbursts; alpha diversity (incl. Faith's PD) and breakaway richness estimates with betta group tests, PCoA or NMDS (stress reported) with Bray–Curtis, Jaccard, Aitchison and UniFrac (uploaded Newick phylogeny, or a taxonomy tree), multi-term PERMANOVA with strata; robust Aitchison PCA biplots (gemelli RPCA) and db-RDA with metadata arrows; Dirichlet-multinomial community types; MAG quality (CheckM2, MIMAG), novelty (GTDB-Tk), metabolic potential (DRAM) and growth rates; heat trees, LEfSe-style cladograms and LEfSe LDA scores with iTOL export; co-occurrence networks (SparCC with permutation FDR, CLR correlation, proportionality) with modules, hubs, differential networks between groups (experimental) and twelve layouts (d3 and cytoscape.js); functional profiles from HUMAnN and PICRUSt2 with per-taxon contributions; viromes: vOTU tables (e.g. CoverM) annotated with geNomad (ICTV hierarchy realm → family → vOTU), CheckV (MIUViG quality filter), iPHoP (hosts), BACPHLIP or PhaTYP (lifestyle) and vConTACT2 (clusters), with viral abundance by host, a host-level table for every view, the temperate-phage fraction, virus–host coupling against the bacteriome, a virus–host network and its structure (NODF nestedness and modularity against null models; host ranges from iPHoP, virus–host pairs or host-range matrices), and the share of proviruses. |
| **4 Compare groups**, and under *Advanced analyses*: statistical modelling | Differential abundance (with heat tree) · Multiple groups · Taxon-set enrichment · Robustness analysis · Taxon lists · Machine learning · Longitudinal analysis · Power and sample size | CLR + Welch t, Wilcoxon, ALDEx2-like and LinDA-like tests with a vote and Robust Rank Aggregation (a taxon is called when at least two and at least half of the methods find it in one direction, more than in the other, and the median effect has that direction); design formulas with covariates and blocking; optional ANCOM-BC2, MaAsLin 3, LinDA and ALDEx2 runs in R. Taxon-set enrichment against BugSigDB and microbial traits. SIAMCAT-style elastic-net classifiers with cross-validated ROC and PR curves, feature weights, a confounder screen and cross-study validation; random forests with out-of-bag error, confusion matrix and permutation importance. Three or more groups: Kruskal–Wallis with all pairwise contrasts, pairwise PERMANOVA and group × time slopes. Trajectories, volatility, distance to baseline and ICC for repeated measures; community dynamics: trajectory clusters, and stability and recovery after a disturbance. Power and sample size (experimental) from the loaded data as a pilot (per-taxon fold-change power and PERMANOVA power by resampling). |
| *Advanced analyses*: data integration | Meta-analysis · Multi-omics | A second table on the same samples (metabolites, host genes, proteins): Mantel and Procrustes agreement, taxon–feature correlations (heatmap and bipartite network) and sparse PLS. Random-effects meta-analysis (REML or DerSimonian–Laird) across cohorts, with I², forest plots and leave-one-out. |
| **5 Report & export** | Methods & exports · Reporting checklist (STORMS) · Compare settings · API | STORMS reporting checklist filled from the session (export Markdown / TSV). Every figure has a Colours menu (its own palette or hand-picked colours; app-wide palettes and heatmap scales). UpSet and Venn comparison of taxon lists; “Open in” Arena3D and NORMA through their APIs, and file exports to Arena3D (multilayer) and NORMA, from every network-shaped result (co-occurrence, group comparison, lists, enrichment sets, function–taxon, multi-omics) and to iTOL for trees (zip bundle, or direct upload with an iTOL API key); generated R (phyloseq, vegan, ALDEx2, ANCOM-BC2, MaAsLin, LinDA) and Python scripts with an auto-written methods paragraph and its references; an interactive REST API explorer. |

Across all views:

- **One linked taxon selection**: click a taxon in any figure to select it everywhere.
- **Every figure has the same toolbar**: **Style** (label, axis and legend sizes, font, bold, point size, line width, opacity, gridlines, legend position, width), **Colours** (its own palette or hand-picked colours per series; app-wide palettes and heatmap scales), **Export** (PNG with DPI, SVG, vector PDF, JPEG, WebP at journal column widths; every export asks whether the background should be transparent), **TSV** (the data behind it) and full screen. Style and colours are remembered per figure and carried into exports.
- **2D and 3D**: the ordinations (PCoA, NMDS, RPCA, db-RDA, trajectories, batch correction, meta-analysis and sample map) and the networks have a 2D/3D switch. Drag a 3D plot to turn it, or use the buttons; exports keep the angle you chose. Groups can be drawn as convex hulls, as fog clouds (kernel density) or as points only.
- **Short pages**: longer explanations open from the small **i** buttons (point, tap or Tab to them), sections fold with the arrow beside their title, and pages with several analyses have tabs.
- **Help**: a searchable manual with every input format (with downloadable examples and the commands that produce the files), every analysis, an FAQ and a glossary; each view links to its own help.
- **Phones and tablets**: the pages of a step and the sections of a page share one menu, the settings fold into one line, the header slides away while scrolling, and charts keep a readable size and scroll sideways or open full screen.
- **Sessions**: ⤓ Save writes one `.madame.json` file with the data, settings, selections, lists and figure styles; ⤒ Open restores it on any computer, without uploading anything.
- **Community tests**: PERMDISP, ANOSIM and MiRKAT kernel association tests under Diversity; indicator species (IndVal) on Multiple groups; coda4microbiome-style log-ratio signatures on Machine learning; the Sloan neutral community model as an advanced section of Core microbiome. Each is validated against its R package (`validation/permdisp`, `assoc_tests`, `indval`, `logratio_balances`, `neutral_model`).
- **Filters**: prevalence, depth, low-count (N reads in a share of samples) and low-variance (IQR, SD, CV) filters, all written into the methods text.
- **Accessibility**: keyboard-operable controls and sortable tables, a skip link, visible focus, and reduced motion on request. Formal accessibility conformance remains to be tested.
- **Share links** that carry the analysis settings (or, opt-in, a stored snapshot of the data); light and dark themes.

## Input formats

Processed tables only (no FASTQ), up to 200 MB per file (above 20,000 features × 1,000 samples, features seen in one sample or beyond the 20,000 most abundant are removed on loading, with a note of the reads they held). Only the abundance table is required. Every file is checked before it is read, for its extension and for its contents: a spreadsheet, an archive, a `.qza`, raw reads or the wrong kind of table is refused with a message that says what is wrong and what to do. The REST API applies the same check to the files it receives. The in-app **Help** page has an example of each format and the commands that produce it.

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

## Deployment

`deploy/` has Dockerfiles (with and without the R methods), a docker-compose file with automatic HTTPS (Caddy), an nginx example, a systemd unit and notes on health checks and uptime monitoring. See [deploy/README.md](deploy/README.md).

## Quick start

The public server is https://madame.pavlopouloslab.info/. To run MADAME on your own computer:

Requires Node.js 22 or newer (24 recommended).

```bash
git clone https://github.com/PavlopoulosLab/Madame.git
cd Madame/app
npm install
npm run dev
```

Open http://localhost:5178. A simulated IBD vs control dataset loads on first visit. **Load data** offers seven published datasets (one click each) and ten simulated tutorial datasets (time course, low biomass with blanks and mocks, functions, multi-omics, virome, strains, microbial loads, resistome, MAGs). The **Help** page documents every input format.

To build once and serve the app, the REST API and the public-data relay together on http://localhost:8787:

```bash
npm run build
npm start
```

`npm test` runs the statistics and parser self-test.

### Optional R backend

The **Differential abundance** page can also run **ANCOM-BC2**, **MaAsLin 3**, **LinDA** (with a random intercept) and **ALDEx2** `aldex.glm` on the server and add them to the consensus. It is opt-in: data leave the browser only after an explicit consent tick, user text is never evaluated in R, and job files are deleted when the job ends. It needs R ≥ 4.4 with ANCOMBC, maaslin3, MicrobiomeStat, ALDEx2, phyloseq and jsonlite. To install them into a local library that the server finds by default:

```bash
cd validation && Rscript install.R && Rscript -e '.libPaths(c("Rlib", .libPaths())); BiocManager::install("maaslin3", lib = "Rlib")'
```

Configure with `MADAME_R=off`, `MADAME_RSCRIPT`, `MADAME_R_LIBS` and `MADAME_R_TIMEOUT_S`.

### REST API

`npm start` also exposes a stateless API under `/api/v1`: upload a table and get processed data, diversity, differential abundance and the consensus as JSON. The OpenAPI description is at `/api/v1/openapi.json`, and the **API** page in the app lets you try every endpoint. See [`app/README.md`](app/README.md#rest-api) for details.

The differential endpoint accepts the same design settings as the browser. Enable a model with a main field, covariates, an optional subject block and a standardisation choice. Invalid or underdetermined models return an error. When a design is enabled, the report omits unadjusted alpha and beta tests. Composition JSON retains relative abundances and adds values on the selected scale. Composition TSV uses that scale.

### Preparing figures and methods

Use **Export** on a chart to choose an 85 mm or 180 mm publication ZIP with an editable SVG, a 600 dpi PNG on white, a caption and workspace methods. **Methods & exports** opens the analysis archive and Markdown download. Pinned figures retain the settings in effect when captured. Review chart labels, identifiers and method details before sharing.

### Security and deployment

By default `npm start` listens on `127.0.0.1` only. To serve other machines, keep that address, put a reverse proxy with HTTPS on the same machine and set `MADAME_TRUST_PROXY=1` (so rate limits see client addresses; the number is how many of your own proxies stand in front, see [`deploy/README.md`](deploy/README.md)). Set `MADAME_HOST=0.0.0.0` only in a container or private network where nobody but the proxy reaches the port; otherwise visitors can go around the limits. Limits "per address" count an IPv6 /64 network as one address.

- **Your data stay in the browser.** Analyses run there. Data leave it only when you ask for it: you create a snapshot link, run the optional R methods, send files to the REST API (also from the API page), or send a network or tree to Arena3D, NORMA or iTOL.
- **Headers.** The app is served with a strict Content Security Policy (scripts and network calls from its own origin only, no framing), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
- **Public-data relay.** It only reaches MGnify (and SRAscout for the API relay), with a 30 s timeout, a size cap, a bounded queue, a bounded cache and a limit per address (`MADAME_RELAY_PER_MIN`, default 120). Large tables are passed on as they arrive, never held whole in memory. Upstream responses are always relayed as JSON or plain text, never as HTML.
- **Snapshot links.** Rate-limited per address (`MADAME_SHARE_PER_HOUR`, default 20, to create; `MADAME_SHARE_READS_PER_HOUR`, default 300, to open). Storage is capped by `MADAME_SHARE_TOTAL_MB` (1024) and `MADAME_SHARE_MAX_FILES` (2000), one address can store `MADAME_SHARE_PER_DAY` (50) snapshots and `MADAME_SHARE_MB_PER_DAY` (200) megabytes a day, and each snapshot, as stored, is capped by `MADAME_SHARE_MAX_MB` (20). The share dialog shows how long this server keeps snapshots (`MADAME_SHARE_DAYS`, default 30, at most 365) before anything is uploaded. A reverse proxy has its own upload limit, so raise both together. Turn snapshots off with `MADAME_SHARE=off`. Delete tokens are accepted in the `Authorization` header only.
- **R backend.** Jobs run one at a time from a bounded queue: `MADAME_R_MAX_QUEUE` (10) waiting jobs, `MADAME_R_PER_IP` (2) per address and `MADAME_R_PER_HOUR` (30). No user text reaches R; all names are replaced by safe tokens. Job files are readable only by the server's user and are deleted when the job ends or the server restarts.
- **External tools.** “Open in Arena3D / NORMA / iTOL” is relayed by the server to those hosts only, after the user confirms; returned links are accepted only on the tool's own site (`MADAME_SEND_PER_HOUR`, default 60). iTOL API keys are forwarded once and never stored.
- **Heavy computations** (differential abundance, SparCC, permutation tests, ML, breakaway, DMM, ordinations, batch correction) run in Web Workers with progress bars and cancel buttons, so the page stays responsive.
- **Analysis API.** Limited to `MADAME_API_PER_MIN` (120) requests per address, 25 MB per request and `MADAME_API_MAX_CELLS` (5 million) table cells. Analyses run in up to `MADAME_API_WORKERS` (2) worker threads, each with `MADAME_API_MEMORY_MB` (512) of memory and `MADAME_API_TIMEOUT_S` (120) seconds, so one large request does not stop the site. The API answers 429 when `MADAME_API_MAX_QUEUE` (10) analyses are waiting, or when one address already has `MADAME_API_PER_IP` (4) in progress. Server errors are logged, not echoed to clients.
- **Uploads.** All uploads being received or processed share `MADAME_UPLOADS_MB` (200) of memory, and one address can use half of it. Above that the server answers 503 or 429 instead of running out of memory.

## Validation

Three questions are answered separately. *Numerical agreement*: does MADAME compute the same as the reference software (table below)? *Calibration*: do the methods keep their error rates on realistic tables ([reliability report](validation/RELIABILITY.md))? *Generalisation*: does a finding hold in studies that were not used to find it? The first does not imply the other two. What leaves the browser was tested as well ([privacy report](validation/PRIVACY.md)). Every method and tool that the app cites is listed with its DOI and PubMed ID in [docs/REFERENCES.md](docs/REFERENCES.md).

How often is a consensus call wrong? In simulated 16S tables with 50 samples per group, equal depth and independent samples, about 4% of the calls of two votes were false, and three votes gave 2 to 3% with fewer true changes found. Votes do not repair a flawed design: groups with different read depth, an ignored batch or several samples per subject gave many false calls under every vote rule. MADAME warns when the mean depth of the groups differs by more than 1.5-fold.

Read the reliability report for the simulation scenarios, method compatibility and limitations. From `app/`, run `npm run benchmark:da` to repeat the 5,000-table comparison. State what the values are (read counts, proportions, signal intensities or absolute abundances) in the upload form or with the API field `measure`; whole numbers alone cannot tell. The browser excludes count-dependent differential models on anything but read counts and excludes the unblocked prevalence model for paired designs.

The table below summarizes repository validation reports. Run `npm run validate` from `app/` for the four two-group regression fixtures, numerical checks and simulations. This compares saved outputs without starting R.

| Module | Reference | Result | Report |
|---|---|---|---|
| Differential abundance | ALDEx2, MicrobiomeStat::linda, `t.test`, `wilcox.test` | CLR-t identical; Wilcoxon p-values within 2e-7 and LinDA-like effects within 1e-8; ALDEx2-like within ALDEx2's own Monte Carlo noise | [report](validation/REPORT.md) |
| Design formulas | `lm`, `glm`, `aldex.glm`, `linda(formula)`, `vegan::adonis2` | linear and logistic models identical; LinDA-like within 1.2e-8; PERMANOVA equal to six digits; ALDEx2-glm-like within its Monte Carlo noise | [report](validation/design/REPORT.md) |
| Enrichment | TaxSEA, `ks.test` | KS statistics, p-values and FDR identical | [report](validation/enrichment/REPORT.md) |
| Longitudinal | q2-longitudinal definitions, `lm`, `lmer` | identical; intraclass correlation within 1.2e-7 | [report](validation/longitudinal/REPORT.md) |
| Contamination QC | decontam | scores and calls identical | [report](validation/decontam/REPORT.md) |
| Meta-analysis | metafor `rma` | DerSimonian–Laird estimates and p-values identical; REML and Hartung–Knapp within 1e-9, prediction limits within 5e-9, 95% limits of the z-test within 4e-8 | [report](validation/meta/REPORT.md) |
| Machine learning | glmnet, pROC, PRROC, SIAMCAT | coefficients within 2.5e-7; AUROC and DeLong CI identical; CV AUROC matches SIAMCAT on real data | [report](validation/ml/REPORT.md) |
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
