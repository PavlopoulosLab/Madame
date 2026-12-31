# Step 2: power.t.test and simulated studies (t test + BH) against the predictions (writes da_ttest.txt and da_simulation.tsv).
R <- function(f) read.delim(file.path("work", f), check.names = FALSE)
sink("da_ttest.txt", split = TRUE)
g <- R("grid_power.tsv")
ref <- mapply(function(sd, fc, a, n) power.t.test(n = n, delta = log(fc), sd = sd, sig.level = a, strict = TRUE)$power, g$sd, g$fc, g$alpha, g$n)
cat("Power of one taxon at a fixed level against power.t.test(strict = TRUE),", nrow(g), "cases\n")
for (k in c("before", "after")) cat(sprintf("  %-6s max |difference| %.2g, mean difference %.3g\n", k, max(abs(g[[k]] - ref)), mean(g[[k]] - ref)))
cat("  before minus reference by n (largest, mean):\n")
for (n in unique(g$n)) cat(sprintf("    n = %3d: %.3f %.3f\n", n, max((g$before - ref)[g$n == n]), mean((g$before - ref)[g$n == n])))
s <- R("grid_n.tsv")
refn <- mapply(function(sd, fc, a, t) { f <- function(n) power.t.test(n = n, delta = log(fc), sd = sd, sig.level = a, strict = TRUE)$power >= t
  lo <- 1; hi <- 5000; if (!f(hi)) return(Inf); while (hi - lo > 1) { m <- (lo + hi) %/% 2; if (f(m)) hi <- m else lo <- m }; hi }, s$sd, s$fc, s$alpha, s$target)
s$after <- as.numeric(s$after)
ok <- is.finite(refn)
cat("Sample size per group,", nrow(s), "cases\n")
cat("  after: identical in", sum(s$after == refn), "\n  before: identical in", sum(s$before[ok] == refn[ok]), "; reference minus before:", paste(names(table(refn[ok] - s$before[ok])), table(refn[ok] - s$before[ok]), sep = " x", collapse = ", "), "\n")
cat("Unequal groups, SD 1, fold change 2, level 0.005: exact noncentral t power, then with the mean size (before) and the harmonic mean (after)\n")
for (q in list(c(88, 53), c(56, 175), c(20, 60), c(10, 90))) { a <- q[1]; b <- q[2]; df <- a + b - 2; crit <- qt(0.9975, df); ncp <- log(2) / sqrt(1 / a + 1 / b)
  f <- function(n) power.t.test(n = round(n), delta = log(2), sd = 1, sig.level = 0.005, strict = TRUE)$power
  cat(sprintf("  %3d and %3d: %.3f, %.3f (n = %d), %.3f (n = %d)\n", a, b, pt(crit, df, ncp, lower.tail = FALSE) + pt(-crit, df, ncp), f((a + b) / 2), round((a + b) / 2), f(2 / (1 / a + 1 / b)), round(2 / (1 / a + 1 / b)))) }
sink()

sc <- R("scenarios.tsv"); sds <- strsplit(readLines("work/sds.tsv"), "\t")
simulate <- function(k, n, reps, wilcoxon = FALSE) {
  x <- sc[sc$scenario == k, ][1, ]; sd <- as.numeric(sds[[k]]); m <- length(sd); m1 <- round(m * x$share)
  set.seed(1000 * k + n)
  t(replicate(reps, {
    hit <- sample(m, m1); mu <- numeric(m); mu[hit] <- log(x$fc)
    A <- matrix(rnorm(m * n, 0, sd), m); B <- matrix(rnorm(m * n, mu, sd), m)
    ma <- rowMeans(A); mb <- rowMeans(B); va <- rowSums((A - ma)^2) / (n - 1); vb <- rowSums((B - mb)^2) / (n - 1)
    p <- 2 * pt(-abs(mb - ma) / sqrt((va + vb) / n), 2 * n - 2)
    w <- 2 * pt(-abs(mb - ma) / sqrt((va + vb) / n), (va + vb)^2 / ((va^2 + vb^2) / (n - 1)))
    stopifnot(abs(p[1] - t.test(A[1, ], B[1, ], var.equal = TRUE)$p.value) < 1e-9, abs(w[1] - t.test(A[1, ], B[1, ])$p.value) < 1e-9)
    f <- function(p) { r <- p.adjust(p, "BH") <= 0.05; c(mean(r[hit]), sum(r[-hit]) / max(1, sum(r))) }
    c(f(p), f(w), if (wilcoxon) f(sapply(seq_len(m), function(i) suppressWarnings(wilcox.test(A[i, ], B[i, ])$p.value))) else c(NA, NA))
  }))
}
rows <- parallel::mclapply(seq_len(nrow(sc)), function(i) {
  x <- sc[i, ]; reps <- if (x$taxa >= 1000) 300 else if (x$taxa <= 50) 3000 else 1000
  r <- simulate(x$scenario, x$n, reps); w <- if (x$scenario == 1) simulate(x$scenario, x$n, 200, TRUE)[, 5] else NA
  data.frame(x, reps, achieved = mean(r[, 1]), se = sd(r[, 1]) / sqrt(reps), achieved_welch = mean(r[, 3]), fdr = mean(r[, 2]), achieved_wilcoxon = mean(w))
}, mc.cores = 2)
out <- do.call(rbind, rows)
num <- sapply(out, is.numeric); out[num] <- lapply(out[num], signif, 4)
write.table(out, "da_simulation.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
print(out[, c(1:6, 8, 10, 12:16)], row.names = FALSE)
cat("before minus achieved: mean", mean(out$before - out$achieved), "range", range(out$before - out$achieved), "\n")
cat("after minus achieved: mean", mean(out$after - out$achieved), "range", range(out$after - out$achieved), "\n")
