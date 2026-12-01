# Reference: Burns et al. 2016 (ISME J 10:655) sncm.fit, transcribed from the authors' supplementary R code:
# nlsLM fit of m, R-squared = 1 - SSE/SST, Wilson CI with
# Hmisc::binconf. Fits the exact input tables MADAME wrote (in_<id>.tsv) and compares with madame_<id>.tsv.
.libPaths(c("/Users/gpavlopoulos/Documents/GitHub/Madame/validation/Rlib", .libPaths()))
suppressPackageStartupMessages({ library(minpack.lm); library(Hmisc) })
setwd("/Users/gpavlopoulos/Documents/GitHub/Madame/validation/neutral_model")

# tight = TRUE refits with ftol = ptol = 1e-15: nlsLM's defaults (sqrt(eps)) stop up to ~1e-4 (relative) short of the
# least-squares optimum on these data, which is enough to move borderline taxa across the band.
sncm.fit <- function(spp, pool = NULL, stats = TRUE, taxon = NULL, tight = FALSE) {
  options(warn = -1)
  N <- mean(apply(spp, 1, sum))
  if (is.null(pool)) { p.m <- apply(spp, 2, mean); p.m <- p.m[p.m != 0]; p <- p.m / N }
  else { p.m <- apply(pool, 2, mean); p.m <- p.m[p.m != 0]; p <- p.m / N }
  spp.bi <- 1 * (spp > 0)
  freq <- apply(spp.bi, 2, mean)
  freq <- freq[freq != 0]
  C <- merge(p, freq, by = 0)
  C <- C[order(C[, 2]), ]
  C <- as.data.frame(C)
  C.0 <- C[!(apply(C, 1, function(y) any(y == 0))), ]
  p <- C.0[, 2]; freq <- C.0[, 3]
  names(p) <- C.0[, 1]; names(freq) <- C.0[, 1]
  d <- 1 / N
  m.fit <- nlsLM(freq ~ pbeta(d, N * m * p, N * m * (1 - p), lower.tail = FALSE), start = list(m = 0.1),
                 control = if (tight) nls.lm.control(ftol = 1e-15, ptol = 1e-15, maxiter = 500) else nls.lm.control())
  freq.pred <- pbeta(d, N * coef(m.fit) * p, N * coef(m.fit) * (1 - p), lower.tail = FALSE)
  Rsqr <- 1 - (sum((freq - freq.pred)^2)) / (sum((freq - mean(freq))^2))
  RMSE <- sqrt(sum((freq - freq.pred)^2) / (length(freq) - 1))
  pred.ci <- binconf(freq.pred * nrow(spp), nrow(spp), alpha = 0.05, method = "wilson", return.df = TRUE)
  list(m = unname(coef(m.fit)), mSE = summary(m.fit)$coefficients[1, 2], N = N, Nm = N * unname(coef(m.fit)), Rsqr = Rsqr, RMSE = RMSE,
       conv = m.fit$convInfo$isConv, iter = m.fit$convInfo$finIter,
       tab = data.frame(taxon = names(p), p = p, freq = freq, pred = freq.pred, lwr = pred.ci[, 2], upr = pred.ci[, 3]))
}

