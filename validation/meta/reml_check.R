# metafor on the sets of reml_check.ts: how often its default settings stop, and its estimate with halved steps.
.libPaths(c(normalizePath("Rlib"), .libPaths())); suppressPackageStartupMessages(library(metafor))
h <- read.delim("build/reml_hard.tsv", colClasses = c(y = "character", v = "character"))
num <- function(x) as.numeric(strsplit(x, ",")[[1]])
r <- t(sapply(seq_len(nrow(h)), function(i) {
  y <- num(h$y[i]); v <- num(h$v[i])
  stops <- is.null(tryCatch(suppressWarnings(rma(y, v)), error = function(e) NULL))
  f <- suppressWarnings(rma(y, v, control = list(stepadj = 0.5, maxiter = 10000, threshold = 1e-12)))
  c(stops = stops, tau2 = f$tau2, p = f$pval, p_plain = rma(y, v, tau2 = h$plain[i])$pval)
}))
for (s in unique(h$kind)) { w <- h$kind == s
  cat(sprintf("%s: %d sets; metafor stops with its default settings on %d; rma() against metafor with half steps: tau2 %.1e, p %.1e; plain scoring wrong by up to %.3f in tau2, %.3f in p\n",
    s, sum(w), sum(r[w, "stops"]), max(abs(r[w, "tau2"] - h$tau2[w])), max(abs(r[w, "p"] - h$p[w])), max(abs(h$plain[w] - r[w, "tau2"])), max(abs(r[w, "p_plain"] - r[w, "p"])))) }
