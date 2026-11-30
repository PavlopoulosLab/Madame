# References: vegan::dbrda (dune), DirichletMultinomial::dmn (Twins), FEAST (sinks mixed from known sources).
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(vegan); library(DirichletMultinomial); library(FEAST); library(jsonlite) })
set.seed(1)
# ---- db-RDA ----
data(dune, dune.env)
D <- as.matrix(vegdist(dune, "bray"))
m <- dbrda(as.dist(D) ~ A1 + Management, data = dune.env)
av <- anova(m, permutations = 999)
X <- model.matrix(~ A1 + Management, dune.env)[, -1]
write.table(D, "dune_bray.tsv", sep = "\t", quote = FALSE, col.names = NA)
write.table(X, "dune_X.tsv", sep = "\t", quote = FALSE, col.names = NA)
dbr <- list(total = m$tot.chi, constrained = m$CCA$tot.chi, eigCon = unname(m$CCA$eig), eigUnc = unname(m$CA$eig), F = av$F[1], p = av$`Pr(>F)`[1])
# ---- DMM ----
fl <- system.file(package = "DirichletMultinomial", "extdata", "Twins.csv")
cnt <- t(as.matrix(read.csv(fl, row.names = 1)))   # samples x taxa
cnt <- cnt[, colSums(cnt) > 0]
write.table(t(cnt), "twins_counts.tsv", sep = "\t", quote = FALSE, col.names = NA)
fits <- lapply(1:5, function(k) dmn(cnt, k, verbose = FALSE, seed = 1))
dmmres <- list(laplace = sapply(fits, laplace), bic = sapply(fits, BIC), aic = sapply(fits, AIC),
  assign4 = apply(mixture(fits[[4]]), 1, which.max), assign3 = apply(mixture(fits[[3]]), 1, which.max), assign2 = apply(mixture(fits[[2]]), 1, which.max))
# ---- FEAST: 10 sinks, each a known mixture of 4 source samples and an unseen sample ----
src_ids <- c(1, 50, 120, 200); unk_id <- 250
p <- t(apply(cnt, 1, function(x) x / sum(x)))
truth <- t(sapply(1:10, function(i) { a <- rgamma(5, 1); a / sum(a) }))
sinks <- t(sapply(1:10, function(i) rmultinom(1, 20000, colSums(truth[i, ] * p[c(src_ids, unk_id), ]))))
C <- rbind(cnt[src_ids, ], sinks); rownames(C) <- c(paste0("src", 1:4), paste0("sink", 1:10))
meta <- data.frame(Env = c(paste0("E", 1:4), rep("sink", 10)), SourceSink = c(rep("Source", 4), rep("Sink", 10)), id = c(rep(NA, 4), 1:10), row.names = rownames(C))
wd <- getwd(); res <- FEAST(C = C, metadata = meta, different_sources_flag = 0, dir_path = tempdir(), outfile = "f")
setwd(wd)  # FEAST() calls setwd(dir_path)
props <- as.matrix(as.data.frame(res[1:5]))
write.table(t(C), "feast_counts.tsv", sep = "\t", quote = FALSE, col.names = NA)
write_json(list(dbrda = dbr, dmm = dmmres, feast = list(truth = truth, props = props)), "reference.json", digits = NA, matrix = "rowmajor", auto_unbox = TRUE)
cat("done\n")
