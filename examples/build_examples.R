# Builds MADAME's real public example datasets (app/public/examples/*.json) from data shipped with R packages.
# Each file is a MADAME Dataset (samples, features, counts features × samples, 7-rank taxonomy, metadata, notes).
# Run from this folder: Rscript build_examples.R   (uses ../validation/Rlib when present)
lib <- normalizePath("../validation/Rlib", mustWork = FALSE); if (dir.exists(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(phyloseq); library(ape); library(jsonlite); library(microbiome); library(SpiecEasi); library(SIAMCAT); library(MMUPHin); library(DirichletMultinomial) })
out <- "../app/public/examples"
clean <- function(x) { x <- sub("^[a-zA-Z]__", "", as.character(x)); x[is.na(x) | x %in% c("", "NA", "uncultured", "unidentified")] <- ""; gsub("_", " ", x) }
otu <- function(ps) { m <- as(otu_table(ps), "matrix"); if (!taxa_are_rows(ps)) m <- t(m); m }
emit <- function(id, name, counts, tax, meta, notes, isRelative = FALSE, newick = NULL, citation) {
  counts <- as.matrix(counts); storage.mode(counts) <- "double"
  tax <- as.matrix(tax); if (ncol(tax) < 7) tax <- cbind(tax, matrix("", nrow(tax), 7 - ncol(tax)))
  meta <- as.data.frame(meta, stringsAsFactors = FALSE); meta[] <- lapply(meta, function(v) { v <- as.character(v); v[is.na(v)] <- ""; v })
  ds <- list(name = name, source = "example-public", samples = colnames(counts), features = rownames(counts),
    counts = unname(lapply(seq_len(nrow(counts)), function(i) unname(counts[i, ]))),
    taxonomy = setNames(lapply(seq_len(nrow(tax)), function(i) unname(clean(tax[i, 1:7]))), rownames(counts)),
    metadata = setNames(lapply(colnames(counts), function(s) as.list(meta[s, , drop = FALSE])), colnames(counts)),
    metaFields = I(colnames(meta)), isRelative = isRelative, notes = I(c(notes, paste("Source:", citation))), ref = list(kind = "public", id = id))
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
  c("HITChip genus-level profiles of 38 subjects at up to 6 time points; diet intervention (DI) and home environment (HE/ED).", "Good for longitudinal views, design formulas with subject as block, and nationality differences."),
  citation = "O'Keefe SJD et al. Fat, fibre and cancer risk in African Americans and rural Africans. Nat Commun 6:6342 (2015); data from the microbiome R package.")

# 3. American Gut (SpiecEasi amgut2.filt.phy): 296 stool samples, 138 OTUs, for networks
data(amgut2.filt.phy); ag <- amgut2.filt.phy
md <- data.frame(sample_data(ag)); keep <- intersect(c("SEX", "AGE_CAT", "BMI_CAT", "DIET_TYPE", "ANTIBIOTIC_SELECT", "COUNTRY", "IBD", "SMOKING_FREQUENCY", "VEGETABLE_FREQUENCY"), colnames(md))
emit("americangut", "American Gut: 296 stool samples (SpiecEasi subset)", otu(ag), as(tax_table(ag), "matrix"), md[, keep, drop = FALSE],
  c("16S rRNA OTUs filtered as in the SpiecEasi paper (Kurtz et al. 2015). Good for co-occurrence networks (SparCC) and community types."),
  citation = "McDonald D et al. American Gut: an open platform for citizen science microbiome research. mSystems 3:e00031-18 (2018); subset from the SpiecEasi R package (Kurtz et al. 2015).")

