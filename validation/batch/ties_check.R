# With count data, features whose non-zero values within a batch are identical have a within-batch SD of exactly 0,
# which MMUPHin replaces by 1. R's floating-point mean leaves noise (~1e-12) instead, so the replacement does not fire.
# Here R's own pipeline is rerun with SD < 1e-8 treated as 0 (→ 1), to compare with MADAME.
.libPaths(c(normalizePath("../Rlib"), .libPaths())); suppressMessages({library(MMUPHin); library(jsonlite)}); ns <- asNamespace("MMUPHin")
data("CRC_abd", "CRC_meta", package = "MMUPHin"); meta <- CRC_meta
run <- function(abd, type) {
  batchmod <- ns$construct_design(meta[, "studyID", drop = FALSE], with_intercept = FALSE)
  mod <- ns$construct_design(meta[, "study_condition", drop = FALSE], with_intercept = TRUE)[, -1, drop = FALSE]
  design <- cbind(batchmod, mod); l <- ns$construct_ind(abd, ncol(batchmod), design, TRUE)
  logd <- ns$transform_features(ns$normalize_features(abd, "TSS", ns$set_pseudo(abd)), "LOG")
  sf <- ns$fit_stand_feature(logd, design, l); pf <- ns$fit_EB(sf$s_data, sf$l_stand_feature, batchmod, ncol(batchmod), l)
  cat(type, ": delta_hat entries below 1e-8 (noise instead of 0):", sum(pf$delta_hat < 1e-8, na.rm = TRUE), "\n")
  pf$delta_hat[!is.na(pf$delta_hat) & pf$delta_hat < 1e-8] <- 1
  pf$a_prior <- apply(pf$delta_hat, 2, ns$aprior, na.rm = TRUE); pf$b_prior <- apply(pf$delta_hat, 2, ns$bprior, na.rm = TRUE)
  ps <- ns$fit_shrink(sf$s_data, pf, batchmod, ncol(batchmod), l, list(conv = 1e-4, maxit = 1000))
  adj <- ns$adjust_EB(sf$s_data, ps, sf$l_stand_feature, batchmod, ncol(batchmod), l)
  ns$back_transform_abd(adj, abd, type)
}
write_json(list(adj_ties = run(CRC_abd, "proportions"), adj_counts_ties = run(round(CRC_abd * 20000), "counts")), "reference_ties.json", digits = NA, matrix = "rowmajor")
