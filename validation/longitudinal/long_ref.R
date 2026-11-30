.libPaths(c(normalizePath("Rlib"), .libPaths()))
suppressPackageStartupMessages({ library(vegan); library(lme4) })
x <- as.matrix(read.delim("longitudinal/counts.tsv", row.names = 1, check.names = FALSE))
rownames(x) <- readLines("longitudinal/taxa_order.tsv")[-1]
md <- read.delim("longitudinal/meta.tsv", row.names = 1, stringsAsFactors = FALSE)[colnames(x), ]
rel <- sweep(x, 2, colSums(x), "/"); D <- as.matrix(vegdist(t(rel), "bray"))
m <- read.delim("longitudinal/madame_dist.tsv")
ref <- do.call(rbind, lapply(split(md, md$subject), function(s) { s <- s[order(s$day), ]; id <- rownames(s)
  rbind(data.frame(kind = "baseline", subject = s$subject, time = s$day, ref = D[id[1], id]),
        data.frame(kind = "first", subject = s$subject[-1], time = s$day[-1], ref = D[cbind(id[-length(id)], id[-1])])) }))
d <- merge(m, ref, by = c("kind", "subject", "time"))
cat(sprintf("distance to baseline / first distances: %d values compared, max |diff| = %.2e\n", nrow(d), max(abs(d$value - d$ref))))
clr <- apply(log(x + 0.5), 2, function(v) v - mean(v))
icc <- apply(clr, 1, function(y) { f <- suppressMessages(lmer(y ~ 1 + (1 | subject), data = cbind(md, y = y), REML = TRUE)); v <- as.data.frame(VarCorr(f))$vcov; v[1] / sum(v) })
mi <- read.delim("longitudinal/madame_icc.tsv"); mi$ref <- icc[mi$taxon]
pos <- mi$ref > 1e-6  # REML truncates negative between-subject variance at 0; ANOVA ICC can go negative there
cat(sprintf("ICC vs lmer variance components: r = %.6f, max |diff| (taxa with positive variance) = %.2e (%d of %d taxa)\n", cor(mi$icc, mi$ref), max(abs(mi$icc[pos] - mi$ref[pos])), sum(pos), nrow(mi)))
tr <- t(apply(clr, 1, function(y) summary(lm(y ~ day + factor(subject), data = cbind(md, y = y)))$coefficients["day", c(1, 4)]))
mt <- read.delim("longitudinal/madame_trend.tsv"); mt$ref_eff <- tr[mt$taxon, 1] / log(2); mt$ref_p <- tr[mt$taxon, 2]
cat(sprintf("trend ~ day + subject (CLR-LM) vs lm: max |effect diff| = %.2e, max |p diff| = %.2e\n", max(abs(mt$effect - mt$ref_eff)), max(abs(mt$p - mt$ref_p))))
