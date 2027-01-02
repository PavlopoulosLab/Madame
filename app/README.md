# The MADAME app

**M**icrobiome **A**nalysis, **D**ata integration, **A**nnotation, **M**eta-analysis and **E**xploration. The README of the repository describes what MADAME does; this page is for people who work on the code.

The public server is https://madame.pavlopouloslab.info/.

By default MADAME processes tables **in your browser**. Settings links include filters, excluded sample IDs and saved lists. A session file keeps edited data and up to 20 named sets of settings. Full snapshots upload the dataset after confirmation. The API, optional R backend and external services can also transfer data.

## Run

```bash
cd app
npm install
npm run dev        # http://localhost:5178 (/api and /relay are forwarded to npm run api)
npm run build      # static build in dist/
npm run preview    # serve dist/ on :5179, with the same forwarding
npm run api        # REST API on :8787 (npm run dev forwards /api to it)
npm start          # production: web app + REST API + relay for public sources on :8787 (run npm run build first)
npm run typecheck  # types of the app, its server and the tests (a build leaves out the tests)
npm test           # tests of statistics, file readers, texts and menu (Node)
npm run validate   # scientific and data integrity regressions
npx playwright test # tests in a browser, after npm run build, with Chromium available
npm run benchmark:table
```

On first load it opens a built-in **simulated** IBD vs control 16S dataset (50 samples, 61 genera, SILVA 138 names). More simulated examples are under Guided examples on the **Load data** page, for example an antibiotic time course (16 subjects × 6 time points) and a low-biomass study with blanks and mock communities. It is not real data. Effect directions follow the IBD literature, so every view has something to show.

## What works

