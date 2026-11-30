# Compare MADAME's browser DA methods with the reference R implementations.
pairs <- list(
  c("clr_t", "clr_t", "CLR + Welch t (R t.test)"),
  c("wilcox", "wilcox", "Wilcoxon (R wilcox.test)"),
  c("aldex", "aldex", "ALDEx2-like vs ALDEx2"),
  c("linda", "linda", "LinDA-like vs LinDA")
)
alpha <- 0.05
kappa <- function(a, b) { po <- mean(a == b); pe <- mean(a) * mean(b) + mean(!a) * mean(!b); if (pe == 1) 1 else (po - pe) / (1 - pe) }
rows <- list(); truthrows <- list()
for (name in c("smokers", "dietswap", "selex", "ibd_sim")) {
  m <- read.delim(sprintf("results/%s_madame.tsv", name), check.names = FALSE)
  r <- read.delim(sprintf("results/%s_reference.tsv", name), check.names = FALSE)
  d <- merge(m, r, by = "feature", suffixes = c(".m", ".r"))
  png(sprintf("results/%s_scatter.png", name), width = 2000, height = 1000, res = 160)
  par(mfrow = c(2, 4), mar = c(4, 4, 3, 1))
  for (pr in pairs) {
    em <- d[[paste0(pr[1], "_effect.m")]]; er <- d[[paste0(pr[2], "_effect.r")]]
    pm <- d[[paste0(pr[1], "_p.m")]]; pr_ <- d[[paste0(pr[2], "_p.r")]]
    qm <- d[[paste0(pr[1], "_q.m")]]; qr <- d[[paste0(pr[2], "_q.r")]]
    sm <- qm < alpha; sr <- qr < alpha; sm[is.na(sm)] <- FALSE; sr[is.na(sr)] <- FALSE
    rows[[length(rows) + 1]] <- data.frame(
      dataset = name, method = pr[3], features = nrow(d),
      effect_pearson = cor(em, er, use = "complete.obs"), effect_spearman = cor(em, er, method = "spearman", use = "complete.obs"),
      effect_median_abs_diff = median(abs(em - er), na.rm = TRUE),
      logp_spearman = cor(-log10(pm), -log10(pr_), method = "spearman", use = "complete.obs"),
      sig_madame = sum(sm), sig_reference = sum(sr), sig_both = sum(sm & sr),
      jaccard = if (sum(sm | sr)) sum(sm & sr) / sum(sm | sr) else 1, kappa = kappa(sm, sr),
      direction_agree = mean(sign(em[sm & sr]) == sign(er[sm & sr])) )
    plot(er, em, pch = 16, cex = 0.6, col = ifelse(sm & sr, "#0F766E", ifelse(sm | sr, "#E11D48", "#94A3B8")), xlab = "reference effect (log2)", ylab = "MADAME effect (log2)", main = pr[3], cex.main = 0.9)
    abline(0, 1, lty = 2, col = "grey40")
    plot(-log10(pr_), -log10(pm), pch = 16, cex = 0.6, col = "#7C3AED", xlab = "reference -log10 p", ylab = "MADAME -log10 p", main = paste(name, "p-values"), cex.main = 0.9)
    abline(0, 1, lty = 2, col = "grey40")
  }
  dev.off()
  if (name == "ibd_sim") {
    tr <- read.delim("data/ibd_sim_truth.tsv")
    d <- merge(d, tr, by = "feature")
    truth <- d$true_da != "ns"
    calls <- list(
      "MADAME CLR-t" = d$clr_t_q.m < alpha, "MADAME Wilcoxon" = d$wilcox_q.m < alpha, "MADAME ALDEx2-like" = d$aldex_q.m < alpha,
      "MADAME LinDA-like" = d$linda_q.m < alpha, "MADAME consensus" = d$call != "ns",
      "R t.test (CLR)" = d$clr_t_q.r < alpha, "R wilcox.test" = d$wilcox_q.r < alpha, "R ALDEx2" = d$aldex_q.r < alpha, "R LinDA" = d$linda_q.r < alpha)
    if ("ancombc2_q" %in% names(d)) calls[["R ANCOM-BC2"]] <- d$ancombc2_q < alpha
    for (k in names(calls)) {
      s <- calls[[k]]; s[is.na(s)] <- FALSE
      truthrows[[length(truthrows) + 1]] <- data.frame(method = k, called = sum(s), true_pos = sum(s & truth), false_pos = sum(s & !truth),
        sensitivity = sum(s & truth) / sum(truth), fdr = if (sum(s)) sum(s & !truth) / sum(s) else 0)
    }
  }
}
res <- do.call(rbind, rows)
write.table(res, "results/agreement.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
tru <- do.call(rbind, truthrows)
write.table(tru, "results/ibd_sim_truth_metrics.tsv", sep = "\t", quote = FALSE, row.names = FALSE)
options(width = 200)
print(res, digits = 3, row.names = FALSE)
cat("\nSimulated IBD (truth: |shift| >= 0.5):\n"); print(tru, digits = 3, row.names = FALSE)
