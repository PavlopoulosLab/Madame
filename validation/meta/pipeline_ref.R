# Recompute per-study effects in R from the cohort files (collapse to genus by taxonomy string, CLR with pseudocount 0.5,
# Welch SE, optional LinDA mean-shift bias) and pool with metafor::rma(REML) for the same taxa as MADAME.
.libPaths(c(normalizePath("Rlib"), .libPaths())); suppressPackageStartupMessages({ library(metafor); library(modeest) })
genus_of <- function(tax) { g <- sub(".*g__", "", tax); ifelse(grepl("g__", tax), g, NA) }
eff <- list()
for (k in 1:4) {
  x <- read.delim(sprintf("meta/cohort%d_counts.tsv", k), check.names = FALSE, comment.char = "")
  md <- read.delim(sprintf("meta/cohort%d_meta.tsv", k), row.names = 1)
  g <- genus_of(x$taxonomy); g[is.na(g)] <- paste0("unclassified ", sub(".*__", "", sub(";[^;]*$", "", x$taxonomy[is.na(g)])))
  cnt <- rowsum(as.matrix(x[, rownames(md)]), g)
  keep <- colSums(cnt) >= 1000; cnt <- cnt[, keep]; md <- md[keep, ]
  clr <- apply(log(cnt + 0.5), 2, function(v) v - mean(v))
  A <- md$diagnosis == "Control"; B <- md$diagnosis == "IBD"
  e <- (rowMeans(clr[, B]) - rowMeans(clr[, A])) / log(2)
  se <- sqrt(apply(clr[, A], 1, var) / sum(A) + apply(clr[, B], 1, var) / sum(B)) / log(2)
  n <- sum(A) + sum(B)
  bias <- mlv(sqrt(n) * e, method = "meanshift", kernel = "gaussian") / sqrt(n)
  eff[[k]] <- list(e = e, se = se, bias = bias)
}
for (kind in c("clr", "linda")) {
  m <- read.delim(sprintf("meta/pipeline_%s.tsv", kind), check.names = FALSE, stringsAsFactors = FALSE)
  d <- t(sapply(seq_len(nrow(m)), function(i) {
    labs <- strsplit(m$labels[i], ";")[[1]]
    yv <- do.call(rbind, lapply(1:4, function(k) { if (m[[sprintf("C%d_eff", k)]][i] %in% c("NA", NA)) return(NULL); l <- labs[labs %in% names(eff[[k]]$e)][1]
      c(eff[[k]]$e[l] - if (kind == "linda") eff[[k]]$bias else 0, eff[[k]]$se[l]) }))
    f <- rma(yi = yv[, 1], vi = yv[, 2]^2, method = "REML", control = list(threshold = 1e-12, maxiter = 1000))
    c(est = f$b[1], se = f$se, p = f$pval, tau2 = f$tau2)
  }))
  cat(sprintf("%s: %d taxa; max |diff| est %.1e, se %.1e, p %.1e, tau2 %.1e\n", kind, nrow(m), max(abs(d[, "est"] - m$est)), max(abs(d[, "se"] - m$se)), max(abs(d[, "p"] - m$p)), max(abs(d[, "tau2"] - m$tau2))))
}
