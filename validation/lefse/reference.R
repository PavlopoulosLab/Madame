# Independent R reference of LEfSe for two classes without subclasses, written from the description of the method
# (Segata et al. 2011) and the settings of the original program (SegataLab/lefse, commit ff93a8b, version 1.1.2):
# kruskal.test, wilcox.test, MASS::lda. Does not use MADAME's code.
# Usage: Rscript reference.R <dir with the tables> <number of seeds>
suppressMessages(library(MASS))
a <- commandArgs(TRUE); dir <- a[1]; nseed <- as.integer(a[2])
sets <- c("crc_zeller", "smokers", "dietswap", "dietswap_5v5", "sim_known", "sim_constant")
BOOT <- 30; FRAC <- 0.67

clades <- function(lin, rel) {
  parts <- strsplit(paste0(lin, "|#"), "|", fixed = TRUE)           # "|#" keeps trailing empty names
  depth <- length(parts[[1]]) - 1; out <- list()
  for (d in seq_len(depth)) {
    key <- vapply(parts, function(p) paste(p[seq_len(d)], collapse = "|"), "")
    last <- vapply(parts, `[`, "", d)
    ok <- !(last == "" | grepl("^unassigned$|^unclassified( .*)?$", last, ignore.case = TRUE))
    if (any(ok)) out[[d]] <- rowsum(rel[ok, , drop = FALSE], key[ok], reorder = FALSE)
  }
  do.call(rbind, out)
}

jitter_low <- function(x, cl) {                                     # classes with few distinct values get noise
  for (k in unique(cl)) {
    i <- cl == k
    if (length(unique(x[i])) <= max(sum(i) / 2, 4)) x[i] <- abs(x[i] + rnorm(sum(i), 0, pmax(0.05 * x[i], 0.01)))
  }
  x
}

draw <- function(X, cl) {                                            # pooled, with replacement, 0.67 n
  n <- nrow(X); m <- max(1, floor(min(table(cl)) * FRAC^2 / 2))
  for (try in 1:1000) {
    s <- sample.int(n, floor(n * FRAC), TRUE)
    if (length(unique(cl[s])) == 2 && min(table(cl[s])) >= m &&
        all(vapply(unique(cl), function(k) min(apply(X[s[cl[s] == k], , drop = FALSE], 2, function(v) length(unique(v)))) > m, TRUE))) break
  }
  s
}

effect <- function(X, cl, s) {                                       # one bootstrap round
  z <- suppressWarnings(lda(X[s, , drop = FALSE], cl[s], tol = 1e-10))
  w <- z$scaling[, 1]; w <- w / sqrt(sum(w^2))
  ld <- X[s, , drop = FALSE] %*% w
  eff <- abs(mean(ld[cl[s] == "a"]) - mean(ld[cl[s] == "b"]))
  (abs(z$means["a", ] - z$means["b", ]) + abs(w * eff)) / 2
}

for (nm in sets) {
  t0 <- Sys.time()
  h <- strsplit(readLines(file.path(dir, paste0(nm, ".tsv")), 1), "\t")[[1]][-1]
  T <- read.delim(file.path(dir, paste0(nm, ".tsv")), header = FALSE, skip = 1, quote = "", check.names = FALSE, colClasses = c("character", rep("numeric", length(h))))
  cl <- ifelse(h == h[1], "a", "b")
  M <- clades(T[[1]], as.matrix(T[, -1])) * 1e6
  flat <- apply(M, 1, function(v) mean(v) > 0 && sd(v) / mean(v) < 1e-10)
  M[flat, ] <- round(M[flat, ], 6)
  p <- apply(M, 1, function(v) kruskal.test(v, factor(cl))$p.value)
  # same test after removing the rounding noise of the sums (12 decimals of a proportion)
  pr <- apply(round(M, 6), 1, function(v) kruskal.test(v, factor(cl))$p.value)
  # the only pair of "subclasses" is class a against class b: the original tests it at two-sided p < 0.1 (alpha x 2)
  # when both have at least 10 samples, and lets the clade pass when they do not
  pw <- if (min(table(cl)) >= 10) apply(M, 1, function(v) suppressWarnings(wilcox.test(v[cl == "a"], v[cl == "b"], exact = FALSE, correct = FALSE)$p.value)) else rep(NA, nrow(M))
  sig <- !is.na(p) & p < 0.05; pass <- sig & (is.na(pw) | pw < 0.1)
  cat(sprintf("%s: %d clades, KW < 0.05: %d, removed by the Wilcoxon step: %d, max |p(KW) - p(Wilcoxon)| %.1e", nm, nrow(M), sum(sig), sum(sig & !pass), max(0, abs(p - pw), na.rm = TRUE)))
  X0 <- t(M[pass, , drop = FALSE]); S <- matrix(0, sum(pass), nseed)
  for (sd in seq_len(nseed)) {
    set.seed(sd); X <- apply(X0, 2, jitter_low, cl = cl); R <- lapply(seq_len(BOOT), function(b) draw(X, cl))
    E <- vapply(R, function(s) effect(X, cl, s), numeric(ncol(X)))
    S[, sd] <- log10(1 + rowMeans(E))
    if (sd == 1) {                                                   # same draws for the exact comparison
      write.table(cbind(colnames(X), t(apply(X, 2, function(v) sprintf("%.17g", v)))), file.path(dir, paste0(nm, "_X.tsv")), sep = "\t", quote = FALSE, row.names = FALSE, col.names = FALSE)
      writeLines(vapply(R, function(s) paste(s - 1, collapse = "\t"), ""), file.path(dir, paste0(nm, "_draws.tsv")))
      write.table(apply(E, 2, function(v) sprintf("%.17g", v)), file.path(dir, paste0(nm, "_E.tsv")), sep = "\t", quote = FALSE, row.names = FALSE, col.names = FALSE)
    }
  }
  out <- data.frame(clade = rownames(M), p_kw = sprintf("%.17g", p), p_kw_rounded = sprintf("%.17g", pr), pass = pass, higher = ifelse(rowMeans(M[, cl == "b"]) > rowMeans(M[, cl == "a"]), "B", "A"))
  L <- matrix(NA, nrow(M), nseed); L[pass, ] <- S; colnames(L) <- paste0("s", seq_len(nseed))
  write.table(cbind(out, L), file.path(dir, paste0(nm, "_ref.tsv")), sep = "\t", quote = FALSE, row.names = FALSE)
  cat(sprintf(", %.0f s\n", as.numeric(Sys.time() - t0, units = "secs")))
}
