# Builds MADAME's real public example datasets (app/public/examples/*.json) from data shipped with R packages.
# Each file is a MADAME Dataset (samples, features, counts features × samples, 7-rank taxonomy, metadata, notes).
# Run from this folder: Rscript build_examples.R   (uses ../validation/Rlib when present)
lib <- normalizePath("../validation/Rlib", mustWork = FALSE); if (dir.exists(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(phyloseq); library(ape); library(jsonlite); library(microbiome); library(SpiecEasi); library(SIAMCAT); library(MMUPHin); library(DirichletMultinomial); library(coda4microbiome) })
out <- "../app/public/examples"
clean <- function(x) { x <- sub("^[a-zA-Z]__", "", as.character(x)); x[is.na(x) | x %in% c("", "NA", "uncultured", "unidentified")] <- ""; gsub("_", " ", x) }
otu <- function(ps) { m <- as(otu_table(ps), "matrix"); if (!taxa_are_rows(ps)) m <- t(m); m }
# Lineage of a species-level name, from NCBI Taxonomy (ncbi_lineages.tsv: names looked up on 2026-12-31, with their taxid). A name
# such as "unclassified Lachnospiraceae" or "Lachnospiraceae bacterium 3_1_57FAA" says a family, not a genus: its genus stays empty
# and the ranks above it are filled, so at genus level it counts as "unclassified Lachnospiraceae". Genus names stay those of the
# profile, except for species that NCBI has moved out of a genus ("[Ruminococcus] torques"), which get their present genus.
ncbi <- read.delim("ncbi_lineages.tsv", colClasses = "character", check.names = FALSE, quote = ""); rownames(ncbi) <- ncbi$name
lineage <- function(species) {
  s <- sub("^(unnamed|unclassified) ", "", species)
  two <- sub("^([^ ]+ [^ ]+).*$", "\\1", gsub("[][]", "", s))
  key <- ifelse(two %in% ncbi$name, two, sub(" .*$", "", s))
  key[grepl("^butyrate-producing bacterium", s)] <- "butyrate-producing bacterium SS3/4"
  key[grepl("^candidate division TM7", s)] <- "Candidatus Saccharibacteria"
  key[grepl("^Dasheen mosaic virus", s)] <- "Dasheen mosaic virus"
  if (any(bad <- !key %in% ncbi$name)) stop("no lineage for: ", paste(unique(species[bad]), collapse = ", "))
  t <- as.matrix(ncbi[key, c("kingdom", "phylum", "class", "order", "family", "genus")]); colnames(t) <- c("Kingdom", "Phylum", "Class", "Order", "Family", "Genus")
  cbind(t, Species = species)
}
emit <- function(id, name, counts, tax, meta, notes, isRelative = FALSE, measure = NULL, newick = NULL, citation) {
  counts <- as.matrix(counts); storage.mode(counts) <- "double"
  tax <- as.matrix(tax); if (ncol(tax) < 7) tax <- cbind(tax, matrix("", nrow(tax), 7 - ncol(tax)))
  meta <- as.data.frame(meta, stringsAsFactors = FALSE); meta[] <- lapply(meta, function(v) { v <- as.character(v); v[is.na(v)] <- ""; v })
  ds <- list(name = name, source = "example-public", samples = colnames(counts), features = rownames(counts),
    counts = unname(lapply(seq_len(nrow(counts)), function(i) unname(counts[i, ]))),
    taxonomy = setNames(lapply(seq_len(nrow(tax)), function(i) unname(clean(tax[i, 1:7]))), rownames(counts)),
    metadata = setNames(lapply(colnames(counts), function(s) as.list(meta[s, , drop = FALSE])), colnames(counts)),
    metaFields = I(colnames(meta)), isRelative = isRelative, notes = I(c(notes, paste("Source:", citation))), ref = list(kind = "public", id = id))
  if (!is.null(measure)) ds$measure <- measure
  if (!is.null(newick)) ds$newick <- newick
  writeLines(toJSON(ds, auto_unbox = TRUE, digits = 6, null = "null"), file.path(out, paste0(id, ".json")))
  cat(sprintf("%-14s %4d features x %3d samples, %5.0f kB\n", id, nrow(counts), ncol(counts), file.size(file.path(out, paste0(id, ".json"))) / 1024))
}

