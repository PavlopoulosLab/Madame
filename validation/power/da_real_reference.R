# Step 4: real samples with a known change. 2n controls are drawn, 10% of the taxa are multiplied by the fold change in one
# half, the table is closed to proportions again, CLR is recomputed, and Welch t tests with BH are run (writes da_real.tsv).
pr <- read.delim("work/real_predictions.tsv"); reps <- 400
read <- function(id, k) as.matrix(read.delim(sprintf("work/%s_%s.tsv", id, k), header = FALSE))
# proportions: half the smallest value is added; counts: 0.5
clr <- function(x, counts) { if (!counts) x <- sweep(x, 2, colSums(x), "/"); l <- log(x + if (counts) 0.5 else min(x[x > 0]) / 2); sweep(l, 2, colMeans(l)) }
ids <- c("American Gut, counts, OTUs" = "americangut", "Smokers, counts, genera" = "smokers", "Twins, counts, genera" = "twins",
         "CRC France, controls, genera" = "crc_zeller", "CRC five cohorts, controls, species" = "crc_multistudy")
for (i in ids) stopifnot(max(abs(clr(read(i, "table"), i %in% c("americangut", "smokers", "twins")) - read(i, "clr"))) < 1e-9)  # the same CLR as the app
job <- expand.grid(k = seq_len(nrow(unique(pr[, 1:3]))), direction = c("all up", "half up, half down"), stringsAsFactors = FALSE)
one <- function(j) {
  q <- unique(pr[, 1:3])[job$k[j], ]; X <- read(ids[[q$pool]], "table"); m <- nrow(X); counts <- grepl("counts", q$pool); m1 <- round(m / 10); n <- q$n
  P <- pr[pr$pool == q$pool & pr$fc == q$fc & pr$n == n, ]
  set.seed(500 + j)
  r <- replicate(reps, {
    s <- sample(ncol(X), 2 * n); Y <- X[, s]; hit <- sample(m, m1); f <- rep(q$fc, m1)
    if (job$direction[j] != "all up") f[seq_len(m1 %/% 2)] <- 1 / q$fc
    Y[hit, n + seq_len(n)] <- Y[hit, n + seq_len(n)] * f
    if (counts) Y <- round(Y)
    Z <- clr(Y, counts); a <- Z[, 1:n]; b <- Z[, n + 1:n]; ma <- rowMeans(a); mb <- rowMeans(b)
    va <- rowSums((a - ma)^2) / (n - 1); vb <- rowSums((b - mb)^2) / (n - 1); s2 <- (va + vb) / n
    p <- 2 * pt(-abs(mb - ma) / sqrt(s2), s2^2 / ((va^2 + vb^2) / n^2 / (n - 1)))
    d <- which(p.adjust(p, "BH") <= 0.05)
    # the shift that reached the CLR scale, as a share of the log fold change
    c(mean(hit %in% d), sum(!d %in% hit) / max(1, length(d)), mean(P$before[hit]), mean(P$level_only[hit]), mean(P$after[hit]), mean((mb - ma)[hit] * sign(log(f))) / log(q$fc),
      { h <- hit[P$found[hit] >= 0.9]; if (length(h)) c(length(h), sum(h %in% d), sum(P$level_only[h]), sum(P$after[h])) else rep(0, 4) })
  })
  data.frame(q, direction = job$direction[j], taxa = m, found = mean(P$found), before = mean(r[3, ]), level_only = mean(r[4, ]), after = mean(r[5, ]), achieved = mean(r[1, ]), se = sd(r[1, ]) / sqrt(reps), fdr = mean(r[2, ]), shift = mean(r[6, ]),
    common_taxa = sum(P$found >= 0.9), common_level_only = sum(r[9, ]) / sum(r[7, ]), common_after = sum(r[10, ]) / sum(r[7, ]), common_achieved = sum(r[8, ]) / sum(r[7, ]))
}
out <- do.call(rbind, parallel::mclapply(seq_len(nrow(job)), one, mc.cores = 2))
num <- sapply(out, is.numeric); out[num] <- lapply(out[num], signif, 3)
write.table(out, "da_real.tsv", sep = "\t", quote = FALSE, row.names = FALSE); print(out, row.names = FALSE)
