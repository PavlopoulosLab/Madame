# Compares what MADAME saved (download.mjs) with phyloseq, GUniFrac and vegan. Rscript check.R OUTDIR   (from this folder)
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(vegan); library(phyloseq); library(GUniFrac) })
out <- commandArgs(TRUE)[1]
path <- function(...) file.path(out, paste0(...))
rd <- function(f, ...) suppressWarnings(read.delim(f, check.names = FALSE, quote = "", ...)) # "incomplete final line"
gap <- function(x, y) max(abs(x - y), na.rm = TRUE)
largest <- c(distance = 0, F = 0, R2 = 0, SumOfSqs = 0)

counts <- as.matrix(rd(path("globalpatterns_counts.tsv"), row.names = 1)); tree <- ape::read.tree(path("globalpatterns.nwk"))
for (k in c("unweighted", "weighted", "generalised")) {
  M <- as.matrix(rd(path("globalpatterns_", k, "_distances.tsv"), row.names = 1)); m <- counts[, colnames(M)]
  ps <- phyloseq(otu_table(m, TRUE), phy_tree(tree))
  V <- switch(k, unweighted = UniFrac(ps, weighted = FALSE), weighted = UniFrac(ps, weighted = TRUE, normalized = TRUE),
              generalised = GUniFrac(t(m), phy_tree(ps), alpha = 0.5)$unifracs[, , "d_0.5"])
  d <- gap(M, as.matrix(V)); largest["distance"] <- max(largest["distance"], d)
  cat(sprintf("%s UniFrac, 26 samples: largest difference %.1e\n", k, d))
}

cases <- list(
  smokers = list(groups = ~ smoker, design = ~ sex + age + smoker, block = NULL, numeric = "age"),
  dietswap = list(groups = ~ group, design = ~ timepoint.within.group + group, block = "subject", numeric = "timepoint.within.group"),
  crc_studies = list(groups = ~ study_condition, design = ~ gender + age + study_condition, block = "study", numeric = "age"),
  globalpatterns_unweighted = list(groups = ~ SampleType), globalpatterns_weighted = list(groups = ~ SampleType), globalpatterns_generalised = list(groups = ~ SampleType))
show <- function(p) paste(format(na.omit(p), digits = 3), collapse = ", ")
for (id in names(cases)) {
  cs <- cases[[id]]; M <- as.matrix(rd(path(id, "_distances.tsv"), row.names = 1))
  con <- unz(path(id, ".zip"), "madame_metadata.tsv")
  md <- rd(con, row.names = 1, colClasses = "character", na.strings = c("", "NA"))
  stopifnot(identical(rownames(M), rownames(md)), identical(rownames(M), colnames(M)), isSymmetric(M))
  if (length(cs$numeric)) md[[cs$numeric]] <- as.numeric(md[[cs$numeric]])
  for (test in c("groups", "design")) {
    if (is.null(cs[[test]])) next
    block <- if (test == "design") cs$block
    ok <- complete.cases(md[c(all.vars(cs[[test]]), block)]); d <- md[ok, , drop = FALSE]; D <- as.dist(M[ok, ok])
    app <- rd(path(id, "_", test, ".tsv")); set.seed(3)
    ref <- adonis2(update(cs[[test]], D ~ .), d, permutations = if (is.null(block)) 1999 else how(nperm = 1999, blocks = factor(d[[block]])), by = "terms")
    stopifnot(app$Df == ref$Df)
    v <- c(F = gap(app$F, ref$F), R2 = gap(app$R2, ref$R2), SumOfSqs = gap(app$SumOfSqs, ref$SumOfSqs))
    largest[names(v)] <- pmax(largest[names(v)], v)
    cat(sprintf("%s, %s, %d samples: difference F %.1e, R2 %.1e, sums of squares %.1e; p %s (vegan %s)\n", id, test, sum(ok), v["F"], v["R2"], v["SumOfSqs"], show(app$p), show(ref[["Pr(>F)"]])))
  }
}
cat("largest differences:", paste(names(largest), sprintf("%.1e", largest), collapse = ", "), "\n")
stopifnot(largest < 1e-10)
