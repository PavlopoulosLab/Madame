.libPaths(c(normalizePath("Rlib"), .libPaths()))
suppressPackageStartupMessages(library(ALDEx2))
x <- as.matrix(read.delim("data/smokers_paired_counts.tsv", row.names = 1, check.names = FALSE))
md <- read.delim("data/smokers_paired_meta.tsv", row.names = 1, stringsAsFactors = TRUE)[colnames(x), ]
md$side <- relevel(md$side, "Left"); mm <- model.matrix(~ side + subject, md)
run <- function(s) { set.seed(s); aldex.glm(aldex.clr(as.data.frame(x), mm, mc.samples = 128, denom = "all", verbose = FALSE), fdr.method = "BH") }
a <- run(21); b <- run(22)
e1 <- a[, "sideRight:Est"]; e2 <- b[, "sideRight:Est"]; p1 <- a[, "sideRight:pval"]; p2 <- b[, "sideRight:pval"]
cat(sprintf("aldex.glm vs aldex.glm (paired design D): effect r = %.4f, -log10 p rho = %.4f, max |effect diff| = %.3f\n", cor(e1, e2), cor(-log10(p1), -log10(p2), method = "spearman"), max(abs(e1 - e2))))
writeLines(sprintf("%.4f\t%.4f\t%.3f", cor(e1, e2), cor(-log10(p1), -log10(p2), method = "spearman"), max(abs(e1 - e2))), "design/aldexglm_noise_D.tsv")
