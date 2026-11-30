.libPaths(c(normalizePath("Rlib"), .libPaths())); suppressPackageStartupMessages(library(metafor))
m <- read.delim("meta/rma_madame.tsv", stringsAsFactors = FALSE)
d <- do.call(rbind, lapply(seq_len(nrow(m)), function(i) {
  y <- as.numeric(strsplit(m$y[i], ",")[[1]]); v <- as.numeric(strsplit(m$v[i], ",")[[1]])
  f <- rma(yi = y, vi = v, method = m$method[i], control = list(maxiter = 1000, threshold = 1e-12))
  data.frame(method = m$method[i], k = length(y), d_est = abs(f$b[1] - m$est[i]), d_se = abs(f$se - m$se[i]), d_tau2 = abs(f$tau2 - m$tau2[i]), d_I2 = abs(f$I2 - m$I2[i]), d_Q = abs(f$QE - m$Q[i]), d_p = abs(f$pval - m$p[i]))
}))
cat(sprintf("metafor %s, %d fits\n", packageVersion("metafor"), nrow(d)))
print(aggregate(cbind(d_est, d_se, d_tau2, d_I2, d_Q, d_p) ~ method, d, function(x) signif(max(x), 2)))
