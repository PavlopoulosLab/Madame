.libPaths(c(normalizePath("Rlib"), .libPaths())); suppressPackageStartupMessages(library(SIAMCAT))
m <- read.delim("ml/cv_real_madame.tsv")
for (cs in list(c("smokers", "smoker"), c("dietswap", "AFR"))) {
  x <- as.matrix(read.delim(sprintf("data/%s_counts.tsv", cs[1]), row.names = 1, check.names = FALSE)); g <- read.delim(sprintf("data/%s_groups.tsv", cs[1]))
  rel <- sweep(x, 2, colSums(x), "/"); lab <- create.label(label = setNames(ifelse(g$group[match(colnames(x), g$sample)] == cs[2], "case", "ctrl"), colnames(x)), case = "case")
  res <- sapply(1:3, function(s) { set.seed(s)
    sc <- siamcat(feat = rel, label = lab, verbose = 0); sc <- filter.features(sc, filter.method = "abundance", cutoff = 0.001, verbose = 0)
    sc <- normalize.features(sc, norm.method = "log.std", norm.param = list(log.n0 = 1e-05, sd.min.q = 0.1), verbose = 0)
    sc <- create.data.split(sc, num.folds = 5, num.resample = 5, verbose = 0); sc <- train.model(sc, method = "lasso", verbose = 0)
    sc <- make.predictions(sc, verbose = 0); sc <- evaluate.predictions(sc, verbose = 0); as.numeric(eval_data(sc)$auroc) })
  mm <- m$auroc[m$dataset == cs[1]]
  cat(sprintf("%-9s n=%d: SIAMCAT AUROC %s (mean %.3f) | MADAME %s (mean %.3f)\n", cs[1], ncol(x), paste(round(res, 3), collapse = ", "), mean(res), paste(round(mm, 3), collapse = ", "), mean(mm)))
}
