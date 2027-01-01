# AUROC against pROC, average precision against PRROC, calibration against glm. Rscript model_comparison/ref_metrics.R OUTDIR (from validation/)
.libPaths(c("Rlib", .libPaths()))
suppressMessages({ library(pROC); library(PRROC) })
out <- commandArgs(TRUE)[1]
D <- read.delim(file.path(out, "metrics_in.tsv")); M <- read.delim(file.path(out, "metrics_madame.tsv"))
fit <- function(f, w) suppressWarnings(glm(f, family = binomial, weights = w, control = list(epsilon = 1e-14, maxit = 200)))
gap <- t(vapply(seq_len(nrow(M)), function(i) {
  m <- M[i, ]; d <- D[D$set == m$set, ]; if (m$weighted) d <- d[rep(seq_len(nrow(d)), d$w), ]
  l <- qlogis(pmin(0.999, pmax(0.001, d$p))); w <- rep(1, nrow(d)); y <- d$y
  sl <- fit(y ~ l, w)
  c(auroc = abs(as.numeric(auc(roc(y, d$p, quiet = TRUE, direction = "<", levels = 0:1))) - m$auroc),
    ap = abs(pr.curve(d$p[y == 1], d$p[y == 0])$auc.integral - m$ap),
    intercept = abs(unname(coef(fit(y ~ 1 + offset(l), w))) - m$intercept), slope = abs(unname(coef(sl)[2]) - m$slope))
}, numeric(4)))
cat(nrow(gap), "sets; largest difference to pROC (AUROC), PRROC (area under the interpolated curve, another definition than average precision) and glm:\n"); print(signif(apply(gap, 2, max, na.rm = TRUE), 2))
cat("PRROC, mean difference", signif(mean(gap[, "ap"]), 2), "| slope missing in MADAME:", sum(is.na(M$slope)), "\n")