# 1. GlobalPatterns (Caporaso et al. 2011): 26 samples from 9 environments, top 1500 OTUs, phylogeny pruned to them
data(GlobalPatterns); gp <- prune_taxa(names(sort(taxa_sums(GlobalPatterns), decreasing = TRUE))[1:1500], GlobalPatterns)
emit("globalpatterns", "GlobalPatterns: 26 samples, 9 environments (Caporaso et al. 2011)", otu(gp), as(tax_table(gp), "matrix"),
  data.frame(sample_data(gp))[, c("SampleType", "Description")], c("16S rRNA (V4) OTUs, the 1,500 most abundant of 19,216, with their phylogeny (UniFrac, Faith's PD).", "Good for diversity, phylogeny and ordination across environments."),
  newick = write.tree(phy_tree(gp)), citation = "Caporaso JG et al. Global patterns of 16S rRNA diversity at a depth of millions of sequences per sample. PNAS 108:4516 (2011); data from the phyloseq R package.")

# 2. dietswap (O'Keefe et al. 2015): African Americans and rural Africans swapping diets, repeated sampling
data(dietswap)
m <- data.frame(sample_data(dietswap)); m$timepoint <- as.character(m$timepoint)
emit("dietswap", "Diet swap: African American vs rural African, repeated sampling (O'Keefe et al. 2015)", otu(dietswap),
  cbind(Kingdom = "Bacteria", as.matrix(tax_table(dietswap))[, c("Phylum", "Family", "Genus")] |> (\(t) cbind(Phylum = t[, 1], Class = "", Order = "", Family = t[, 2], Genus = t[, 3], Species = ""))()),
  m[, c("subject", "sex", "nationality", "group", "timepoint", "timepoint.within.group", "bmi_group")],
  c("HITChip genus-level profiles of 38 subjects at up to 6 time points; diet intervention (DI) and home environment (HE/ED).", "The values are hybridisation signals of a microarray, not sequencing reads, so methods that model read counts are switched off.", "Good for longitudinal views, design formulas with subject as block, and nationality differences."),
  isRelative = TRUE, measure = "intensities", citation = "O'Keefe SJD et al. Fat, fibre and cancer risk in African Americans and rural Africans. Nat Commun 6:6342 (2015); data from the microbiome R package.")

# 3. American Gut (SpiecEasi amgut2.filt.phy): 296 stool samples, 138 OTUs, for networks
data(amgut2.filt.phy); ag <- amgut2.filt.phy
md <- data.frame(sample_data(ag)); keep <- intersect(c("SEX", "AGE_CAT", "BMI_CAT", "DIET_TYPE", "ANTIBIOTIC_SELECT", "COUNTRY", "IBD", "SMOKING_FREQUENCY", "VEGETABLE_FREQUENCY"), colnames(md))
emit("americangut", "American Gut: 296 stool samples (SpiecEasi subset)", otu(ag), as(tax_table(ag), "matrix"), md[, keep, drop = FALSE],
  c("16S rRNA OTUs filtered as in the SpiecEasi paper (Kurtz et al. 2015). Good for co-occurrence networks (SparCC) and community types."),
  citation = "McDonald D et al. American Gut: an open platform for citizen science microbiome research. mSystems 3:e00031-18 (2018); subset from the SpiecEasi R package (Kurtz et al. 2015).")

# 4. Colorectal cancer, one cohort (Zeller et al. 2014; SIAMCAT): 141 metagenomes, mOTU species abundances
data(feat_crc_zeller, package = "SIAMCAT"); data(meta_crc_zeller, package = "SIAMCAT")
f <- feat.crc.zeller[rownames(feat.crc.zeller) != "UNMAPPED", ]; f <- f[rowMeans(f > 0) >= 0.05, ]
sp <- sub(" \\[[a-z]:[0-9]+\\]$", "", rownames(f)) # drop the mOTU number, keep the brackets of "[Clostridium] difficile"
taxz <- lineage(sp)
rownames(taxz) <- rownames(f)
mz <- meta.crc.zeller; mz$Group <- ifelse(mz$Group == "CRC", "CRC", "Control")
emit("crc_zeller", "Colorectal cancer vs control, France (Zeller et al. 2014)", f, taxz, mz[, c("Group", "Age", "BMI", "Gender", "AJCC_stage", "FOBT")],
  c("Shotgun metagenomes profiled with mOTUs (relative abundances), species present in at least 5% of samples.", "Lineages come from NCBI Taxonomy; taxa without a genus are kept under their family or order.", "Good for machine learning (SIAMCAT-style), differential abundance and enrichment against BugSigDB."),
  isRelative = TRUE, citation = "Zeller G et al. Potential of fecal microbiota for early-stage detection of colorectal cancer. Mol Syst Biol 10:766 (2014); data from the SIAMCAT R package.")

