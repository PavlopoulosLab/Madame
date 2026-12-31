# MADAME — planning notes

> Historical plan of November 2026. The app has since gone beyond it: see the [README](../README.md) for the present scope, inputs and limits.

**MADAME: Microbiome Analysis, Data integration, Annotation, Meta-analysis and Exploration**

A lightweight web tool for microbiome visualization and interpretation, from the Pavlopoulos lab (siblings: Flame, SRAscout, NORMA, Arena3D).
Status (2026-11-25): working browser prototype in `app/` (Phase 1 plus the consensus, Krona, heat tree and SRAscout → MGnify showcase; see `app/README.md`), plus a stateless REST API (`app/server/`, `npm start` serves app + API + public-data relay on :8787). Logo concepts in `design/logo/`; the chosen lorgnette wordmark for GitHub is in `docs/logo/`.

## Principles
1. **Processed data only.** No FASTQ, denoising or assembly; that is QIIME 2's and MGnify's job. Uploads are small (about 20 MB at most).
2. **No upload needed for public data:** SRAscout → MGnify processed tables.
3. **Microbiome-correct statistics by default:** compositional data (CLR/Aitchison), background = detected taxa only, taxonomic hierarchy.
4. **Comparison by default** (the Flame philosophy): several methods and several studies, then a consensus.
5. **Reproducible:** every result can be exported as R (phyloseq) or Python code.
6. Inspired by Flame 3.0's philosophy, but **not a copy** of Flame and not a port of its features.

## Inputs (every route ends in a *dataset* (samples × taxa) or a *taxon list*)
- **Your data:** abundance table + taxonomy + metadata (+ Newick tree); QIIME 2 `.qza`, BIOM, DADA2, MetaPhlAn, Kraken/Bracken, mOTUs, TSV; functional profiles (HUMAnN, PICRUSt2); differential abundance or ordination results tables; small ASV FASTA (quick classification); paired host data; microbiology bench data (taxon qPCR, CFU, OD curves, SCFA).
- **Public data:** SRAscout search/DOI/PubMed → MGnify; curatedMetagenomicData; HMP/HMP2, Qiita/EMP.
- **Knowledge-based lists:** disease → taxa (BugSigDB, Disbiome, GMrepo, gutMDisorder); metabolite or drug → taxa (MDAD, MASI, gutMGene, AGORA2/VMH); host locus → taxa (MiBioGen, GWAS Catalog); text/PDF → taxa (EXTRACT).
- **Lists:** paste taxa or KO/EC IDs, ranked lists, UpSet set operations, taxon tools (name resolution NCBI↔GTDB, lineage, traits).

## Data processing / harmonisation
Taxonomy string parsing (SILVA, Greengenes2, MetaPhlAn, GTDB) → 7 ranks; NCBI↔GTDB name resolution and renamings; metadata validation; QC (depth, rarefaction curves, decontam with controls); prevalence/abundance filtering; collapse to a rank; normalisation (relative abundance, rarefying, CLR, CSS, TMM) with guidance; merging several studies at a chosen rank, with batch awareness.

## Analyses
Composition; alpha diversity; beta diversity (Bray–Curtis, Jaccard, UniFrac, Aitchison; PCoA/NMDS; PERMANOVA + betadisper); **differential abundance with several methods (ANCOM-BC2, ALDEx2, MaAsLin, LinDA, DESeq2) and a consensus** (Robust Rank Aggregation, agreement statistics); associations and co-occurrence networks; longitudinal analysis.

## Interpretation
Taxon set enrichment (over-representation and rank-based) with BugSigDB, Disbiome, GMrepo, MDAD and trait databases; KO/pathway enrichment; literature mining (EXTRACT); a "replication view" (how often a taxon is reported up or down per disease).

## Integration
SRAscout (API `https://www.srascout.com/api/v1`, 1 request every 5 s; search URLs take filters, e.g. `/search?assay_type=AMPLICON&tissue=feces`); MGnify API; curatedMetagenomicData; Flame (host genes, KO lists); NORMA/Arena3D (networks); exports to phyloseq, TreeSummarizedExperiment, anndata, Krona HTML, iTOL/GraPhlAn; REST API.
Flagship workflow: SRAscout search → pick studies → MGnify tables → harmonise → differential abundance per study → cross-study consensus → BugSigDB check → figures + code, **with no uploads**.

## Visualization
Krona-style zoomable view (native D3 + Krona HTML export), sunburst/icicle/treemap, Pavian-style Sankey, GraPhlAn-style circular tree; **differential heat tree** and heat tree matrix, side-by-side views with synchronised zoom, butterfly bars, LEfSe-style cladogram, ternary plot; stacked bars and heatmaps; ordination with biplot and 3D views; volcano/MA plots, methods × taxa consensus heatmap, forest plots across methods or studies, log-ratio (balance) plots; networks; world map of samples; projecting your samples onto public studies. Selection linked across all views.

## Phases
1. **MVP:** inputs, harmonisation, composition, alpha and beta diversity, one differential abundance method, export.
2. **Distinctive features:** differential abundance consensus, SRAscout + MGnify import, BugSigDB enrichment and replication view.
3. **Integration:** merging several studies, Flame bridge, networks, literature, REST API.

## Out of scope
Raw read processing, assembly/MAGs, making taxonomic assignments yourself, strain-level analysis.

## Risks
How many SRAscout hits MGnify covers (measure early); the effort needed for name harmonisation; competition with MicrobiomeAnalyst 2.0 (differentiate on consensus, cross-study comparison and public-data import).

## Open to-dos
- Check the name MADAME for collisions (PubMed, GitHub, bio.tools, CRAN/Bioconductor, domain).
- Pick and refine a logo (favourites: lorgnette wordmark + monogram favicon). Rebuild with `python3 design/logo/make_logos.py` (needs `rsvg-convert`).
- Measure MGnify coverage of SRAscout amplicon studies.

- Build Phase 2 on top of the prototype: BugSigDB enrichment, replication view, cross-study consensus. Decide where the SRAscout/MGnify relay lives in production.
