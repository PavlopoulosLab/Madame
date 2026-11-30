.libPaths(c(normalizePath("Rlib"), .libPaths())); suppressPackageStartupMessages(library(vegan)); set.seed(1)
m <- read.delim("design/permanova_madame.tsv")
for (cs in c("A", "D")) {
  if (cs == "A") { x <- as.matrix(read.delim("data/ibd_sim_counts.tsv", row.names = 1, check.names = FALSE)); md <- read.delim("data/ibd_sim_meta.tsv", row.names = 1)[colnames(x), ]; md$age <- as.numeric(scale(md$age)); f <- d ~ diagnosis + age + sex; st <- NULL }
  else { x <- as.matrix(read.delim("data/smokers_paired_counts.tsv", row.names = 1, check.names = FALSE)); md <- read.delim("data/smokers_paired_meta.tsv", row.names = 1)[colnames(x), ]; f <- d ~ side; st <- md$subject }
  d <- vegdist(t(sweep(x, 2, colSums(x), "/")), "bray")
  a <- if (is.null(st)) adonis2(f, data = md, permutations = 999, by = "terms") else adonis2(f, data = md, permutations = how(nperm = 999, blocks = st), by = "terms")
  cat("==", cs, "\n"); print(cbind(as.data.frame(a)[, 1:5], MADAME_R2 = c(m$R2[m$case == cs], NA), MADAME_F = c(as.numeric(m$F[m$case == cs]), NA), MADAME_p = c(as.numeric(m$p[m$case == cs]), NA)), digits = 6)
}
