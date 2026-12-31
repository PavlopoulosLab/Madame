# metrics.tsv against pROC, PRROC and glm; the penalised models on the training-derived panel against glmnet.
# Rscript cross_cohort/ref_metrics.R OUTDIR   (from validation/, after metrics)
.libPaths(c("Rlib", .libPaths()))
suppressMessages({ library(glmnet); library(pROC); library(PRROC) })
out <- commandArgs(TRUE)[1]
key <- c("rank", "panel", "model", "scheme", "train", "cohort")
P <- do.call(rbind, lapply(list.files(out, "^mpred_", full.names = TRUE), read.delim, header = FALSE, quote = "", col.names = c(key, "features", "sample", "y", "p")))
M <- read.delim(file.path(out, "metrics.tsv")); rownames(M) <- do.call(paste, M[key])
S <- split(P, do.call(paste, P[key])); stopifnot(setequal(names(S), rownames(M)))
roc1 <- function(y, p) roc(y, p, quiet = TRUE, direction = "<", levels = 0:1)
gap <- t(vapply(names(S), function(k) {
  d <- S[[k]]; m <- M[k, ]; flat <- length(unique(d$p)) == 1; stopifnot(is.na(m$slope) == flat, !is.na(m$citl))
  l <- qlogis(pmin(0.999, pmax(0.001, d$p)))
  a <- ci.auc(roc1(d$y, d$p), method = "delong"); pr <- pr.curve(d$p[d$y == 1], d$p[d$y == 0])
  wald <- function(f, j) { b <- unname(coef(f)[j]); s <- sqrt(vcov(f)[j, j]); b + c(0, -1, 1) * qnorm(0.975) * s }
  g <- function(f) glm(f, family = binomial, control = list(epsilon = 1e-14, maxit = 100))
  cl <- wald(g(d$y ~ 1 + offset(l)), 1); sl <- if (flat) rep(NA, 3) else wald(g(d$y ~ l), 2)
  c(auroc = abs(a[2] - m$auroc), auroc_ci = if (flat) NA else max(abs(a[c(1, 3)] - c(m$auroc_lo, m$auroc_hi))), ap_PRROC = abs(pr$auc.integral - m$ap),
    citl = max(abs(cl - c(m$citl, m$citl_lo, m$citl_hi))), slope = max(abs(sl - c(m$slope, m$slope_lo, m$slope_hi))))
}, numeric(5)))
cat(nrow(gap), "rows; largest difference to pROC (AUROC, interval), PRROC (interpolated area, another definition than AP) and glm (calibration, estimates and limits):\n")
print(signif(apply(gap, 2, max, na.rm = TRUE), 3)); cat("PRROC, mean difference", signif(mean(gap[, "ap_PRROC"]), 3), "| LOSO only, largest", signif(max(gap[M[rownames(gap), "scheme"] == "loso", "ap_PRROC"]), 3), "\n")

# the two panels on the same samples: paired DeLong per cohort, and the mean difference over the five cohorts
cat("\ntraining-derived minus shared panel, species, LOSO\n")
for (m in unique(M$model)) {
  r <- vapply(unique(M$cohort), function(b) {
    x <- S[[paste("Species training", m, "loso others", b)]]; z <- S[[paste("Species shared", m, "loso others", b)]]; z <- z[match(x$sample, z$sample), ]
    r1 <- roc1(x$y, x$p); r2 <- roc1(z$y, z$p)
    c(diff = as.numeric(auc(r1) - auc(r2)), p = roc.test(r1, r2, method = "delong", paired = TRUE)$p.value, var = var(r1) + var(r2) - 2 * cov(r1, r2))
  }, numeric(3))
  d <- mean(r["diff", ]); se <- sqrt(sum(r["var", ])) / ncol(r)
  cat(sprintf("%-7s %s | mean %+.3f [%+.3f, %+.3f]\n", m, paste(sprintf("%+.3f (p = %.3f)", r["diff", ], r["p", ]), collapse = "  "), d, d - 1.96 * se, d + 1.96 * se))
}

# the training-derived panel, rebuilt in R, and glmnet on it: is the app's fit on glmnet's path?
U <- t(as.matrix(read.delim(file.path(out, "unfiltered.tsv"), row.names = 1, check.names = FALSE))); U <- U / rowSums(U)
gaps <- NULL; res <- NULL
for (k in rownames(M)[M$panel == "training" & M$model != "forest"]) {
  m <- M[k, ]; d <- S[[k]]; y0 <- unique(P[P$rank == "Species" & P$scheme == "loso" & P$panel == "training" & P$model == "lasso", c("cohort", "sample", "y")])
  tr <- y0[if (m$scheme == "loso") y0$cohort != m$cohort else y0$cohort == m$train, ]
  X <- U[tr$sample, ]; panel <- colMeans(X > 0) >= 0.1; stopifnot(sum(panel) == m$features)
  use <- panel & apply(X, 2, max) >= 0.001
  L <- log10(X[, use] + 1e-5); mu <- colMeans(L); s <- apply(L, 2, sd); s <- s + sort(s)[floor(0.1 * (length(s) - 1)) + 1]
  z <- function(A) sweep(sweep(log10(A[, use] + 1e-5), 2, mu), 2, s, "/")
  a <- c(lasso = 1, enet = 0.5, ridge = 0)[[m$model]]
  g <- suppressWarnings(glmnet(z(X), tr$y, family = "binomial", alpha = a, nlambda = 30, standardize = FALSE, thresh = 1e-10, maxit = 1e6))
  gaps[k] <- min(apply(abs(predict(g, z(U[d$sample, ]), type = "response") - d$p), 2, max))
  if (m$scheme == "loso") for (seed in 1:5) {
    set.seed(seed); cv <- suppressWarnings(cv.glmnet(z(X), tr$y, family = "binomial", alpha = a, nlambda = 30, nfolds = 5, type.measure = "auc", standardize = FALSE))
    res <- rbind(res, data.frame("glmnet", m$model, m$cohort, seed, round(as.numeric(auc(roc1(d$y, as.numeric(predict(cv, z(U[d$sample, ]), s = "lambda.min"))))), 4)))
  }
}
cat("\npanel sizes equal; app against glmnet at the penalty of the app,", length(gaps), "fits: largest difference of a probability", signif(max(gaps), 3), "(LOSO", paste0(signif(max(gaps[grepl("loso", names(gaps))]), 3), "); above 1e-4 in"), sum(gaps > 1e-4), "\n")
write.table(res, file.path(out, "ref_tglmnet.tsv"), sep = "\t", quote = FALSE, row.names = FALSE, col.names = FALSE)
