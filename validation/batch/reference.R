# MMUPHin::adjust_batch reference on its bundled CRC data (5 studies, proportions) and on counts.
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(MMUPHin); library(jsonlite) })
data("CRC_abd", "CRC_meta", package = "MMUPHin")
abd <- CRC_abd; meta <- CRC_meta
fit <- adjust_batch(feature_abd = abd, batch = "studyID", covariates = "study_condition", data = meta, control = list(verbose = FALSE, diagnostic_plot = NULL))
write.table(abd, "crc_abd.tsv", sep = "\t", quote = FALSE, col.names = NA)
write.table(meta[, c("studyID", "study_condition")], "crc_meta.tsv", sep = "\t", quote = FALSE, col.names = NA)
# counts version: scale to integer counts
set.seed(1); cnt <- round(abd * 20000)
fit2 <- adjust_batch(feature_abd = cnt, batch = "studyID", covariates = "study_condition", data = meta, control = list(verbose = FALSE, diagnostic_plot = NULL))
write.table(cnt, "crc_counts.tsv", sep = "\t", quote = FALSE, col.names = NA)
write_json(list(adj = fit$feature_abd_adj, adj_counts = fit2$feature_abd_adj), "reference.json", digits = NA, matrix = "rowmajor")
cat(dim(abd), "\n")
