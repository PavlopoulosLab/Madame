# Step 6: is the sample size of the headline large enough? Studies of that size are drawn WITH replacement from the table
# (it stands for the population), 10% of the taxa are changed in one half, CLR, Welch t tests and BH are run, and the power
# of each taxon is counted (2,000 studies per row, about 200 per taxon; writes headline.tsv).
pr <- read.delim("work/headline.tsv"); reps <- 2000
clr <- function(x, counts) { if (!counts) x <- sweep(x, 2, colSums(x), "/"); l <- log(x + if (counts) 0.5 else min(x[x > 0]) / 2); sweep(l, 2, colMeans(l)) }
one <- function(j) {
  q <- pr[j, ]; X <- as.matrix(read.delim(sprintf("work/%s.tsv", q$pool), header = FALSE)); m <- nrow(X); m1 <- round(m / 10); n <- q$n
  run <- function(up) {
    set.seed(900 + j); tried <- got <- numeric(m); fdr <- 0
    for (r in seq_len(reps)) {
      Y <- X[, sample(ncol(X), 2 * n, TRUE)]; hit <- sample(m, m1); f <- rep(q$fc, m1); if (!up) f[seq_len(m1 %/% 2)] <- 1 / q$fc
      Y[hit, n + 1:n] <- Y[hit, n + 1:n] * f; if (q$counts) Y <- round(Y)
      Z <- clr(Y, q$counts); a <- Z[, 1:n]; b <- Z[, n + 1:n]; ma <- rowMeans(a); mb <- rowMeans(b)
      va <- rowSums((a - ma)^2) / (n - 1); vb <- rowSums((b - mb)^2) / (n - 1); s2 <- (va + vb) / n
      p <- 2 * pt(-abs(mb - ma) / sqrt(s2), s2^2 / ((va^2 + vb^2) / n^2 / (n - 1))); p[is.na(p)] <- 1
      d <- p.adjust(p, "BH") <= 0.05; tried[hit] <- tried[hit] + 1; got[hit] <- got[hit] + d[hit]; fdr <- fdr + sum(d[-hit]) / max(1, sum(d)) / reps
    }
    w <- got / tried; c(median(w), mean(w >= 0.8), fdr)
  }
  u <- run(TRUE); b <- run(FALSE)
  data.frame(q[-2], taxa = m, median_up_and_down = b[1], median_all_up = u[1], taxa_at_80_up_and_down = b[2], taxa_at_80_all_up = u[2], fdr_up_and_down = b[3], fdr_all_up = u[3])
}
out <- do.call(rbind, parallel::mclapply(seq_len(nrow(pr)), one, mc.cores = 2))
num <- sapply(out, is.numeric); out[num] <- lapply(out[num], signif, 3); options(width = 200)
write.table(out, "headline.tsv", sep = "\t", quote = FALSE, row.names = FALSE); print(out, row.names = FALSE)
