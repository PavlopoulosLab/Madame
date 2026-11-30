# Multi-omics reference values on mixOmics::nutrimouse (40 mice; 120 hepatic genes, 21 hepatic lipids).
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(mixOmics); library(vegan); library(jsonlite) })
data(nutrimouse)
X <- as.matrix(nutrimouse$gene); Y <- as.matrix(nutrimouse$lipid)
write.table(X, "gene.tsv", sep = "\t", quote = FALSE, col.names = NA)
write.table(Y, "lipid.tsv", sep = "\t", quote = FALSE, col.names = NA)
pairs <- function(method) { out <- list(); for (i in 1:15) for (k in 1:ncol(Y)) { ct <- suppressWarnings(cor.test(X[, i], Y[, k], method = method, exact = FALSE)); out[[length(out) + 1]] <- c(i - 1, k - 1, unname(ct$estimate), ct$p.value) }; do.call(rbind, out) }
sp <- pairs("spearman"); pe <- pairs("pearson")
D1 <- as.matrix(dist(scale(X))); D2 <- as.matrix(dist(scale(Y)))
m_p <- mantel(D1, D2, method = "pearson", permutations = 999)
m_s <- mantel(D1, D2, method = "spearman", permutations = 999)
PX <- prcomp(X, scale. = TRUE)$x[, 1:3]; PY <- prcomp(Y, scale. = TRUE)$x[, 1:3]
pr <- protest(PX, PY, permutations = 999)
res <- spls(X, Y, ncomp = 2, keepX = c(25, 25), keepY = c(5, 5), mode = "canonical")
write_json(list(spearman = sp, pearson = pe, mantel_pearson = c(m_p$statistic, m_p$signif), mantel_spearman = c(m_s$statistic, m_s$signif),
  PX = PX, PY = PY, protest = c(pr$t0, pr$ss, pr$signif),
  spls_lx = res$loadings$X, spls_ly = res$loadings$Y, spls_vx = res$variates$X, spls_vy = res$variates$Y), "reference.json", digits = NA, matrix = "rowmajor")
cat("done\n")
