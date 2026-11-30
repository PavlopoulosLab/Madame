# How much does ALDEx2 disagree with itself across random seeds? (baseline for the MADAME-vs-ALDEx2 comparison)
.libPaths(c(normalizePath("Rlib"), .libPaths()))
suppressPackageStartupMessages(library(ALDEx2))
kappa <- function(a, b) { po <- mean(a == b); pe <- mean(a) * mean(b) + mean(!a) * mean(!b); if (pe == 1) 1 else (po - pe) / (1 - pe) }
out <- data.frame()
for (name in c("smokers", "dietswap", "selex", "ibd_sim")) {
  x <- as.matrix(read.delim(sprintf("data/%s_counts.tsv", name), row.names = 1, check.names = FALSE))
  g <- read.delim(sprintf("data/%s_groups.tsv", name)); g <- g$group[match(colnames(x), g$sample)]
  runs <- lapply(1:5, function(s) { set.seed(100 + s); a <- aldex(as.data.frame(x), g, mc.samples = 128, test = "t", effect = TRUE, verbose = FALSE); a[rownames(x), ] })
  for (i in 1:4) for (j in (i + 1):5) {
    a <- runs[[i]]; b <- runs[[j]]
    sa <- a$we.eBH < 0.05; sb <- b$we.eBH < 0.05
    out <- rbind(out, data.frame(dataset = name, effect_pearson = cor(a$diff.btw, b$diff.btw), logp_spearman = cor(-log10(a$we.ep), -log10(b$we.ep), method = "spearman"),
      effect_median_abs_diff = median(abs(a$diff.btw - b$diff.btw)), kappa = kappa(sa, sb), sig_a = sum(sa), sig_b = sum(sb)))
  }
}
agg <- aggregate(cbind(effect_pearson, logp_spearman, effect_median_abs_diff, kappa) ~ dataset, out, function(v) round(c(min = min(v), median = median(v)), 4))
write.table(out, "results/aldex2_seed_noise.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
print(agg)
print(aggregate(cbind(sig_a) ~ dataset, out, range))
