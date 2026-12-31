# Estimates the parameters of the simulator from two real 16S count tables.
# Run from this folder: Rscript fit_templates.R OUTPUT_FOLDER   (writes smokers.json and americangut.json there)
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(jsonlite); library(corpcor) })
root <- "../.."
out <- commandArgs(TRUE)[1]
set.seed(20261231)
Z <- seq(-5, 5, by = 0.05) # grid of the latent normal value

# maximum likelihood of the (zero-inflated) negative binomial with the read depth as offset
fit1 <- function(y, N) {
  m0 <- max(mean(y / N), 1e-7)
  nb <- function(p) -sum(dnbinom(y, size = exp(p[2]), mu = N * exp(p[1]), log = TRUE))
  a <- optim(c(log(m0), log(0.5)), nb, method = "L-BFGS-B", lower = c(-20, -4), upper = c(0, 5))
  zi <- function(p) {
    pi <- plogis(p[3]); d <- dnbinom(y, size = exp(p[2]), mu = N * exp(p[1]))
    -sum(log(pmax(ifelse(y == 0, pi, 0) + (1 - pi) * d, 1e-300)))
  }
  pr <- mean(y > 0)
  b <- optim(c(log(m0 / pr), log(1), qlogis(min(max((1 - pr) * 0.7, 0.02), 0.98))), zi, method = "L-BFGS-B", lower = c(-20, -4, -8), upper = c(0, 5, 5))
  if (b$value + 1 < a$value) c(exp(b$par[1:2]), plogis(b$par[3])) else c(exp(a$par), 0) # AIC
}
# normal scores by randomised quantile residuals
scores <- function(m, N, P) {
  t(sapply(seq_len(nrow(m)), function(i) {
    cdf <- function(q) ifelse(q < 0, 0, P[i, 3] + (1 - P[i, 3]) * pnbinom(q, size = P[i, 2], mu = N * P[i, 1]))
    lo <- cdf(m[i, ] - 1); hi <- cdf(m[i, ])
    qnorm(pmin(pmax(lo + runif(length(N)) * (hi - lo), 1e-6), 1 - 1e-6))
  }))
}

for (nm in c("smokers", "americangut")) {
  d <- fromJSON(file.path(root, "app/public/examples", paste0(nm, ".json")))
  m <- d$counts; rownames(m) <- d$features
  m <- m[, colSums(m) >= 1000]              # samples with at least 1,000 reads
  m <- m[rowMeans(m > 0) >= 0.1, ]          # the app's default prevalence filter
  N <- colSums(m)
  P <- t(apply(m, 1, fit1, N = N))
  reps <- 20; R <- 0; lam <- 0
  for (k in seq_len(reps)) { s <- scores(m, N, P); R <- R + cor(t(s)) / reps; lam <- lam + estimate.lambda(t(s), verbose = FALSE) / reps }
  S <- (1 - lam) * R + lam * diag(nrow(R)) # Schaefer-Strimmer shrinkage towards independence
  L <- t(chol(S))
  U <- pnorm(Z)
  # log absolute abundance of feature i at latent value z (-999 = structurally absent)
  q <- t(sapply(seq_len(nrow(m)), function(i) {
    v <- (U - P[i, 3]) / (1 - P[i, 3])
    r <- rep(-999, length(Z)); ok <- v > 0
    # upper tail for precision at large z
    r[ok] <- log(P[i, 1] / P[i, 2]) + log(qgamma(pnorm(Z[ok], lower.tail = FALSE) / (1 - P[i, 3]), shape = P[i, 2], lower.tail = FALSE))
    pmax(r, -999)
  }))
  write_json(list(name = nm, features = rownames(m), depth = N, mu = P[, 1], theta = P[, 2], pi = P[, 3], zmin = Z[1], zstep = 0.05, logq = round(q, 5), L = round(L, 6), counts = m),
             file.path(out, paste0(nm, ".json")), digits = 10, auto_unbox = TRUE)
  cat(sprintf("%s: %d features x %d samples; depth median %d (%d-%d); theta median %.2f (IQR %.2f-%.2f); zero inflation kept for %d features, median pi there %.2f; shrinkage lambda %.3f; sd of off-diagonal correlation %.3f before, %.3f after shrinkage\n",
    nm, nrow(m), ncol(m), as.integer(median(N)), min(N), max(N), median(P[, 2]), quantile(P[, 2], .25), quantile(P[, 2], .75), sum(P[, 3] > 0), median(P[P[, 3] > 0, 3]), lam, sd(R[upper.tri(R)]), sd(S[upper.tri(S)])))
}

# Correlation of two samples of one subject: left and right side of the throat (MicrobiomeStat smokers data, 72 subjects)
x <- as.matrix(read.delim(file.path(root, "validation/data/smokers_paired_counts.tsv"), row.names = 1, check.names = FALSE))
md <- read.delim(file.path(root, "validation/data/smokers_paired_meta.tsv"))
ok <- names(which(tapply(colSums(x)[md$sample], md$subject, min) >= 1000))
l <- md$sample[md$side == "Left"][match(ok, md$subject[md$side == "Left"])]; r <- md$sample[md$side == "Right"][match(ok, md$subject[md$side == "Right"])]
x <- x[, c(l, r)]; x <- x[rowMeans(x > 0) >= 0.1, ]; N <- colSums(x); P <- t(apply(x, 1, fit1, N = N)); h <- length(ok)
icc <- rowMeans(replicate(20, { s <- scores(x, N, P); sapply(seq_len(nrow(s)), function(i) cor(s[i, 1:h], s[i, h + 1:h])) }))
cat(sprintf("within-subject correlation of the latent scores (%d subjects, %d features): mean %.3f, median %.3f, IQR %.3f-%.3f; among features present in half of the samples: mean %.3f\n", h, nrow(x), mean(icc), median(icc), quantile(icc, .25), quantile(icc, .75), mean(icc[rowMeans(x > 0) >= .5])))
