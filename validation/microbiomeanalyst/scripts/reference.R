# R reference for the comparison: the common tables as given, and the same rules applied again in R to the unfiltered tables.
# Usage: Rscript scripts/reference.R     (R library: validation/Rlib; writes results/r/)
args <- commandArgs(FALSE)
here <- normalizePath(file.path(dirname(sub("--file=", "", grep("--file=", args, value = TRUE))), ".."))
.libPaths(c(file.path(here, "..", "Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(vegan); library(MicrobiomeStat) })
out <- file.path(here, "results", "r"); dir.create(out, showWarnings = FALSE, recursive = TRUE)
save_tsv <- function(x, name) write.table(format(x, digits = 15, trim = TRUE), file.path(out, name), sep = "\t", quote = FALSE, row.names = FALSE)
load_tsv <- function(stem, what, ...) read.delim(file.path(here, "inputs", paste0(stem, "_", what, ".txt")), row.names = 1, check.names = FALSE, comment.char = "", quote = "", ...)
clean <- function(x) gsub("^_|_$", "", gsub("[^A-Za-z0-9]+", "_", x))
groups <- list(smokers = c("smoker", "nonsmoker", "smoker"), twins = c("phenotype", "Lean", "Obese"))
values <- list()

for (arm in c("common", "closest")) for (set in names(groups)) {
  stem <- paste0(set, if (arm == "common") "_common" else "_unfiltered")
  Y <- as.matrix(load_tsv(stem, "counts")); md <- load_tsv(stem, "metadata", colClasses = "character")
  stopifnot(identical(colnames(Y), rownames(md)))
  if (arm == "closest") {
    Y <- Y[, colSums(Y) >= 1000]; md <- md[colnames(Y), ]
    tax <- as.matrix(load_tsv(stem, "taxonomy", colClasses = "character", na.strings = "NA"))[rownames(Y), 1:6]
    last <- apply(tax, 1, function(x) tail(c("root", x[!is.na(x)]), 1))
    label <- ifelse(is.na(tax[, 6]), paste0("unclassified_", last), tax[, 6])
    path <- apply(tax, 1, paste, collapse = "|")
    Y <- rowsum(Y, path, reorder = FALSE); first <- match(rownames(Y), path)
    found <- rowMeans(Y > 0) >= 0.1; Y <- Y[found, ]; name <- label[first[found]]
    twice <- name %in% name[duplicated(name)]
    rownames(Y) <- ifelse(twice, paste(name, tax[first[found], 5], sep = "_"), name)
  }
  f <- groups[[set]]; g <- factor(md[[f[1]]], levels = f[2:3]); a <- g == f[2]; b <- !a
  P <- sweep(Y, 2, colSums(Y), "/"); L <- log2(Y + 0.5); C <- sweep(L, 2, colMeans(L)); half <- min(P[P > 0]) / 2
  put <- function(quantity, value) values[[length(values) + 1]] <<- data.frame(arm, dataset = set, quantity, value = format(value, digits = 15))
  put("samples_kept", ncol(Y)); put("taxa_tested", nrow(Y)); put(paste0("n_", f[2]), sum(a)); put(paste0("n_", f[3]), sum(b))

  rank_test <- lapply(seq_len(nrow(P)), function(i) wilcox.test(P[i, b], P[i, a], exact = FALSE, correct = TRUE))
  p_of <- function(f) apply(C, 1, f)
  lin <- function(...) suppressWarnings(suppressMessages(linda(Y, data.frame(g, row.names = colnames(Y)), formula = "~g", feature.dat.type = "count", prev.filter = 0, verbose = FALSE, ...)))$output[[1]]
  l1 <- lin(); l2 <- lin(is.winsor = FALSE)
  res <- data.frame(taxon = rownames(Y),
    mannwhitney_effect = log2((rowMeans(P[, b]) + half) / (rowMeans(P[, a]) + half)),
    mannwhitney_direction = sign(sapply(rank_test, function(t) t$statistic) - sum(a) * sum(b) / 2), mannwhitney_p = sapply(rank_test, function(t) t$p.value),
    ttest_clr_effect = rowMeans(C[, b]) - rowMeans(C[, a]), ttest_clr_p = p_of(function(x) t.test(x[b], x[a])$p.value),
    linda_effect = l1$log2FoldChange, linda_p = l1$pvalue, linda_q = l1$padj,
    ttest_clr_equal_var_p = p_of(function(x) t.test(x[b], x[a], var.equal = TRUE)$p.value),
    mannwhitney_exact_p = sapply(seq_len(nrow(P)), function(i) suppressWarnings(wilcox.test(P[i, b], P[i, a], exact = TRUE)$p.value)),
    linda_no_winsor_effect = l2$log2FoldChange, linda_no_winsor_p = l2$pvalue, linda_no_winsor_q = l2$padj)
  for (t in c("mannwhitney", "ttest_clr", "ttest_clr_equal_var", "mannwhitney_exact")) res[[paste0(t, "_q")]] <- p.adjust(res[[paste0(t, "_p")]], "BH")
  save_tsv(res, paste0(arm, "_", set, "_tests.tsv"))

  H <- diversity(t(Y), "shannon"); save_tsv(data.frame(sample = colnames(Y), shannon = H), paste0(arm, "_", set, "_shannon.tsv"))
  put("shannon_p", wilcox.test(H[b], H[a], exact = FALSE, correct = TRUE)$p.value)
  D <- vegdist(t(P), "bray")
  for (n in c(999, 99999)) { set.seed(1); r <- adonis2(D ~ g, permutations = n); put(if (n == 999) "permanova_p" else "permanova_p_99999", r$`Pr(>F)`[1]) }
  put("permanova_F", r$F[1]); put("permanova_R2", r$R2[1]); put("permutations", 999)
  put("permanova_F_on_counts", adonis2(vegdist(t(Y), "bray") ~ g, permutations = 1)$F[1])  # to recognise a tool that does not scale
}
write.table(do.call(rbind, values), file.path(out, "values.tsv"), sep = "\t", quote = FALSE, row.names = FALSE)
writeLines(c(R.version.string, sapply(c("vegan", "MicrobiomeStat"), function(p) paste(p, packageVersion(p)))), file.path(out, "versions.txt"))