| Area | Status |
|---|---|
| **Home** | What MADAME is, a preview of the loaded dataset, the five steps from a table to a report, and the advanced analyses. Three ways in: *Analyse your data*, *Explore published studies*, *Try an example*. |
| **Menu** | Five steps (load, check, explore, compare, report) and, under *Advanced analyses*, four topics: community ecology, study design, data integration, specialised profiles. Every page has one place; a step only names *related* pages. The whole tree is in `src/app/navigation.ts` and is checked by `src/test/bugs_navigation.ts`. Ids are the addresses (`#ml`, `#workflow`) and never change; earlier names of a page (`was`) still work in *Find*. |
| **Inputs** | TSV/CSV (features × samples, optional taxonomy column), BIOM-TSV, BIOM 1.0 JSON, BIOM 2.1 (HDF5), the ZIP file that Qiita gives for a table, QIIME 2 exports (feature table, `taxonomy.tsv`, metadata with `#q2:types`), MetaPhlAn merged tables, DADA2 seqtab (auto-transposed), MGnify taxonomy tables, Kraken/Bracken-style combined tables. 200 MB limit per file; tables over 20 million cells are reduced on loading. |
| **Sample subsetting** | Settings, Samples, *Filter samples*: keep samples by metadata rules (pick levels of a categorical field with live counts and an invert option, or a numeric range); rules combine with AND. Check data page: untick individual samples to exclude them. The subset is applied **before** filtering and normalisation, so prevalence filters, CLR, diversity, PERMANOVA, differential tests, enrichment, networks and longitudinal views all use only the kept samples. Comparison groups that disappear are re-picked automatically. The subset travels with share links, is described in the generated R script, and is accepted by the REST API (`settings.filters`, `settings.excluded`). |
| **Harmonisation** | Lineage parsing (Greengenes/GG2, SILVA 132/138, GTDB `d__`, MetaPhlAn `\|`, MGnify `sk__`, positional). Uninformative names (uncultured, `g__`, …) become “unclassified <parent>”. Collapse to any rank; prevalence, detection and depth filters (the default depth cut-off adapts to the data); relative / CLR / rarefied / raw. |
| **QC** | Per-rank taxonomy coverage, rarefaction curves (expected richness, Hurlbert), metadata table. |
| **QC (contamination)** | Auto-detects the sample-type field (blanks / negative controls, mocks / positive controls), DNA concentration and batch; click a value to change its role. Contaminant scores follow **decontam** (Davis et al. 2018): prevalence (one-sided `prop.test`, mid-p Fisher for small counts), frequency (1/DNA-concentration model F-ratio), combined (Fisher), either/both; per-batch with minimum combination. Views: library sizes by sample type, score histogram, prevalence in blanks vs samples, frequency vs DNA concentration with both model fits, a score table with manual overrides, **mock-community QC** (ZymoBIOMICS D6300 preset or a custom expected composition: detected members, share of unexpected reads, Bray–Curtis to expected) and a ready-to-copy methods sentence (taxa removed and their read share, as the 2025 low-biomass guidelines ask). One click **removes the flagged taxa** (feature-level, so it works at any rank) and/or **excludes the controls** from every other tab. The QC view itself always uses the full data. Built-in **low-biomass QC example** (36 samples, 8 blanks, 4 Zymo mocks, 2 batches, 9 spiked reagent contaminants). **Validated**: scores identical to decontam 1.32 (differences around 1e-12), identical calls for prevalence / frequency / combined, with and without batches (`../validation/decontam/REPORT.md`). |
| **Composition** | Stacked bars (samples or group means), heatmap and TSV exports on the selected scale. CLR applies to the heatmap while bars remain relative. Heatmap clustering runs in a worker and uses Euclidean distance for samples and correlation distance for taxa. A **Hierarchy** card switches between treemap, icicle and a Pavian-style Sankey (all samples or one group; abundance cut-off). |
| **Krona** | Zoomable sunburst. Two panels side by side (any group or sample) with synchronised zoom and a breadcrumb. |
| **Alpha diversity** | Observed, Shannon, Simpson, Chao1, Pielou, Faith's PD (with a tree); estimates of total richness; box + jitter plots; Kruskal–Wallis and pairwise Wilcoxon. |
| **Beta diversity** | Bray–Curtis, Jaccard, Aitchison, UniFrac (with a tree); PCoA (axes 1–3), NMDS, robust Aitchison PCA and db-RDA, in 2D or 3D, with convex hulls or fog clouds (kernel density) behind the groups; PERMANOVA (199 to 9,999 permutations, or automatic; pseudo-F, R², p); PERMDISP, ANOSIM and MiRKAT. |
| **Sample clustering** | Hierarchical clustering of samples (UPGMA, complete, single or Ward) on Bray–Curtis, Jaccard or Aitchison distance, drawn as a rectangular or circular dendrogram with group-coloured leaves. |
| **Differential abundance** | 4 methods: CLR + Welch t; Wilcoxon on proportions; ALDEx2-like (ALDEx2's algorithm: 128 Dirichlet instances, log2 CLR, expected BH, `diff.btw`); LinDA-like (MicrobiomeStat::linda's algorithm: winsorisation, pseudocount, log2 CLR, OLS, mean-shift bias). **Validated** against the R packages on 4 datasets: CLR-t, Wilcoxon and LinDA-like are numerically identical to R; ALDEx2-like agrees within ALDEx2's own seed-to-seed noise (`../validation/REPORT.md`, rerun with `../validation/run_all.sh`). BH FDR per method. **Consensus** (`consensusCall` in `src/lib/methods/da.ts`): a taxon is called when at least two and at least half of the methods find it in one direction, more than in the other, and the median effect has that direction; a method without an estimate has no vote but counts in the total. Robust Rank Aggregation is shown beside it, with ties at the largest rank of the tie and missing p-values last (checked in `../validation/rank_aggregation`). Volcano (box-select), UpSet, methods × taxa heatmap, sortable table, and **Alternative views** of the same results: diverging bars, bubble grid (size = −log10 FDR), bump chart (per-method ranks) and forest plot (per-method effect with approximate 95% interval), each with Top N, order-by and hits/all/selected controls. |
| **Design formulas** | Settings, Compare, *Design formula*. Choose a variable of interest (categorical: level B vs reference A, with all levels in the model; numeric: log2 fold change per SD), any covariates (numeric or categorical), and an optional pairing / repeated-measures block (subject ID, fitted as a fixed blocking factor). Samples with missing values are dropped and counted. Four covariate-adjusted methods replace the two-group set: CLR linear model (MaAsLin-style), ALDEx2-glm-like (`aldex.glm`), LinDA with the formula, and a prevalence logistic model with log read depth (MaAsLin 3-style; votes but is not averaged into the effect). Same vote + RRA consensus. Diversity adds a multi-term PERMANOVA for the design (adonis2 `by = "terms"`, permutations within blocks) and a **variance explained by metadata** chart (single-variable R² for every field). The R script of the page *Report* uses the same formula (`ancombc2`, MaAsLin 2 with random effects, `linda` with `(1 | block)`, `adonis2` with strata). **Validated**: CLR-LM, prevalence and LinDA identical to `lm`, `glm` and `linda(formula)`; ALDEx2-glm-like within `aldex.glm`'s own seed noise; PERMANOVA R²/F identical to `adonis2` (`../validation/design/REPORT.md`). |
| **R backend (optional)** | Differential abundance, section *Reference R packages*: run **ANCOM-BC2**, **MaAsLin 3** (abundance and prevalence), **LinDA** with a random intercept and **ALDEx2** `aldex.glm` on exactly the current analysis (kept samples, rank, design formula or two-group contrast) on the MADAME server. Results join the consensus as extra methods (columns, UpSet, volcano). ANCOM-BC2 taxa failing its pseudo-count sensitivity analysis count as not significant. Opt-in: the processed table and model variables leave the browser only after an explicit consent tick; job files are deleted when the job ends and results kept in memory for 1 h. No user text is evaluated in R: fields, levels, samples and taxa are replaced by safe tokens and a fixed script (`server/r/run_methods.R`) builds the formulas. Jobs run one at a time with a timeout. API: `GET /api/v1/r/status`, `POST /api/v1/r/jobs`, `GET /api/v1/r/jobs/{id}`. Configure with `MADAME_R=off`, `MADAME_RSCRIPT`, `MADAME_R_LIBS` (defaults to `../validation/Rlib` when present) and `MADAME_R_TIMEOUT_S`. Needs R ≥ 4.4 with ANCOMBC, maaslin3, MicrobiomeStat, ALDEx2, phyloseq and jsonlite (`../validation/install.R`, then `BiocManager::install("maaslin3")`). |
| **Meta-analysis** | A workspace of studies (add the current dataset with its comparison, or load the built-in **4-cohort IBD example**; each study's comparison field and levels are editable). Each study is analysed separately at the same rank: log2 effect = difference of mean CLR with a Welch SE, optionally LinDA bias-corrected (default). Taxa are matched across studies by harmonised names (SILVA suffixes, split genera, synonyms) and pooled with a **random-effects model** (REML or DerSimonian–Laird, z-test or Hartung–Knapp, as `metafor::rma`) when present in ≥ k studies. Output: pooled log2FC with 95% CI, BH FDR, Q, I², τ², sign consistency and **leave-one-study-out** robustness. Views: summary forest plot, per-taxon forest plot with study weights, a studies × taxa effect heatmap, a **study vs condition batch check** (PCoA and PERMANOVA R² of study and of condition on the pooled data), a full table with TSV export, and a methods paragraph. **Validated**: pooling identical to metafor 5.2.1 (DL to 1e-14; REML to 1e-9 at full precision), and the whole pipeline identical to an independent R recomputation (`../validation/meta/REPORT.md`). Shared and study-specific taxa, and how the pooled result changes with another test or without one study (`../validation/cross_study/REPORT.md`). Studies are kept in memory; share links leave them out, and a session file holds them only when it is saved with computed results. |
| **Prediction** (machine learning) | The page *Prediction* in Compare groups: SIAMCAT-style classifier of group B vs A. Features are filtered by abundance, `log.std` normalised (log10 with pseudocount 1e-5, z-score with the 10% SD quantile floor), and fitted by elastic-net logistic regression (coordinate descent, identical to glmnet) with lambda chosen by inner 5-fold CV on AUROC. Repeated stratified (or subject-blocked) outer CV; ROC and precision–recall curves, AUROC with DeLong 95% CI (identical to pROC), average precision, per-sample predictions, feature weights with robustness across folds, a confounder screen of the metadata, and cross-study train/test and leave-one-study-out using the meta-analysis workspace. *Classification* also fits a random forest or a log-ratio signature. *Compare models*: LASSO, elastic net, ridge, random forest, linear and RBF support vector machines and gradient boosted trees on the same splits, with parameters that are automatic, fixed or searched inside the training folds. *Candidate biomarkers*: the taxa that several of these models share. *Cross-study validation*: within a study, from one to another, and leaving one study out. What identifies a study is said once per dataset (`lib/core/studyIdentity.ts`): known from the source, or confirmed by the user when a field is only named like a study; centres, batches and countries are called domains, and sex or age classes subgroups. A DOME-style reporting paragraph is generated. Validation: `../validation/ml/REPORT.md`, `../validation/model_comparison/REPORT.md`, `../validation/cross_cohort/REPORT.md`. |
| **Enrichment** | Taxon-set enrichment, TaxSEA-style: a two-sided Kolmogorov–Smirnov test of each set's members against the ranking of annotated taxa (exact p with ties), plus one-sided Fisher over-representation among consensus ↑/↓ calls, with BH within each library. **Validated: identical to the TaxSEA R package** (`../validation/enrichment/REPORT.md`). Libraries (read from GitHub on request, not part of MADAME): **BugSigDB v1.4.0** (11,918 signatures, CC BY 4.0), turned into condition-level sets (taxa reported in ≥ N signatures, filterable by host and body site), and Madin et al. 2020 genus traits (oxygen, Gram stain, sporulation, motility). Views: dot plot, GSEA-style running-score/barcode plot, all-sets table, a **replication view** (how often each of your taxa is reported up or down for the matching condition, with an agreement %), the **most similar published signatures** (direction-aware Fisher, linked to BugSigDB and PubMed) and community trait profiles. Name harmonisation covers SILVA/Greengenes vs current NCBI names. The browser builds the libraries from the public files; `../enrichment/build_libraries.py` checks them. |
| **Lists** | Up to 10 taxon lists, built from the selection, consensus ↑/↓, each method's hits, top-abundant taxa, “all methods agree”, or pasted lists. Rename, select or delete them, or export them as CSV; they are kept in the browser. Compare 2 or more lists with UpSet, a Venn diagram (2–3 lists), a Jaccard similarity heatmap or a **list–taxon network**. Set operations: union, intersection, in exactly one list, only in list X. Results can be copied, downloaded, selected in all views or saved as a new list. A membership matrix shows abundance and the differential call per taxon. Ideas borrowed from Flame's multi-list comparison. |
| **Longitudinal** | Subject, time and between-subject group are auto-detected (editable), and the baseline can be chosen. Views: sampling-design matrix; **taxa over time** (small multiples, thin subject lines and group mean ± SE; CLR, % or change from baseline); alpha diversity over time; **distance from baseline** (disturbance and recovery) and **volatility** (first distances with ± 2/3 SD control limits, as q2-longitudinal); **PCoA trajectories** (per subject with arrows, or group centroids per time point); composition over time (stacked areas per group); a **taxon dynamics** table (individuality ICC, volatility, maximum change from baseline). One click sets up within-subject tests in the design-formula engine (`~ time + subject`, as a trend or each time point vs baseline). Built-in **time-course example**: simulated antibiotic vs placebo, 16 subjects × 6 time points. **Validated**: distances identical to `vegan`, ICC equal to the `lme4` variance-component ICC, trend test identical to `lm` (`../validation/longitudinal/REPORT.md`). |
| **Heat tree** | Radial or tidy tree from kingdom to the chosen rank. Size = abundance, colour = log2 median ratio, grey = not significant (Wilcoxon at every node, metacoder style). |
| **Cladogram** | LEfSe-style circular cladogram: rank rings, nodes coloured by the group they are enriched in, significant clades shaded and lettered with a key, and an effect-size cut-off. |
| **Taxonomy browser** | (Check data page) Collapsible, searchable taxonomy tree with abundance bars, per-group means, "expand to rank" and TSV export. |
| **Network** | Co-occurrence networks: Pearson or Spearman on CLR (BH FDR), proportionality ρ or SparCC; prevalence filter, with CLR recomputed among the kept taxa. Modules by label propagation; hubs table. Interactive viewer: twelve layouts, 2D or 3D, zoom/pan/drag, neighbour highlighting, colour by module, phylum or differential call, size by abundance or degree. **Side-by-side group networks** on a shared layout, with shared and group-specific edge counts. Exports: edge list, Cytoscape JSON, GraphML, NORMA network + annotation (modules or phyla). |
| **Shared links** | A **Share** button in the top bar. Settings links (the default) put the analysis state in the URL; snapshot links (opt-in) store the data on the server. See *Shared links* below. |
| **Linked selection** | Clicking taxa anywhere (bars, heatmap, Krona leaves, volcano, UpSet bars, heat tree, tables) updates one shared selection. Copy it from Settings. |
| **Public data** | *Featured studies*: published datasets, one click. *Search MGnify*: MGnify's analysed studies by keyword and biome; loads a study's taxonomy TSV with its sample metadata (joined on run accession), with no upload. *curatedMetagenomicData*: search, completeness of the metadata before a study is opened, and profiles from ExperimentHub. *Qiita*: search by word; the files are downloaded at Qiita and opened in MADAME. |
| **Reproducibility** | Downloads of the processed counts, taxonomy, metadata, relative abundances and CLR values. Generated R script (phyloseq, vegan, ALDEx2, ANCOM-BC2, MaAsLin 2, LinDA) and Python script (scikit-bio, scipy), plus a methods paragraph matching the current settings. |
| **Figures** | An Export dialog on every figure: PNG, SVG, vector PDF (jsPDF + svg2pdf), JPEG and WebP. Resolution 96–1200 dpi (the DPI is written into the PNG); width natural, 85, 120 or 180 mm (journal columns); background white, theme or transparent; “light colours” renders print-ready figures even from dark mode. Choices are remembered. TSV of the data behind each figure. Colour palettes for all figures: MADAME, colour-blind safe (Okabe–Ito + Tol), vivid, pastel, Tableau 10, ColorBrewer, Nature, Lancet, Viridis, greyscale. |
| **Editing and sessions** | Values, metadata and taxonomy can be corrected by hand and undone; the session and the methods text record the edits. Session files restore an analysis. Up to six analyses stay open in one tab (`MAX_OPEN` in `src/app/workspace/workspace.ts`), each with its own settings, selected taxa, text and page. MADAME asks before work that is not saved is lost. Recovery copies in the browser (IndexedDB) are off until the user switches them on (`src/app/workspace/`). |
| **UI** | Light theme by default (dark and follow-the-system on the theme button); works on phones and tablets (one menu for pages and sections, the settings fold into one line, wide figures scroll inside their card). A page shows a title and one short sentence; the rest opens in a popup (`src/ui/Explain.tsx`) or from a small “?” (`src/ui/Hint.tsx`), sections fold (`src/app/Folds.tsx`; `data-closed` on a card starts it folded), and long pages have tabs (`src/ui/SubTabs.tsx`). |
| **File checks** | Every upload, in the browser and in the API, goes through `src/lib/core/files.ts`: extension, size and contents, with a message that says what to do. Use `FileInput` / `FileButton` (`src/ui/FileInput.tsx`) for a new upload; `src/test/files.ts` fails on any other file input. |
| **Launch** | The files that must arrive before the app opens stay below 170 kB (checked in `e2e/layout.spec.ts`). Pages, settings, sharing and guided examples are separate files (`src/app/views.tsx`), fetched when opened or, for the pages of the path, while the browser is idle (`fetchAhead`). The server compresses the start files when it starts (`warmUp` in `server/static.ts`), and files with a hash in their name are cached for a year. |
| **Waiting** | `src/ui/Loading.tsx`: a loading page with the moving logo while the app, a page or a dataset opens (`whileLoading(text, work)`), and the same logo beside progress bars. `index.html` holds the same markup for the time before the app starts. |
| **Help** | `src/features/help/`: the texts (`helpContent.ts`), the example files (`fileFormats.ts`) and the order of topics (`helpTree.ts`). `src/test/bugs_help.ts` checks every link, and that each name in bold in a step still exists in the app. |
| **3D views** | `src/ui/Space3D.tsx` draws ordinations in 3D as SVG and the areas behind groups; `layout3D` in `src/features/network/layouts.ts` places networks. No WebGL, so exports stay vector graphics. |

## Postponed

Some features are built and tested in code but left out of the menus, examples and help until they are better validated. They are listed in `src/app/postponed.ts`; delete a name there to bring the feature back. Views marked *Experimental* (sample size, differential networks) are shown with a note on how to read them.

## Not done yet

- Disbiome / GMrepo / gutMGene libraries (BugSigDB and traits are in); the licence of the Madin trait data is not known; MADAME holds no copy and the browser reads them from GitHub.
- Knowledge-based taxon lists.
- QIIME 2 `.qza` in the browser. The app shows how to export them.
- CSS/TMM normalisation and SPIEC-EASI networks.
- Mixed models (random intercepts) run through the optional R backend or the generated R script; in the browser a block is a fixed effect, which matches a paired design but not unbalanced repeated measures.
- Search and study records of MGnify, curatedMetagenomicData and the search of Qiita pass through `/relay` of the MADAME server. Hosting `dist/` alone as static files leaves them out.

## REST API

`server/` is a dependency-free Node HTTP server, bundled with esbuild into `server-dist/`. It imports the same `src/lib` code as the browser, so API and UI give identical numbers; random steps have a fixed seed. Tables sent for an analysis stay in memory and are never stored. Only snapshots (`/share`) and R jobs keep data, for a limited time. Limits: 25 MB and 5 million table cells per request, 120 s per analysis, 4 analyses per address at a time; `/health` gives the limits of a server. CORS is open.

| Method | Path | Returns |
|---|---|---|
| GET | `/api/v1` · `/health` · `/openapi.json` | index, state and limits of this server, OpenAPI 3.1 |
| GET | `/api/v1/example/{table,taxonomy,metadata}` | the simulated example files |
| POST | `/api/v1/summary` | samples/taxa kept, depth, taxonomy coverage, groups, the settings used |
| POST | `/api/v1/checks` | the data and design checks of the page *Check data* |
| POST | `/api/v1/composition` | top-N relative abundance per sample and group (`?all=true`) |
| POST | `/api/v1/alpha` | alpha metrics per sample, Kruskal–Wallis, Wilcoxon |
| POST | `/api/v1/beta` | distance, PCoA, PERMANOVA, PERMDISP |
| POST | `/api/v1/associations` | one PERMANOVA per metadata field |
| POST | `/api/v1/differential` | two tests for relative inputs or four for counts, exploratory agreement, RRA and study design checks |
| POST | `/api/v1/groups` | 2 to 12 groups: Kruskal–Wallis and pairwise Wilcoxon per taxon, PERMANOVA overall and per pair |
| POST | `/api/v1/heat-tree` | per-node Wilcoxon and log2 median ratio |
| POST | `/api/v1/report` | summary, alpha, beta and differential together |
| GET | `/api/v1/r/status` | whether this server runs R, and its packages |
| POST · GET | `/api/v1/r/jobs` · `/r/jobs/{id}` | start an R job; its state and results, kept for one hour |
| POST | `/api/v1/share` | store an opt-in snapshot → `{id, url, path, expiresAt, deleteToken}`; not for data of public repositories |
| GET · DELETE | `/api/v1/share/{id}` | fetch a snapshot; delete it with `Authorization: Bearer <deleteToken>` |

Review `designChecks` in the differential response before interpreting group differences. If a screened metadata field has no levels shared by both groups, the response also includes the header `X-Madame-Design-Warning` with value `potential-confounding`, including for TSV downloads. A batch that exactly tracks the study groups cannot be distinguished from the group effect. The checks depend on supplied metadata.

A body can be JSON `{table, taxonomy, metadata, settings}` or `{"example": true}`, multipart (`-F table=@t.tsv -F metadata=@m.tsv -F groupField=diagnosis`), a BIOM 1.0 file, or a raw table. Settings can also go in the query string. Names that the API does not know, groups that do not exist, and an example together with a table are refused, and the error names what is allowed. Every JSON answer of an analysis has `notes`: what MADAME has to say about the files. `?format=tsv` returns a flat table for all analyses except summary and report.

Errors come back as `{error, status}` with 400/404/405/413/422, with 429 when there are too many requests or the server is busy, and with 503 when an analysis takes too long or too many large uploads arrive together. 429 has the header `Retry-After`, 405 the header `Allow`. Samples without a value for `groupField` are left out of the group tests and listed in `samplesWithoutGroup`. In TSV output, names that start with `=`, `+`, `-` or `@` get a leading apostrophe, so that a spreadsheet does not run them as formulas.

```bash
curl -X POST localhost:8787/api/v1/differential -H "Content-Type: application/json" -d '{"example": true}'
curl -X POST "localhost:8787/api/v1/differential?format=tsv" -F table=@feature-table.tsv -F metadata=@metadata.tsv -F groupField=diagnosis
```

The **API** page in the app is built from `server/openapi.ts`. It sends requests, explains the fields of the answers, and writes the code in curl, Python, R and JavaScript. `#api/<operationId>`, such as `#api/beta`, opens one operation.

`/relay/…` and `/api/v1/send/itol` serve the pages of MADAME only. They are closed to other websites and are not part of the API.

### Versions of the API

The API has its own version (`info.version` in `openapi.json`, `apiVersion` in `/health`). Within version 1 fields can be added; existing ones keep their meaning.

**1.1.0** (January 2027)
- New: `/groups`, `/associations` and `/checks`; `permdisp` in `/beta`; `notes` in every analysis; `apiVersion` and `limits` in `/health`; `standardise` in `/r/jobs`.
- Corrected: `dispersion` in `/beta` is now the mean distance to the centre of the group on all axes, as in the web app. Before, its values differed from those of the app. Metadata sent with a BIOM file are added to its own. The group named like a control is the reference also when `groupField` is given, and the variable of a design formula is the default `groupField`. `minConfidence` reads the Confidence column of the taxonomy file. MaAsLin 3 returns results for a numeric variable. The shares of the PCoA axes are divided by the sum of all eigenvalues. Taxa without a read in the compared samples are not tested.
- Stricter: unknown names, formats and groups, an example together with a table, and metadata without a matching sample name are refused. They were ignored before. Forms without their end, empty files and R jobs with missing values are refused too.
- Removed: `/public/srascout` and `/public/mgnify` answer 410. MADAME does not pass on public data; ask [SRAscout](https://www.srascout.com/api/v1) and [MGnify](https://www.ebi.ac.uk/metagenomics/api/v2) themselves. `/send/arena3d` and `/send/norma` are gone.

After a change of the API, run the test that sends every documented example to a server. With `--write` it writes the example answers again, with the R of your machine:

```bash
npm test && node node_modules/.cache/tests/bugs_api.mjs --write
```

## Shared links

The **Share** button in the top bar offers two kinds of link.

- **Settings link** (the default; nothing is uploaded): the state is compressed into the URL hash as `#s=1.<deflate+base64url>`. It holds the dataset reference, every setting, the active view, selected taxa, saved lists and the palette; the example dataset gives a link of about 400 characters, with a QR code.
  - **Built-in example:** reproduced exactly.
  - **Public MGnify study:** the link stores the accession and table URL, and the recipient's browser re-downloads it.
  - **Uploaded data:** the link carries settings only. The recipient sees a banner asking them to load the same files, then clicks *Apply shared settings to the current data*.
- **Full snapshot** (opt-in, server-side): after an explicit warning and a consent checkbox, `POST /api/v1/share` stores the parsed dataset plus state, up to 20 MB as stored, under a random 144-bit ID in `server-data/shares/` (gitignored, file mode 600). It expires after `MADAME_SHARE_DAYS` (default 30), and expired files are swept hourly. The dialog asks the server for this number (`GET /api/v1/health`) and shows it before the consent box. The link is `/#share=<id>` or the short form `/s/<id>`. Deletion uses a separate token, shown only once; only its SHA-256 is stored.
  - The delete link (`#share=<id>&delete=<token>`) only *offers* deletion; nothing is deleted without a click.
  - Snapshots need the API server (`npm run api` or `npm start`).

Shared lists are added next to the recipient's own lists, never replacing them. Per-figure toggles, such as the heatmap scale, are not included yet.
Environment variables: `MADAME_SHARE_DAYS`, `MADAME_SHARE_MAX_MB` (default 20), `MADAME_SHARE_MB_PER_DAY` (per address, default 200), `MADAME_SHARE_DIR`. All server settings are listed in [`../deploy/README.md`](../deploy/README.md).

## Layout

```
src/app/        App.tsx (state and routing), context.ts (Ctx shared by every view), navigation.ts (the tree of steps, topics and pages), StepPath.tsx (steps, pages and footer), steps.ts (state of each step), needs.ts (what a page still needs), findTopics.ts and reveal.ts (Find: analyses inside pages, and opening them at their section), DataBadge.tsx (the open data), SettingsLine.tsx (the settings sentence), Settings.tsx (the drawer), studyIdentity.ts (what identifies a study), shell.css (the frame)
src/app/workspace/  open analyses, save state, questions before work is lost, recovery copies
src/features/   one folder per theme: home, data, qc, setup (filters, design), explore, network, compare (DA, R backend, enrichment, prediction),
                studies (longitudinal, meta-analysis), overlap (UpSet, prevalence), changes, lists, review, share, reproduce (code, API),
                help, sources, about, and one folder for each specialised profile
src/lib/core/   types, taxonomy parsing, file parsers, processing, subsetting, defaults
src/lib/stats/  general statistics, linear models, diversity, PERMANOVA, clustering
src/lib/methods/ differential abundance, design-formula DA, enrichment, contamination, longitudinal, meta-analysis, networks
src/lib/ml/     comparison of models, parameters, cross-study validation
src/lib/io/     export.ts (figures, tables), remote.ts (MGnify), curated.ts, qiita.ts, hdf5.ts (BIOM 2.1), sources.ts (every source with its terms), publicExamples.ts (published studies, read from GitHub), scripts.ts (R and Python example
                scripts), report.ts, session.ts (analysis files), share.ts (shared links), networkExport.ts + itol.ts + sendTo.ts (Arena3D, NORMA, iTOL)
src/ui/         palette, tooltip, formatting, scales, controls, Figure + ExportPanel, Logo (import from 'src/ui')
src/data/       simulated example datasets and validation summaries
src/test/       Node self-test (npm test)
server/         REST API (index.ts: routes; relay.ts + relays/: public sources for the pages of MADAME; send.ts: iTOL; errors.ts; examples.json: example answers of the API; limits.ts + security.ts: limits per address and on memory; pool.ts + compute.ts: analyses in worker threads; analysis.ts: endpoints; static.ts: app files; share.ts: snapshot store; rbackend.ts + r/: R jobs; openapi.ts)
```