# 5. Colorectal cancer, five cohorts (MMUPHin CRC data from curatedMetagenomicData)
data("CRC_abd", "CRC_meta", package = "MMUPHin")
a <- CRC_abd[rowMeans(CRC_abd > 0) >= 0.1, ]
taxc <- lineage(gsub("_", " ", sub("^s__", "", rownames(a)))); rownames(taxc) <- rownames(a)
mc <- CRC_meta; mc$study <- sub("\\.metaphlan.*$", "", mc$studyID)
emit("crc_multistudy", "Colorectal cancer across 5 cohorts (curatedMetagenomicData, via MMUPHin)", a, taxc, mc[, intersect(c("study", "study_condition", "age", "gender", "BMI", "country"), colnames(mc))],
  c("MetaPhlAn2 species relative abundances of 551 stool metagenomes from 5 studies; species in at least 10% of samples.", "Lineages come from NCBI Taxonomy; taxa without a genus are kept under their family or order.", "Good for batch correction (batch = study), meta-analysis across studies and cross-study machine learning."),
  isRelative = TRUE, citation = "Pasolli E et al. Accessible, curated metagenomic data through ExperimentHub. Nat Methods 14:1023 (2017); subset from the MMUPHin R package (Ma et al. 2022).")

# 6. Twins (Turnbaugh et al. 2009; DirichletMultinomial): lean / obese / overweight twins and mothers
cnt <- t(as.matrix(read.csv(system.file(package = "DirichletMultinomial", "extdata", "Twins.csv"), row.names = 1)))
ph <- c("Lean", "Obese", "Overweight")[scan(system.file(package = "DirichletMultinomial", "extdata", "TwinStudy.t"), quiet = TRUE) + 1]
tc <- t(cnt); tc <- tc[rowSums(tc) > 0, ]
taxt <- cbind(Kingdom = "Bacteria", Phylum = "", Class = "", Order = "", Family = "", Genus = rownames(tc), Species = ""); rownames(taxt) <- rownames(tc)
emit("twins", "Obese and lean twins (Turnbaugh et al. 2009)", tc, taxt, data.frame(phenotype = ph, row.names = colnames(tc)),
  c("16S rRNA genus-level counts of 278 stool samples from lean, overweight and obese twins and their mothers.", "Good for community types (Dirichlet-multinomial mixtures; Holmes et al. 2012 found 4 types)."),
  citation = "Turnbaugh PJ et al. A core gut microbiome in obese and lean twins. Nature 457:480 (2009); data from the DirichletMultinomial R package (Holmes et al. 2012).")

# 7. Smokers' throat (Charlson et al. 2010; MicrobiomeStat): sequencing counts, one sample per person, for the four count methods
data(smokers, package = "MicrobiomeStat")
k <- smokers$meta$AIRWAYSITE == "Throat" & smokers$meta$SIDEOFBODY == "Left"; o <- smokers$otu[, k]; o <- o[rowSums(o > 0) >= 2, ]
ms <- data.frame(smoker = ifelse(smokers$meta$SMOKER[k] == "y", "smoker", "nonsmoker"), sex = as.character(smokers$meta$SEX[k]), age = as.character(smokers$meta$AGE_IN_YEARS[k]), row.names = colnames(o))
taxs <- as.matrix(smokers$tax)[rownames(o), ]; taxs[] <- sub(" \\(class\\)$", "", taxs)
emit("smokers", "Smokers and nonsmokers, throat (Charlson et al. 2010)", o, taxs, ms,
  c("16S rRNA OTU read counts of the left throat of 73 people, one sample each; OTUs found in at least two samples.", "Good for comparing two independent groups with all four differential-abundance methods."),
  citation = "Charlson ES et al. Disordered microbial communities in the upper respiratory tract of cigarette smokers. PLoS One 5:e15216 (2010); data from the MicrobiomeStat R package.")

