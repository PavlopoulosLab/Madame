# American Gut was a published study of MADAME until January 2027. Some benchmarks here used it, so this makes the same table again from
# the installed R package SpiecEasi (amgut2.filt.phy), for these benchmarks only. Writes app/.cache/examples/americangut.json, which git
# ignores. The object in the package also holds birth dates and postal codes of the participants: only the fields below are kept.
# Run from the folder of the repository: Rscript validation/retired_examples.R
lib <- normalizePath("validation/Rlib", mustWork = FALSE); if (dir.exists(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(phyloseq); library(SpiecEasi); library(jsonlite) })
data(amgut2.filt.phy); counts <- as(otu_table(amgut2.filt.phy), "matrix"); if (!taxa_are_rows(amgut2.filt.phy)) counts <- t(counts)
tax <- as(tax_table(amgut2.filt.phy), "matrix")[, 1:7]; tax[] <- sub("^[a-zA-Z]__", "", tax); tax[is.na(tax) | tax %in% c("NA", "uncultured", "unidentified")] <- ""; tax[] <- gsub("_", " ", tax)
meta <- data.frame(sample_data(amgut2.filt.phy)); meta <- meta[, intersect(c("SEX", "AGE_CAT", "BMI_CAT", "DIET_TYPE", "ANTIBIOTIC_SELECT", "COUNTRY", "IBD", "SMOKING_FREQUENCY", "VEGETABLE_FREQUENCY"), colnames(meta)), drop = FALSE]
meta[] <- lapply(meta, function(v) { v <- as.character(v); v[is.na(v)] <- ""; v })
out <- "app/.cache/examples"; dir.create(out, recursive = TRUE, showWarnings = FALSE)
writeLines(toJSON(list(name = "American Gut: 296 stool samples (SpiecEasi subset)", source = "example-public", samples = colnames(counts), features = rownames(counts),
  counts = unname(lapply(seq_len(nrow(counts)), function(i) unname(counts[i, ]))), taxonomy = setNames(lapply(seq_len(nrow(tax)), function(i) unname(tax[i, ])), rownames(counts)),
  metadata = setNames(lapply(colnames(counts), function(s) as.list(meta[s, , drop = FALSE])), colnames(counts)), metaFields = I(colnames(meta)), isRelative = FALSE,
  notes = I(c("16S rRNA OTUs filtered as in the SpiecEasi paper (Kurtz et al. 2015). Good for co-occurrence networks (SparCC) and community types.",
    "Source: McDonald D et al. American Gut: an open platform for citizen science microbiome research. mSystems 3:e00031-18 (2018); subset from the SpiecEasi R package (Kurtz et al. 2015).")),
  ref = list(kind = "public", id = "americangut")), auto_unbox = TRUE, digits = 6), file.path(out, "americangut.json"))
