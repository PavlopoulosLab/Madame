# Reference values for the benchmark, from vegan, base R, MicrobiomeStat and ALDEx2.
# Usage: BENCH_TMP=... Rscript reference.R     (R library of the repository: validation/Rlib)
args <- commandArgs(FALSE)
here <- normalizePath(file.path(dirname(sub("--file=", "", grep("--file=", args, value = TRUE))), ".."))
.libPaths(c(file.path(here, "..", "Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(vegan); library(MicrobiomeStat); library(ALDEx2) })
out <- file.path(Sys.getenv("BENCH_TMP"), "reference"); dir.create(out, showWarnings = FALSE, recursive = TRUE)
save_tsv <- function(x, name) write.table(format(x, digits = 15, trim = TRUE, scientific = NA), file.path(out, name), sep = "\t", quote = FALSE, row.names = FALSE)
clr <- function(Y) { L <- log(Y + 0.5); sweep(L, 2, colMeans(L)) }        # natural logarithm, taxa in rows
each <- function(M, f) t(apply(M, 1, f))
values <- list()
for (set in c("smokers", "twins")) {
  Y <- as.matrix(read.delim(file.path(here, "inputs", paste0(set, "_counts.tsv")), row.names = 1, check.names = FALSE, comment.char = ""))
  md <- read.delim(file.path(here, "inputs", paste0(set, "_metadata.tsv")))
  stopifnot(identical(colnames(Y), md$sample))
  g <- factor(md$group, levels = if (set == "smokers") c("nonsmoker", "smoker") else c("Lean", "Obese"))
  a <- g == levels(g)[1]; b <- !a
  P <- sweep(Y, 2, colSums(Y), "/")
  put <- function(what, value) values[[length(values) + 1]] <<- data.frame(dataset = set, quantity = what, value = value)

  H <- diversity(t(Y), "shannon")                                          # natural logarithm
  save_tsv(data.frame(sample = colnames(Y), shannon = H), paste0(set, "_shannon.tsv"))
  put("shannon_wilcoxon_p", wilcox.test(H[a], H[b], exact = FALSE, correct = TRUE)$p.value)
  put("shannon_kruskal_p", kruskal.test(H, g)$p.value)

  for (scale in c("counts", "proportions")) {
    D <- vegdist(t(if (scale == "counts") Y else P), "bray")
    M <- as.matrix(D)
    save_tsv(data.frame(sample = rownames(M), M, check.names = FALSE), paste0(set, "_bray_", scale, ".tsv"))
    pc <- cmdscale(D, k = 3)
    save_tsv(data.frame(sample = rownames(pc), pc), paste0(set, "_pcoa_", scale, ".tsv"))
    for (n in c(999, 99999)) {
      set.seed(1); r <- adonis2(D ~ g, permutations = n)
      put(paste("permanova", scale, "p", n, sep = "_"), r$`Pr(>F)`[1])
    }
    put(paste0("permanova_", scale, "_F"), r$F[1]); put(paste0("permanova_", scale, "_R2"), r$R2[1])
  }

  C <- clr(Y)
  test <- function(M, f) apply(M, 1, function(x) tryCatch(f(x[a], x[b])$p.value, error = function(e) 1))
  rank_test <- function(x, y) wilcox.test(x, y, exact = FALSE, correct = TRUE)
  meta <- data.frame(g = g, row.names = colnames(Y))
  depth_p <- coef(summary(lm(log(colSums(Y)) ~ g)))[2, 4]; put("log_depth_by_group_p", depth_p)
  lin <- function(...) suppressWarnings(suppressMessages(linda(Y, meta, formula = "~g", feature.dat.type = "count", prev.filter = 0, verbose = FALSE, ...)))$output[[1]]
  l1 <- lin()                                                              # package defaults: winsorised at 3%
  l2 <- lin(is.winsor = FALSE, adaptive = FALSE, zero.handling = "pseudo-count")
  l3 <- lin(is.winsor = FALSE, adaptive = FALSE, zero.handling = "imputation")
  l4 <- lin(is.winsor = TRUE, adaptive = FALSE, zero.handling = "imputation")
  set.seed(1); x <- aldex.clr(Y, as.character(g), mc.samples = 128, denom = "all", verbose = FALSE)
  tt <- aldex.ttest(x); ef <- aldex.effect(x, verbose = FALSE)
  set.seed(2); x2 <- aldex.clr(Y, as.character(g), mc.samples = 128, denom = "all", verbose = FALSE); tt2 <- aldex.ttest(x2); ef2 <- aldex.effect(x2, verbose = FALSE)
  res <- data.frame(feature = rownames(Y),
    wilcox_rel_p = test(P, rank_test),
    wilcox_rel_log2mean = log2((rowMeans(P[, b]) + min(P[P > 0]) / 2) / (rowMeans(P[, a]) + min(P[P > 0]) / 2)),
    welch_rel_p = test(P, t.test), mean_rel_diff = rowMeans(P[, b]) - rowMeans(P[, a]),
    clr_wilcox_p = test(C, rank_test), clr_diff = rowMeans(C[, b]) - rowMeans(C[, a]),
    clr_welch_p = test(C, t.test),
    linda_default_lfc = l1$log2FoldChange, linda_default_p = l1$pvalue, linda_default_q = l1$padj,
    linda_nowinsor_pseudo_lfc = l2$log2FoldChange, linda_nowinsor_pseudo_p = l2$pvalue, linda_nowinsor_pseudo_q = l2$padj,
    linda_nowinsor_impute_lfc = l3$log2FoldChange, linda_nowinsor_impute_p = l3$pvalue, linda_nowinsor_impute_q = l3$padj,
    linda_winsor_impute_q = l4$padj)
  k <- match(rownames(Y), rownames(tt))
  res <- cbind(res, aldex_diff = ef$diff.btw[k], aldex_p = tt$we.ep[k], aldex_q = tt$we.eBH[k], aldex2_diff = ef2$diff.btw[k], aldex2_p = tt2$we.ep[k], aldex2_q = tt2$we.eBH[k])
  for (p in c("wilcox_rel", "welch_rel", "clr_wilcox", "clr_welch")) res[[paste0(p, "_q")]] <- p.adjust(res[[paste0(p, "_p")]], "BH")
  save_tsv(res, paste0(set, "_da.tsv"))
  put("features_constant_in_all_samples", sum(apply(P, 1, function(x) diff(range(x)) == 0)))
}
v <- do.call(rbind, values)
v$value <- format(v$value, digits = 12, trim = TRUE, scientific = FALSE)
write.table(v, file.path(out, "values.tsv"), sep = "\t", quote = FALSE, row.names = FALSE)
writeLines(c(R.version.string, sapply(c("vegan", "MicrobiomeStat", "ALDEx2"), function(p) paste(p, packageVersion(p)))), file.path(out, "versions.txt"))