# 8. Inflammatory bowel disease, repeated sampling (HMP2 / IBDMDB, Lloyd-Price et al. 2019; maaslin3): MetaPhlAn species
h <- t(as.matrix(read.delim(system.file("extdata", "HMP2_taxonomy.tsv", package = "maaslin3"), row.names = 1, check.names = FALSE)))
mh <- read.delim(system.file("extdata", "HMP2_metadata.tsv", package = "maaslin3"), row.names = 1)[colnames(h), ]
sph <- gsub("_", " ", rownames(h)); bin <- grepl("^GGB", sph); cib <- grepl("^Candidatus Cibionibacter", sph)
taxh <- matrix("", nrow(h), 7, dimnames = list(rownames(h), c("Kingdom", "Phylum", "Class", "Order", "Family", "Genus", "Species")))
taxh[!bin & !cib, ] <- lineage(sph[!bin & !cib])
# genome bins without a name, and a genus that NCBI does not list: the profile gives a genus, NCBI no lineage
taxh[bin | cib, "Kingdom"] <- "Bacteria"; taxh[bin, "Genus"] <- sub(" .*$", "", sph[bin]); taxh[cib, "Genus"] <- "Candidatus Cibionibacter"; taxh[bin | cib, "Species"] <- sph[bin | cib]
emit("hmp2_ibd", "Inflammatory bowel disease, sampled for up to a year (Lloyd-Price et al. 2019)", h, taxh,
  data.frame(subject = mh$participant_id, diagnosis = c(CD = "Crohn's disease", UC = "Ulcerative colitis", nonIBD = "non-IBD control")[mh$diagnosis],
    dysbiosis = c(none = "no", dysbiosis_CD = "yes", dysbiosis_UC = "yes")[mh$dysbiosis_state], antibiotics = tolower(mh$antibiotics), week = mh$week_num, age = mh$age, sex = tolower(mh$sex), site = mh$site_name, reads = mh$reads, row.names = rownames(mh)),
  c(sprintf("MetaPhlAn species relative abundances of %s stool metagenomes from %d people, up to %d samples each.", format(ncol(h), big.mark = ","), length(unique(mh$participant_id)), max(table(mh$participant_id))),
    "Samples of one person are not independent: use a design formula with subject as block.", "Lineages come from NCBI Taxonomy; names such as GGB3746 are genome bins without a described genus."),
  isRelative = TRUE, citation = "Lloyd-Price J et al. Multi-omics of the gut microbial ecosystem in inflammatory bowel diseases. Nature 569:655 (2019); data from the maaslin3 R package.")

# 9. HIV and sexual practice (Noguera-Julian et al. 2016; coda4microbiome): genus counts, a comparison with a known confounder
data(HIV, package = "coda4microbiome")
v <- colnames(x_HIV); high <- grepl("_g_", v)
name <- gsub("_", " ", ifelse(high, sub("^[kcof]_(.+?)_g_.*$", "\\1", v, perl = TRUE), sub("^g_", "", v)))
key <- sub("-Shigella$", "", sub(" sensu stricto.*$", "", name)); own <- !key %in% c(rownames(ncbi), "Bacteria")
taxv <- matrix("", length(v), 7, dimnames = list(v, colnames(taxh))); taxv[, "Kingdom"] <- "Bacteria"
ok <- key %in% rownames(ncbi); taxv[ok, 1:6] <- as.matrix(ncbi[key[ok], c("kingdom", "phylum", "class", "order", "family", "genus")])
taxv[name == "Escherichia-Shigella", "Genus"] <- "Escherichia-Shigella"
# groups of SILVA that NCBI does not list keep the name that the table gives
taxv[own & !high, "Genus"] <- name[own & !high]; taxv[name == "RC9 gut group", c("Phylum", "Class", "Order", "Family")] <- as.matrix(ncbi["Alistipes", c("phylum", "class", "order", "family")])
taxv[own & high & grepl("^f_", v), "Family"] <- name[own & high & grepl("^f_", v)]; taxv[own & high & grepl("^o_", v), "Order"] <- name[own & high & grepl("^o_", v)]
xh <- t(as.matrix(x_HIV))
emit("hiv_msm", "HIV infection and sexual practice, gut (Noguera-Julian et al. 2016)", xh, taxv,
  data.frame(HIV_status = ifelse(y_HIV == "Pos", "HIV-positive", "HIV-negative"), sexual_practice = ifelse(MSM_HIV == "MSM", "MSM", "non-MSM"), row.names = colnames(xh)),
  c("16S rRNA counts of 60 genera in stool of 155 people.", "MSM: men who have sex with men. Of the 27 people without HIV in this study, 23 are MSM, so sexual practice can explain differences that look like effects of HIV: compare with and without it in the model."),
  citation = "Noguera-Julian M et al. Gut microbiota linked to sexual preference and HIV infection. EBioMedicine 5:135 (2016); data from the coda4microbiome R package.")