# 4. Colorectal cancer, one cohort (Zeller et al. 2014; SIAMCAT): 141 metagenomes, mOTU species abundances
data(feat_crc_zeller, package = "SIAMCAT"); data(meta_crc_zeller, package = "SIAMCAT")
f <- feat.crc.zeller[rownames(feat.crc.zeller) != "UNMAPPED", ]; f <- f[rowMeans(f > 0) >= 0.05, ]
sp <- sub(" \\[.*$", "", rownames(f)); gen <- sub(" .*$", "", sp)
taxz <- cbind(Kingdom = "Bacteria", Phylum = "", Class = "", Order = "", Family = "", Genus = gen, Species = sp)
rownames(taxz) <- rownames(f)
mz <- meta.crc.zeller; mz$Group <- ifelse(mz$Group == "CRC", "CRC", "Control")
emit("crc_zeller", "Colorectal cancer vs control, France (Zeller et al. 2014)", f, taxz, mz[, c("Group", "Age", "BMI", "Gender", "AJCC_stage", "FOBT")],
  c("Shotgun metagenomes profiled with mOTUs (relative abundances), species present in at least 5% of samples.", "Good for machine learning (SIAMCAT-style), differential abundance and enrichment against BugSigDB."),
  isRelative = TRUE, citation = "Zeller G et al. Potential of fecal microbiota for early-stage detection of colorectal cancer. Mol Syst Biol 10:766 (2014); data from the SIAMCAT R package.")

# 5. Colorectal cancer, five cohorts (MMUPHin CRC data from curatedMetagenomicData)
data("CRC_abd", "CRC_meta", package = "MMUPHin")
a <- CRC_abd[rowMeans(CRC_abd > 0) >= 0.1, ]; lin <- strsplit(rownames(a), "\\|")
taxc <- t(sapply(lin, function(l) { v <- rep("", 7); for (p in l) { k <- match(substr(p, 1, 1), c("k", "p", "c", "o", "f", "g", "s")); if (!is.na(k)) v[k] <- p }; if (v[6] == "" && v[7] != "") v[6] <- paste0("g__", sub("_.*$", "", sub("^s__", "", v[7]))); if (v[1] == "") v[1] <- "k__Bacteria"; v })); rownames(taxc) <- rownames(a)
mc <- CRC_meta; mc$study <- sub("\\.metaphlan.*$", "", mc$studyID)
emit("crc_multistudy", "Colorectal cancer across 5 cohorts (curatedMetagenomicData, via MMUPHin)", a, taxc, mc[, intersect(c("study", "study_condition", "age", "gender", "BMI", "country"), colnames(mc))],
  c("MetaPhlAn2 species relative abundances of 551 stool metagenomes from 5 studies; species in at least 10% of samples.", "Good for batch correction (batch = study), meta-analysis across studies and cross-study machine learning."),
  isRelative = TRUE, citation = "Pasolli E et al. Accessible, curated metagenomic data through ExperimentHub. Nat Methods 14:1023 (2017); subset from the MMUPHin R package (Ma et al. 2022).")

# 6. Twins (Turnbaugh et al. 2009; DirichletMultinomial): lean / obese / overweight twins and mothers
cnt <- t(as.matrix(read.csv(system.file(package = "DirichletMultinomial", "extdata", "Twins.csv"), row.names = 1)))
ph <- c("Lean", "Obese", "Overweight")[scan(system.file(package = "DirichletMultinomial", "extdata", "TwinStudy.t"), quiet = TRUE) + 1]
tc <- t(cnt); tc <- tc[rowSums(tc) > 0, ]
taxt <- cbind(Kingdom = "Bacteria", Phylum = "", Class = "", Order = "", Family = "", Genus = rownames(tc), Species = ""); rownames(taxt) <- rownames(tc)
emit("twins", "Obese and lean twins (Turnbaugh et al. 2009)", tc, taxt, data.frame(phenotype = ph, row.names = colnames(tc)),
  c("16S rRNA genus-level counts of 278 stool samples from lean, overweight and obese twins and their mothers.", "Good for community types (Dirichlet-multinomial mixtures; Holmes et al. 2012 found 4 types)."),
  citation = "Turnbaugh PJ et al. A core gut microbiome in obese and lean twins. Nature 457:480 (2009); data from the DirichletMultinomial R package (Holmes et al. 2012).")