ms <- read.delim("madame_summary.tsv", check.names = FALSE)
out <- c()
for (id in ms$id) {
  x <- as.matrix(read.delim(paste0("in_", id, ".tsv"), row.names = 1, check.names = FALSE))
  spp <- t(x)  # samples x taxa, as sncm.fit expects
  r0 <- sncm.fit(spp, stats = FALSE)              # Burns et al. as published (default nlsLM tolerances)
  r <- sncm.fit(spp, stats = FALSE, tight = TRUE)  # same model, converged
  # above / below the Wilson band; tol = 1e-9 (as MADAME) so that freq = 1 against upr = 1 - 1e-16 is a tie, not "above"
  cls <- function(t, tol = 1e-9) ifelse(t$freq > t$upr + tol, "above", ifelse(t$freq < t$lwr - tol, "below", "within"))
  strict_above <- sum(cls(r$tab, 0) == "above")
  r0$tab$class <- cls(r0$tab); r$tab$class <- cls(r$tab)
  md <- read.delim(paste0("madame_", id, ".tsv"), check.names = FALSE)
  md <- md[match(r$tab$taxon, md$taxon), ]
  s <- ms[ms$id == id, ]
  # SSE profile at both solutions: which optimum is lower when they differ
  sse <- function(m) sum((r$tab$freq - pbeta(1 / r$N, r$N * m * r$tab$p, r$N * m * (1 - r$tab$p), lower.tail = FALSE))^2)
  rel <- function(a, b) abs(a - b) / max(abs(b), 1e-300)
  # pbeta / Wilson precision alone: R evaluated at MADAME's m
  pM <- pbeta(1 / r$N, r$N * s$m * r$tab$p, r$N * s$m * (1 - r$tab$p), lower.tail = FALSE)
  ciM <- binconf(pM * nrow(spp), nrow(spp), alpha = 0.05, method = "wilson")
  out <- rbind(out, data.frame(id = id, samples = nrow(spp), taxa = nrow(r$tab), boundary = s$boundary, nls_conv = r$conv, nls_iter = r$iter,
    m_Burns_default = r0$m, m_default_reldiff = rel(s$m, r0$m), class_agree_default = sum(md$class == r0$tab$class),
    predAtSameM_maxabs = max(abs(md$pred - pM)), ciAtSameM_maxabs = max(abs(md$lwr - ciM[, 2]), abs(md$upr - ciM[, 3])),
    m_R = r$m, m_MADAME = s$m, m_reldiff = rel(s$m, r$m), mSE_R = r$mSE, mSE_MADAME = s$mSE,
    SSE_R = sse(r$m), SSE_MADAME = sse(s$m),
    Rsq_R = r$Rsqr, Rsq_MADAME = s$rsq, Rsq_absdiff = abs(s$rsq - r$Rsqr), RMSE_absdiff = abs(s$rmse - r$RMSE),
    pred_maxabs = max(abs(md$pred - r$tab$pred)), lwr_maxabs = max(abs(md$lwr - r$tab$lwr)), upr_maxabs = max(abs(md$upr - r$tab$upr)),
    p_maxrel = max(abs(md$p - r$tab$p) / r$tab$p), freq_maxabs = max(abs(md$freq - r$tab$freq)),
    class_agree = sum(md$class == r$tab$class), above_R_strict = strict_above, above_R = sum(r$tab$class == "above"), within_R = sum(r$tab$class == "within"), below_R = sum(r$tab$class == "below"),
    above_M = s$above, within_M = s$within, below_M = s$below))
  write.table(r$tab, paste0("R_", id, ".tsv"), sep = "\t", quote = FALSE, row.names = FALSE)
}
write.table(out, "comparison.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
options(width = 250)
print(out[, 1:11]); print(out[, c(1, 12:21)]); print(out[, c(1, 22:ncol(out))])

# Rarefaction sampler (MADAME rarefyTo / rhyper). (1) Univariate draws vs dhyper: chi-square with bins pooled to
# expected >= 5. (2) Multivariate: per-taxon mean and variance over 5000 rarefactions of 3 smokers samples vs the
# hypergeometric moments; z = (mean - E) / sqrt(V / reps) should look N(0, 1), var / V should be ~1.
dr <- read.delim("rhyper_draws.tsv", colClasses = "numeric")
hy <- do.call(rbind, lapply(split(dr, interaction(dr$good, dr$bad, dr$sample, drop = TRUE)), function(s) {
  g <- s$good[1]; b <- s$bad[1]; n <- s$sample[1]; tot <- sum(s$n)
  x <- max(0, n - b):min(n, g); e <- tot * dhyper(x, g, b, n); o <- s$n[match(x, s$value)]; o[is.na(o)] <- 0
  keep <- e > 1e-12 | o > 0; x <- x[keep]; e <- e[keep]; o <- o[keep]
  # new bin every 5 expected; the last partial bin joins the one before
  grp <- cumsum(e) %/% 5; grp <- pmin(grp, max(grp[cumsum(e) <= tot - 5], 0))
  E <- tapply(e, grp, sum); O <- tapply(o, grp, sum)
  st <- sum((O - E)^2 / E)
  mu <- n * g / (g + b); v <- n * g / (g + b) * b / (g + b) * (g + b - n) / (g + b - 1)
  data.frame(good = g, bad = b, sample = n, draws = tot, bins = length(E), chisq = st, p = pchisq(st, length(E) - 1, lower.tail = FALSE),
             mean_z = (sum(s$value * s$n) / tot - mu) / sqrt(v / tot), var_ratio = (sum(s$value^2 * s$n) / tot - (sum(s$value * s$n) / tot)^2) / v)
}))
write.table(hy, "rhyper_check.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
print(hy)
mo <- read.delim("rarefy_moments.tsv")
q <- mo$count / mo$total; E <- mo$depth * q; V <- mo$depth * q * (1 - q) * (mo$total - mo$depth) / (mo$total - 1)
fixed <- V == 0  # the smallest sample is kept whole: every rarefaction must return its counts exactly
cat(sprintf("rarefy moments: %d cells with V = 0 (whole sample), max |mean - E| %.1g, max var %.1g\n", sum(fixed), max(abs(mo$mean - E)[fixed]), max(mo$var[fixed])))
z <- ((mo$mean - E) / sqrt(V / 5000))[!fixed]; vr <- (mo$var / V)[!fixed]
cat(sprintf("rarefy moments: %d taxon-sample cells, depth %d; z: mean %.3f, mean z^2 %.3f, max |z| %.2f, KS p vs N(0,1) %.3f; var ratio median %.3f (range %.3f-%.3f)\n",
            length(z), mo$depth[1], mean(z), mean(z^2), max(abs(z)), ks.test(z, "pnorm")$p.value, median(vr), min(vr), max(vr)))
