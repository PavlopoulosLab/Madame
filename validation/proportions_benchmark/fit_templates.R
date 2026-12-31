# Parameters of the simulator from two real tables of proportions.
# Run from this folder: Rscript fit_templates.R OUT genus|species   (writes OUT/genus.json or OUT/species.json)
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(jsonlite) })
arg <- commandArgs(TRUE); out <- arg[1]; name <- arg[2]
set.seed(20261231)
Z <- seq(-5, 5, by = 0.05) # grid of the latent normal value
if (name == "genus") {
  d <- fromJSON(file.path(out, "genus_table.json")); m <- d$rel; rownames(m) <- d$features
} else {
  e <- new.env(); data("CRC_abd", package = "MMUPHin", envir = e); m <- e$CRC_abd
}
m <- m[rowSums(m > 0) >= 5, ]
m <- sweep(m, 2, colSums(m), "/")
lod <- apply(m, 2, function(x) min(x[x > 0])) # detection limit of a sample = its smallest positive value
n <- ncol(m); p <- nrow(m)

# log-normal, left-censored at the detection limit, with a share pi of structural zeros. A weak penalty keeps the SD of rare taxa sensible.
fit1 <- function(x, sd0) {
  y <- log(x[x > 0]); cut <- log(lod[x == 0])
  nll <- function(q, zi) {
    s <- exp(q[2]); pi <- if (zi) plogis(q[3]) else 0
    -sum(log1p(-pi) + dnorm(y, q[1], s, log = TRUE)) - sum(log(pi + (1 - pi) * pnorm(cut, q[1], s) + 1e-300)) + (q[2] - log(sd0))^2 / 0.5
  }
  start <- c(mean(y), log(max(sd(y), 0.3)))
  a <- optim(start, nll, zi = FALSE, method = "L-BFGS-B", lower = c(-40, log(0.2)), upper = c(0, log(6)))
  b <- optim(c(start, 0), nll, zi = TRUE, method = "L-BFGS-B", lower = c(-40, log(0.2), -8), upper = c(0, log(6), 6))
  if (b$value + 1 < a$value) c(b$par[1], exp(b$par[2]), plogis(b$par[3])) else c(a$par[1], exp(a$par[2]), 0) # AIC
}
P <- t(apply(m, 1, fit1, sd0 = 1.5))
P <- t(apply(m, 1, fit1, sd0 = median(P[, 2])))
U <- pnorm(Z)
# log absolute abundance at latent value z (-999 = structurally absent). Above the share of zeros: quantiles of the real positive values.
# Below it: the lower tail of the fitted log-normal, which matters only when a change or a lower limit brings a taxon into view.
logq <- t(sapply(seq_len(p), function(i) {
  y <- sort(log(m[i, m[i, ] > 0])); zero <- 1 - length(y) / n; pi <- min(P[i, 3], zero)
  r <- rep(-999, length(Z))
  top <- U >= zero; low <- !top & U > pi
  r[top] <- quantile(y, (U[top] - zero) / (1 - zero), names = FALSE)
  r[low] <- P[i, 1] + P[i, 2] * qnorm(pnorm(y[1], P[i, 1], P[i, 2]) * (U[low] - pi) / (zero - pi))
  pmax(r, -999)
}))

# latent correlation: moved until simulated proportions have the shrunk Spearman correlations of the real ones
R <- apply(m, 1, rank); r2 <- var(cor(R)[upper.tri(diag(p))])
lam <- 1 - sqrt(max(0, 1 - 1 / (n - 1) / r2)) # removes the variance that n samples alone would give
target <- (1 - lam) * cor(R) + lam * diag(p)
pd <- function(S) { S <- pmin(pmax(S, -0.97), 0.97); diag(S) <- 1; e <- eigen((S + t(S)) / 2, symmetric = TRUE); cov2cor(e$vectors %*% (pmax(e$values, 1e-3) * t(e$vectors))) }
draw <- function(S, N) {
  z <- pmin(pmax(matrix(rnorm(N * p), N) %*% chol(S), -4.99), 4.99)
  x <- sapply(seq_len(p), function(i) { a <- approx(Z, logq[i, ], z[, i])$y; ifelse(a < -900, 0, exp(a)) })
  x <- x / rowSums(x); x[x < sample(lod, N, TRUE)] <- 0
  cor(apply(x, 2, rank))
}
S <- pd(target); off <- upper.tri(S)
for (k in 1:10) {
  got <- draw(S, 4000); got[is.na(got)] <- 0
  cat(sprintf("round %d: mean absolute difference of the rank correlations %.4f\n", k, mean(abs(got - target)[off])))
  S <- pd(S + (target - got) * (if (k < 6) 1 else 0.5))
}
write_json(list(name = name, features = rownames(m), lod = lod, zmin = Z[1], zstep = 0.05, logq = round(logq, 5), L = round(t(chol(S)), 6), meanRel = rowMeans(m), rel = m),
           file.path(out, paste0(name, ".json")), digits = 12, auto_unbox = TRUE)
cat(sprintf("%s: %d taxa x %d samples; %.1f%% zeros; SD of log abundance median %.2f (IQR %.2f-%.2f); structural zeros kept for %d taxa, median share there %.2f; shrinkage lambda %.3f\n",
  name, p, n, 100 * mean(m == 0), median(P[, 2]), quantile(P[, 2], .25), quantile(P[, 2], .75), sum(P[, 3] > 0), median(P[P[, 3] > 0, 3]), lam))
