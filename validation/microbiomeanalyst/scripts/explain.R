# Why the tables of MicrobiomeAnalyst differ from MADAME and from the main R reference, for the common arm of the smokers.
# Each test is repeated in R with the setting that the server was found to use; the largest difference in P is printed.
# Usage: Rscript scripts/explain.R     (R library: validation/Rlib; needs results/microbiomeanalyst)
here <- normalizePath(file.path(dirname(sub("--file=", "", grep("--file=", commandArgs(FALSE), value = TRUE))), ".."))
.libPaths(c(file.path(here, "..", "Rlib"), .libPaths()))
suppressPackageStartupMessages(library(MicrobiomeStat))
input <- function(what) read.delim(file.path(here, "inputs", paste0("smokers_common_", what, ".txt")), row.names = 1, check.names = FALSE, comment.char = "")
theirs <- function(test) read.csv(file.path(here, "results", "microbiomeanalyst", paste0("common_smokers_", test, ".csv")), row.names = 1, check.names = FALSE)
Y <- as.matrix(input("counts")); g <- input("metadata")[colnames(Y), "smoker"]; a <- g == "nonsmoker"; b <- g == "smoker"
rows <- list()
add <- function(test, setting, p) {
  r <- theirs(test)[rownames(Y), "Pvalues"]
  rows[[length(rows) + 1]] <<- data.frame(test, setting, largest_P_difference = signif(max(abs(p - r)), 2), significant_here = sum(p.adjust(p, "BH") < 0.05), significant_there = sum(p.adjust(r, "BH") < 0.05))
}
P <- sweep(Y, 2, colSums(Y), "/")
mw <- function(x, exact) suppressWarnings(wilcox.test(x[a], x[b], exact = exact)$p.value)
add("mannwhitney", "normal approximation for all taxa (MADAME)", apply(P, 1, mw, exact = FALSE))
add("mannwhitney", "exact test for taxa without tied values, approximation for the others", apply(P, 1, function(x) mw(x, !any(duplicated(x)))))
tt <- function(X) apply(X, 1, function(x) t.test(x[a], x[b])$p.value)
add("ttest_clr", "0.5 added to every count, mean of all logarithms (MADAME)", tt(apply(Y, 2, function(x) { l <- log2(x + 0.5); l - mean(l) })))
add("ttest_clr", "zeros stay 0; sum of the logarithms of the other counts, divided by the number of all taxa", tt(apply(Y, 2, function(x) { l <- ifelse(x > 0, log2(x), 0); ifelse(x > 0, l - mean(l), 0) })))
lin <- function(X, ...) suppressWarnings(suppressMessages(linda(X, data.frame(g, row.names = colnames(X)), formula = "~g", feature.dat.type = "count", prev.filter = 0, verbose = FALSE, ...)))$output[[1]][rownames(X), "pvalue"]
add("linda", "read counts, settings of the package (MADAME)", lin(Y))
add("linda", "proportions x 1,000,000, zeros imputed", lin(1e6 * P, adaptive = FALSE, zero.handling = "imputation"))
out <- do.call(rbind, rows)
write.table(out, file.path(here, "results", "explained_differences.tsv"), sep = "\t", quote = FALSE, row.names = FALSE)
print(out, right = FALSE)
