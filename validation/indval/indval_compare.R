# Compare MADAME (lib/methods/indval.ts) with indicspecies::multipatt. Run from validation/ after indval_ref.R and the
# runner. A, B and IndVal must agree to rounding; permutation p-values are independent Monte-Carlo estimates, so the
# difference is judged against its standard error sqrt(2·p(1−p)/nperm).
NPERM <- as.integer(Sys.getenv("NPERM", "9999"))
tags <- c("dietswap_nat_single", "dietswap_bmi_single", "dietswap_bmi_comb", "dietswap_bmi_combk1", "ibd_diag_single", "ibd_subtype_single", "ibd_subtype_comb", "ibd_subtype_combk1")
lines <- c()
for (tag in tags) {
  r <- read.delim(sprintf("indval/%s_ref.tsv", tag), stringsAsFactors = FALSE)
  m <- read.delim(sprintf("indval/%s_madame.tsv", tag), stringsAsFactors = FALSE)
  d <- merge(r, m, by = c("taxon", "combo"), suffixes = c(".r", ".m"))
  stopifnot(nrow(d) == nrow(r), nrow(d) == nrow(m))
  dA <- max(abs(d$A.r - d$A.m)); dB <- max(abs(d$B.r - d$B.m)); dS <- max(abs(d$stat.r - d$stat.m))
  b <- d[!duplicated(d$taxon), ]
  same_best <- mean(b$best.r == b$best.m)
  ok <- !is.na(b$p.r) & !is.na(b$p.m)
  na_agree <- all(is.na(b$p.r) == is.na(b$p.m))
  pr <- b$p.r[ok]; pm <- b$p.m[ok]
  pbar <- (pr + pm) / 2
  se <- sqrt(2 * pmax(pbar * (1 - pbar), 1 / NPERM) / NPERM)
  z <- (pm - pr) / se
  sig_r <- sum(pr < 0.05); sig_m <- sum(pm < 0.05)
  ln <- sprintf("%-20s taxa %3d x combos %d | max|dA| %.1e max|dB| %.1e max|dIndVal| %.1e | same best combination %5.1f%% | p: n=%d, NA pattern %s, max|dp| %.4f, cor %.5f, |z|>3: %d, within 2 SE %.1f%% | p<0.05 R %d / MADAME %d",
    tag, length(unique(d$taxon)), length(unique(d$combo)), dA, dB, dS, 100 * same_best, sum(ok), if (na_agree) "identical" else "DIFFERS",
    max(abs(pm - pr)), cor(pm, pr), sum(abs(z) > 3), 100 * mean(abs(z) <= 2), sig_r, sig_m)
  cat(ln, "\n"); lines <- c(lines, ln)
}
writeLines(lines, sprintf("indval/compare_%d.txt", NPERM))
