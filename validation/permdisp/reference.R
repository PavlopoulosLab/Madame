# Reference for MADAME PERMDISP: vegan::betadisper(type = "centroid") + anova() + permutest(permutations = 999),
# plus permutest with 99,999 permutations to pin down the permutation p-value. Bray–Curtis on relative abundances.
# Run from validation/permdisp: Rscript reference.R
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressMessages({ library(vegan); library(jsonlite) })
rd <- function(f) as.matrix(read.delim(f, row.names = 1, check.names = FALSE))
cases <- list(
  dietswap = list(counts = "../data/dietswap_counts.tsv", groups = "../data/dietswap_groups.tsv", col = "group"),
  ibd_sim = list(counts = "../data/ibd_sim_counts.tsv", groups = "../data/ibd_sim_groups.tsv", col = "group"),
  ibd_subtype = list(counts = "../data/ibd_sim_counts.tsv", groups = "../data/ibd_sim_meta.tsv", col = "subtype"),
  smokers = list(counts = "../data/smokers_counts.tsv", groups = "../data/smokers_groups.tsv", col = "group")
)
out <- list()
for (nm in names(cases)) {
  cs <- cases[[nm]]
  X <- rd(cs$counts)
  meta <- read.delim(cs$groups, check.names = FALSE)
  grp <- factor(meta[[cs$col]][match(colnames(X), meta[[1]])])
  rel <- t(X) / colSums(X)
  d <- vegdist(rel, "bray")
  bd <- betadisper(d, grp, type = "centroid")
  av <- anova(bd)
  set.seed(1); pt <- permutest(bd, permutations = 999, pairwise = nlevels(grp) > 2)
  set.seed(2); pt2 <- permutest(bd, permutations = 99999)
  # numbers for the smokers: the names of their samples are not part of this repository
  out[[nm]] <- list(
    samples = if (nm == "smokers") paste0("person", seq_len(ncol(X))) else colnames(X), group = as.character(grp), levels = levels(grp),
    distances = unname(bd$distances), group_distances = unname(bd$group.distances),
    eig = unname(bd$eig), n_neg = sum(bd$eig < 0),
    F = av$`F value`[1], df1 = av$Df[1], df2 = av$Df[2], p_param = av$`Pr(>F)`[1],
    p_perm = pt$tab$`Pr(>F)`[1], p_perm_99999 = pt2$tab$`Pr(>F)`[1], F_perm = pt$tab$F[1],
    pair_t = if (!is.null(pt$pairwise)) unname(pt$statistic[-1]) else NULL,
    pair_names = if (!is.null(pt$pairwise)) names(pt$pairwise$observed) else NULL,
    pair_p_obs = if (!is.null(pt$pairwise)) unname(pt$pairwise$observed) else NULL,
    pair_p_perm = if (!is.null(pt$pairwise)) unname(pt$pairwise$permuted) else NULL,
    D = as.matrix(d)
  )
  cat(sprintf("%s: n=%d, groups=%s, F=%.6f, p_param=%.6g, p_perm(999)=%.4f, p_perm(99999)=%.5f, neg eig=%d\n", nm, length(grp),
              paste(levels(grp), collapse = "/"), av$`F value`[1], av$`Pr(>F)`[1], pt$tab$`Pr(>F)`[1], pt2$tab$`Pr(>F)`[1], sum(bd$eig < 0)))
}
writeLines(toJSON(out, digits = NA, auto_unbox = TRUE), "reference.json")
