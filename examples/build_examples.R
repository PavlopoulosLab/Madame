# Builds the two data files of others that are part of MADAME, both free to pass on:
# - app/public/examples/dietswap.json, the study of O'Keefe et al. 2015 (CC0, doi:10.5061/dryad.1mn1n), from the R package microbiome
# - app/public/data/ncbi_lineages.json, lineages of 188 names from NCBI Taxonomy, from ncbi_lineages.tsv
# The other published studies are read from their sources when they are opened: app/src/lib/io/publicExamples.ts.
# Run from this folder: Rscript build_examples.R   (uses ../validation/Rlib when present)
lib <- normalizePath("../validation/Rlib", mustWork = FALSE); if (dir.exists(lib)) .libPaths(c(lib, .libPaths()))
suppressPackageStartupMessages({ library(phyloseq); library(jsonlite); library(microbiome) })
out <- "../app/public/examples"
clean <- function(x) { x <- sub("^[a-zA-Z]__", "", as.character(x)); x[is.na(x) | x %in% c("", "NA", "uncultured", "unidentified")] <- ""; gsub("_", " ", x) }
otu <- function(ps) { m <- as(otu_table(ps), "matrix"); if (!taxa_are_rows(ps)) m <- t(m); m }
emit <- function(id, name, counts, tax, meta, notes, isRelative = FALSE, measure = NULL, citation) {
  counts <- as.matrix(counts); storage.mode(counts) <- "double"
  tax <- as.matrix(tax); if (ncol(tax) < 7) tax <- cbind(tax, matrix("", nrow(tax), 7 - ncol(tax)))
  meta <- as.data.frame(meta, stringsAsFactors = FALSE); meta[] <- lapply(meta, function(v) { v <- as.character(v); v[is.na(v)] <- ""; v })
  ds <- list(name = name, source = "example-public", samples = colnames(counts), features = rownames(counts),
    counts = unname(lapply(seq_len(nrow(counts)), function(i) unname(counts[i, ]))),
    taxonomy = setNames(lapply(seq_len(nrow(tax)), function(i) unname(clean(tax[i, 1:7]))), rownames(counts)),
    metadata = setNames(lapply(colnames(counts), function(s) as.list(meta[s, , drop = FALSE])), colnames(counts)),
    metaFields = I(colnames(meta)), isRelative = isRelative, notes = I(c(notes, paste("Source:", citation))), ref = list(kind = "public", id = id))
  if (!is.null(measure)) ds$measure <- measure
  writeLines(toJSON(ds, auto_unbox = TRUE, digits = 6, null = "null"), file.path(out, paste0(id, ".json")))
  cat(sprintf("%-14s %4d features x %3d samples, %5.0f kB\n", id, nrow(counts), ncol(counts), file.size(file.path(out, paste0(id, ".json"))) / 1024))
}

# dietswap (O'Keefe et al. 2015): African Americans and rural Africans swapping diets, repeated sampling
data(dietswap)
m <- data.frame(sample_data(dietswap)); m$timepoint <- as.character(m$timepoint)
emit("dietswap", "Diet swap: African American vs rural African, repeated sampling (O'Keefe et al. 2015)", otu(dietswap),
  cbind(Kingdom = "Bacteria", as.matrix(tax_table(dietswap))[, c("Phylum", "Family", "Genus")] |> (\(t) cbind(Phylum = t[, 1], Class = "", Order = "", Family = t[, 2], Genus = t[, 3], Species = ""))()),
  m[, c("subject", "sex", "nationality", "group", "timepoint", "timepoint.within.group", "bmi_group")],
  c("HITChip genus-level profiles of 38 subjects at up to 6 time points; diet intervention (DI) and home environment (HE/ED).", "The values are hybridisation signals of a microarray, not sequencing reads, so methods that model read counts are switched off.", "Good for longitudinal views, design formulas with subject as block, and nationality differences."),
  isRelative = TRUE, measure = "intensities", citation = "O'Keefe SJD et al. Fat, fibre and cancer risk in African Americans and rural Africans. Nat Commun 6:6342 (2015); data from the microbiome R package.")

# Lineages by name. ncbi_lineages.tsv holds the names looked up on 2026-12-31, with their taxid. The loader of the app says how a species
# gets its lineage from it.
ncbi <- read.delim("ncbi_lineages.tsv", colClasses = "character", check.names = FALSE, quote = "")
rows <- apply(ncbi, 1, function(r) as.character(toJSON(unname(r))))
writeLines(c(paste0('{"source":"NCBI Taxonomy, https://www.ncbi.nlm.nih.gov/taxonomy","retrieved":"2026-12-31","columns":', toJSON(names(ncbi)), ',"rows":['), paste0(rows, c(rep(",", length(rows) - 1), "]}"))), "../app/public/data/ncbi_lineages.json")
