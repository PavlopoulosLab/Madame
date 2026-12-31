# PERMANOVA power. "truth": new studies drawn from a known population, tested with vegan::adonis2.
# Usage: Rscript permanova_reference.R simulate   (before permanova_run.mjs)   and   Rscript permanova_reference.R compare
.libPaths(c("../Rlib", .libPaths())); suppressMessages(library(vegan))
effects <- c(0, 0.5, 0.8); N <- 40; ns <- c(5, 10, 20, 30, 40); pilots <- 200; studies <- 2000
set.seed(42); p <- 60; mu <- rnorm(p, 0, 1.5); changed <- sample(p, 12); sign <- rep(c(1, -1), 6)
draw <- function(n, e) { s <- numeric(p); s[changed] <- e * sign
  x <- rbind(matrix(rnorm(n * p, rep(mu, each = n)), n), matrix(rnorm(n * p, rep(mu + s, each = n)), n)); x <- exp(x); x / rowSums(x) }
test <- function(x, n, perms) { g <- gl(2, n); a <- adonis2(vegdist(x, "bray") ~ g, permutations = perms); c(a$F[1], a$R2[1], a$`Pr(>F)`[1]) }
if (commandArgs(TRUE)[1] == "simulate") {
  dir.create("work", showWarnings = FALSE)
  for (k in seq_along(effects)) { set.seed(100 + k)
    con <- file(sprintf("work/pilots_%d.bin", k), "wb"); f <- NULL
    for (i in seq_len(pilots)) { x <- draw(N, effects[k]); writeBin(as.vector(as.matrix(vegdist(x, "bray"))), con); f <- rbind(f, test(x, N, 999)) }
    close(con); write.table(f, sprintf("work/pilots_%d.tsv", k), sep = "\t", row.names = FALSE, col.names = c("F", "R2", "p")) }
  job <- expand.grid(k = seq_along(effects), n = ns)
  tr <- do.call(rbind, parallel::mclapply(seq_len(nrow(job)), function(j) { set.seed(1000 + j)
    r <- replicate(studies, { x <- draw(job$n[j], effects[job$k[j]]); c(test(x, job$n[j], 999)[2:3], test(x, job$n[j], 99)[3]) })
    data.frame(effect = effects[job$k[j]], n = job$n[j], studies, truth = mean(r[2, ] <= 0.05 + 1e-9), truth_99 = mean(r[3, ] <= 0.05 + 1e-9), truth_99_below = mean(r[3, ] < 0.05 - 1e-9), R2 = mean(r[1, ])) }, mc.cores = 3))
  write.table(tr, "work/truth.tsv", sep = "\t", row.names = FALSE, quote = FALSE); print(tr)
} else {
  tr <- read.delim("work/truth.tsv"); m <- read.delim("work/permanova_madame.tsv"); f <- read.delim("work/permanova_f.tsv")
  sink("permanova.txt", split = TRUE)
  ref <- do.call(rbind, lapply(seq_along(effects), function(k) read.delim(sprintf("work/pilots_%d.tsv", k))))
  cat(sprintf("F and R2 of %d pilots against adonis2: max |difference| %.2g and %.2g; p: max |difference| %.3f (999 permutations each)\n\n", nrow(ref), max(abs(f$F - ref$F)), max(abs(f$R2 - ref$R2)), max(abs(f$p - ref$p))))
  out <- do.call(rbind, lapply(seq_len(nrow(tr)), function(i) { t <- tr[i, ]; q <- m[m$effect == t$effect & m$n == t$n, ]
    data.frame(effect = t$effect, n = t$n, truth = t$truth, se_truth = sqrt(t$truth * (1 - t$truth) / t$studies), truth_p_below = t$truth_99_below, before = mean(q$before), after = mean(q$after), se_after = sd(q$after) / sqrt(nrow(q)),
      sd_one_pilot = sd(q$after), low = quantile(q$after, 0.1), high = quantile(q$after, 0.9), R2_truth = t$R2, R2 = mean(q$R2)) }))
  out <- out[order(out$effect, out$n), ]; out[] <- lapply(out, signif, 3); print(out, row.names = FALSE)
  write.table(out, "permanova.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
  for (e in effects[-1]) { q <- m[m$effect == e, ]; n80 <- sapply(split(q, q$pilot), function(d) { d <- d[order(d$n), ]; w <- which(d$after >= 0.8); if (length(w)) d$n[w[1]] else NA })
    cat("\neffect", e, "smallest n with estimated power of 80% over", length(n80), "pilots:\n"); print(table(n80, useNA = "always")) }
  sink()
}
