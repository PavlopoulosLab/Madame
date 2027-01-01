# "Before and after the correction" on the Robustness page (before_after.ts runs the app's code), compared with the same analysis without the app:
# MMUPHin's own correction, with its zero SDs handled as in ties_check.R, the filter in R, MicrobiomeStat::linda for counts and t.test for proportions.
# From this folder, after reference.R and ties_check.R (which write the tables it reads): Rscript before_after.R   (stops when a value is not equal)
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(MicrobiomeStat); library(jsonlite) })
js <- tempfile(fileext = ".mjs"); out <- tempfile(fileext = ".json")
stopifnot(system2("../../app/node_modules/.bin/esbuild", c("before_after.ts", "--bundle", "--platform=node", "--format=esm", "--log-level=warning", paste0("--outfile=", js))) == 0, system2("node", c(js, out, "./")) == 0)
app <- fromJSON(out, simplifyVector = FALSE)
ref <- fromJSON("reference_ties.json", simplifyVector = FALSE)
meta <- read.delim("crc_meta.tsv", row.names = 1); meta$g <- factor(meta$study_condition, c("control", "CRC"))
keep <- function(x) { p <- sweep(x, 2, colSums(x), "/"); x[rowMeans(p > 1e-4) >= 0.1, ] }
linda_r <- function(x) { r <- linda(x, meta, formula = "~g", feature.dat.type = "count", prev.filter = 0, is.winsor = TRUE, outlier.pct = 0.03, adaptive = FALSE, zero.handling = "pseudo-count", pseudo.cnt = 0.5, verbose = FALSE)$output[[1]]; data.frame(e = r$log2FoldChange, p = r$pvalue, q = r$padj, row.names = rownames(r)) }
welch <- function(x) { x <- sweep(x, 2, colSums(x), "/"); l <- log2(x + min(x[x > 0]) / 2); l <- sweep(l, 2, colMeans(l)); a <- l[, meta$g == "control"]; b <- l[, meta$g == "CRC"]
  p <- sapply(rownames(l), function(i) t.test(b[i, ], a[i, ])$p.value); data.frame(e = rowMeans(b) - rowMeans(a), p = p, q = p.adjust(p, "BH"), row.names = rownames(l)) }
for (f in c("crc_counts.tsv", "crc_abd.tsv")) {
  x <- as.matrix(read.delim(f, row.names = 1, check.names = FALSE)); stopifnot(all(colnames(x) == rownames(meta)))
  y <- matrix(unlist(ref[[if (f == "crc_counts.tsv") "adj_counts_ties" else "adj_ties"]]), nrow(x), byrow = TRUE, dimnames = dimnames(x))
  fit <- if (f == "crc_counts.tsv") linda_r else welch; sides <- list(from = fit(keep(x)), to = fit(keep(y)))
  rows <- app[[f]]$rows; cat("\n", f, "taxa either side:", length(rows), "R:", length(union(rownames(sides$from), rownames(sides$to))), "\n")
  for (s in names(sides)) { r <- sides[[s]]; v <- Filter(function(z) !is.null(z[[s]]), rows); n <- sapply(v, `[[`, "taxon"); m <- t(sapply(v, function(z) unlist(z[[s]][c("effect", "p", "q")])))
    cat(s, "tested", length(n), nrow(r), "same taxa:", setequal(n, rownames(r)), " max diff effect/p/q:", format(c(max(abs(m[, 1] - r[n, "e"])), max(abs(m[, 2] - r[n, "p"])), max(abs(m[, 3] - r[n, "q"]))), digits = 3), " found:", sum(m[, 3] < .05), sum(r$q < .05), "\n")
    stopifnot(setequal(n, rownames(r)), abs(m - as.matrix(r[n, ])) < 1e-7) }
}
