# Reference values: breakaway (richness + betta), vegan::nestednodf, bipartite::computeModules.
.libPaths(c(normalizePath("../Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(breakaway); library(phyloseq); library(vegan); library(bipartite); library(jsonlite) })
set.seed(1)
data(GlobalPatterns)
otu <- as(otu_table(GlobalPatterns), "matrix")
rich <- lapply(colnames(otu), function(s) { b <- breakaway(otu[, s]); list(sample = s, estimate = b$estimate, error = b$error, model = b$model, name = b$other$name %||% "", lower = b$interval[1], upper = b$interval[2]) })
`%||%` <- function(a, b) if (is.null(a)) b else a
rich <- lapply(colnames(otu), function(s) { b <- breakaway(otu[, s]); list(sample = s, estimate = b$estimate, error = b$error, model = b$model, kemp = if (is.null(b$other$name)) "" else b$other$name, lower = b$interval[1], upper = b$interval[2]) })
# also a few individual estimators on the first samples
ind <- lapply(colnames(otu)[1:8], function(s) { x <- otu[, s]; list(sample = s, chao_bunge = chao_bunge(x)$estimate, chao_bunge_se = chao_bunge(x)$error, wlrm_u = wlrm_untransformed(x)$estimate, wlrm_t = wlrm_transformed(x)$estimate, poisson = poisson_model(x)$estimate, chao1 = chao1(x)$estimate, chao1_se = chao1(x)$error) })
# betta: human-associated vs environmental samples
st <- as.character(sample_data(GlobalPatterns)$SampleType)
human <- as.numeric(st %in% c("Feces", "Skin", "Tongue"))
est <- sapply(rich, `[[`, "estimate"); se <- sapply(rich, `[[`, "error")
bt <- betta(chats = est, ses = se, X = cbind(1, human))
write.table(otu, "gp_otu_counts.tsv", sep = "\t", quote = FALSE, col.names = NA)
# networks
webs <- c("Safariland", "vazarr", "barrett1987", "olesen2002aigrettes", "memmott1999")
nets <- lapply(webs, function(w) {
  data(list = w, package = "bipartite"); M <- get(w); B <- (M > 0) * 1
  nn <- nestednodf(B, order = TRUE)
  set.seed(2); mods <- computeModules(B)
  ns <- oecosimu(B, function(x) nestednodf(x)$statistic["NODF"], method = "curveball", nsimul = 499, alternative = "greater")
  list(web = w, M = B, nodf = unname(nn$statistic["NODF"]), nrows = unname(nn$statistic["N.rows"]), ncols = unname(nn$statistic["N.columns"]),
       Q = mods@likelihood, null_mean = mean(ns$oecosimu$simulated), null_p = ns$oecosimu$pval)
})
write_json(list(rich = rich, ind = ind, betta = list(beta = bt$table[, 1], se = sqrt(diag(bt$cov)), se_table = bt$table[, 2], ssq_u = bt$ssq_u, global = bt$global, homogeneity = bt$homogeneity), human = human, nets = nets), "reference.json", digits = NA, matrix = "rowmajor", auto_unbox = TRUE)
cat("done\n")
