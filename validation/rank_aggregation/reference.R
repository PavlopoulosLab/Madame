# Robust rank aggregation written from the definition in Kolde et al. 2012 (base R only), to check MADAME's version.
# Normalised rank of a taxon = share of taxa with a p-value as small or smaller (ties: the largest rank of the tie; missing: 1).
# rho = min over k of P(the k-th smallest of n uniform ranks <= the observed one), times n, at most 1.
set.seed(804); cases <- list()
for (i in 1:60) {
  taxa <- sample(c(4, 12, 40, 150), 1); n <- sample(2:6, 1)
  p <- matrix(runif(taxa * n), taxa, n)
  if (i %% 3 == 0) p <- round(p, 1)                         # many ties
  if (i %% 5 == 0) p[sample(length(p), ceiling(length(p) / 10))] <- NA
  if (i == 60) p[] <- 0.02                                  # every taxon has the same evidence
  r <- apply(p, 2, function(x) { r <- rank(x, ties.method = "max", na.last = "keep") / taxa; r[is.na(r)] <- 1; r })
  rho <- apply(r, 1, function(x) { x <- sort(x); min(1, n * min(sapply(seq_len(n), function(k) pbinom(k - 1, n, x[k], lower.tail = FALSE)))) })
  cases[[i]] <- list(p = p, rho = rho, q = p.adjust(rho, "BH"))
}
jsonlite::write_json(cases, "reference.json", digits = 15, na = "null", matrix = "rowmajor")
