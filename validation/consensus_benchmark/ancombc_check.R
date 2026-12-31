# Is the excess of unfiltered ANCOM-BC2 calls a property of the simulator? The same call on simulated tables without effect and on the
# real throat table with permuted labels, by number of samples that contain the taxon. Usage: Rscript ancombc_check.R FOLDER
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(ANCOMBC); library(jsonlite) })
dir <- commandArgs(TRUE)[1]
run <- function(x, g, pseudo_sens = FALSE) {
  dimnames(x) <- list(paste0("f", seq_len(nrow(x))), paste0("s", seq_len(ncol(x))))
  md <- data.frame(group = factor(g), run = seq_along(g), row.names = colnames(x))
  r <- suppressWarnings(suppressMessages(ancombc2(data = x, meta_data = md, fix_formula = "group", p_adj_method = "BH", pseudo_sens = pseudo_sens, prv_cut = 0, lib_cut = 0, verbose = FALSE)))$res
  k <- rowSums(x > 0)[r$taxon]; bin <- cut(k, c(0, 15, 30, 60, Inf)); q <- grep("^q_group", names(r), value = TRUE); p <- grep("^p_group", names(r), value = TRUE)
  cbind(taxa = table(bin), p_below_0.05 = tapply(r[[p]] < 0.05, bin, sum, na.rm = TRUE), q_below_0.05 = tapply(r[[q]] < 0.05, bin, sum, na.rm = TRUE))
}
add <- function(l) { l <- lapply(l, function(m) { m[is.na(m)] <- 0; m }); Reduce(`+`, l) }
sim <- lapply(readLines(file.path(dir, "tables_null.jsonl"), n = 5), function(l) { t <- fromJSON(l); run(t$counts, ifelse(t$group == 1, "B", "A")) })
cat("simulated tables without effect, sum of 5, by number of samples (of 100) with the taxon\n"); print(add(sim))
x <- fromJSON(file.path(dir, "smokers.json"))$counts
set.seed(7); real <- lapply(1:5, function(i) run(x, sample(rep(c("A", "B"), length.out = ncol(x)))))
cat("real throat table, permuted labels, sum of 5, by number of samples (of 68) with the taxon\n"); print(add(real))
# the same permuted throat table with a higher prevalence limit: taxa with q < 0.05 in each of 10 permutations
set.seed(11)
for (cut in c(0.3, 0.5)) {
  y <- x[rowMeans(x > 0) >= cut, ]
  h <- replicate(10, sum(run(y, sample(rep(c("A", "B"), length.out = ncol(y))))[, "q_below_0.05"], na.rm = TRUE))
  cat("prevalence limit", cut, ":", nrow(y), "taxa; calls per permutation", h, "\n")
}
