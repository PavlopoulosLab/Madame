# Compare the app (default seed 1982 and further seeds) with the R reference. Usage: Rscript compare.R <dir> <suffix> <out.tsv>
a <- commandArgs(TRUE); dir <- a[1]; suf <- a[2]
rd <- function(f) read.delim(file.path(dir, f), quote = "", check.names = FALSE, na.strings = "NA", comment.char = "")
summ <- NULL; clade <- NULL
for (nm in c("crc_zeller", "smokers", "dietswap", "dietswap_5v5", "sim_known", "sim_constant")) {
  R <- rd(paste0(nm, "_ref.tsv")); M <- rd(paste0(nm, "_", suf, ".tsv"))
  stopifnot(setequal(R$clade, M$clade)); M <- M[match(R$clade, M$clade), ]
  sc <- grep("^s[0-9]+$", names(R)); Rs <- as.matrix(R[, sc]); Ms <- as.matrix(M[, grep("^s[0-9]+$", names(M))])
  both <- R$pass & as.logical(M$pass)
  rs <- Rs[both, ]; ms <- Ms[both, ]; mu <- rowMeans(rs); s <- apply(rs, 1, sd); m1 <- ms[, 1]
  sel <- function(v) R$clade[both][v >= 2]
  jac <- function(x, y) if (length(union(x, y))) length(intersect(x, y)) / length(union(x, y)) else 1
  few <- seq_len(min(40, ncol(rs)))                                  # set overlaps from the first 40 seeds only
  pairs <- combn(few, 2)
  # share of clades inside the central 95% of the R seeds, for one run: the app's, and each R run as its own yardstick
  lo <- apply(rs, 1, quantile, 0.025); hi <- apply(rs, 1, quantile, 0.975)
  inR <- colMeans(rs >= lo & rs <= hi); inM <- colMeans(ms >= lo & ms <= hi)
  z <- (rowMeans(ms) - mu) / sqrt((s^2 + apply(ms, 1, var)) / ncol(rs))
  summ <- rbind(summ, data.frame(data = nm, clades = nrow(R), max_p_diff = max(abs(R$p_kw - M$p_kw), na.rm = TRUE), max_p_diff_rounded = max(abs(R$p_kw_rounded - M$p_kw), na.rm = TRUE),
    constant_in_R = sum(is.nan(R$p_kw)), lowest_p_there = if (any(is.nan(R$p_kw))) min(M$p_kw[is.nan(R$p_kw)]) else NA,
    sig_R = sum(R$pass), sig_M = sum(as.logical(M$pass)), sig_both = sum(both), direction_differs = sum(R$higher[both] != M$higher[both]),
    r = cor(mu, m1), median_sd_R = median(s), max_sd_R = max(s),
    median_diff = median(m1 - mu), max_abs_diff = max(abs(m1 - mu)), inside95 = inM[1], inside95_all_M_seeds = mean(inM), inside95_R_seeds_low5 = quantile(inR, 0.05),
    max_z_of_means = max(abs(z)), sd_ratio = median(apply(ms, 1, sd) / s),
    diff_of_means_median = median(rowMeans(ms) - mu), diff_of_means_max = max(abs(rowMeans(ms) - mu)),
    LDA2_R = median(colSums(rs >= 2)), LDA2_M = sum(m1 >= 2),
    jaccard_R_R = mean(apply(pairs, 2, function(k) jac(sel(rs[, k[1]]), sel(rs[, k[2]])))), jaccard_M_R = mean(apply(rs[, few], 2, function(v) jac(sel(v), sel(m1)))),
    jaccard_M_R_all_seeds = mean(outer(few, few, Vectorize(function(i, j) jac(sel(rs[, i]), sel(ms[, j])))))))
  clade <- rbind(clade, data.frame(data = nm, clade = R$clade[both], p_kw = signif(R$p_kw[both], 6), higher = R$higher[both], R_mean = round(mu, 3), R_sd = round(s, 3), R_min = round(apply(rs, 1, min), 3), R_max = round(apply(rs, 1, max), 3), madame = round(m1, 3), madame_mean = round(rowMeans(ms), 3)))
}
num <- vapply(summ, is.numeric, TRUE); summ[num] <- lapply(summ[num], signif, 3)
write.table(clade, sub("\\.tsv$", "_clades.tsv", a[3]), sep = "\t", quote = FALSE, row.names = FALSE)
write.table(summ, a[3], sep = "\t", quote = FALSE, row.names = FALSE)
print(t(summ), quote = FALSE)
