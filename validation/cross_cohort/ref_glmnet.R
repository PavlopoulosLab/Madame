# Leave-one-study-out with glmnet. Rscript cross_cohort/ref_glmnet.R OUTDIR   (from validation/, after run_main)
.libPaths(c("Rlib", .libPaths()))
suppressMessages({ library(glmnet); library(pROC) })
out <- commandArgs(TRUE)[1]
source("examples.R") # example_path
# the shared species table, rebuilt here from the study, must be the table of the app
j <- jsonlite::fromJSON(example_path("crc_multistudy"))
X <- t(j$counts); dimnames(X) <- list(j$samples, sub("^s__", "", j$features)); X <- X / rowSums(X)
study <- vapply(j$metadata[j$samples], function(m) m$study, "")
X <- X[, Reduce(`&`, lapply(split(seq_along(study), study), function(i) colSums(X[i, ] > 0) > 0))]
app <- read.delim(file.path(out, "panel_Species.tsv"), check.names = FALSE, quote = "")
cat("species table: ", ncol(X), " species, largest difference to the app ", max(abs(X[app$sample, ] - as.matrix(app[, -(1:3)]))), "\n", sep = "")
stopifnot(all(app$y == vapply(j$metadata[app$sample], function(m) m$study_condition == "CRC", TRUE)))

alphas <- c(lasso = 1, enet = 0.5, ridge = 0)
res <- NULL
for (rank in c("Species", "Genus")) {
  d <- read.delim(file.path(out, paste0("panel_", rank, ".tsv")), check.names = FALSE, quote = "")
  R <- as.matrix(d[, -(1:3)]); y <- d$y
  for (model in names(alphas)) {
    f <- file.path(out, sprintf("pred_%s_%s.tsv", rank, model)); if (!file.exists(f)) next
    mine <- read.delim(f, header = FALSE)
    for (b in unique(d$cohort)) {
      te <- d$cohort == b; tr <- !te
      keep <- apply(R[tr, ], 2, max) >= 0.001
      L <- log10(R[, keep] + 1e-5)
      m <- colMeans(L[tr, ]); s <- apply(L[tr, ], 2, sd); s <- s + sort(s)[floor(0.1 * (length(s) - 1)) + 1]
      Z <- sweep(sweep(L, 2, m), 2, s, "/")
      fit <- function(seed) { set.seed(seed); cv.glmnet(Z[tr, ], y[tr], family = "binomial", alpha = alphas[[model]], nlambda = 30, nfolds = 5, type.measure = "auc", standardize = FALSE, thresh = 1e-10, maxit = 1e6) }
      p_app <- mine$V6[match(d$sample[te], mine$V4)]
      for (seed in 1:5) {
        cv <- fit(seed); p <- as.numeric(predict(cv, Z[te, ], s = "lambda.min", type = "response"))
        r <- roc(y[te], p, quiet = TRUE, direction = "<", levels = 0:1); ci <- ci.auc(r, method = "delong")
        if (seed == 1) {
          path <- predict(cv$glmnet.fit, Z[te, ], type = "response"); gap <- apply(abs(path - p_app), 2, max)
          mine_roc <- roc(y[te], p_app, quiet = TRUE, direction = "<", levels = 0:1)
          test <- roc.test(r, mine_roc, method = "delong", paired = TRUE)
        }
        res <- rbind(res, data.frame(rank, model, cohort = b, seed, auc = ci[2], lo = ci[1], hi = ci[3], lambda = which(cv$lambda == cv$lambda.min),
          app_lambda = if (seed == 1) which.min(gap) else NA, app_gap = if (seed == 1) min(gap) else NA, app_auc = if (seed == 1) as.numeric(auc(mine_roc)) else NA, p_paired = if (seed == 1) test$p.value else NA))
      }
    }
    cat(rank, model, "done\n")
  }
}
num <- sapply(res, is.numeric); res[num] <- lapply(res[num], signif, 5)
write.table(res, file.path(out, "ref_glmnet.tsv"), sep = "\t", quote = FALSE, row.names = FALSE)
