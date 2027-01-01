# Rscript check.R OUT   recomputes filter, CLR, tests, votes and scores of the tables of check_export.ts with base R (t.test, wilcox.test, lm, p.adjust).
.libPaths(c(normalizePath("../Rlib"), .libPaths())); library(jsonlite)
source("../examples.R") # example_path
d <- fromJSON(file.path(commandArgs(TRUE)[1], "check.json"), simplifyVector = FALSE)
example <- lapply(c(crc_zeller = "crc_zeller", crc_multistudy = "crc_multistudy"), function(f) {
  e <- fromJSON(example_path(f), simplifyVector = FALSE)
  list(m = do.call(rbind, lapply(e$counts, unlist)), lineage = t(sapply(e$features, function(x) unlist(e$taxonomy[[x]]))))
})
check <- function(t) {
  g <- unlist(t$group)
  if (is.null(t$file)) m <- do.call(rbind, lapply(t$rel, unlist))
  else { e <- example[[t$file]]; m <- rowsum(e$m, apply(e$lineage[, 1:(if (t$rank == "Genus") 6 else 7)], 1, paste, collapse = "|"), reorder = FALSE) }
  keep <- which(rowMeans(m > 0) >= t$minPrevalence & rowSums(m) > 0); x <- m[keep, ]; ok <- colSums(x) > 0
  x <- sweep(x[, ok], 2, colSums(x)[ok], "/"); g <- g[ok]
  stopifnot(if (is.null(t$file)) identical(unname(keep), as.integer(unlist(t$taxa))) else nrow(x) == length(t$call))
  half <- min(x[x > 0]) / 2; l <- log2(x + half); clr <- sweep(l, 2, colMeans(l))
  if (!is.null(t$batch)) {
    b <- factor(unlist(t$batch)[ok]); f <- apply(clr, 1, function(v) summary(lm(v ~ g + b))$coefficients[2, c(1, 4)])
    p <- list(clr_lm = f[2, ]); way <- list(clr_lm = ifelse(p.adjust(f[2, ], "BH") < 0.05, sign(f[1, ]), 0))
  } else {
    p <- list(clr_t = apply(clr, 1, function(v) t.test(v[g == 1], v[g == 0])$p.value),
              wilcox = apply(x, 1, function(v) suppressWarnings(wilcox.test(v[g == 1], v[g == 0], exact = FALSE)$p.value)))
    p$wilcox[is.na(p$wilcox)] <- 1
    e1 <- rowMeans(clr[, g == 1]) - rowMeans(clr[, g == 0])
    e2 <- log2((rowMeans(x[, g == 1]) + half) / (rowMeans(x[, g == 0]) + half)) # effect that the app reports
    toward <- apply(x, 1, function(v) { r <- rank(v); sign(mean(r[g == 1]) - mean(r[g == 0])) })
    way <- list(clr_t = ifelse(p.adjust(p$clr_t, "BH") < 0.05, sign(e1), 0), wilcox = ifelse(p.adjust(p$wilcox, "BH") < 0.05, toward, 0))
    way$consensus <- ifelse(way$clr_t == way$wilcox & way$clr_t == sign(e1 + e2), way$clr_t, 0)
  }
  same <- all(sapply(names(p), function(k) all((unlist(t$methods[[k]]$q) < 0.05) == (way[[k]] != 0)))) &&
    (is.null(way$consensus) || all(c(ns = 0, up = 1, down = -1)[unlist(t$call)] == way$consensus))
  scored <- if (is.null(t$res)) NA else {
    lfc <- unlist(t$lfc)[keep]
    score <- function(w) c(sum(w != 0), sum(w * lfc > 0), sum(w * lfc < 0), sum(w != 0 & w * (lfc - mean(lfc)) < 0.1), sum(w != 0 & w * (lfc - t$loadShift) < 0.1))
    all(sapply(names(way), function(k) all(score(way[[k]]) == unlist(t$res[[k]]))))
  }
  data.frame(id = t$id, real = !is.null(t$file), calls = sum(way[[length(way)]] != 0), same, scored, worst = max(mapply(function(k) max(abs(p[[k]] - unlist(t$methods[[k]]$p))), names(p))))
}
r <- do.call(rbind, lapply(d, check)); s16 <- grepl("^16s", r$id)
cat(sprintf("%d tables (%d simulated, %d real), %d calls of the consensus or the adjusted model. Tables with identical calls of every rule: %d; simulated tables with identical scores: %d. Largest difference of p: %.1e in tables without reads, %.1e in the 16S tables\n",
  nrow(r), sum(!r$real), sum(r$real), sum(r$calls), sum(r$same), sum(r$scored, na.rm = TRUE), max(r$worst[!s16]), max(r$worst[s16])))
stopifnot(all(r$same), all(r$scored, na.rm = TRUE))
