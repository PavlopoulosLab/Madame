# The unfiltered table with glmnet (lasso): is the lower AUROC a property of the data or of our solver?
# Column path: penalties for which glmnet converged within its default limit of 1e5 sweeps, out of 30.
# Rscript cross_cohort/ref_unfiltered.R OUTDIR   (from validation/, after unfiltered.R and run_main)
.libPaths(c("Rlib", .libPaths()))
suppressMessages({ library(glmnet); library(pROC) })
out <- commandArgs(TRUE)[1]
d <- read.delim(file.path(out, "panel_Species.tsv"), check.names = FALSE, quote = "")[, 1:3]
U <- t(as.matrix(read.delim(file.path(out, "unfiltered.tsv"), row.names = 1, check.names = FALSE)))
U <- (U / rowSums(U))[d$sample, ]
res <- NULL
for (b in unique(d$cohort)) {
  te <- d$cohort == b; tr <- !te
  prev <- colMeans(U[tr, ] > 0)
  for (rule in c("no_filter", "train_prev10")) {
    X <- U[, apply(U[tr, ], 2, max) >= 0.001 & (rule == "no_filter" | prev >= 0.1)]
    L <- log10(X + 1e-5); m <- colMeans(L[tr, ]); s <- apply(L[tr, ], 2, sd); s <- s + sort(s)[floor(0.1 * (length(s) - 1)) + 1]
    Z <- sweep(sweep(L, 2, m), 2, s, "/")
    for (seed in 1:5) {
      set.seed(seed)
      cv <- suppressWarnings(cv.glmnet(Z[tr, ], d$y[tr], family = "binomial", nlambda = 30, nfolds = 5, type.measure = "auc", standardize = FALSE))
      p <- as.numeric(predict(cv, Z[te, ], s = "lambda.min"))
      res <- rbind(res, data.frame(rule, cohort = b, seed, features = ncol(X), path = length(cv$lambda), lambda = which(cv$lambda == cv$lambda.min), auc = round(as.numeric(auc(d$y[te], p, quiet = TRUE, direction = "<", levels = 0:1)), 4)))
    }
  }
}
write.table(res, "cross_cohort/ref_unfiltered.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
t <- aggregate(auc ~ cohort + rule, res, function(v) round(c(mean = mean(v), min = min(v), max = max(v)), 3)); print(t)
print(aggregate(cbind(auc, path, lambda) ~ rule, res, mean))
